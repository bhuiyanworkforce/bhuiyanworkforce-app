-- Document checklists by country and trade, with progress per visa application.
-- Safe to run more than once.
--
-- ROLLBACK (loses checklist progress; the old visa_applications.documents data is untouched):
--   DROP TABLE public.candidate_checklist, public.checklist_items;
--   DROP FUNCTION public.candidate_checklist_stamp();
BEGIN;

CREATE TABLE IF NOT EXISTS public.checklist_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL CHECK (btrim(name) <> ''),
  country         text,                -- NULL = every country
  job_category_id uuid REFERENCES public.job_categories(id) ON DELETE CASCADE,  -- NULL = every trade
  needed_by       text,                -- visa step key; NULL = from the start
  sort_order      int NOT NULL DEFAULT 100,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS checklist_items_once ON public.checklist_items
  (lower(name), coalesce(country, ''), coalesce(job_category_id::text, '')) WHERE active;

CREATE TABLE IF NOT EXISTS public.candidate_checklist (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visa_id     uuid NOT NULL REFERENCES public.visa_applications(id) ON DELETE CASCADE,
  item_id     uuid NOT NULL REFERENCES public.checklist_items(id),
  status      text NOT NULL DEFAULT 'missing' CHECK (status IN ('missing','received','checked','returned')),
  note        text,
  document_id uuid REFERENCES public.candidate_documents(id) ON DELETE SET NULL,
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (visa_id, item_id)
);

-- Who changed a line, and when, is set here so the app cannot get it wrong.
CREATE OR REPLACE FUNCTION public.candidate_checklist_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_candidate_checklist_stamp ON public.candidate_checklist;
CREATE TRIGGER trg_candidate_checklist_stamp BEFORE INSERT OR UPDATE ON public.candidate_checklist
  FOR EACH ROW EXECUTE FUNCTION public.candidate_checklist_stamp();

ALTER TABLE public.checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_checklist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checklist_items, public.candidate_checklist FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.checklist_items, public.candidate_checklist TO authenticated;

DROP POLICY IF EXISTS "checklist_items: staff read" ON public.checklist_items;
DROP POLICY IF EXISTS "checklist_items: owner+manager add" ON public.checklist_items;
DROP POLICY IF EXISTS "checklist_items: owner+manager change" ON public.checklist_items;
CREATE POLICY "checklist_items: staff read" ON public.checklist_items FOR SELECT
  USING (public.get_my_role() IN ('owner','manager','assistant'));
CREATE POLICY "checklist_items: owner+manager add" ON public.checklist_items FOR INSERT
  WITH CHECK (public.get_my_role() IN ('owner','manager'));
CREATE POLICY "checklist_items: owner+manager change" ON public.checklist_items FOR UPDATE
  USING (public.get_my_role() IN ('owner','manager')) WITH CHECK (public.get_my_role() IN ('owner','manager'));

DROP POLICY IF EXISTS "candidate_checklist: staff read" ON public.candidate_checklist;
DROP POLICY IF EXISTS "candidate_checklist: staff add" ON public.candidate_checklist;
DROP POLICY IF EXISTS "candidate_checklist: staff change" ON public.candidate_checklist;
CREATE POLICY "candidate_checklist: staff read" ON public.candidate_checklist FOR SELECT
  USING (public.get_my_role() IN ('owner','manager','assistant'));
CREATE POLICY "candidate_checklist: staff add" ON public.candidate_checklist FOR INSERT
  WITH CHECK (public.get_my_role() IN ('owner','manager','assistant'));
CREATE POLICY "candidate_checklist: staff change" ON public.candidate_checklist FOR UPDATE
  USING (public.get_my_role() IN ('owner','manager','assistant'))
  WITH CHECK (public.get_my_role() IN ('owner','manager','assistant'));

-- Starting list: the six documents the visa screen already had. Edit in the app.
INSERT INTO public.checklist_items (name, needed_by, sort_order)
SELECT v.name, v.needed_by, v.sort_order
FROM (VALUES ('Passport', NULL, 10), ('Signed contract', NULL, 20), ('Police clearance', 'bmet', 30),
             ('Medical report', 'bmet', 40), ('Work permit', 'departed', 50), ('Visa', 'departed', 60))
     AS v(name, needed_by, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM public.checklist_items);

-- Carry over the ticks and numbers already recorded.
INSERT INTO public.candidate_checklist (visa_id, item_id, status, note)
SELECT v.id, i.id,
       CASE WHEN v.documents -> i.name ->> 'received' = 'true' THEN 'received' ELSE 'missing' END,
       nullif(v.documents -> i.name ->> 'number', '')
FROM public.visa_applications v
JOIN public.checklist_items i ON i.country IS NULL AND i.job_category_id IS NULL
WHERE v.documents -> i.name ->> 'received' = 'true' OR nullif(v.documents -> i.name ->> 'number', '') IS NOT NULL
ON CONFLICT (visa_id, item_id) DO NOTHING;

DROP TRIGGER IF EXISTS audit_checklist_items ON public.checklist_items;
CREATE TRIGGER audit_checklist_items AFTER INSERT OR UPDATE OR DELETE ON public.checklist_items
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();
DROP TRIGGER IF EXISTS audit_candidate_checklist ON public.candidate_checklist;
CREATE TRIGGER audit_candidate_checklist AFTER INSERT OR UPDATE OR DELETE ON public.candidate_checklist
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

COMMIT;
