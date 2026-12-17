-- ============================================================
-- One status everywhere.
--
-- A change to a visa application or a passport now updates the candidate
-- (and, from a visa step, the linked passport). It runs in the database, so
-- the screens, the API and direct edits all follow the same rule.
--
-- visa_applications.status keeps its old values. step_key records which
-- country-specific step the application is on.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS sync_from_visa ON public.visa_applications;
--   DROP TRIGGER IF EXISTS sync_from_passport ON public.passports;
--   DROP FUNCTION IF EXISTS public.sync_from_visa();
--   DROP FUNCTION IF EXISTS public.sync_from_passport();
--   DROP FUNCTION IF EXISTS public.sync_candidate_status(uuid, text, boolean);
--   DROP FUNCTION IF EXISTS public.candidate_stage_rank(text);
--   ALTER TABLE public.visa_applications DROP COLUMN step_key;
--   (Candidate statuses already updated stay as they are; see audit_logs.)
-- ============================================================
BEGIN;

ALTER TABLE public.visa_applications ADD COLUMN IF NOT EXISTS step_key text;

CREATE OR REPLACE FUNCTION public.candidate_stage_rank(s text)
RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_position(ARRAY['new','screening','interview','medical','documents',
    'visa_applied','visa_approved','traveling','placed','cancelled'], s), 1);
$$;

-- Moves a candidate to p_target. Forward only, unless p_correct is true, which
-- also allows stepping back from visa_applied / visa_approved.
-- Cancelled and placed candidates are never touched.
CREATE OR REPLACE FUNCTION public.sync_candidate_status(p_id uuid, p_target text, p_correct boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur text;
BEGIN
  IF p_id IS NULL OR p_target IS NULL THEN RETURN; END IF;
  SELECT coalesce(status::text, 'new') INTO cur FROM candidates WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR cur IN ('cancelled', 'placed') OR cur = p_target THEN RETURN; END IF;

  IF candidate_stage_rank(p_target) > candidate_stage_rank(cur)
     OR (p_correct AND cur IN ('visa_applied', 'visa_approved')) THEN
    EXECUTE format('UPDATE candidates SET status = %L WHERE id = %L', p_target, p_id);
  END IF;
END $$;

-- ── From visa applications ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_from_visa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cid uuid;
  target text;
  stage text;
  cur text;
  stages text[] := ARRAY['received','interview','medical','police_clearance','bmet',
                        'calling_list','visa_stamping','mofa','traveling'];
BEGIN
  IF TG_OP = 'DELETE' THEN cid := OLD.candidate_id; ELSE cid := NEW.candidate_id; END IF;

  -- The furthest point reached by any of this candidate's applications.
  SELECT CASE
           WHEN bool_or(step_key = 'arrived')  THEN 'placed'
           WHEN bool_or(step_key = 'departed') THEN 'traveling'
           WHEN bool_or(status::text = 'approved') THEN 'visa_approved'
           WHEN bool_or(status::text IN ('submitted','in_review','at_embassy')) THEN 'visa_applied'
           WHEN count(*) > 0 THEN 'documents'
         END
    INTO target
    FROM visa_applications
   WHERE candidate_id = cid AND status::text <> 'rejected';

  -- Every application rejected: back to documents.
  IF target IS NULL AND TG_OP <> 'DELETE' AND NEW.status::text = 'rejected' THEN
    target := 'documents';
  END IF;

  PERFORM sync_candidate_status(cid, target, true);

  -- Move the linked passport forward to match the visa step.
  IF TG_OP <> 'DELETE' AND NEW.passport_id IS NOT NULL AND NEW.status::text <> 'rejected'
     AND (TG_OP = 'INSERT' OR NEW.step_key IS DISTINCT FROM OLD.step_key) THEN
    stage := CASE NEW.step_key
               WHEN 'medical'  THEN 'medical'
               WHEN 'police'   THEN 'police_clearance'
               WHEN 'bmet'     THEN 'bmet'
               WHEN 'stamping' THEN 'visa_stamping'
               WHEN 'departed' THEN 'traveling'
             END;
    IF stage IS NOT NULL THEN
      SELECT status::text INTO cur FROM passports
       WHERE id = NEW.passport_id AND candidate_id = NEW.candidate_id FOR UPDATE;
      IF FOUND AND coalesce(cur, 'received') NOT IN ('returned', 'cancelled')
         AND array_position(stages, stage) > coalesce(array_position(stages, cur), 0) THEN
        EXECUTE format('UPDATE passports SET status = %L WHERE id = %L', stage, NEW.passport_id);
        IF auth.uid() IS NOT NULL THEN
          EXECUTE format(
            'INSERT INTO passport_workflow_logs (passport_id, from_status, to_status, note, changed_by)
             VALUES (%L, %L, %L, %L, %L)',
            NEW.passport_id, cur, stage, 'Updated from visa application', auth.uid());
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS sync_from_visa ON public.visa_applications;
CREATE TRIGGER sync_from_visa
  AFTER INSERT OR UPDATE OF status, step_key, candidate_id OR DELETE ON public.visa_applications
  FOR EACH ROW EXECUTE FUNCTION public.sync_from_visa();

-- ── From passports ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_from_passport()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM sync_candidate_status(NEW.candidate_id, CASE NEW.status::text
      WHEN 'interview'        THEN 'interview'
      WHEN 'medical'          THEN 'medical'
      WHEN 'police_clearance' THEN 'documents'
      WHEN 'bmet'             THEN 'documents'
      WHEN 'calling_list'     THEN 'documents'
      WHEN 'visa_stamping'    THEN 'visa_applied'
      WHEN 'mofa'             THEN 'visa_applied'
      WHEN 'traveling'        THEN 'traveling'
    END, false);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS sync_from_passport ON public.passports;
CREATE TRIGGER sync_from_passport
  AFTER INSERT OR UPDATE OF status, candidate_id ON public.passports
  FOR EACH ROW EXECUTE FUNCTION public.sync_from_passport();

REVOKE EXECUTE ON FUNCTION public.sync_candidate_status(uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- ── Fix records that are already out of step ────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT candidate_id, status::text AS s FROM public.passports WHERE candidate_id IS NOT NULL LOOP
    PERFORM public.sync_candidate_status(r.candidate_id, CASE r.s
      WHEN 'interview' THEN 'interview' WHEN 'medical' THEN 'medical'
      WHEN 'police_clearance' THEN 'documents' WHEN 'bmet' THEN 'documents'
      WHEN 'calling_list' THEN 'documents' WHEN 'visa_stamping' THEN 'visa_applied'
      WHEN 'mofa' THEN 'visa_applied' WHEN 'traveling' THEN 'traveling' END, false);
  END LOOP;

  FOR r IN SELECT candidate_id,
             CASE WHEN bool_or(status::text = 'approved') THEN 'visa_approved'
                  WHEN bool_or(status::text IN ('submitted','in_review','at_embassy')) THEN 'visa_applied'
                  ELSE 'documents' END AS s
           FROM public.visa_applications
           WHERE candidate_id IS NOT NULL AND status::text <> 'rejected'
           GROUP BY candidate_id LOOP
    PERFORM public.sync_candidate_status(r.candidate_id, r.s, false);
  END LOOP;
END $$;

COMMIT;
