-- 1) Bengali cost and contract sheet per worker (signed copies are never edited).
-- 2) Follow-up calls 7, 30 and 90 days after arrival.
-- 3) Worker status page opened by QR + last 4 digits of the worker's phone.
-- Run after 20261229000006. Safe to run more than once.
--
-- ROLLBACK:
--   DROP TRIGGER trg_set_arrived ON public.visa_applications;
--   DROP TABLE public.candidate_terms, public.arrival_followups, public.candidate_status_links;
--   DROP FUNCTION public.terms_mark_signed(uuid), public.set_arrived_from_visa(),
--     public.set_arrived_on(uuid, date), public.candidate_status(uuid, text);
--   ALTER TABLE public.candidates DROP COLUMN arrived_on;
BEGIN;

-- ── Cost sheet ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.candidate_terms (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
  details      jsonb NOT NULL,
  created_by   uuid DEFAULT auth.uid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  signed_at    timestamptz,
  signed_by    uuid
);
CREATE INDEX IF NOT EXISTS candidate_terms_candidate ON public.candidate_terms (candidate_id, created_at);
ALTER TABLE public.candidate_terms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "candidate_terms: owner+manager read" ON public.candidate_terms;
CREATE POLICY "candidate_terms: owner+manager read" ON public.candidate_terms
  FOR SELECT TO authenticated USING (public.get_my_role() IN ('owner','manager'));
DROP POLICY IF EXISTS "candidate_terms: owner+manager add" ON public.candidate_terms;
CREATE POLICY "candidate_terms: owner+manager add" ON public.candidate_terms
  FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('owner','manager') AND created_by = auth.uid() AND signed_at IS NULL);
-- No update or delete policy: a sheet is changed by saving a new one.

