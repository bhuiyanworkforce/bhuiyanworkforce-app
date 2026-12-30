-- 1) Remember when a visa step or passport stage last changed.
-- 2) Let an expense be linked to a candidate, for profit per candidate.
-- Safe to run more than once.
--
-- ROLLBACK:
--   DROP TRIGGER trg_stage_changed ON public.visa_applications;
--   DROP TRIGGER trg_stage_changed ON public.passports;
--   DROP FUNCTION public.stamp_stage_changed();
--   ALTER TABLE public.visa_applications DROP COLUMN stage_changed_at;
--   ALTER TABLE public.passports DROP COLUMN stage_changed_at;
--   ALTER TABLE public.expenses DROP COLUMN candidate_id;
BEGIN;

ALTER TABLE public.visa_applications ADD COLUMN IF NOT EXISTS stage_changed_at timestamptz;
ALTER TABLE public.passports ADD COLUMN IF NOT EXISTS stage_changed_at timestamptz;

-- Starting dates come from what is already recorded. Triggers are off so the
-- backfill does not fill the audit log.
ALTER TABLE public.visa_applications DISABLE TRIGGER USER;
UPDATE public.visa_applications v
   SET stage_changed_at = coalesce((to_jsonb(v)->>'updated_at')::timestamptz, (to_jsonb(v)->>'created_at')::timestamptz, now())
 WHERE stage_changed_at IS NULL;
ALTER TABLE public.visa_applications ENABLE TRIGGER USER;

ALTER TABLE public.passports DISABLE TRIGGER USER;
UPDATE public.passports p
   SET stage_changed_at = coalesce(
         (SELECT max(l.changed_at) FROM public.passport_workflow_logs l WHERE l.passport_id = p.id),
         (to_jsonb(p)->>'created_at')::timestamptz, now())
 WHERE stage_changed_at IS NULL;
ALTER TABLE public.passports ENABLE TRIGGER USER;

ALTER TABLE public.visa_applications ALTER COLUMN stage_changed_at SET DEFAULT now();
ALTER TABLE public.passports ALTER COLUMN stage_changed_at SET DEFAULT now();

CREATE OR REPLACE FUNCTION public.stamp_stage_changed()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     OR to_jsonb(NEW)->>'step_key' IS DISTINCT FROM to_jsonb(OLD)->>'step_key' THEN
    NEW.stage_changed_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_stage_changed ON public.visa_applications;
CREATE TRIGGER trg_stage_changed BEFORE UPDATE ON public.visa_applications
  FOR EACH ROW EXECUTE FUNCTION public.stamp_stage_changed();
DROP TRIGGER IF EXISTS trg_stage_changed ON public.passports;
CREATE TRIGGER trg_stage_changed BEFORE UPDATE ON public.passports
  FOR EACH ROW EXECUTE FUNCTION public.stamp_stage_changed();

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS candidate_id uuid REFERENCES public.candidates(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS expenses_candidate ON public.expenses (candidate_id);

COMMIT;
