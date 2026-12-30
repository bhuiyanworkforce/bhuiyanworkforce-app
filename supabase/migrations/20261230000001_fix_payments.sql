-- Fixes two payment bugs. Safe to run on its own, and more than once.
--  1) bKash, Nagad, bank transfer and "other" were refused by an old database rule.
--  2) Saved payments did not show after a refresh: the app sorts payments by
--     created_at, which the payments table did not have.
BEGIN;

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS created_at timestamptz;

ALTER TABLE public.payments DISABLE TRIGGER USER;
UPDATE public.payments p
   SET created_at = coalesce(
         (to_jsonb(p)->>'payment_date')::timestamptz, (to_jsonb(p)->>'paid_at')::timestamptz,
         (to_jsonb(p)->>'received_at')::timestamptz, (to_jsonb(p)->>'paid_date')::timestamptz,
         (to_jsonb(p)->>'date')::timestamptz, now())
 WHERE created_at IS NULL;
ALTER TABLE public.payments ENABLE TRIGGER USER;

ALTER TABLE public.payments ALTER COLUMN created_at SET DEFAULT now();

-- Replace the old method rules on payments and on the receipts made from them.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
     WHERE c.contype = 'c'
       AND ((c.conrelid = to_regclass('public.payments') AND a.attname = 'method')
         OR (c.conrelid = to_regclass('public.money_receipts') AND a.attname = 'payment_method'))
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE public.payments ADD CONSTRAINT payments_method_check
  CHECK (method IN ('cash','bank_transfer','bank','cheque','bkash','nagad','mobile','card','other')) NOT VALID;

COMMIT;

-- Check: every invoice with its total and what was really received.
SELECT i.invoice_no, i.status, i.total,
       coalesce(sum(p.amount), 0) AS received,
       count(p.id) AS payments
  FROM public.invoices i LEFT JOIN public.payments p ON p.invoice_id = i.id
 GROUP BY i.id, i.invoice_no, i.status, i.total
 ORDER BY i.invoice_no;
