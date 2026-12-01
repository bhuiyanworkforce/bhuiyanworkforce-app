-- ============================================================
-- Employer leads: scheduled one-to-one emails
--
-- The owner still writes and reviews every email. Scheduling only picks WHEN
-- it goes out. At send time the API re-runs every check (vetting, registry,
-- commercial address, do_not_contact, bounced, daily and per-lead caps) and
-- cancels the send if the lead has replied or been closed in the meantime.
-- One scheduled email per lead at a time.
--
-- ROLLBACK:
--   DROP INDEX IF EXISTS public.idx_employer_leads_scheduled_send;
--   ALTER TABLE public.employer_leads
--     DROP COLUMN IF EXISTS scheduled_send_at,
--     DROP COLUMN IF EXISTS scheduled_subject,
--     DROP COLUMN IF EXISTS scheduled_body,
--     DROP COLUMN IF EXISTS scheduled_by;
-- ============================================================

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS scheduled_send_at timestamptz,
  ADD COLUMN IF NOT EXISTS scheduled_subject text,
  ADD COLUMN IF NOT EXISTS scheduled_body text,
  ADD COLUMN IF NOT EXISTS scheduled_by uuid REFERENCES public.profiles(id);

CREATE INDEX IF NOT EXISTS idx_employer_leads_scheduled_send
  ON public.employer_leads (scheduled_send_at)
  WHERE scheduled_send_at IS NOT NULL;
