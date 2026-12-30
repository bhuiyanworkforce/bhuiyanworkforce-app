BEGIN;

-- 1. Money going out: owner only
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['expenses','vendors','vendor_bills','vendor_transactions','employees','employee_payroll','loans','loan_repayments'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "r5 owner only" ON public.%I', t);
    EXECUTE format('CREATE POLICY "r5 owner only" ON public.%I AS RESTRICTIVE TO authenticated USING (public.get_my_role()::text = ''owner'') WITH CHECK (public.get_my_role()::text = ''owner'')', t);
  END LOOP;
END $$;

-- 2. Deleting: owner only (own notifications and own invoice lines excepted)
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('notifications','invoice_items') LOOP
    EXECUTE format('DROP POLICY IF EXISTS "r5 owner deletes" ON public.%I', t);
    EXECUTE format('CREATE POLICY "r5 owner deletes" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.get_my_role()::text = ''owner'')', t);
  END LOOP;
END $$;

-- 3. Manager sees only the money he entered
ALTER TABLE public.cheques ADD COLUMN IF NOT EXISTS created_by uuid;

CREATE OR REPLACE FUNCTION public.r5_stamp() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF public.get_my_role()::text = 'manager' THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object(TG_ARGV[0], auth.uid()));
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE x text[]; BEGIN
  FOREACH x SLICE 1 IN ARRAY ARRAY[['invoices','created_by'],['money_receipts','created_by'],['payments','received_by'],['cheques','created_by'],['refunds','refunded_by']] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS a0_r5_stamp ON public.%I', x[1]);
    EXECUTE format('CREATE TRIGGER a0_r5_stamp BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.r5_stamp(%L)', x[1], x[2]);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "r5 manager own" ON public.invoices;
CREATE POLICY "r5 manager own" ON public.invoices AS RESTRICTIVE TO authenticated
  USING (public.get_my_role()::text <> 'manager' OR created_by = auth.uid());
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['invoice_items','payments','money_receipts'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "r5 manager own" ON public.%I', t);
    EXECUTE format('CREATE POLICY "r5 manager own" ON public.%1$I AS RESTRICTIVE TO authenticated USING (public.get_my_role()::text <> ''manager'' OR EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = %1$I.invoice_id AND i.created_by = auth.uid()))', t);
  END LOOP;
END $$;

-- Cheques: manager handles only the incoming ones he entered
DROP POLICY IF EXISTS "r5 manager own" ON public.cheques;
CREATE POLICY "r5 manager own" ON public.cheques AS RESTRICTIVE TO authenticated
  USING (public.get_my_role()::text <> 'manager' OR (type = 'receivable' AND created_by = auth.uid()));

-- Refunds: manager may request; only the owner approves and pays
DROP POLICY IF EXISTS "r5 read" ON public.refunds;
CREATE POLICY "r5 read" ON public.refunds AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.get_my_role()::text = 'owner' OR refunded_by = auth.uid());
DROP POLICY IF EXISTS "r5 request" ON public.refunds;
CREATE POLICY "r5 request" ON public.refunds AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role()::text = 'owner' OR (public.get_my_role()::text = 'manager' AND status = 'pending'));
DROP POLICY IF EXISTS "r5 approve" ON public.refunds;
CREATE POLICY "r5 approve" ON public.refunds AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.get_my_role()::text = 'owner');

-- 4. Manager handles employers, jobs and leads
DO $$ DECLARE t text; p record; BEGIN
  FOREACH t IN ARRAY ARRAY['employers','employer_jobs','employer_leads','employer_lead_activities'] LOOP
    IF to_regclass('public.'||t) IS NULL THEN CONTINUE; END IF;
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t AND permissive='RESTRICTIVE' AND policyname NOT LIKE 'r5%' LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('DROP POLICY IF EXISTS "r5 manager" ON public.%I', t);
    EXECUTE format('CREATE POLICY "r5 manager" ON public.%I TO authenticated USING (public.get_my_role()::text IN (''owner'',''manager'')) WITH CHECK (public.get_my_role()::text IN (''owner'',''manager''))', t);
    EXECUTE format('DROP POLICY IF EXISTS "r5 staff" ON public.%I', t);
    EXECUTE format('CREATE POLICY "r5 staff" ON public.%I AS RESTRICTIVE TO authenticated USING (public.get_my_role()::text IN (''owner'',''manager''))', t);
    EXECUTE format('DROP TRIGGER IF EXISTS aa_owner_only_change ON public.%I', t);
  END LOOP;
