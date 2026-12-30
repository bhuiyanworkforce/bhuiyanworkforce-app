BEGIN;
-- 1. Only the owner can read what the business pays. SELECT only, so database triggers still post.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['expenses','employees','employee_payroll','payroll','sub_agent_payouts','vendors',
      'vendor_bills','vendor_transactions','agent_commissions','agent_payouts'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "pay: owner reads" ON public.%I', t);
    EXECUTE format('CREATE POLICY "pay: owner reads" ON public.%I AS RESTRICTIVE FOR SELECT USING (public.is_owner())', t);
  END LOOP;
END $$;
DROP POLICY IF EXISTS "pay: owner reads payable cheques" ON public.cheques;
CREATE POLICY "pay: owner reads payable cheques" ON public.cheques AS RESTRICTIVE FOR SELECT
  USING (public.is_owner() OR type::text = 'receivable');

-- 2. Invoice edit in one transaction.
CREATE OR REPLACE FUNCTION public.save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_total numeric; v_paid numeric;
BEGIN
  IF coalesce(jsonb_array_length(p_items), 0) = 0 THEN RAISE EXCEPTION 'An invoice needs at least one item.'; END IF;
  PERFORM 1 FROM invoices WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found or not allowed.'; END IF;
  SELECT sum((i->>'quantity')::numeric * (i->>'unit_price')::numeric) INTO v_total FROM jsonb_array_elements(p_items) i;
  SELECT coalesce(sum(amount), 0) INTO v_paid FROM payments WHERE invoice_id = p_id;
  DELETE FROM invoice_items WHERE invoice_id = p_id;
  INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, total)
  SELECT p_id, i->>'description', (i->>'quantity')::numeric, (i->>'unit_price')::numeric,
         (i->>'quantity')::numeric * (i->>'unit_price')::numeric FROM jsonb_array_elements(p_items) i;
  UPDATE invoices SET due_date = p_due, notes = p_notes, total = v_total, subtotal = v_total WHERE id = p_id;
  UPDATE invoices SET status = CASE WHEN v_paid <= 0.01 THEN 'unpaid' WHEN v_paid >= v_total - 0.01 THEN 'paid' ELSE 'partial' END
   WHERE id = p_id AND status::text <> 'cancelled';
END $$;
COMMIT;

-- 3. Weekly emails, Mondays 10:00 Bangladesh time (04:00 UTC).
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
SELECT cron.schedule('passport-expiry-weekly', '0 4 * * 1', 'select public.notify_expiring_passports()');
SELECT cron.schedule('invoice-overdue-weekly', '5 4 * * 1', 'select public.notify_overdue_invoices()');
