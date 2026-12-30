-- Manager: full vendor access; every payment he records needs a receipt.
-- Run after 20261231000005. Safe to run twice.
-- Rollback: DROP TRIGGER a1_r6_receipt ON public.payments, public.expenses, public.cheques;
--   then run 20261231000005 again to close vendors to the manager.
BEGIN;

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS receipt_path text;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS receipt_path text;
ALTER TABLE public.cheques  ADD COLUMN IF NOT EXISTS receipt_path text;

-- Private bucket. Files sit in a folder named after the person who uploaded them.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('money-receipts','money-receipts',false,5242880,ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public=false, file_size_limit=EXCLUDED.file_size_limit, allowed_mime_types=EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "r6 receipt add" ON storage.objects;
CREATE POLICY "r6 receipt add" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id='money-receipts' AND public.get_my_role()::text IN ('owner','manager') AND split_part(name,'/',1)=auth.uid()::text);
DROP POLICY IF EXISTS "r6 receipt view" ON storage.objects;
CREATE POLICY "r6 receipt view" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id='money-receipts' AND (public.get_my_role()::text='owner' OR (public.get_my_role()::text='manager' AND split_part(name,'/',1)=auth.uid()::text)));
-- Nobody but the owner can swap or remove a receipt
DROP POLICY IF EXISTS "r6 receipt no change" ON storage.objects;
CREATE POLICY "r6 receipt no change" ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id<>'money-receipts' OR public.get_my_role()::text='owner');
DROP POLICY IF EXISTS "r6 receipt no delete" ON storage.objects;
CREATE POLICY "r6 receipt no delete" ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id<>'money-receipts' OR public.get_my_role()::text='owner');

CREATE OR REPLACE FUNCTION public.r6_receipt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  -- Owner, system jobs and rows the database creates itself (e.g. from a cleared cheque) pass
  IF auth.uid() IS NULL OR coalesce(public.get_my_role()::text,'') <> 'manager' OR pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME = 'cheques' AND (to_jsonb(NEW) - 'status' - 'cleared_at') = (to_jsonb(OLD) - 'status' - 'cleared_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Only the owner can change a money entry' USING ERRCODE='42501';
  END IF;
  IF coalesce(NEW.receipt_path,'') = '' THEN
    RAISE EXCEPTION 'Attach the receipt. A payment cannot be saved without it.' USING ERRCODE='42501';
  END IF;
  IF split_part(NEW.receipt_path,'/',1) <> auth.uid()::text
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='money-receipts' AND name=NEW.receipt_path) THEN
    RAISE EXCEPTION 'Receipt file not found. Attach it again.' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(NEW.receipt_path));
  IF EXISTS (SELECT 1 FROM payments WHERE receipt_path=NEW.receipt_path)
     OR EXISTS (SELECT 1 FROM expenses WHERE receipt_path=NEW.receipt_path)
     OR EXISTS (SELECT 1 FROM cheques WHERE receipt_path=NEW.receipt_path) THEN
    RAISE EXCEPTION 'This receipt is already used on another entry';
  END IF;
  -- A manager's expense is always a manual one, entered under his own name
  IF TG_TABLE_NAME = 'expenses' THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object('source_type', NULL, 'source_id', NULL, 'created_by', auth.uid()));
  END IF;
  RETURN NEW;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['payments','expenses','cheques'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS a1_r6_receipt ON public.%I', t);
    EXECUTE format('CREATE TRIGGER a1_r6_receipt BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.r6_receipt()', t);
  END LOOP;
  -- Open vendors to the manager; editing stays with the owner
  FOREACH t IN ARRAY ARRAY['vendors','vendor_bills','expenses'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "r5 owner only" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "pay: owner reads" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "r6 owner edits" ON public.%I', t);
    EXECUTE format('CREATE POLICY "r6 owner edits" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.get_my_role()::text = ''owner'')', t);
  END LOOP;
END $$;

-- Manager sees vendor payments and whatever he entered; never salaries or the owner's other spending
DROP POLICY IF EXISTS "r6 manager reads" ON public.expenses;
CREATE POLICY "r6 manager reads" ON public.expenses AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.get_my_role()::text = 'owner' OR (public.get_my_role()::text = 'manager' AND (vendor_id IS NOT NULL OR created_by = auth.uid())));

-- The vendor total is kept by a trigger; it must work when the manager pays
ALTER FUNCTION public.update_vendor_balance() SECURITY DEFINER SET search_path TO 'public';

COMMIT;
