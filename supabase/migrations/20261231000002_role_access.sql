-- Role access. Safe to run more than once.
--   1. Candidate stage totals follow row security (sub agents count only their own).
--   2. Assistants can change candidate and passport status on any record.
--      Other details stay editable only on records they added.
--   3. Only the owner and managers can delete (own notifications excepted).
--   4. Only the owner can read the audit log.
--   5. Only the owner can add or remove sub agents or link their logins.
--   6. Only the owner can delete money records.
--
-- ROLLBACK:
--   ALTER FUNCTION public.get_candidate_stage_counts() SECURITY DEFINER;
--   DROP TRIGGER aa_assistant_status_only ON public.candidates;
--   DROP TRIGGER aa_assistant_status_only ON public.passports;
--   DROP FUNCTION public.assistant_status_only();
--   then drop every "delete: owner+manager only" policy and re-run the
--   assistant policies for candidates, passports and visa_applications
--   from 20261126000006_close_open_policies.sql.
--   For 4-6: DROP FUNCTION public.owner_only_change() CASCADE; drop the
--   "audit_logs: owner read", "audit_logs: owner only" and
--   "sub_agents: owner ..." policies and re-create "audit_logs: owner+manager read".
BEGIN;

-- ── 1. Totals ───────────────────────────────────────────────
ALTER FUNCTION public.get_candidate_stage_counts() SECURITY INVOKER;
ALTER FUNCTION public.get_candidate_stage_counts() SET search_path = public;

-- ── 2. Assistant status changes ─────────────────────────────
-- TG_ARGV lists the columns an assistant may change on someone else's record.
CREATE OR REPLACE FUNCTION public.assistant_status_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE skip text[];
BEGIN
  -- Changes made by other triggers (status sync) pass through.
  IF pg_trigger_depth() > 1 OR coalesce(public.get_my_role()::text, '') <> 'assistant' THEN
    RETURN NEW;
  END IF;
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Assistants cannot change who added a record.' USING ERRCODE = '42501';
  END IF;
  IF OLD.created_by = auth.uid() THEN RETURN NEW; END IF;

  -- Generated columns are not filled in yet inside a BEFORE trigger.
  SELECT TG_ARGV || coalesce(array_agg(attname::text), '{}') INTO skip
    FROM pg_attribute WHERE attrelid = TG_RELID AND attgenerated <> '';

  IF (to_jsonb(NEW) - skip) IS DISTINCT FROM (to_jsonb(OLD) - skip) THEN
    RAISE EXCEPTION 'You can change the status only. Details can be edited on records you added.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS aa_assistant_status_only ON public.candidates;
CREATE TRIGGER aa_assistant_status_only BEFORE UPDATE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.assistant_status_only('status', 'sub_agent_id', 'arrived_on', 'updated_at');

DROP TRIGGER IF EXISTS aa_assistant_status_only ON public.passports;
CREATE TRIGGER aa_assistant_status_only BEFORE UPDATE ON public.passports
  FOR EACH ROW EXECUTE FUNCTION public.assistant_status_only('status', 'updated_at');

DROP POLICY IF EXISTS "candidates: assistant update own" ON public.candidates;
DROP POLICY IF EXISTS "candidates: assistant update" ON public.candidates;
CREATE POLICY "candidates: assistant update" ON public.candidates FOR UPDATE
  USING (public.is_assistant()) WITH CHECK (public.is_assistant());

DROP POLICY IF EXISTS "passports: assistant update own" ON public.passports;
DROP POLICY IF EXISTS "passports: assistant update" ON public.passports;
CREATE POLICY "passports: assistant update" ON public.passports FOR UPDATE
  USING (public.is_assistant()) WITH CHECK (public.is_assistant());

-- Visa applications: assistants can already update any (20261223000001).

-- ── 3. Delete is owner and manager only ─────────────────────
DROP POLICY IF EXISTS "candidates: assistant delete own" ON public.candidates;
DROP POLICY IF EXISTS "passports: assistant delete own" ON public.passports;
DROP POLICY IF EXISTS "visa_applications: assistant delete own" ON public.visa_applications;

