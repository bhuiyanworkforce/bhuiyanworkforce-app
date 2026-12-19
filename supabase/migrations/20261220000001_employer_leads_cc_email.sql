-- ============================================================
-- Second address per lead, sent as CC
--
-- A lead is one company. Some companies publish two mailboxes (for example
-- info@ and careers@). The first goes in contact_email (To), the second in
-- cc_email (CC), so one email reaches both. Reply matching, bounce handling and
-- the two-emails-per-address cap all look at both addresses.
-- Additive only: existing rows keep NULL and behave exactly as before.
--
-- ROLLBACK:
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS cc_email;
-- ============================================================

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS cc_email text;
