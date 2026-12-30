-- Bell notification to a sub agent when their candidate's passport status,
-- stage or visa changes. Safe to run more than once.
-- ROLLBACK: DROP FUNCTION public.notify_sub_agent() CASCADE;
BEGIN;

CREATE OR REPLACE FUNCTION public.notify_sub_agent()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid;
  v_title text;
  v_msg text;
BEGIN
  BEGIN
    SELECT s.profile_id, left(c.full_name, 60) || ' (#' || left(c.id::text, 4) || ')',
           concat_ws(' · ',
             'Stage: ' || replace(c.status::text, '_', ' '),
             'Passport: ' || (SELECT replace(p.status::text, '_', ' ') FROM passports p
                               WHERE p.candidate_id = c.id ORDER BY p.created_at DESC LIMIT 1),
             'Visa: ' || (SELECT replace(coalesce(v.step_key, v.status::text), '_', ' ') FROM visa_applications v
                           WHERE v.candidate_id = c.id ORDER BY v.created_at DESC LIMIT 1))
      INTO v_user, v_title, v_msg
      FROM candidates c JOIN sub_agents s ON s.id = c.sub_agent_id
     WHERE c.id = (CASE WHEN TG_TABLE_NAME = 'candidates' THEN to_jsonb(NEW)->>'id'
                        ELSE to_jsonb(NEW)->>'candidate_id' END)::uuid;

    -- One change can update all three tables; send one notice per save.
    IF v_user IS NOT NULL AND v_user IS DISTINCT FROM auth.uid()
       AND NOT EXISTS (SELECT 1 FROM notifications n
                        WHERE n.user_id = v_user AND n.title = v_title AND n.created_at = now()) THEN
      INSERT INTO notifications (user_id, title, message, type, is_read, created_at)
      VALUES (v_user, v_title, v_msg, 'info', false, now());
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_sub_agent failed: %', SQLERRM;  -- never block the real change
  END;
  RETURN NULL;
END $$;

-- Deferred: runs at commit, after the status sync has finished.
DROP TRIGGER IF EXISTS zz_notify_sub_agent ON public.candidates;
CREATE CONSTRAINT TRIGGER zz_notify_sub_agent AFTER UPDATE ON public.candidates
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.notify_sub_agent();

DROP TRIGGER IF EXISTS zz_notify_sub_agent ON public.passports;
CREATE CONSTRAINT TRIGGER zz_notify_sub_agent AFTER UPDATE ON public.passports
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.notify_sub_agent();

DROP TRIGGER IF EXISTS zz_notify_sub_agent ON public.visa_applications;
CREATE CONSTRAINT TRIGGER zz_notify_sub_agent AFTER UPDATE ON public.visa_applications
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.step_key IS DISTINCT FROM NEW.step_key)
  EXECUTE FUNCTION public.notify_sub_agent();

DROP TRIGGER IF EXISTS zz_notify_sub_agent_new ON public.visa_applications;
CREATE CONSTRAINT TRIGGER zz_notify_sub_agent_new AFTER INSERT ON public.visa_applications
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.notify_sub_agent();

COMMIT;