CREATE OR REPLACE FUNCTION public.terms_mark_signed(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(public.get_my_role()::text, '') NOT IN ('owner','manager') THEN
    RAISE EXCEPTION 'Only the owner or a manager can mark a sheet as signed.';
  END IF;
  UPDATE public.candidate_terms SET signed_at = now(), signed_by = auth.uid() WHERE id = p_id AND signed_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.terms_mark_signed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.terms_mark_signed(uuid) TO authenticated;

-- ── After-arrival follow-up ─────────────────────────────────
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS arrived_on date;

ALTER TABLE public.candidates DISABLE TRIGGER USER;
UPDATE public.candidates c SET arrived_on = v.d
  FROM (SELECT candidate_id, min((coalesce(stage_changed_at, now()) AT TIME ZONE 'Asia/Dhaka')::date) AS d
          FROM public.visa_applications WHERE step_key = 'arrived' GROUP BY candidate_id) v
 WHERE c.id = v.candidate_id AND c.arrived_on IS NULL;
ALTER TABLE public.candidates ENABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION public.set_arrived_from_visa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.step_key = 'arrived' THEN
    UPDATE public.candidates SET arrived_on = (now() AT TIME ZONE 'Asia/Dhaka')::date
     WHERE id = NEW.candidate_id AND arrived_on IS NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_set_arrived ON public.visa_applications;
CREATE TRIGGER trg_set_arrived AFTER INSERT OR UPDATE OF step_key ON public.visa_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_arrived_from_visa();

CREATE OR REPLACE FUNCTION public.set_arrived_on(p_candidate uuid, p_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(public.get_my_role()::text, '') NOT IN ('owner','manager','assistant') THEN
    RAISE EXCEPTION 'You cannot change the arrival date.';
  END IF;
  UPDATE public.candidates SET arrived_on = p_date WHERE id = p_candidate;
END $$;
REVOKE ALL ON FUNCTION public.set_arrived_on(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_arrived_on(uuid, date) TO authenticated;

CREATE TABLE IF NOT EXISTS public.arrival_followups (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id  uuid NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
  day           integer NOT NULL CHECK (day IN (7, 30, 90)),
  outcome       text NOT NULL CHECK (outcome IN ('ok','problem','no_answer')),
  salary        text CHECK (salary IN ('yes','no','not_due')),
  contract_same text CHECK (contract_same IN ('yes','no')),
  has_passport  text CHECK (has_passport IN ('yes','no')),
  note          text,
  done_by       uuid DEFAULT auth.uid(),
  contacted_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz
);
CREATE INDEX IF NOT EXISTS arrival_followups_candidate ON public.arrival_followups (candidate_id);
ALTER TABLE public.arrival_followups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "arrival_followups: staff read" ON public.arrival_followups;
CREATE POLICY "arrival_followups: staff read" ON public.arrival_followups
  FOR SELECT TO authenticated USING (public.get_my_role() IN ('owner','manager','assistant'));
DROP POLICY IF EXISTS "arrival_followups: staff add" ON public.arrival_followups;
CREATE POLICY "arrival_followups: staff add" ON public.arrival_followups
  FOR INSERT TO authenticated WITH CHECK (public.get_my_role() IN ('owner','manager','assistant') AND done_by = auth.uid());
DROP POLICY IF EXISTS "arrival_followups: owner+manager resolve" ON public.arrival_followups;
CREATE POLICY "arrival_followups: owner+manager resolve" ON public.arrival_followups
  FOR UPDATE TO authenticated USING (public.get_my_role() IN ('owner','manager'))
  WITH CHECK (public.get_my_role() IN ('owner','manager'));

-- ── Worker status page ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.candidate_status_links (
  candidate_id uuid PRIMARY KEY REFERENCES public.candidates(id) ON DELETE CASCADE,
  token        uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  enabled      boolean NOT NULL DEFAULT true,
  fail_count   integer NOT NULL DEFAULT 0
);
ALTER TABLE public.candidate_status_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "candidate_status_links: owner+manager" ON public.candidate_status_links;
CREATE POLICY "candidate_status_links: owner+manager" ON public.candidate_status_links
  FOR ALL TO authenticated USING (public.get_my_role() IN ('owner','manager'))
  WITH CHECK (public.get_my_role() IN ('owner','manager'));

-- Needs the secret link AND the last 4 digits of the phone. Locks after 5 wrong tries.
CREATE OR REPLACE FUNCTION public.candidate_status(p_token uuid, p_last4 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l public.candidate_status_links;
  c public.candidates;
  v record;
BEGIN
  SELECT * INTO l FROM public.candidate_status_links WHERE token = p_token AND enabled FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  IF l.fail_count >= 5 THEN RETURN jsonb_build_object('state', 'locked'); END IF;
  SELECT * INTO c FROM public.candidates WHERE id = l.candidate_id;
  IF p_last4 !~ '^[0-9]{4}$' OR p_last4 IS DISTINCT FROM right(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), 4) THEN
    UPDATE public.candidate_status_links SET fail_count = fail_count + 1 WHERE candidate_id = l.candidate_id;
    RETURN jsonb_build_object('state', 'wrong');
  END IF;
  UPDATE public.candidate_status_links SET fail_count = 0 WHERE candidate_id = l.candidate_id;

  SELECT country, step_key, status::text AS status, stage_changed_at INTO v
    FROM public.visa_applications WHERE candidate_id = c.id
   ORDER BY stage_changed_at DESC NULLS LAST LIMIT 1;

  RETURN jsonb_build_object('state', 'ok', 'name', split_part(coalesce(c.full_name, ''), ' ', 1),
    'country', v.country, 'step', v.step_key, 'visa_status', v.status, 'updated_at', v.stage_changed_at);
END $$;
REVOKE ALL ON FUNCTION public.candidate_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.candidate_status(uuid, text) TO anon, authenticated;

-- Recycle bin and audit log, like the other candidate records.
DO $$
DECLARE t text;
BEGIN
  IF to_regprocedure('public.recycle_capture()') IS NOT NULL THEN
    FOREACH t IN ARRAY ARRAY['candidate_terms','arrival_followups','candidate_status_links'] LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS zz_recycle ON public.%I', t);
      EXECUTE format('CREATE TRIGGER zz_recycle BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.recycle_capture()', t);
    END LOOP;
  END IF;
  IF to_regprocedure('public.audit_trigger_fn()') IS NOT NULL THEN
    FOREACH t IN ARRAY ARRAY['candidate_terms','arrival_followups'] LOOP
      EXECUTE format('DROP TRIGGER IF EXISTS audit_%s ON public.%I', t, t);
      EXECUTE format('CREATE TRIGGER audit_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn()', t, t);
    END LOOP;
  END IF;
END $$;

COMMIT;
