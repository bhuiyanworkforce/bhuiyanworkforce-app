-- Agent commission per employer, with due date, payouts and vouchers.
-- Owner only. Run after 20261228000001. Safe to run more than once.
--
-- ROLLBACK (only before any agent payout is recorded):
--   DROP TABLE public.agent_payouts, public.agent_commissions;
--   DROP FUNCTION public.agent_payout_before(), public.agent_payout_post(), public.agent_commission_before();
--   DROP POLICY "audit_logs: partner rows owner only" ON public.audit_logs;
BEGIN;

CREATE TABLE IF NOT EXISTS public.agent_commissions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id        uuid NOT NULL REFERENCES public.agents(id),
  employer_id     uuid NOT NULL REFERENCES public.employers(id),
  rate_per_worker numeric(14,2) NOT NULL CHECK (rate_per_worker > 0),
  workers         int NOT NULL CHECK (workers > 0),
  amount          numeric(14,2) GENERATED ALWAYS AS (rate_per_worker * workers) STORED,
  due_date        date NOT NULL,
  notes           text,
  created_by      uuid DEFAULT auth.uid(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agent_payouts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_id  uuid NOT NULL REFERENCES public.agent_commissions(id),
  amount         numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','bank','mobile')),
  notes          text,
  paid_by        uuid DEFAULT auth.uid(),
  paid_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_commissions_agent ON public.agent_commissions (agent_id);
CREATE INDEX IF NOT EXISTS idx_agent_payouts_commission ON public.agent_payouts (commission_id);

ALTER TABLE public.agent_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_payouts ENABLE ROW LEVEL SECURITY;

-- No UPDATE policy: a wrong entry is deleted (if unpaid) and added again.
DROP POLICY IF EXISTS "agent_commissions: owner read" ON public.agent_commissions;
DROP POLICY IF EXISTS "agent_commissions: owner add" ON public.agent_commissions;
DROP POLICY IF EXISTS "agent_commissions: owner delete" ON public.agent_commissions;
CREATE POLICY "agent_commissions: owner read"   ON public.agent_commissions FOR SELECT USING (public.is_owner());
CREATE POLICY "agent_commissions: owner add"    ON public.agent_commissions FOR INSERT WITH CHECK (public.is_owner());
CREATE POLICY "agent_commissions: owner delete" ON public.agent_commissions FOR DELETE USING (public.is_owner());

DROP POLICY IF EXISTS "agent_payouts: owner read" ON public.agent_payouts;
DROP POLICY IF EXISTS "agent_payouts: owner add" ON public.agent_payouts;
CREATE POLICY "agent_payouts: owner read" ON public.agent_payouts FOR SELECT USING (public.is_owner());
CREATE POLICY "agent_payouts: owner add"  ON public.agent_payouts FOR INSERT WITH CHECK (public.is_owner());

-- The agent is always the one linked to the employer.
CREATE OR REPLACE FUNCTION public.agent_commission_before()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT agent_id INTO NEW.agent_id FROM employers WHERE id = NEW.employer_id;
  IF NEW.agent_id IS NULL THEN
    RAISE EXCEPTION 'This employer is not linked to an agent.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_agent_commission_before ON public.agent_commissions;
CREATE TRIGGER trg_agent_commission_before BEFORE INSERT ON public.agent_commissions
  FOR EACH ROW EXECUTE FUNCTION public.agent_commission_before();

CREATE OR REPLACE FUNCTION public.agent_payout_before()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE total numeric; paid numeric;
BEGIN
  SELECT amount INTO total FROM agent_commissions WHERE id = NEW.commission_id FOR UPDATE;
  SELECT COALESCE(sum(amount), 0) INTO paid FROM agent_payouts WHERE commission_id = NEW.commission_id;
  IF paid + NEW.amount > total THEN
    RAISE EXCEPTION 'Payment is more than what is left on this commission (%).', total - paid;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_agent_payout_before ON public.agent_payouts;
CREATE TRIGGER trg_agent_payout_before BEFORE INSERT ON public.agent_payouts
  FOR EACH ROW EXECUTE FUNCTION public.agent_payout_before();

-- One expense per payout. No agent name here: managers can read expenses.
CREATE OR REPLACE FUNCTION public.agent_payout_post()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO expenses (date, category, description, amount, payment_method, source_type, source_id)
  VALUES ((NEW.paid_at AT TIME ZONE 'Asia/Dhaka')::date, 'commission', 'Agent commission',
          NEW.amount, NEW.payment_method, 'agent_payout', NEW.id)
  ON CONFLICT (source_type, source_id) DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_agent_payout_post ON public.agent_payouts;
CREATE TRIGGER trg_agent_payout_post AFTER INSERT ON public.agent_payouts
  FOR EACH ROW EXECUTE FUNCTION public.agent_payout_post();

DROP TRIGGER IF EXISTS trg_guard_agent_payout ON public.agent_payouts;
CREATE TRIGGER trg_guard_agent_payout BEFORE UPDATE OR DELETE ON public.agent_payouts
  FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('id', '*');

DROP TRIGGER IF EXISTS audit_agent_commissions ON public.agent_commissions;
CREATE TRIGGER audit_agent_commissions AFTER INSERT OR UPDATE OR DELETE ON public.agent_commissions
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();
DROP TRIGGER IF EXISTS audit_agent_payouts ON public.agent_payouts;
CREATE TRIGGER audit_agent_payouts AFTER INSERT OR UPDATE OR DELETE ON public.agent_payouts
  FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();

-- Agents and employers are owner-only, so their audit history must be too.
DROP POLICY IF EXISTS "audit_logs: partner rows owner only" ON public.audit_logs;
CREATE POLICY "audit_logs: partner rows owner only" ON public.audit_logs AS RESTRICTIVE FOR SELECT
  USING (public.is_owner() OR table_name IS NULL
         OR table_name NOT IN ('agents','employers','agent_commissions','agent_payouts'));
COMMIT;
