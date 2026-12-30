-- Contract terms on each demand letter, and which letter a worker is assigned under.
-- Safe to run more than once.
-- Rollback:
--   DROP TRIGGER IF EXISTS demand_matches_employer ON public.visa_applications;
--   DROP FUNCTION public.check_demand_employer(), public.employer_demands();
--   ALTER TABLE public.visa_applications DROP COLUMN employer_job_id;
--   ALTER TABLE public.employer_jobs DROP COLUMN terms;
BEGIN;

ALTER TABLE public.employer_jobs ADD COLUMN IF NOT EXISTS terms jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.visa_applications
  ADD COLUMN IF NOT EXISTS employer_job_id uuid REFERENCES public.employer_jobs(id) ON DELETE SET NULL;

-- A demand letter only counts for its own employer.
CREATE OR REPLACE FUNCTION public.check_demand_employer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.employer_job_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM employer_jobs j WHERE j.id = NEW.employer_job_id AND j.employer_id = NEW.employer_id) THEN
    NEW.employer_job_id := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS demand_matches_employer ON public.visa_applications;
CREATE TRIGGER demand_matches_employer BEFORE INSERT OR UPDATE ON public.visa_applications
  FOR EACH ROW EXECUTE FUNCTION public.check_demand_employer();

-- For choosing a demand letter when assigning: titles only, no pay or terms.
CREATE OR REPLACE FUNCTION public.employer_demands()
RETURNS TABLE (id uuid, employer_id uuid, job_title text, workers_needed int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT j.id, j.employer_id, j.job_title, j.workers_needed FROM employer_jobs j
  WHERE get_my_role()::text IN ('owner','manager','assistant')
  ORDER BY j.job_title, j.created_at
$$;
REVOKE ALL ON FUNCTION public.employer_demands() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employer_demands() TO authenticated;

COMMIT;
