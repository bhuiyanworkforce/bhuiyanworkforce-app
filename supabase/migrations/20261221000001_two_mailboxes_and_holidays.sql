-- ============================================================
-- Two sending mailboxes and owner-added country holidays
--
--   employer_leads.sender_mailbox          which mailbox sent the FIRST email ('primary' or 'partners');
--                                          follow-ups use the same one. NULL = not sent yet, or sent before
--                                          the second mailbox existed (treated as 'primary').
--   employer_lead_activities.mailbox       which mailbox each email went out from; the daily limits are
--                                          counted per mailbox. Old rows all came from 'primary'.
--   country_holidays                       dates the owner adds (Islamic holidays and other moving dates).
--                                          country is a canonical country name, or '@islamic' for every
--                                          country in the Islamic group. Only the service-role API reads
--                                          it, so RLS is on with no policies.
-- Additive only.
--
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.country_holidays;
--   DROP INDEX IF EXISTS public.employer_lead_activities_kind_mailbox_created_idx;
--   ALTER TABLE public.employer_lead_activities DROP COLUMN IF EXISTS mailbox;
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS sender_mailbox;
-- ============================================================

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS sender_mailbox text;

ALTER TABLE public.employer_lead_activities
  ADD COLUMN IF NOT EXISTS mailbox text NOT NULL DEFAULT 'primary';

CREATE INDEX IF NOT EXISTS employer_lead_activities_kind_mailbox_created_idx
  ON public.employer_lead_activities (kind, mailbox, created_at);

CREATE TABLE IF NOT EXISTS public.country_holidays (
  id           bigserial PRIMARY KEY,
  country      text NOT NULL,
  holiday_date date NOT NULL,
  name         text,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (country, holiday_date)
);

ALTER TABLE public.country_holidays ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: nobody with the anon or user key can read or write it.
