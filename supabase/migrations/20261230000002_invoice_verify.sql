-- QR check page for invoices. Run after 20261230000001_fix_payments.sql.
-- Anyone who has an invoice's secret token can read ONLY its number, date,
-- status, total, amount received and last payment date. No names or phones.
-- Rollback:
--   DROP FUNCTION public.invoice_verify(uuid);
--   ALTER TABLE public.invoices DROP COLUMN verify_token;
BEGIN;

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS verify_token uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS invoices_verify_token_key ON public.invoices (verify_token);

CREATE OR REPLACE FUNCTION public.invoice_verify(p_token uuid)
RETURNS TABLE (invoice_no text, issued_at timestamptz, status text, total numeric, received numeric, last_payment_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.invoice_no::text, i.issued_at::timestamptz, i.status::text, i.total::numeric,
         coalesce((SELECT sum(p.amount) FROM public.payments p WHERE p.invoice_id = i.id), 0)::numeric,
         (SELECT max(p.created_at) FROM public.payments p WHERE p.invoice_id = i.id)
    FROM public.invoices i
   WHERE i.verify_token = p_token
$$;

REVOKE ALL ON FUNCTION public.invoice_verify(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invoice_verify(uuid) TO anon, authenticated;

COMMIT;
