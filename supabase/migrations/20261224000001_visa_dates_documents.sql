ALTER TABLE public.visa_applications
  ADD COLUMN IF NOT EXISTS permit_submitted_on date,
  ADD COLUMN IF NOT EXISTS permit_issued_on date,
  ADD COLUMN IF NOT EXISTS permit_expires_on date,
  ADD COLUMN IF NOT EXISTS visa_submitted_on date,
  ADD COLUMN IF NOT EXISTS visa_issued_on date,
  ADD COLUMN IF NOT EXISTS visa_expires_on date,
  ADD COLUMN IF NOT EXISTS documents jsonb NOT NULL DEFAULT '{}'::jsonb;
