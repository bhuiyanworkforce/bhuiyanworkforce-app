-- ============================================================
-- Employer leads: one follow-up only, saved email text, consent flag
--
--  * employer_lead_activities.body : the text of every email the app sends
--    (without the opt-out footer), so you can see exactly what an employer received
--    and so the automatic follow-up copies the language that was actually sent.
--  * employer_leads.auto_follow_up_attempts : failed automatic attempts; after 3 the
--    app gives up and turns automatic follow-up off for that lead.
--  * employer_leads.consent_on_record : tick when the company has agreed to, or asked
--    for, contact. Automatic follow-ups to countries that require prior consent for
--    business email only go to leads with this ticked.
--
-- ROLLBACK:
--   ALTER TABLE public.employer_lead_activities DROP COLUMN IF EXISTS body;
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS auto_follow_up_attempts;
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS consent_on_record;
-- ============================================================

ALTER TABLE public.employer_lead_activities
  ADD COLUMN IF NOT EXISTS body text;

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS auto_follow_up_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consent_on_record boolean NOT NULL DEFAULT false;
