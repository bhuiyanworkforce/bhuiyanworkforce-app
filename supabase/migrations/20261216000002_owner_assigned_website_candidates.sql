-- ============================================================
-- Website candidates belong to the owner.
--
-- Every candidate who registers through the website is assigned to the
-- owner, with no sub agent. Only the owner can give such a candidate to a
-- sub agent, or change that later. Manager and assistant can still assign
-- every other candidate to a sub agent.
--
-- The rule is enforced in the database, so the app screens, the API and a
-- direct request all follow it.
-- Safe to run more than once.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS candidates_owner_assigned_insert ON public.candidates;
--   DROP TRIGGER IF EXISTS candidates_owner_assigned_guard  ON public.candidates;
--   DROP FUNCTION IF EXISTS public.candidates_owner_assigned_insert();
--   DROP FUNCTION IF EXISTS public.candidates_owner_assigned_guard();
--   DROP FUNCTION IF EXISTS public.assign_candidate_sub_agent(uuid, uuid);
--   ALTER TABLE public.candidates DROP COLUMN owner_assigned;
-- ============================================================
BEGIN;

ALTER TABLE public.candidates
  ADD COLUMN IF NOT EXISTS owner_assigned boolean NOT NULL DEFAULT false;

-- Candidates who already came in through the website are locked too.
-- Their current sub agent, if any, is left as it is.
UPDATE public.candidates SET owner_assigned = true
 WHERE source = 'website' AND owner_assigned = false;

CREATE INDEX IF NOT EXISTS idx_candidates_owner_assigned
  ON public.candidates (owner_assigned) WHERE owner_assigned;

-- ── New rows ────────────────────────────────────────────────
-- A website registration (source = 'website') is always owner-assigned with
-- no sub agent. A logged-in non-owner cannot create a locked row by hand.
-- auth.uid() is empty for the registration function and the SQL editor.
CREATE OR REPLACE FUNCTION public.candidates_owner_assigned_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.source = 'website' THEN
    NEW.owner_assigned := true;
    NEW.sub_agent_id   := NULL;
  ELSIF NEW.owner_assigned AND auth.uid() IS NOT NULL AND coalesce(get_my_role(), '') <> 'owner' THEN
    NEW.owner_assigned := false;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS candidates_owner_assigned_insert ON public.candidates;
CREATE TRIGGER candidates_owner_assigned_insert
  BEFORE INSERT ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.candidates_owner_assigned_insert();

-- ── Changes ─────────────────────────────────────────────────
-- On a locked candidate only the owner can change the sub agent or remove
-- the lock. Nobody else can lock a candidate either.
CREATE OR REPLACE FUNCTION public.candidates_owner_assigned_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(get_my_role(), '') = 'owner' THEN
    RETURN NEW;
  END IF;

  IF NEW.owner_assigned IS DISTINCT FROM OLD.owner_assigned THEN
    RAISE EXCEPTION 'Only the owner can change owner assignment'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.owner_assigned AND NEW.sub_agent_id IS DISTINCT FROM OLD.sub_agent_id THEN
    RAISE EXCEPTION 'This candidate came from the website and is assigned to the owner. Only the owner can change the sub agent.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS candidates_owner_assigned_guard ON public.candidates;
CREATE TRIGGER candidates_owner_assigned_guard
  BEFORE UPDATE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.candidates_owner_assigned_guard();

-- ── Assigning a sub agent ───────────────────────────────────
-- Owner, manager and assistant can assign a sub agent to any candidate that
-- is not owner-assigned. This function does only that one change, so an
-- assistant gets no wider edit rights than before. Pass NULL to remove the
-- sub agent.
CREATE OR REPLACE FUNCTION public.assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r text := get_my_role();
  locked boolean;
BEGIN
  IF auth.uid() IS NULL OR coalesce(r, '') NOT IN ('owner', 'manager', 'assistant') THEN
    RAISE EXCEPTION 'Not allowed to assign sub agents' USING ERRCODE = '42501';
  END IF;

  SELECT owner_assigned INTO locked FROM candidates WHERE id = p_candidate_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidate not found' USING ERRCODE = 'P0002';
  END IF;

  IF locked AND r <> 'owner' THEN
    RAISE EXCEPTION 'This candidate came from the website and is assigned to the owner. Only the owner can change the sub agent.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE candidates SET sub_agent_id = p_sub_agent_id WHERE id = p_candidate_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.assign_candidate_sub_agent(uuid, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.assign_candidate_sub_agent(uuid, uuid) TO authenticated, service_role;

COMMIT;
