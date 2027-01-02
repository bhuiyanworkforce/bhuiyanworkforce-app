-- Closes four holes: invoice marked paid with no money; total cut by a non-owner;
-- deleted payment leaving the invoice "paid" and its receipt behind.
-- Safe to run twice. Does not change any existing invoice.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS zz_invoice_money_rules ON public.invoices;
--   DROP TRIGGER IF EXISTS trg_payment_deleted ON public.payments;
--   DROP FUNCTION IF EXISTS public.invoice_money_rules(), public.payment_deleted();
--   (money_receipts.payment_id can stay; and restore create_receipt_on_payment from schema.sql)
BEGIN;

-- 1 and 2. Status follows the payments, and only the owner can lower a total.
CREATE OR REPLACE FUNCTION public.invoice_money_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_paid numeric;
BEGIN
  -- The Supabase SQL editor has no signed-in user and stays unrestricted.
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.total < OLD.total AND coalesce(get_my_role()::text, '') <> 'owner' THEN
      RAISE EXCEPTION 'Only the owner can lower an invoice total.' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.total IS NOT DISTINCT FROM OLD.total THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.status = 'refunded' AND coalesce(get_my_role()::text, '') <> 'owner' THEN
    RAISE EXCEPTION 'Only the owner can mark an invoice refunded.' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IN ('cancelled', 'refunded') THEN RETURN NEW; END IF;
  SELECT coalesce(sum(amount), 0) INTO v_paid FROM payments WHERE invoice_id = NEW.id;
  NEW.status := CASE WHEN v_paid <= 0.01 THEN 'unpaid'
                     WHEN v_paid >= NEW.total - 0.01 THEN 'paid'
                     ELSE 'partial' END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_invoice_money_rules ON public.invoices;
CREATE TRIGGER zz_invoice_money_rules BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_money_rules();

-- 3 and 4. Each receipt now belongs to one payment and goes with it.
ALTER TABLE public.money_receipts
  ADD COLUMN IF NOT EXISTS payment_id uuid REFERENCES public.payments(id) ON DELETE CASCADE;

-- Link old receipts. Both rows were written in the same instant.
UPDATE public.money_receipts r SET payment_id = p.id
  FROM public.payments p
 WHERE r.payment_id IS NULL AND p.invoice_id = r.invoice_id
   AND p.amount = r.amount AND p.created_at = r.created_at;

CREATE OR REPLACE FUNCTION public.create_receipt_on_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO money_receipts (invoice_id, candidate_id, amount, payment_method, payment_id)
  SELECT NEW.invoice_id, i.candidate_id, NEW.amount, NEW.method, NEW.id
    FROM invoices i WHERE i.id = NEW.invoice_id;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.payment_deleted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE invoices i SET status = CASE WHEN s.paid <= 0.01 THEN 'unpaid'
                                      WHEN s.paid >= i.total - 0.01 THEN 'paid'
                                      ELSE 'partial' END
    FROM (SELECT coalesce(sum(amount), 0) AS paid FROM payments WHERE invoice_id = OLD.invoice_id) s
   WHERE i.id = OLD.invoice_id AND i.status NOT IN ('cancelled', 'refunded');
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_payment_deleted ON public.payments;
CREATE TRIGGER trg_payment_deleted AFTER DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.payment_deleted();

COMMIT;

-- Read-only check: anything listed here was already wrong before this fix.
SELECT i.invoice_no, i.status, i.total, coalesce(sum(p.amount), 0) AS received
  FROM public.invoices i LEFT JOIN public.payments p ON p.invoice_id = i.id
 WHERE i.status NOT IN ('cancelled', 'refunded')
 GROUP BY i.id
HAVING i.status::text <> CASE WHEN coalesce(sum(p.amount),0) <= 0.01 THEN 'unpaid'
                              WHEN coalesce(sum(p.amount),0) >= i.total - 0.01 THEN 'paid' ELSE 'partial' END;
