-- Vendor dues and database-enforced vendor rule.
--   * vendor_bills = what you owe. A payment is an expense (or a cleared cheque) linked to a bill.
--   * Due = bill amount - linked expenses.
--   * embassy_fee / medical / travel payments must name a vendor.
-- Run once in the Supabase SQL editor. Safe to run again.
BEGIN;

CREATE TABLE IF NOT EXISTS public.vendor_bills (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id   uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  bill_date   date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Dhaka')::date),
  category    text NOT NULL CHECK (category IN ('rent','embassy_fee','medical','travel','office','other')),
  description text NOT NULL CHECK (btrim(description) <> ''),
  amount      numeric(14,2) NOT NULL CHECK (amount > 0),
  bill_no     text,
  created_by  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS bill_id uuid REFERENCES public.vendor_bills(id) ON DELETE RESTRICT;
ALTER TABLE public.cheques  ADD COLUMN IF NOT EXISTS bill_id uuid REFERENCES public.vendor_bills(id) ON DELETE RESTRICT;
ALTER TABLE public.cheques  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.vendors(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS expenses_bill_idx ON public.expenses (bill_id);

ALTER TABLE public.vendor_bills ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vendor_bills: owner+manager all" ON public.vendor_bills;
CREATE POLICY "vendor_bills: owner+manager all" ON public.vendor_bills FOR ALL
  USING (get_my_role() = ANY (ARRAY['owner','manager']))
  WITH CHECK (get_my_role() = ANY (ARRAY['owner','manager']));

-- A bill with payments cannot drop below what was paid, or change vendor/category.
CREATE OR REPLACE FUNCTION public.vendor_bills_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE paid numeric; pending numeric;
BEGIN
  SELECT COALESCE(sum(amount), 0) INTO paid FROM public.expenses WHERE bill_id = OLD.id;
  SELECT COALESCE(sum(amount), 0) INTO pending FROM public.cheques WHERE bill_id = OLD.id AND status = 'pending';
  IF NEW.amount < paid + pending THEN
    RAISE EXCEPTION 'This bill already has % paid or on pending cheques.', paid + pending;
  END IF;
  IF paid + pending > 0 AND (NEW.vendor_id <> OLD.vendor_id OR NEW.category <> OLD.category) THEN
    RAISE EXCEPTION 'This bill has payments, so its vendor and category cannot change.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_vendor_bills_guard ON public.vendor_bills;
CREATE TRIGGER trg_vendor_bills_guard BEFORE UPDATE ON public.vendor_bills
  FOR EACH ROW EXECUTE FUNCTION public.vendor_bills_guard();

-- Expenses: copy vendor from cheque/bill, block overpayment, require vendor.
CREATE OR REPLACE FUNCTION public.expenses_vendor_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.vendor_bills%ROWTYPE; paid numeric;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.source_type = 'cheque' THEN
    SELECT vendor_id, bill_id INTO NEW.vendor_id, NEW.bill_id FROM public.cheques WHERE id = NEW.source_id;
  END IF;

  IF NEW.bill_id IS NOT NULL THEN
    SELECT * INTO b FROM public.vendor_bills WHERE id = NEW.bill_id FOR UPDATE;
    NEW.vendor_id := b.vendor_id;
    NEW.category  := b.category;
    SELECT COALESCE(sum(amount), 0) INTO paid FROM public.expenses WHERE bill_id = b.id AND id IS DISTINCT FROM NEW.id;
    -- Money already promised on a pending cheque cannot be paid a second time.
    IF NEW.source_type IS DISTINCT FROM 'cheque' THEN
      paid := paid + COALESCE((SELECT sum(amount) FROM public.cheques WHERE bill_id = b.id AND status = 'pending'), 0);
    END IF;
    IF paid + NEW.amount > b.amount THEN
      RAISE EXCEPTION 'Payment is more than what is left on this bill after payments and pending cheques (%).', b.amount - paid;
    END IF;
  END IF;

  -- Automatic rows are checked where they start (the cheque), so old cheques can still clear.
  IF NEW.source_type IS NULL AND NEW.vendor_id IS NULL AND NEW.category IN ('embassy_fee','medical','travel') THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'A vendor is required for embassy fee, medical and travel expenses.';
    ELSIF OLD.vendor_id IS NOT NULL OR OLD.category IS DISTINCT FROM NEW.category THEN
      RAISE EXCEPTION 'A vendor is required for embassy fee, medical and travel expenses.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_expenses_vendor_rules ON public.expenses;
CREATE TRIGGER trg_expenses_vendor_rules BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.expenses_vendor_rules();

-- Cheques: same rules when a payable cheque is written.
CREATE OR REPLACE FUNCTION public.cheques_vendor_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.vendor_bills%ROWTYPE; used numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.bill_id, NEW.vendor_id, NEW.amount, NEW.reason_category, NEW.type, NEW.linked_type)
       IS NOT DISTINCT FROM (OLD.bill_id, OLD.vendor_id, OLD.amount, OLD.reason_category, OLD.type, OLD.linked_type)
       AND NOT (NEW.status = 'pending' AND OLD.status <> 'pending') THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.bill_id IS NOT NULL THEN
    IF NEW.type <> 'payable' OR NEW.linked_type IS NOT NULL THEN
      RAISE EXCEPTION 'Only a payable vendor cheque can pay a vendor bill.';
    END IF;
    SELECT * INTO b FROM public.vendor_bills WHERE id = NEW.bill_id FOR UPDATE;
    NEW.vendor_id := b.vendor_id;
    NEW.reason_category := b.category;
    SELECT COALESCE((SELECT sum(amount) FROM public.expenses WHERE bill_id = b.id), 0)
         + COALESCE((SELECT sum(amount) FROM public.cheques WHERE bill_id = b.id AND status = 'pending' AND id <> NEW.id), 0)
      INTO used;
    IF used + NEW.amount > b.amount THEN
      RAISE EXCEPTION 'Cheque is more than what is left on this bill (%).', b.amount - used;
    END IF;
  END IF;

  IF NEW.type = 'payable' AND NEW.linked_type IS NULL AND NEW.vendor_id IS NULL
     AND NEW.reason_category IN ('embassy_fee','medical','travel') THEN
    RAISE EXCEPTION 'Choose the vendor this cheque pays.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_cheques_vendor_rules ON public.cheques;
CREATE TRIGGER trg_cheques_vendor_rules BEFORE INSERT OR UPDATE ON public.cheques
  FOR EACH ROW EXECUTE FUNCTION public.cheques_vendor_rules();

CREATE OR REPLACE VIEW public.vendor_bill_balances WITH (security_invoker = on) AS
SELECT b.*, COALESCE(sum(e.amount), 0) AS paid, b.amount - COALESCE(sum(e.amount), 0) AS due
FROM public.vendor_bills b LEFT JOIN public.expenses e ON e.bill_id = b.id
GROUP BY b.id;
GRANT SELECT ON public.vendor_bill_balances TO authenticated;

DROP TRIGGER IF EXISTS audit_vendor_bills ON public.vendor_bills;
CREATE TRIGGER audit_vendor_bills AFTER INSERT OR UPDATE OR DELETE ON public.vendor_bills
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

COMMIT;
