BEGIN;
CREATE TABLE IF NOT EXISTS public.employer_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL REFERENCES public.employers(id) ON DELETE CASCADE,
  job_title text NOT NULL,
  workers_needed int NOT NULL CHECK (workers_needed > 0),
  salary text, contract_months int, deadline date,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.employer_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "employer_jobs: owner only" ON public.employer_jobs;
CREATE POLICY "employer_jobs: owner only" ON public.employer_jobs FOR ALL
  USING (public.is_owner()) WITH CHECK (public.is_owner());

ALTER TABLE public.visa_applications
  ADD COLUMN IF NOT EXISTS employer_id uuid REFERENCES public.employers(id),
  ADD COLUMN IF NOT EXISTS rejection_type text,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

-- One active employer per worker.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_employer_per_candidate
  ON public.visa_applications (candidate_id)
  WHERE employer_id IS NOT NULL AND status::text <> 'rejected' AND step_key IS DISTINCT FROM 'arrived';

-- Staff get names and counts only, never employer contacts or notes.
CREATE OR REPLACE FUNCTION public.employer_options()
RETURNS TABLE (id uuid, company_name text, country text, needed bigint, assigned bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.company_name, e.country,
    (SELECT coalesce(sum(j.workers_needed), 0) FROM employer_jobs j WHERE j.employer_id = e.id),
    (SELECT count(*) FROM visa_applications v WHERE v.employer_id = e.id AND v.status::text <> 'rejected')
  FROM employers e
  WHERE get_my_role() IN ('owner','manager','assistant')
  ORDER BY e.company_name
$$;

-- Sub agents: stage of their own candidates, with no employer fields.
CREATE OR REPLACE FUNCTION public.sub_agent_visa_progress(p_candidate uuid)
RETURNS TABLE (id uuid, country text, visa_type text, status text, step_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.id, v.country::text, v.visa_type::text, v.status::text, v.step_key
  FROM visa_applications v
  JOIN candidates c ON c.id = v.candidate_id
  JOIN sub_agents s ON s.id = c.sub_agent_id
  WHERE v.candidate_id = p_candidate AND s.profile_id = auth.uid() AND get_my_role() = 'agent'
  ORDER BY v.created_at DESC
$$;
REVOKE EXECUTE ON FUNCTION public.employer_options(), public.sub_agent_visa_progress(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employer_options(), public.sub_agent_visa_progress(uuid) TO authenticated;

-- Assistants can change stages on any application (delete stays own-only).
DROP POLICY IF EXISTS "visa_applications: assistant update own" ON public.visa_applications;
DROP POLICY IF EXISTS "visa_applications: assistant update" ON public.visa_applications;
CREATE POLICY "visa_applications: assistant update" ON public.visa_applications FOR UPDATE
  USING (public.is_assistant()) WITH CHECK (public.is_assistant());
COMMIT;
