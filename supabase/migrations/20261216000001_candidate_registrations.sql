-- ============================================================
-- Web candidate registrations into public.candidates.
-- Safe to run more than once. Adds only; changes no existing data except
-- copying known passport expiry dates from public.passports.
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS sync_candidate_passport_expiry ON public.passports;
--   DROP FUNCTION IF EXISTS public.sync_candidate_passport_expiry();
--   DROP FUNCTION IF EXISTS public.register_candidate(jsonb);
--   DROP TABLE IF EXISTS public.candidate_private;
--   ALTER TABLE public.candidates
--     DROP COLUMN phone_key, DROP COLUMN email, DROP COLUMN trade_category, DROP COLUMN specific_role,
--     DROP COLUMN experience, DROP COLUMN preferred_countries, DROP COLUMN passport_expiry,
--     DROP COLUMN available_from, DROP COLUMN education, DROP COLUMN languages,
--     DROP COLUMN medical_certificate, DROP COLUMN trade_test, DROP COLUMN bmet_card,
--     DROP COLUMN registration_note, DROP COLUMN source, DROP COLUMN consent_at,
--     DROP COLUMN availability, DROP COLUMN last_confirmed_at, DROP COLUMN needs_review,
--     DROP COLUMN review_note;
-- ============================================================
BEGIN;

ALTER TABLE public.candidates
  ADD COLUMN IF NOT EXISTS email               text,
  ADD COLUMN IF NOT EXISTS trade_category      text,
  ADD COLUMN IF NOT EXISTS specific_role       text,
  ADD COLUMN IF NOT EXISTS experience          text,
  ADD COLUMN IF NOT EXISTS preferred_countries text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS passport_expiry     date,
  ADD COLUMN IF NOT EXISTS available_from      date,
  ADD COLUMN IF NOT EXISTS education           text,
  ADD COLUMN IF NOT EXISTS languages           text,
  ADD COLUMN IF NOT EXISTS medical_certificate text,
  ADD COLUMN IF NOT EXISTS trade_test          text,
  ADD COLUMN IF NOT EXISTS bmet_card           text,
  ADD COLUMN IF NOT EXISTS registration_note   text,
  ADD COLUMN IF NOT EXISTS source              text,
  ADD COLUMN IF NOT EXISTS consent_at          timestamptz,
  ADD COLUMN IF NOT EXISTS availability        text,
  ADD COLUMN IF NOT EXISTS last_confirmed_at   timestamptz,
  ADD COLUMN IF NOT EXISTS needs_review        boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS review_note         text;

-- A web registration has no logged-in creator.
ALTER TABLE public.candidates ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.candidates DROP CONSTRAINT IF EXISTS candidates_availability_check;
ALTER TABLE public.candidates ADD CONSTRAINT candidates_availability_check
  CHECK (availability IS NULL OR availability IN ('available', 'not_now', 'unavailable'));

-- The audit trigger records auth.uid(), which is empty for a web registration.
DO $$
DECLARE col text;
BEGIN
  FOR col IN SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'audit_logs'
      AND column_name IN ('changed_by', 'user_id') AND is_nullable = 'NO'
  LOOP
    EXECUTE format('ALTER TABLE public.audit_logs ALTER COLUMN %I DROP NOT NULL', col);
  END LOOP;
END $$;

-- Last 10 digits, so 01712..., +880 1712... and Bengali numerals all match.
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS phone_key text
  GENERATED ALWAYS AS (right(regexp_replace(translate(phone, '০১২৩৪৫৬৭৮৯', '0123456789'), '[^0-9]', '', 'g'), 10)) STORED;
CREATE INDEX IF NOT EXISTS idx_candidates_phone_key ON public.candidates (phone_key);
CREATE INDEX IF NOT EXISTS idx_candidates_countries ON public.candidates USING gin (preferred_countries);

-- Passport numbers: owner and manager only. Row-level security cannot hide one
-- column, and assistants read every candidate row, so the number lives here.
CREATE TABLE IF NOT EXISTS public.candidate_private (
  candidate_id uuid PRIMARY KEY REFERENCES public.candidates(id) ON DELETE CASCADE,
  passport_no  text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.candidate_private ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "candidate_private: owner+manager all" ON public.candidate_private;
CREATE POLICY "candidate_private: owner+manager all" ON public.candidate_private FOR ALL
  USING (get_my_role() = ANY (ARRAY['owner','manager']))
  WITH CHECK (get_my_role() = ANY (ARRAY['owner','manager']));
REVOKE ALL ON public.candidate_private FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.candidate_private TO authenticated, service_role;

-- One transaction: duplicate check, candidate, passport number.
-- A repeated phone number creates a NEW row marked for review. Nothing is overwritten.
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
    source, consent_at, availability, last_confirmed_at, needs_review, review_note)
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
    CASE WHEN other.id IS NOT NULL THEN 'Same phone number as ' || coalesce(other.full_name, 'another candidate') END)
  RETURNING id INTO new_id;

  IF coalesce(p->>'passport_no', '') <> '' THEN
    INSERT INTO candidate_private (candidate_id, passport_no) VALUES (new_id, p->>'passport_no');
  END IF;

  RETURN jsonb_build_object('id', new_id, 'duplicate', other.id IS NOT NULL);
END $$;
REVOKE EXECUTE ON FUNCTION public.register_candidate(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_candidate(jsonb) TO service_role;

-- Keep candidates.passport_expiry filled from the passport workflow table (latest date wins).
CREATE OR REPLACE FUNCTION public.sync_candidate_passport_expiry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.candidate_id IS NOT NULL AND NEW.expiry_date IS NOT NULL THEN
    UPDATE candidates SET passport_expiry = NEW.expiry_date::date
     WHERE id = NEW.candidate_id
       AND (passport_expiry IS NULL OR passport_expiry < NEW.expiry_date::date);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sync_candidate_passport_expiry ON public.passports;
CREATE TRIGGER sync_candidate_passport_expiry AFTER INSERT OR UPDATE OF expiry_date, candidate_id ON public.passports
  FOR EACH ROW EXECUTE FUNCTION public.sync_candidate_passport_expiry();

UPDATE public.candidates c SET passport_expiry = x.d
  FROM (SELECT candidate_id, max(expiry_date)::date AS d FROM public.passports
         WHERE expiry_date IS NOT NULL GROUP BY candidate_id) x
 WHERE x.candidate_id = c.id AND c.passport_expiry IS NULL;

-- A signed-out visitor should not even get the stage totals.
DO $$
BEGIN
  IF to_regprocedure('public.get_candidate_stage_counts()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.get_candidate_stage_counts() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.get_candidate_stage_counts() TO authenticated, service_role;
  END IF;
END $$;

COMMIT;
