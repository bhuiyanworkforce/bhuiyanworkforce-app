-- QR code on the cost and contract sheet: opens the newest saved version.
-- One permanent code per worker. Run after 20261231000007. Safe to run more than once.
--
-- ROLLBACK:
--   DROP FUNCTION public.candidate_sheet(uuid, text);
--   DROP TABLE public.candidate_terms_links;
BEGIN;

CREATE TABLE IF NOT EXISTS public.candidate_terms_links (
  candidate_id uuid PRIMARY KEY REFERENCES public.candidates(id) ON DELETE CASCADE,
  token        uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  enabled      boolean NOT NULL DEFAULT true,
  fail_count   integer NOT NULL DEFAULT 0
);
ALTER TABLE public.candidate_terms_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "candidate_terms_links: owner+manager" ON public.candidate_terms_links;
CREATE POLICY "candidate_terms_links: owner+manager" ON public.candidate_terms_links
  FOR ALL TO authenticated USING (public.get_my_role() IN ('owner','manager'))
  WITH CHECK (public.get_my_role() IN ('owner','manager'));

-- Needs the secret link AND the last 4 digits of the phone. Locks after 5 wrong tries.
-- Returns the newest sheet, plus the last signed one when the newest is not signed.
CREATE OR REPLACE FUNCTION public.candidate_sheet(p_token uuid, p_last4 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l public.candidate_terms_links;
  c public.candidates;
  latest public.candidate_terms;
  signed public.candidate_terms;
BEGIN
  SELECT * INTO l FROM public.candidate_terms_links WHERE token = p_token AND enabled FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  IF l.fail_count >= 5 THEN RETURN jsonb_build_object('state', 'locked'); END IF;
  SELECT * INTO c FROM public.candidates WHERE id = l.candidate_id;
  IF p_last4 IS NULL OR p_last4 !~ '^[0-9]{4}$' OR p_last4 IS DISTINCT FROM right(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), 4) THEN
    UPDATE public.candidate_terms_links SET fail_count = fail_count + 1 WHERE candidate_id = l.candidate_id;
    RETURN jsonb_build_object('state', 'wrong');
  END IF;
  UPDATE public.candidate_terms_links SET fail_count = 0 WHERE candidate_id = l.candidate_id;

  SELECT * INTO latest FROM public.candidate_terms WHERE candidate_id = c.id ORDER BY created_at DESC LIMIT 1;
  IF latest.id IS NULL THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  IF latest.signed_at IS NULL THEN
    SELECT * INTO signed FROM public.candidate_terms
     WHERE candidate_id = c.id AND signed_at IS NOT NULL ORDER BY signed_at DESC LIMIT 1;
  END IF;

  RETURN jsonb_build_object('state', 'ok', 'name', c.full_name,
    'latest', jsonb_build_object('details', latest.details, 'created_at', latest.created_at, 'signed_at', latest.signed_at),
    'signed', CASE WHEN signed.id IS NULL THEN NULL
      ELSE jsonb_build_object('details', signed.details, 'created_at', signed.created_at, 'signed_at', signed.signed_at) END);
END $$;
REVOKE ALL ON FUNCTION public.candidate_sheet(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.candidate_sheet(uuid, text) TO anon, authenticated;

-- Recycle bin, like the other candidate records.
DO $$
BEGIN
  IF to_regprocedure('public.recycle_capture()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS zz_recycle ON public.candidate_terms_links;
    CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidate_terms_links
      FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();
  END IF;
END $$;

COMMIT;