-- A restrictive policy blocks other roles even if another policy allows them.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables
            WHERE schemaname = 'public' AND rowsecurity AND tablename <> 'notifications' LOOP
    EXECUTE format('DROP POLICY IF EXISTS "delete: owner+manager only" ON public.%I', r.tablename);
    EXECUTE format('CREATE POLICY "delete: owner+manager only" ON public.%I AS RESTRICTIVE FOR DELETE
                    USING (coalesce(public.get_my_role()::text, '''') IN (''owner'',''manager''))', r.tablename);
  END LOOP;
END $$;

-- ── 4. Audit log: owner only ────────────────────────────────
DROP POLICY IF EXISTS "audit_logs: owner+manager read" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs: owner read" ON public.audit_logs;
CREATE POLICY "audit_logs: owner read" ON public.audit_logs FOR SELECT
  USING (public.get_my_role()::text = 'owner');
DROP POLICY IF EXISTS "audit_logs: owner only" ON public.audit_logs;
CREATE POLICY "audit_logs: owner only" ON public.audit_logs AS RESTRICTIVE FOR SELECT
  USING (public.get_my_role()::text = 'owner');

-- ── 5 and 6. Owner-only changes ─────────────────────────────
-- A trigger, so the person gets a message and cascading deletes are covered.
-- auth.uid() is empty for the API's service key and the SQL editor.
CREATE OR REPLACE FUNCTION public.owner_only_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND coalesce(public.get_my_role()::text, '') <> 'owner' THEN
    RAISE EXCEPTION '%', TG_ARGV[0] USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS aa_owner_only_change ON public.sub_agents;
CREATE TRIGGER aa_owner_only_change BEFORE INSERT OR UPDATE OR DELETE ON public.sub_agents
  FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can add, change or remove sub agents.');

DROP TRIGGER IF EXISTS aa_owner_only_link ON public.sub_agents;

-- invoice_items is left out: editing an invoice rewrites its lines.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoices','payments','money_receipts','expenses','payroll','employee_payroll',
      'sub_agent_payouts','agent_payouts','agent_commissions','refunds','cheques','loans',
      'loan_repayments','vendor_bills','vendor_transactions'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS aa_owner_only_delete ON public.%I', t);
      EXECUTE format('CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.%I FOR EACH ROW
                      EXECUTE FUNCTION public.owner_only_change(%L)', t, 'Only the owner can delete money records.');
    END IF;
  END LOOP;
END $$;

-- Sub agent details, payouts and payroll: owner only. A sub agent still reads their own row.
DROP POLICY IF EXISTS "sub_agents: owner or self only" ON public.sub_agents;
CREATE POLICY "sub_agents: owner or self only" ON public.sub_agents AS RESTRICTIVE FOR SELECT
  USING (public.is_owner() OR profile_id = auth.uid());
DROP POLICY IF EXISTS "sub_agent_payouts: owner only" ON public.sub_agent_payouts;
CREATE POLICY "sub_agent_payouts: owner only" ON public.sub_agent_payouts AS RESTRICTIVE FOR ALL
  USING (public.is_owner()) WITH CHECK (public.is_owner());
DROP POLICY IF EXISTS "payroll: owner only" ON public.payroll;
CREATE POLICY "payroll: owner only" ON public.payroll AS RESTRICTIVE FOR ALL
  USING (public.is_owner()) WITH CHECK (public.is_owner());

-- Names only, so staff can still assign a sub agent to a candidate.
CREATE OR REPLACE FUNCTION public.sub_agent_names()
RETURNS TABLE (id uuid, full_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.full_name::text FROM public.sub_agents s
  WHERE public.get_my_role() IN ('owner','manager','assistant') OR s.profile_id = auth.uid()
  ORDER BY s.full_name
$$;
REVOKE EXECUTE ON FUNCTION public.sub_agent_names() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sub_agent_names() TO authenticated;

COMMIT;
