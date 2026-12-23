-- Record where each web registration came from. Safe to run more than once.
-- Run this BEFORE deploying the API and website changes.
BEGIN;

ALTER TABLE public.candidates
  ADD COLUMN IF NOT EXISTS utm_source   text,
  ADD COLUMN IF NOT EXISTS utm_medium   text,
  ADD COLUMN IF NOT EXISTS utm_campaign text,
  ADD COLUMN IF NOT EXISTS heard_from   text;

CREATE OR REPLACE FUNCTION public.register_candidate(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k text := right(regexp_replace(coalesce(p->>'phone', ''), '[^0-9]', '', 'g'), 10);
  other record;
  new_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(k));

  SELECT id, full_name INTO other FROM candidates WHERE phone_key = k AND length(k) >= 8 LIMIT 1;

  INSERT INTO candidates (
    full_name, phone, email, nationality, address, date_of_birth, job_category_id, status,
    trade_category, specific_role, experience, preferred_countries, passport_expiry, available_from,
    education, languages, medical_certificate, trade_test, bmet_card, registration_note,
    source, consent_at, availability, last_confirmed_at, needs_review, review_note,
    utm_source, utm_medium, utm_campaign, heard_from)
  VALUES (
    p->>'full_name', p->>'phone', p->>'email', p->>'nationality', p->>'address',
    (p->>'date_of_birth')::date,
    (SELECT id FROM job_categories WHERE lower(name) = lower(p->>'job_category_name') LIMIT 1),
    'new',
    p->>'trade_category', p->>'specific_role', p->>'experience',
    ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'preferred_countries', '[]'::jsonb))),
    (p->>'passport_expiry')::date, (p->>'available_from')::date,
    p->>'education', p->>'languages', p->>'medical_certificate', p->>'trade_test', p->>'bmet_card',
    p->>'registration_note',
    'website', now(), 'available', now(),
    other.id IS NOT NULL,
    CASE WHEN other.id IS NOT NULL THEN 'Same phone number as ' || coalesce(other.full_name, 'another candidate') END,
    p->>'utm_source', p->>'utm_medium', p->>'utm_campaign', p->>'heard_from')
  RETURNING id INTO new_id;

  IF coalesce(p->>'passport_no', '') <> '' THEN
    INSERT INTO candidate_private (candidate_id, passport_no) VALUES (new_id, p->>'passport_no');
  END IF;

  RETURN jsonb_build_object('id', new_id, 'duplicate', other.id IS NOT NULL);
END $$;
REVOKE EXECUTE ON FUNCTION public.register_candidate(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_candidate(jsonb) TO service_role;

COMMIT;
