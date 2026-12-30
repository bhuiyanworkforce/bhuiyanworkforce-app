-- Recycle bin: a copy of every deleted row is kept so the owner can restore it.
-- Covers the tables below plus anything that is deleted along with them.
-- Money records (invoices, payments, expenses, payouts, refunds) are not included.
-- Run after 20261229000005. Safe to run more than once.
--
-- ROLLBACK (loses everything in the bin):
--   DO $$ DECLARE r record; BEGIN
--     FOR r IN SELECT c.relname FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid WHERE g.tgname = 'zz_recycle'
--     LOOP EXECUTE format('DROP TRIGGER zz_recycle ON public.%I', r.relname); END LOOP; END $$;
--   DROP TABLE public.recycle_bin;
--   DROP FUNCTION public.recycle_capture(), public.recycle_restore(bigint), public.recycle_purge(bigint);
BEGIN;

CREATE TABLE IF NOT EXISTS public.recycle_bin (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch       bigint NOT NULL,          -- rows deleted together share a batch
  table_name  text NOT NULL,
  row_data    jsonb NOT NULL,
  label       text,
  deleted_by  uuid,
  deleted_at  timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz,
  restored_by uuid
);
CREATE INDEX IF NOT EXISTS recycle_bin_batch ON public.recycle_bin (batch);

ALTER TABLE public.recycle_bin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recycle_bin FROM anon, authenticated;
GRANT SELECT ON public.recycle_bin TO authenticated;
DROP POLICY IF EXISTS "recycle_bin: owner read" ON public.recycle_bin;
CREATE POLICY "recycle_bin: owner read" ON public.recycle_bin FOR SELECT
  USING (public.get_my_role() = 'owner');

CREATE OR REPLACE FUNCTION public.recycle_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d jsonb := to_jsonb(OLD);
BEGIN
  INSERT INTO public.recycle_bin (batch, table_name, row_data, label, deleted_by)
  VALUES (txid_current(), TG_TABLE_NAME, d,
          coalesce(d->>'full_name', d->>'passport_no', d->>'company_name', d->>'name',
                   d->>'job_title', d->>'title', d->>'file_name', d->>'cheque_no', d->>'country'),
          auth.uid());
  RETURN OLD;
END $$;

-- Attach to the listed tables and to every table that cascades from them.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    WITH RECURSIVE t(oid) AS (
      SELECT to_regclass('public.' || n)::oid
        FROM unnest(ARRAY['candidates','passports','visa_applications','candidate_documents',
             'employers','employer_jobs','employer_leads','sub_agents','agents','vendors',
             'employees','employee_payroll','agent_commissions','cheques']) AS n
       WHERE to_regclass('public.' || n) IS NOT NULL
      UNION
      SELECT c.conrelid FROM pg_constraint c JOIN t ON c.confrelid = t.oid
       WHERE c.contype = 'f' AND c.confdeltype = 'c'
    )
    SELECT cl.relname FROM t JOIN pg_class cl ON cl.oid = t.oid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
     WHERE ns.nspname = 'public'
       AND cl.relname NOT IN ('audit_logs','notifications','recycle_bin','passport_handovers')
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_recycle ON public.%I', r.relname);
    EXECUTE format('CREATE TRIGGER zz_recycle BEFORE DELETE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.recycle_capture()', r.relname);
  END LOOP;
END $$;

-- Puts one batch back, parents first. All or nothing.
CREATE OR REPLACE FUNCTION public.recycle_restore(p_batch bigint)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
  cols text;
  pk text;
  sets text;
  n int := 0;
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only the owner can restore deleted records.';
  END IF;
  FOR r IN SELECT * FROM public.recycle_bin WHERE batch = p_batch AND restored_at IS NULL ORDER BY id FOR UPDATE LOOP
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
      FROM pg_attribute
     WHERE attrelid = to_regclass('public.' || quote_ident(r.table_name))
       AND attnum > 0 AND NOT attisdropped AND attgenerated = '';
    SELECT string_agg(quote_ident(a.attname), ', ') INTO pk
      FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
     WHERE i.indrelid = to_regclass('public.' || quote_ident(r.table_name)) AND i.indisprimary;
    SELECT string_agg(format('%1$I = EXCLUDED.%1$I', attname), ', ') INTO sets
      FROM pg_attribute
     WHERE attrelid = to_regclass('public.' || quote_ident(r.table_name))
       AND attnum > 0 AND NOT attisdropped AND attgenerated = '' AND attidentity = ''
       AND quote_ident(attname) <> ALL (string_to_array(pk, ', '));
    EXECUTE format(
      'INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT (%s) DO %s',
      r.table_name, cols, cols, r.table_name, pk, coalesce('UPDATE SET ' || sets, 'NOTHING'))
      USING r.row_data;
    UPDATE public.recycle_bin SET restored_at = now(), restored_by = auth.uid() WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
EXCEPTION
  WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'Restore the record this belongs to first (for example the candidate), then try again.';
  WHEN unique_violation THEN
    RAISE EXCEPTION 'A record with the same number or name already exists, so this one cannot be restored.';
END $$;

-- Removes a batch for good. Returns document files that no record uses any more.
CREATE OR REPLACE FUNCTION public.recycle_purge(p_batch bigint)
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE paths text[];
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only the owner can delete records for good.';
  END IF;
  SELECT array_agg(b.row_data->>'storage_path') INTO paths
    FROM public.recycle_bin b
   WHERE b.batch = p_batch AND b.table_name = 'candidate_documents' AND b.row_data->>'storage_path' IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.candidate_documents d WHERE d.storage_path = b.row_data->>'storage_path');
  DELETE FROM public.recycle_bin WHERE batch = p_batch;
  RETURN coalesce(paths, '{}');
END $$;

REVOKE EXECUTE ON FUNCTION public.recycle_restore(bigint), public.recycle_purge(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recycle_restore(bigint), public.recycle_purge(bigint) TO authenticated;

COMMIT;