END $$;

-- 5. Sub agents: manager manages contacts, never sees commission or balance
CREATE OR REPLACE FUNCTION public.manager_sub_agents() RETURNS TABLE(id uuid, full_name text, phone text, email text, company text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT s.id, s.full_name::text, s.phone::text, s.email::text, s.company::text FROM sub_agents s
  WHERE public.get_my_role()::text IN ('owner','manager') ORDER BY s.full_name $$;

CREATE OR REPLACE FUNCTION public.manager_save_sub_agent(p_id uuid, p_name text, p_phone text, p_email text, p_company text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.get_my_role()::text,'') NOT IN ('owner','manager') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501';
  END IF;
  IF coalesce(trim(p_name),'') = '' THEN RAISE EXCEPTION 'Name is required'; END IF;
  -- The manager's save passes the owner-only guard for contact details only
  PERFORM set_config('r5.sub_agent','on',true);
  IF p_id IS NULL THEN
    INSERT INTO sub_agents(full_name, phone, email, company, commission_rate, commission_type)
    VALUES (trim(p_name), p_phone, p_email, p_company, 5, 'percentage');
  ELSE
    UPDATE sub_agents SET full_name=trim(p_name), phone=p_phone, email=p_email, company=p_company WHERE id=p_id;
  END IF;
  PERFORM set_config('r5.sub_agent','off',true);
END $$;
REVOKE ALL ON FUNCTION public.manager_sub_agents(), public.manager_save_sub_agent(uuid,text,text,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.manager_sub_agents(), public.manager_save_sub_agent(uuid,text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.r5_sub_agent_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND coalesce(public.get_my_role()::text,'') <> 'owner'
     AND NOT (coalesce(current_setting('r5.sub_agent',true),'') = 'on' AND TG_OP <> 'DELETE') THEN
    RAISE EXCEPTION 'Only the owner can change this' USING ERRCODE='42501';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS aa_owner_only_change ON public.sub_agents;
CREATE TRIGGER aa_owner_only_change BEFORE INSERT OR UPDATE OR DELETE ON public.sub_agents FOR EACH ROW EXECUTE FUNCTION public.r5_sub_agent_guard();

-- 6. One employer per candidate; assistants cannot change sub agent or employer
CREATE OR REPLACE FUNCTION public.r5_one_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'candidates' THEN
    IF NEW.sub_agent_id IS DISTINCT FROM OLD.sub_agent_id AND public.get_my_role()::text = 'assistant' THEN
      RAISE EXCEPTION 'Only the owner or manager can change the sub agent' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.employer_id IS NOT DISTINCT FROM OLD.employer_id AND NEW.candidate_id = OLD.candidate_id
       AND NOT (OLD.status::text IN ('rejected','cancelled') AND NEW.status::text NOT IN ('rejected','cancelled')) THEN RETURN NEW; END IF;
    IF OLD.employer_id IS NOT NULL AND NEW.employer_id IS DISTINCT FROM OLD.employer_id AND public.get_my_role()::text='assistant' THEN
      RAISE EXCEPTION 'Only the owner or manager can change the employer' USING ERRCODE='42501';
    END IF;
  END IF;
  PERFORM 1 FROM candidates WHERE id = NEW.candidate_id FOR UPDATE;
  IF NEW.employer_id IS NOT NULL AND NEW.status::text NOT IN ('rejected','cancelled') AND EXISTS (
       SELECT 1 FROM visa_applications v WHERE v.candidate_id = NEW.candidate_id AND v.id <> NEW.id
         AND v.status::text NOT IN ('rejected','cancelled') AND v.employer_id <> NEW.employer_id) THEN
    RAISE EXCEPTION 'This candidate is already assigned to another employer';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS r5_sub_agent_lock ON public.candidates;
CREATE TRIGGER r5_sub_agent_lock BEFORE UPDATE ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.r5_one_assignment();
DROP TRIGGER IF EXISTS r5_one_employer ON public.visa_applications;
CREATE TRIGGER r5_one_employer BEFORE INSERT OR UPDATE ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.r5_one_assignment();

COMMIT;
