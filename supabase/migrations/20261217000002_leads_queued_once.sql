-- ============================================================
-- Employer leads: remember that a lead has been scheduled at least once
--
-- Automatic gap filling only picks leads where queued_once is false, so an
-- email you cancelled, or one that failed, is never queued again by itself.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS employer_leads_queued_once ON public.employer_leads;
--   DROP FUNCTION IF EXISTS public.mark_lead_queued_once();
--   ALTER TABLE public.employer_leads DROP COLUMN IF EXISTS queued_once;
-- ============================================================

ALTER TABLE public.employer_leads
  ADD COLUMN IF NOT EXISTS queued_once boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.mark_lead_queued_once()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.scheduled_send_at IS NOT NULL THEN NEW.queued_once := true; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS employer_leads_queued_once ON public.employer_leads;
CREATE TRIGGER employer_leads_queued_once
  BEFORE INSERT OR UPDATE OF scheduled_send_at ON public.employer_leads
  FOR EACH ROW EXECUTE FUNCTION public.mark_lead_queued_once();

-- Backfill: scheduled now, or queued or scheduled at some point before.
UPDATE public.employer_leads l SET queued_once = true
WHERE l.queued_once = false AND (
  l.scheduled_send_at IS NOT NULL
  OR EXISTS (
    SELECT 1 FROM public.employer_lead_activities a
    WHERE a.lead_id = l.id AND a.kind = 'note'
      AND (a.summary LIKE 'Email queued for%' OR a.summary LIKE 'Email scheduled for%' OR a.summary LIKE 'Scheduled email%')
  )
);
