-- Auto-vetted leads that passed but are still at stage new/researching move to
-- the "vetted" stage, so the Vetted tab on the Leads page shows them.
-- Safe to run more than once.
UPDATE public.employer_leads
SET stage = 'vetted'
WHERE auto_vetted = true
  AND vetting_status = 'passed'
  AND stage IN ('new', 'researching');
