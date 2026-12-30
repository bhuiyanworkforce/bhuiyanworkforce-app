-- Custody record for passports: who gave it, who received it, when.
-- Rows are insert-only. The passport's location follows the latest handover.
-- Safe to run more than once.
--
-- ROLLBACK (loses handover history):
--   DROP TABLE public.passport_handovers;
--   DROP FUNCTION public.passport_handover_before(), public.passport_handover_after();
BEGIN;

CREATE TABLE IF NOT EXISTS public.passport_handovers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passport_id    uuid NOT NULL REFERENCES public.passports(id) ON DELETE RESTRICT,
  receipt_no     text NOT NULL UNIQUE,
  from_holder    text NOT NULL,
  to_holder      text NOT NULL CHECK (to_holder IN ('Office','Embassy','Sub Agent','Candidate','Other')),
  given_by       text NOT NULL CHECK (btrim(given_by) <> ''),
  received_by    text NOT NULL CHECK (btrim(received_by) <> ''),
  receiver_phone text,
  note           text,
  handed_at      timestamptz NOT NULL DEFAULT now(),
  recorded_by    uuid
);
CREATE INDEX IF NOT EXISTS passport_handovers_passport ON public.passport_handovers (passport_id, handed_at DESC);

-- Receipt number, time, recorder and "from" are set here, never taken from the app.
CREATE OR REPLACE FUNCTION public.passport_handover_before()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT coalesce(nullif(p.current_location, ''), 'Office') INTO NEW.from_holder
    FROM public.passports p WHERE p.id = NEW.passport_id FOR UPDATE;
  NEW.receipt_no  := public.next_voucher_no('PH');
  NEW.handed_at   := now();
  NEW.recorded_by := auth.uid();
  RETURN NEW;
END $$;

-- At the Embassy means visa stamping. An earlier stage moves up, never back.
CREATE OR REPLACE FUNCTION public.passport_handover_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old_status text;
BEGIN
  SELECT status::text INTO old_status FROM public.passports WHERE id = NEW.passport_id;
  IF NEW.to_holder = 'Embassy'
     AND old_status IN ('received','interview','medical','police_clearance','bmet','calling_list') THEN
    UPDATE public.passports SET current_location = NEW.to_holder, status = 'visa_stamping'
     WHERE id = NEW.passport_id;
    INSERT INTO public.passport_workflow_logs (passport_id, from_status, to_status, note, changed_by)
    VALUES (NEW.passport_id, old_status, 'visa_stamping', 'Handed to Embassy (' || NEW.receipt_no || ')', auth.uid());
  ELSE
    UPDATE public.passports SET current_location = NEW.to_holder WHERE id = NEW.passport_id;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_passport_handover_before ON public.passport_handovers;
CREATE TRIGGER trg_passport_handover_before BEFORE INSERT ON public.passport_handovers
  FOR EACH ROW EXECUTE FUNCTION public.passport_handover_before();
DROP TRIGGER IF EXISTS trg_passport_handover_after ON public.passport_handovers;
CREATE TRIGGER trg_passport_handover_after AFTER INSERT ON public.passport_handovers
  FOR EACH ROW EXECUTE FUNCTION public.passport_handover_after();

ALTER TABLE public.passport_handovers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.passport_handovers FROM anon, authenticated;
GRANT SELECT, INSERT ON public.passport_handovers TO authenticated;

DROP POLICY IF EXISTS "passport_handovers: staff read" ON public.passport_handovers;
DROP POLICY IF EXISTS "passport_handovers: staff add" ON public.passport_handovers;
CREATE POLICY "passport_handovers: staff read" ON public.passport_handovers FOR SELECT
  USING (public.get_my_role() IN ('owner','manager','assistant'));
-- Same reach as editing a passport: assistants only for passports they entered.
CREATE POLICY "passport_handovers: staff add" ON public.passport_handovers FOR INSERT
  WITH CHECK (
    public.get_my_role() IN ('owner','manager')
    OR (public.is_assistant() AND EXISTS (
          SELECT 1 FROM public.passports p WHERE p.id = passport_id AND p.created_by = auth.uid()))
  );

DROP TRIGGER IF EXISTS audit_passport_handovers ON public.passport_handovers;
CREATE TRIGGER audit_passport_handovers AFTER INSERT OR UPDATE OR DELETE ON public.passport_handovers
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

COMMIT;
