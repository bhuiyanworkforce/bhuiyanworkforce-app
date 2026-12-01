-- ============================================================
-- Employer leads: auto-vetting
--
-- Auto-vetting passes a lead when its email is on a company domain (not Gmail,
-- Yahoo etc.) and that domain has a working mail server. It does NOT check any
-- company registry, so registry_checked stays false and the record says so.
-- auto_vetted lets the send gate accept such a lead without a registry tick.
--
-- ROLLBACK:
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS auto_vetted;
-- ============================================================

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS auto_vetted boolean NOT NULL DEFAULT false;
