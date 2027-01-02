-- Shared by every test file. Each file runs in a transaction that is rolled back.
CREATE SCHEMA t;
GRANT USAGE ON SCHEMA t TO anon, authenticated;

CREATE FUNCTION t.id(who text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(who)::uuid $$;

-- Act as a signed-in person, as the app would. Call SELECT t.admin() to step back out.
CREATE FUNCTION t.login(who text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('test.uid', t.id(who)::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE FUNCTION t.anon() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('test.uid', '', true);
  PERFORM set_config('role', 'anon', true);
END $$;
CREATE FUNCTION t.admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('test.uid', '', true);
  PERFORM set_config('role', 'none', true);
END $$;

CREATE FUNCTION t.ok(passed boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF passed IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
END $$;

-- The statement must be refused, and for the stated reason.
CREATE FUNCTION t.fails(stmt text, reason text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM !~* reason THEN RAISE EXCEPTION 'FAILED: % (wrong error: %)', label, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'FAILED: % (it was allowed)', label;
END $$;

-- Row security often refuses silently: the statement runs and touches nothing.
CREATE FUNCTION t.affects(stmt text, expected bigint, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE stmt;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> expected THEN RAISE EXCEPTION 'FAILED: % (touched % rows, expected %)', label, n, expected; END IF;
END $$;

-- People: one of each role, and a second sub agent.
INSERT INTO auth.users (id, email)
  SELECT t.id(w), w || '@test.invalid' FROM unnest(ARRAY['owner','manager','assistant','sub1','sub2']) w;
INSERT INTO public.profiles (id, full_name, role)
  SELECT t.id(w), w, CASE WHEN w LIKE 'sub%' THEN 'agent' ELSE w END FROM unnest(ARRAY['owner','manager','assistant','sub1','sub2']) w
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role;
INSERT INTO public.sub_agents (id, profile_id, full_name, commission_rate)
  VALUES (t.id('SA1'), t.id('sub1'), 'Sub One', 10), (t.id('SA2'), t.id('sub2'), 'Sub Two', 10);
INSERT INTO public.candidates (id, full_name, phone, sub_agent_id, created_by)
  VALUES (t.id('C1'), 'Worker One', '01700001111', t.id('SA1'), t.id('owner')),
         (t.id('C2'), 'Worker Two', '01700002222', t.id('SA2'), t.id('owner'));
-- I1 was raised by the owner, I2 by the manager.
INSERT INTO public.invoices (id, invoice_no, candidate_id, total, subtotal, status, created_by)
  VALUES (t.id('I1'), 'T-1', t.id('C1'), 1000, 1000, 'unpaid', t.id('owner')),
         (t.id('I2'), 'T-2', t.id('C2'), 500, 500, 'unpaid', t.id('manager'));
