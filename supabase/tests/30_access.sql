\ir helpers.sql
\set VERBOSITY terse
INSERT INTO public.expenses (category, amount, created_by) VALUES ('rent', 50, t.id('owner'));
INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I1'), 10, 'cash');
SELECT t.ok((SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p') AND NOT relrowsecurity) = 0,
  'every table has row level security switched on');

-- Sub agent: his own candidates and nothing about money.
SELECT t.login('sub1');
SELECT t.ok((SELECT count(*) = 1 AND bool_and(id = t.id('C1')) FROM public.candidates), 'sub agent sees only his own candidates');
SELECT t.ok((SELECT count(*) FROM public.sub_agents) = 1, 'sub agent sees only his own record');
SELECT t.ok((SELECT count(*) FROM public.invoices) + (SELECT count(*) FROM public.payments) + (SELECT count(*) FROM public.expenses)
  + (SELECT count(*) FROM public.money_receipts) + (SELECT count(*) FROM public.audit_logs) = 0, 'sub agent sees no money and no audit log');
SELECT t.affects($q$UPDATE public.candidates SET full_name = 'x'$q$, 0, 'sub agent cannot edit candidates');
SELECT t.affects($q$DELETE FROM public.candidates$q$, 0, 'sub agent cannot delete candidates');
SELECT t.fails($q$UPDATE public.profiles SET role = 'owner' WHERE id = auth.uid()$q$, 'not allowed', 'nobody can promote himself');

-- Assistant: status yes, details and money no.
SELECT t.login('assistant');
SELECT t.ok((SELECT count(*) FROM public.candidates) = 2, 'assistant sees candidates');
SELECT t.affects($q$UPDATE public.candidates SET status = 'shortlisted' WHERE id = t.id('C1')$q$, 1, 'assistant can change a status');
SELECT t.fails($q$UPDATE public.candidates SET full_name = 'x' WHERE id = t.id('C1')$q$, 'status only', 'assistant cannot edit other people''s details');
SELECT t.fails($q$UPDATE public.candidates SET sub_agent_id = t.id('SA2') WHERE id = t.id('C1')$q$, 'status only|sub agent', 'assistant cannot move a candidate to another sub agent');
SELECT t.affects($q$DELETE FROM public.candidates$q$, 0, 'assistant cannot delete');
SELECT t.ok((SELECT count(*) FROM public.invoices) + (SELECT count(*) FROM public.payments) + (SELECT count(*) FROM public.expenses)
  + (SELECT count(*) FROM public.audit_logs) = 0, 'assistant sees no money and no audit log');

-- Manager: own money only, no audit log, no deleting.
SELECT t.login('manager');
SELECT t.ok((SELECT count(*) = 1 AND bool_and(id = t.id('I2')) FROM public.invoices), 'manager sees only invoices he raised');
SELECT t.ok((SELECT count(*) FROM public.payments) = 0, 'manager does not see the owner''s payments');
SELECT t.ok((SELECT count(*) FROM public.expenses) = 0, 'manager does not see the owner''s spending');
SELECT t.ok((SELECT count(*) FROM public.audit_logs) = 0, 'manager cannot read the audit log');
SELECT t.affects($q$DELETE FROM public.candidates$q$, 0, 'manager cannot delete');
SELECT t.fails($q$UPDATE public.sub_agents SET commission_rate = 99$q$, 'Only the owner', 'manager cannot change commission rates');

SELECT t.login('owner');
SELECT t.ok((SELECT count(*) FROM public.invoices) = 2 AND (SELECT count(*) FROM public.audit_logs) > 0, 'owner sees everything');

-- Not signed in: no table gives up a single row.
SELECT t.anon();
DO $$
DECLARE r record; n bigint;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I', r.tablename) INTO n;
    EXCEPTION WHEN insufficient_privilege THEN n := 0;
    END;
    IF n > 0 THEN RAISE EXCEPTION 'FAILED: visitors who are not signed in can read %', r.tablename; END IF;
  END LOOP;
END $$;
