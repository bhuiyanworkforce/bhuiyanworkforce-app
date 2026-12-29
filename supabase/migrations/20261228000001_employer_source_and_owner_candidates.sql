-- Who brought each employer: an agent, or the owner (came to us directly).
-- Existing employers stay "not set" until you choose.
-- Safe to run more than once.
--
-- ROLLBACK:
--   ALTER TABLE public.employers DROP CONSTRAINT IF EXISTS employers_one_source;
--   ALTER TABLE public.employers DROP COLUMN agent_id, DROP COLUMN owner_direct;
BEGIN;

ALTER TABLE public.employers
  ADD COLUMN IF NOT EXISTS agent_id uuid REFERENCES public.agents(id),
  ADD COLUMN IF NOT EXISTS owner_direct boolean NOT NULL DEFAULT false;

ALTER TABLE public.employers DROP CONSTRAINT IF EXISTS employers_one_source;
ALTER TABLE public.employers
  ADD CONSTRAINT employers_one_source CHECK (NOT (owner_direct AND agent_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_employers_agent_id ON public.employers (agent_id);

-- Owner-assigned candidates are no longer only website ones, so reword the refusal.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.candidates_owner_assigned_guard()', 'public.assign_candidate_sub_agent(uuid,uuid)'] LOOP
    EXECUTE replace(pg_get_functiondef(f::regprocedure),
      'This candidate came from the website and is assigned to the owner.',
      'This candidate is assigned to the owner.');
  END LOOP;
END $$;

COMMIT;
