-- ============================================================
-- Employer leads: automatic first follow-up
--
-- The API can send ONE short follow-up (the second email) to a lead that
-- has not replied 7 days after the first email. It only runs when the API
-- variable AUTO_FOLLOW_UP is "on". This column lets the owner exclude
-- individual leads (a warm contact, a sensitive company) from it.
--
-- ROLLBACK:
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS auto_follow_up_off;
-- ============================================================

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS auto_follow_up_off boolean NOT NULL DEFAULT false;
