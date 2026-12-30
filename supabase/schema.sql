--
-- PostgreSQL database dump
--

\restrict IiUEenBLeDTmQf2MbFgLUAkdKDe67e31vHlbwfmdGVwQDbKCdGTUn10faI2QX7P

-- Dumped from database version 17.6
-- Dumped by pg_dump version 18.2

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--

CREATE SCHEMA public;


ALTER SCHEMA public OWNER TO pg_database_owner;

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: agent_commission_before(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.agent_commission_before() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                  BEGIN
                                    SELECT agent_id INTO NEW.agent_id FROM employers WHERE id = NEW.employer_id;
                                      IF NEW.agent_id IS NULL THEN
                                          RAISE EXCEPTION 'This employer is not linked to an agent.';
                                            END IF;
                                              RETURN NEW;
                                              END $$;


ALTER FUNCTION public.agent_commission_before() OWNER TO postgres;

--
-- Name: agent_payout_before(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.agent_payout_before() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                DECLARE total numeric; paid numeric;
                                                BEGIN
                                                  SELECT amount INTO total FROM agent_commissions WHERE id = NEW.commission_id FOR UPDATE;
                                                    SELECT COALESCE(sum(amount), 0) INTO paid FROM agent_payouts WHERE commission_id = NEW.commission_id;
                                                      IF paid + NEW.amount > total THEN
                                                          RAISE EXCEPTION 'Payment is more than what is left on this commission (%).', total - paid;
                                                            END IF;
                                                              RETURN NEW;
                                                              END $$;


ALTER FUNCTION public.agent_payout_before() OWNER TO postgres;

--
-- Name: agent_payout_post(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.agent_payout_post() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                BEGIN
                                                                  INSERT INTO expenses (date, category, description, amount, payment_method, source_type, source_id)
                                                                    VALUES ((NEW.paid_at AT TIME ZONE 'Asia/Dhaka')::date, 'commission', 'Agent commission',
                                                                              NEW.amount, NEW.payment_method, 'agent_payout', NEW.id)
                                                                                ON CONFLICT (source_type, source_id) DO NOTHING;
                                                                                  RETURN NULL;
                                                                                  END $$;


ALTER FUNCTION public.agent_payout_post() OWNER TO postgres;

--
-- Name: assign_candidate_sub_agent(uuid, uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                       DECLARE
                                                                         r text := get_my_role();
                                                                           locked boolean;
                                                                           BEGIN
                                                                             IF auth.uid() IS NULL OR coalesce(r, '') NOT IN ('owner', 'manager', 'assistant') THEN
                                                                                 RAISE EXCEPTION 'Not allowed to assign sub agents' USING ERRCODE = '42501';
                                                                                   END IF;

                                                                                     SELECT owner_assigned INTO locked FROM candidates WHERE id = p_candidate_id;
                                                                                       IF NOT FOUND THEN
                                                                                           RAISE EXCEPTION 'Candidate not found' USING ERRCODE = 'P0002';
                                                                                             END IF;

                                                                                               IF locked AND r <> 'owner' THEN
                                                                                                   RAISE EXCEPTION 'This candidate is assigned to the owner. Only the owner can change the sub agent.'
                                                                                                         USING ERRCODE = '42501';
                                                                                                           END IF;

                                                                                                             UPDATE candidates SET sub_agent_id = p_sub_agent_id WHERE id = p_candidate_id;
                                                                                                             END $$;


ALTER FUNCTION public.assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid) OWNER TO postgres;

--
-- Name: assistant_status_only(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.assistant_status_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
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


ALTER FUNCTION public.assistant_status_only() OWNER TO postgres;

--
-- Name: audit_trigger_fn(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.audit_trigger_fn() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    DECLARE rec jsonb; rid uuid; actor uuid;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    BEGIN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      IF TG_OP = 'UPDATE' AND to_jsonb(OLD) = to_jsonb(NEW) THEN RETURN NULL; END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        actor := auth.uid();
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          rec := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            BEGIN rid := (rec ->> 'id')::uuid; EXCEPTION WHEN others THEN rid := NULL; END;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              INSERT INTO public.audit_logs (table_name, action, record_id, old_data, new_data, changed_by, user_id)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                VALUES (TG_TABLE_NAME, TG_OP, rid,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              actor, actor);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                RETURN NULL;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                END $$;


ALTER FUNCTION public.audit_trigger_fn() OWNER TO postgres;

--
-- Name: calc_net_salary(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.calc_net_salary() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                                                  BEGIN
                                                                                                    NEW.net_salary := NEW.basic_salary + COALESCE(NEW.bonus, 0) - COALESCE(NEW.deduction, 0);
                                                                                                      RETURN NEW;
                                                                                                      END;
                                                                                                      $$;


ALTER FUNCTION public.calc_net_salary() OWNER TO postgres;

--
-- Name: candidate_checklist_stamp(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.candidate_checklist_stamp() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
                                    BEGIN
                                      NEW.updated_by := auth.uid();
                                        NEW.updated_at := now();
                                          RETURN NEW;
                                          END $$;


ALTER FUNCTION public.candidate_checklist_stamp() OWNER TO postgres;

--
-- Name: candidate_stage_rank(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.candidate_stage_rank(s text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT coalesce(array_position(ARRAY['new','screening','interview','medical','documents',
      'visa_applied','visa_approved','traveling','placed','cancelled'], s), 1);
      $$;


ALTER FUNCTION public.candidate_stage_rank(s text) OWNER TO postgres;

--
-- Name: candidate_status(uuid, text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.candidate_status(p_token uuid, p_last4 text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
                                                                                                                DECLARE
                                                                                                                  l public.candidate_status_links;
                                                                                                                    c public.candidates;
                                                                                                                      v record;
                                                                                                                      BEGIN
                                                                                                                        SELECT * INTO l FROM public.candidate_status_links WHERE token = p_token AND enabled FOR UPDATE;
                                                                                                                          IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
                                                                                                                            IF l.fail_count >= 5 THEN RETURN jsonb_build_object('state', 'locked'); END IF;
                                                                                                                              SELECT * INTO c FROM public.candidates WHERE id = l.candidate_id;
                                                                                                                                IF p_last4 !~ '^[0-9]{4}$' OR p_last4 IS DISTINCT FROM right(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), 4) THEN
                                                                                                                                    UPDATE public.candidate_status_links SET fail_count = fail_count + 1 WHERE candidate_id = l.candidate_id;
                                                                                                                                        RETURN jsonb_build_object('state', 'wrong');
                                                                                                                                          END IF;
                                                                                                                                            UPDATE public.candidate_status_links SET fail_count = 0 WHERE candidate_id = l.candidate_id;

                                                                                                                                              SELECT country, step_key, status::text AS status, stage_changed_at INTO v
                                                                                                                                                  FROM public.visa_applications WHERE candidate_id = c.id
                                                                                                                                                     ORDER BY stage_changed_at DESC NULLS LAST LIMIT 1;

                                                                                                                                                       RETURN jsonb_build_object('state', 'ok', 'name', split_part(coalesce(c.full_name, ''), ' ', 1),
                                                                                                                                                           'country', v.country, 'step', v.step_key, 'visa_status', v.status, 'updated_at', v.stage_changed_at);
                                                                                                                                                           END $_$;


ALTER FUNCTION public.candidate_status(p_token uuid, p_last4 text) OWNER TO postgres;

--
-- Name: candidates_owner_assigned_guard(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.candidates_owner_assigned_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                             BEGIN
                               IF auth.uid() IS NULL OR coalesce(get_my_role(), '') = 'owner' THEN
                                   RETURN NEW;
                                     END IF;

                                       IF NEW.owner_assigned IS DISTINCT FROM OLD.owner_assigned THEN
                                           RAISE EXCEPTION 'Only the owner can change owner assignment'
                                                 USING ERRCODE = '42501';
                                                   END IF;

                                                     IF OLD.owner_assigned AND NEW.sub_agent_id IS DISTINCT FROM OLD.sub_agent_id THEN
                                                         RAISE EXCEPTION 'This candidate is assigned to the owner. Only the owner can change the sub agent.'
                                                               USING ERRCODE = '42501';
                                                                 END IF;

                                                                   RETURN NEW;
                                                                   END $$;


ALTER FUNCTION public.candidates_owner_assigned_guard() OWNER TO postgres;

--
-- Name: candidates_owner_assigned_insert(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.candidates_owner_assigned_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
     BEGIN
       IF NEW.source = 'website' THEN
           NEW.owner_assigned := true;
               NEW.sub_agent_id   := NULL;
                 ELSIF NEW.owner_assigned AND auth.uid() IS NOT NULL AND coalesce(get_my_role(), '') <> 'owner' THEN
                     NEW.owner_assigned := false;
                       END IF;
                         RETURN NEW;
                         END $$;


ALTER FUNCTION public.candidates_owner_assigned_insert() OWNER TO postgres;

--
-- Name: cheques_before_write(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.cheques_before_write() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      DECLARE cat text;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      BEGIN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        -- Rules checked when the cheque is created or edited
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          IF NEW.type = 'receivable' AND NEW.invoice_id IS NULL AND NEW.status = 'pending' AND TG_OP = 'INSERT' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              RAISE EXCEPTION 'A receivable cheque must be linked to the invoice it pays.';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  IF NEW.type = 'payable' AND TG_OP = 'INSERT' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      IF NEW.reason_category IN ('salary', 'commission', 'refund') AND (NEW.linked_type IS NULL OR NEW.linked_id IS NULL) THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            RAISE EXCEPTION 'A % cheque must be linked to the payroll, sub agent or refund it pays.', NEW.reason_category;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  END IF;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    -- Cleared cheques stay cleared
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      IF TG_OP = 'UPDATE' AND OLD.status = 'cleared' AND NEW.status IS DISTINCT FROM 'cleared' AND auth.uid() IS NOT NULL THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          RAISE EXCEPTION 'A cleared cheque cannot be reopened.';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            END IF;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              -- Clearing: post the money exactly once
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                IF NEW.status = 'cleared' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'cleared') THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    NEW.cleared_at := COALESCE(NEW.cleared_at, now());

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        IF NEW.type = 'receivable' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              IF NEW.invoice_id IS NULL THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      RAISE EXCEPTION 'Link this cheque to an invoice before clearing it.';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  INSERT INTO public.payments (invoice_id, amount, method, notes, received_by)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        VALUES (NEW.invoice_id, NEW.amount, 'cheque',
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      'Cheque ' || NEW.cheque_no || ' - ' || NEW.party_name, auth.uid());

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          ELSIF NEW.linked_type = 'employee_payroll' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                UPDATE public.employee_payroll
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         SET status = 'paid', payment_method = 'cheque', payment_date = CURRENT_DATE
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                WHERE id = NEW.linked_id AND status <> 'paid';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    ELSIF NEW.linked_type = 'payroll' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          UPDATE public.payroll
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   SET status = 'paid', payment_method = 'cheque', paid_at = now()
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          WHERE id = NEW.linked_id AND status <> 'paid';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              ELSIF NEW.linked_type = 'refund' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    UPDATE public.refunds
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             SET status = 'paid', payment_method = 'cheque'
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    WHERE id = NEW.linked_id AND status <> 'paid';
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        ELSIF NEW.linked_type = 'sub_agent' THEN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              INSERT INTO public.sub_agent_payouts (sub_agent_id, amount, notes, paid_by, payment_method)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    VALUES (NEW.linked_id, NEW.amount, 'Cheque ' || NEW.cheque_no, auth.uid(), 'cheque');
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        ELSE
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              cat := CASE WHEN NEW.reason_category IN ('rent', 'embassy_fee', 'medical', 'travel', 'office')
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                THEN NEW.reason_category ELSE 'other' END;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      INSERT INTO public.expenses (date, category, description, amount, payment_method, reference_no,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         source_type, source_id, payee_name)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               VALUES (CURRENT_DATE, cat, 'Cheque cleared - ' || NEW.reason, NEW.amount, 'cheque', NEW.cheque_no,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             'cheque', NEW.id, NEW.party_name)
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   ON CONFLICT (source_type, source_id) DO NOTHING;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           RETURN NEW;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           END $$;


ALTER FUNCTION public.cheques_before_write() OWNER TO postgres;

--
-- Name: cheques_vendor_rules(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.cheques_vendor_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


ALTER FUNCTION public.cheques_vendor_rules() OWNER TO postgres;

--
-- Name: create_receipt_on_payment(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.create_receipt_on_payment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_candidate_id uuid;
  BEGIN
    SELECT candidate_id INTO v_candidate_id
        FROM public.invoices
            WHERE id = NEW.invoice_id;

              INSERT INTO public.money_receipts (invoice_id, candidate_id, amount, payment_method)
                VALUES (NEW.invoice_id, v_candidate_id, NEW.amount, NEW.method);

                  RETURN NEW;
                  END;
                  $$;


ALTER FUNCTION public.create_receipt_on_payment() OWNER TO postgres;

--
-- Name: employer_options(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.employer_options() RETURNS TABLE(id uuid, company_name text, country text, needed bigint, assigned bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                          SELECT e.id, e.company_name, e.country,
                              (SELECT coalesce(sum(j.workers_needed), 0) FROM employer_jobs j WHERE j.employer_id = e.id),
                                  (SELECT count(*) FROM visa_applications v WHERE v.employer_id = e.id AND v.status::text <> 'rejected')
                                    FROM employers e
                                      WHERE get_my_role() IN ('owner','manager','assistant')
                                        ORDER BY e.company_name
                                        $$;


ALTER FUNCTION public.employer_options() OWNER TO postgres;

--
-- Name: expenses_before_insert(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.expenses_before_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                      BEGIN
                                                                                                                        IF NEW.source_type IS NULL AND NEW.category IN ('salary', 'commission') THEN
                                                                                                                            RAISE EXCEPTION 'Salary and commission expenses are created automatically when you pay them in Payroll or Sub Agents.';
                                                                                                                              END IF;
                                                                                                                                IF NEW.voucher_no IS NULL THEN NEW.voucher_no := public.next_voucher_no('PV'); END IF;
                                                                                                                                  IF NEW.created_by IS NULL THEN NEW.created_by := auth.uid(); END IF;
                                                                                                                                    RETURN NEW;
                                                                                                                                    END $$;


ALTER FUNCTION public.expenses_before_insert() OWNER TO postgres;

--
-- Name: expenses_lock_system_rows(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.expenses_lock_system_rows() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                                                                                        BEGIN
                                                                                                                                          IF OLD.source_type IS NOT NULL AND auth.uid() IS NOT NULL THEN
                                                                                                                                              RAISE EXCEPTION 'This expense was created automatically from a payment and cannot be changed here.';
                                                                                                                                                END IF;
                                                                                                                                                  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
                                                                                                                                                  END $$;


ALTER FUNCTION public.expenses_lock_system_rows() OWNER TO postgres;

--
-- Name: expenses_vendor_rules(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.expenses_vendor_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


ALTER FUNCTION public.expenses_vendor_rules() OWNER TO postgres;

--
-- Name: finance_monthly(date, date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.finance_monthly(p_from date, p_to date) RETURNS TABLE(month date, revenue numeric, refunds numeric, expenses numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
                                                                                                                              WITH r AS (
                                                                                                                                  SELECT date_trunc('month', public.payment_day(pm))::date AS m, SUM(pm.amount) AS v
                                                                                                                                      FROM public.payments pm WHERE public.payment_day(pm) BETWEEN p_from AND p_to GROUP BY 1
                                                                                                                                        ), f AS (
                                                                                                                                            SELECT date_trunc('month', COALESCE(paid_at::date, refund_date))::date AS m, SUM(amount) AS v
                                                                                                                                                FROM public.refunds WHERE status = 'paid' AND COALESCE(paid_at::date, refund_date) BETWEEN p_from AND p_to GROUP BY 1
                                                                                                                                                  ), e AS (
                                                                                                                                                      SELECT date_trunc('month', date)::date AS m, SUM(amount) AS v
                                                                                                                                                          FROM public.expenses WHERE date BETWEEN p_from AND p_to GROUP BY 1
                                                                                                                                                            )
                                                                                                                                                              SELECT m, COALESCE(r.v, 0), COALESCE(f.v, 0), COALESCE(e.v, 0)
                                                                                                                                                                FROM (SELECT m FROM r UNION SELECT m FROM f UNION SELECT m FROM e) months(m)
                                                                                                                                                                  LEFT JOIN r USING (m) LEFT JOIN f USING (m) LEFT JOIN e USING (m)
                                                                                                                                                                    ORDER BY m;
                                                                                                                                                                    $$;


ALTER FUNCTION public.finance_monthly(p_from date, p_to date) OWNER TO postgres;

--
-- Name: finance_summary(date, date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.finance_summary(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS TABLE(revenue numeric, refunds numeric, expenses numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
                                      SELECT
                                          COALESCE((SELECT SUM(pm.amount) FROM public.payments pm
                                                        WHERE (p_from IS NULL OR public.payment_day(pm) >= p_from) AND (p_to IS NULL OR public.payment_day(pm) <= p_to)), 0),
                                                            COALESCE((SELECT SUM(amount) FROM public.refunds
                                                                          WHERE status = 'paid'
                                                                                          AND (p_from IS NULL OR COALESCE(paid_at::date, refund_date) >= p_from)
                                                                                                          AND (p_to   IS NULL OR COALESCE(paid_at::date, refund_date) <= p_to)), 0),
                                                                                                              COALESCE((SELECT SUM(amount) FROM public.expenses
                                                                                                                            WHERE (p_from IS NULL OR date >= p_from) AND (p_to IS NULL OR date <= p_to)), 0);
                                                                                                                            $$;


ALTER FUNCTION public.finance_summary(p_from date, p_to date) OWNER TO postgres;

--
-- Name: generate_receipt_no(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_receipt_no() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.receipt_no := 'RCP-' || TO_CHAR(NOW(), 'YYYYMM') || '-' || LPAD(nextval('receipt_seq')::TEXT, 4, '0');
    RETURN NEW;
    END;
    $$;


ALTER FUNCTION public.generate_receipt_no() OWNER TO postgres;

--
-- Name: get_candidate_stage_counts(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_candidate_stage_counts() RETURNS TABLE(status text, count bigint)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
     select coalesce(status, 'new') as status, count(*) as count
         from candidates
             where archived_at is null
                   group by coalesce(status, 'new');
                         $$;


ALTER FUNCTION public.get_candidate_stage_counts() OWNER TO postgres;

--
-- Name: get_my_role(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_my_role() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid()
  $$;


ALTER FUNCTION public.get_my_role() OWNER TO postgres;

--
-- Name: get_user_role(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_user_role() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1
  $$;


ALTER FUNCTION public.get_user_role() OWNER TO postgres;

--
-- Name: guard_posted_row(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.guard_posted_row() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                                                                                                      DECLARE posted boolean;
                                                                                                                                                      BEGIN
                                                                                                                                                        IF auth.uid() IS NULL THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
                                                                                                                                                          posted := TG_ARGV[1] = '*' OR (to_jsonb(OLD) ->> TG_ARGV[0]) = TG_ARGV[1];
                                                                                                                                                            IF NOT posted THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;

                                                                                                                                                              IF TG_OP = 'DELETE' THEN
                                                                                                                                                                  RAISE EXCEPTION 'A posted % record cannot be deleted. Its money is already in the books.', TG_TABLE_NAME;
                                                                                                                                                                    END IF;
                                                                                                                                                                      IF TG_ARGV[1] = '*' THEN
                                                                                                                                                                          RAISE EXCEPTION 'A posted % record cannot be edited. Record a new entry instead.', TG_TABLE_NAME;
                                                                                                                                                                            END IF;
                                                                                                                                                                              IF (to_jsonb(NEW) ->> TG_ARGV[0]) IS DISTINCT FROM TG_ARGV[1] THEN
                                                                                                                                                                                  RAISE EXCEPTION 'A % record that is already % cannot be reopened.', TG_TABLE_NAME, TG_ARGV[1];
                                                                                                                                                                                    END IF;
                                                                                                                                                                                      RETURN NEW;
                                                                                                                                                                                      END $$;


ALTER FUNCTION public.guard_posted_row() OWNER TO postgres;

--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                       DECLARE
                         v_role text := COALESCE(NEW.raw_app_meta_data->>'role', 'client');
                         BEGIN
                           IF v_role NOT IN ('owner','manager','agent','assistant','client') THEN
                               v_role := 'client';
                                 END IF;

                                   INSERT INTO public.profiles (id, full_name, role)
                                     VALUES (
                                         NEW.id,
                                             COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email),
                                                 v_role
                                                   )
                                                     ON CONFLICT (id) DO NOTHING;
                                                       RETURN NEW;
                                                       END;
                                                       $$;


ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

--
-- Name: invoice_verify(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.invoice_verify(p_token uuid) RETURNS TABLE(invoice_no text, issued_at timestamp with time zone, status text, total numeric, received numeric, last_payment_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT i.invoice_no::text, i.issued_at::timestamptz, i.status::text, i.total::numeric,
           coalesce((SELECT sum(p.amount) FROM public.payments p WHERE p.invoice_id = i.id), 0)::numeric,
                    (SELECT max(p.created_at) FROM public.payments p WHERE p.invoice_id = i.id)
                        FROM public.invoices i
                           WHERE i.verify_token = p_token
                           $$;


ALTER FUNCTION public.invoice_verify(p_token uuid) OWNER TO postgres;

--
-- Name: is_assistant(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_assistant() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT role = 'assistant' FROM public.profiles WHERE id = auth.uid()
  $$;


ALTER FUNCTION public.is_assistant() OWNER TO postgres;

--
-- Name: is_owner(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_owner() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT role = 'owner' FROM public.profiles WHERE id = auth.uid()
  $$;


ALTER FUNCTION public.is_owner() OWNER TO postgres;

--
-- Name: is_service_role(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_service_role() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT coalesce(auth.jwt() ->> 'role', '') = 'service_role'
  $$;


ALTER FUNCTION public.is_service_role() OWNER TO postgres;

--
-- Name: log_audit(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.log_audit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                                  BEGIN
                                                                                    IF TG_OP = 'INSERT' THEN
                                                                                        INSERT INTO audit_logs(table_name, record_id, action, new_data)
                                                                                            VALUES (TG_TABLE_NAME, NEW.id, 'INSERT', row_to_json(NEW));
                                                                                              ELSIF TG_OP = 'UPDATE' THEN
                                                                                                  INSERT INTO audit_logs(table_name, record_id, action, old_data, new_data)
                                                                                                      VALUES (TG_TABLE_NAME, NEW.id, 'UPDATE', row_to_json(OLD), row_to_json(NEW));
                                                                                                        ELSIF TG_OP = 'DELETE' THEN
                                                                                                            INSERT INTO audit_logs(table_name, record_id, action, old_data)
                                                                                                                VALUES (TG_TABLE_NAME, OLD.id, 'DELETE', row_to_json(OLD));
                                                                                                                  END IF;
                                                                                                                    RETURN NULL;
                                                                                                                    END;
                                                                                                                    $$;


ALTER FUNCTION public.log_audit() OWNER TO postgres;

--
-- Name: mark_lead_queued_once(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.mark_lead_queued_once() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
  BEGIN
    IF NEW.scheduled_send_at IS NOT NULL THEN NEW.queued_once := true; END IF;
      RETURN NEW;
      END $$;


ALTER FUNCTION public.mark_lead_queued_once() OWNER TO postgres;

--
-- Name: next_voucher_no(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.next_voucher_no(prefix text) RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                               SELECT prefix || '-' || to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YY') || '-' ||
                                                                                                        lpad(nextval('public.voucher_seq')::text, 5, '0');
                                                                                                        $$;


ALTER FUNCTION public.next_voucher_no(prefix text) OWNER TO postgres;

--
-- Name: notify_expiring_passports(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_expiring_passports() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                                                                                                                                                       DECLARE
                                                                                                                                                                                                                                                                                                                                                                                         p RECORD;
                                                                                                                                                                                                                                                                                                                                                                                           v_secret TEXT;
                                                                                                                                                                                                                                                                                                                                                                                           BEGIN
                                                                                                                                                                                                                                                                                                                                                                                             SELECT decrypted_secret INTO v_secret
                                                                                                                                                                                                                                                                                                                                                                                                 FROM vault.decrypted_secrets WHERE name = 'internal_secret';
                                                                                                                                                                                                                                                                                                                                                                                                   IF v_secret IS NULL THEN
                                                                                                                                                                                                                                                                                                                                                                                                       RAISE WARNING 'notify_expiring_passports: vault secret internal_secret not set — skipped';
                                                                                                                                                                                                                                                                                                                                                                                                           RETURN;
                                                                                                                                                                                                                                                                                                                                                                                                             END IF;

                                                                                                                                                                                                                                                                                                                                                                                                               FOR p IN
                                                                                                                                                                                                                                                                                                                                                                                                                   SELECT ps.passport_no, ps.expiry_date, c.full_name
                                                                                                                                                                                                                                                                                                                                                                                                                       FROM passports ps
                                                                                                                                                                                                                                                                                                                                                                                                                           LEFT JOIN candidates c ON c.id = ps.candidate_id
                                                                                                                                                                                                                                                                                                                                                                                                                               WHERE ps.expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
                                                                                                                                                                                                                                                                                                                                                                                                                                 LOOP
                                                                                                                                                                                                                                                                                                                                                                                                                                     PERFORM net.http_post(
                                                                                                                                                                                                                                                                                                                                                                                                                                           url := 'https://pfyjkcrswbmtqmwzkexr.supabase.co/functions/v1/send-notification',
                                                                                                                                                                                                                                                                                                                                                                                                                                                 headers := jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                                                                                                                                         'Content-Type', 'application/json',
                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'Authorization', 'Bearer ' || v_secret),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                       body := jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                                                                                                                                                               'type', 'passport_expiring',
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       'data', jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'candidate_name', COALESCE(p.full_name, 'Unknown'),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           'passport_no', p.passport_no,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     'expiry_date', p.expiry_date))
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         );
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           END LOOP;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           END;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           $$;


ALTER FUNCTION public.notify_expiring_passports() OWNER TO postgres;

--
-- Name: notify_overdue_invoices(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_overdue_invoices() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                   DECLARE
                                                                                                                                                                                                                                     inv RECORD;
                                                                                                                                                                                                                                       v_secret TEXT;
                                                                                                                                                                                                                                       BEGIN
                                                                                                                                                                                                                                         SELECT decrypted_secret INTO v_secret
                                                                                                                                                                                                                                             FROM vault.decrypted_secrets WHERE name = 'internal_secret';
                                                                                                                                                                                                                                               IF v_secret IS NULL THEN
                                                                                                                                                                                                                                                   RAISE WARNING 'notify_overdue_invoices: vault secret internal_secret not set — skipped';
                                                                                                                                                                                                                                                       RETURN;
                                                                                                                                                                                                                                                         END IF;

                                                                                                                                                                                                                                                           FOR inv IN
                                                                                                                                                                                                                                                               SELECT i.invoice_no, i.total, i.due_date, c.full_name
                                                                                                                                                                                                                                                                   FROM invoices i
                                                                                                                                                                                                                                                                       JOIN candidates c ON c.id = i.candidate_id
                                                                                                                                                                                                                                                                           WHERE i.status IN ('unpaid', 'partial')   -- partial invoices can be overdue too
                                                                                                                                                                                                                                                                                 AND i.due_date < CURRENT_DATE
                                                                                                                                                                                                                                                                                   LOOP
                                                                                                                                                                                                                                                                                       PERFORM net.http_post(
                                                                                                                                                                                                                                                                                             url := 'https://pfyjkcrswbmtqmwzkexr.supabase.co/functions/v1/send-notification',
                                                                                                                                                                                                                                                                                                   headers := jsonb_build_object(
                                                                                                                                                                                                                                                                                                           'Content-Type', 'application/json',
                                                                                                                                                                                                                                                                                                                   'Authorization', 'Bearer ' || v_secret),
                                                                                                                                                                                                                                                                                                                         body := jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                 'type', 'invoice_overdue',
                                                                                                                                                                                                                                                                                                                                         'data', jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                                   'invoice_no', inv.invoice_no,
                                                                                                                                                                                                                                                                                                                                                             'amount', inv.total,
                                                                                                                                                                                                                                                                                                                                                                       'due_date', inv.due_date,
                                                                                                                                                                                                                                                                                                                                                                                 'candidate_name', COALESCE(inv.full_name, '')))
                                                                                                                                                                                                                                                                                                                                                                                     );
                                                                                                                                                                                                                                                                                                                                                                                       END LOOP;
                                                                                                                                                                                                                                                                                                                                                                                       END;
                                                                                                                                                                                                                                                                                                                                                                                       $$;


ALTER FUNCTION public.notify_overdue_invoices() OWNER TO postgres;

--
-- Name: notify_payment_received(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_payment_received() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                       DECLARE
                                                         v_invoice_no TEXT;
                                                           v_candidate_name TEXT;
                                                             v_secret TEXT;
                                                             BEGIN
                                                               BEGIN
                                                                   SELECT decrypted_secret INTO v_secret
                                                                         FROM vault.decrypted_secrets WHERE name = 'internal_secret';

                                                                             IF v_secret IS NULL THEN
                                                                                   RAISE WARNING 'notify_payment_received: vault secret internal_secret not set — email skipped';
                                                                                         RETURN NEW;
                                                                                             END IF;

                                                                                                 SELECT i.invoice_no, c.full_name
                                                                                                       INTO v_invoice_no, v_candidate_name
                                                                                                             FROM invoices i JOIN candidates c ON c.id = i.candidate_id
                                                                                                                   WHERE i.id = NEW.invoice_id;

                                                                                                                       PERFORM net.http_post(
                                                                                                                             url := 'https://pfyjkcrswbmtqmwzkexr.supabase.co/functions/v1/send-notification',
                                                                                                                                   headers := jsonb_build_object(
                                                                                                                                           'Content-Type', 'application/json',
                                                                                                                                                   'Authorization', 'Bearer ' || v_secret),
                                                                                                                                                         body := jsonb_build_object(
                                                                                                                                                                 'type', 'payment_received',
                                                                                                                                                                         'data', jsonb_build_object(
                                                                                                                                                                                   'invoice_no', v_invoice_no,
                                                                                                                                                                                             'amount', NEW.amount,
                                                                                                                                                                                                       'receipt_no', COALESCE(NEW.receipt_no, ''),
                                                                                                                                                                                                                 'candidate_name', COALESCE(v_candidate_name, '')))
                                                                                                                                                                                                                     );
                                                                                                                                                                                                                       EXCEPTION WHEN OTHERS THEN
                                                                                                                                                                                                                           -- A notification problem must never roll back a real payment.
                                                                                                                                                                                                                               RAISE WARNING 'notify_payment_received failed: %', SQLERRM;
                                                                                                                                                                                                                                 END;
                                                                                                                                                                                                                                   RETURN NEW;
                                                                                                                                                                                                                                   END;
                                                                                                                                                                                                                                   $$;


ALTER FUNCTION public.notify_payment_received() OWNER TO postgres;

--
-- Name: notify_sub_agent(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_sub_agent() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_user uuid;
    v_title text;
      v_msg text;
      BEGIN
        BEGIN
            SELECT s.profile_id, left(c.full_name, 60) || ' (#' || left(c.id::text, 4) || ')',
                       concat_ws(' · ',
                                    'Stage: ' || replace(c.status::text, '_', ' '),
                                                 'Passport: ' || (SELECT replace(p.status::text, '_', ' ') FROM passports p
                                                                                WHERE p.candidate_id = c.id ORDER BY p.created_at DESC LIMIT 1),
                                                                                             'Visa: ' || (SELECT replace(coalesce(v.step_key, v.status::text), '_', ' ') FROM visa_applications v
                                                                                                                        WHERE v.candidate_id = c.id ORDER BY v.created_at DESC LIMIT 1))
                                                                                                                              INTO v_user, v_title, v_msg
                                                                                                                                    FROM candidates c JOIN sub_agents s ON s.id = c.sub_agent_id
                                                                                                                                         WHERE c.id = (CASE WHEN TG_TABLE_NAME = 'candidates' THEN to_jsonb(NEW)->>'id'
                                                                                                                                                                 ELSE to_jsonb(NEW)->>'candidate_id' END)::uuid;

                                                                                                                                                                     -- One change can update all three tables; send one notice per save.
                                                                                                                                                                         IF v_user IS NOT NULL AND v_user IS DISTINCT FROM auth.uid()
                                                                                                                                                                                AND NOT EXISTS (SELECT 1 FROM notifications n
                                                                                                                                                                                                        WHERE n.user_id = v_user AND n.title = v_title AND n.created_at = now()) THEN
                                                                                                                                                                                                              INSERT INTO notifications (user_id, title, message, type, is_read, created_at)
                                                                                                                                                                                                                    VALUES (v_user, v_title, v_msg, 'info', false, now());
                                                                                                                                                                                                                        END IF;
                                                                                                                                                                                                                          EXCEPTION WHEN OTHERS THEN
                                                                                                                                                                                                                              RAISE WARNING 'notify_sub_agent failed: %', SQLERRM;  -- never block the real change
                                                                                                                                                                                                                                END;
                                                                                                                                                                                                                                  RETURN NULL;
                                                                                                                                                                                                                                  END $$;


ALTER FUNCTION public.notify_sub_agent() OWNER TO postgres;

--
-- Name: owner_only_change(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.owner_only_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
                                                                                                    BEGIN
                                                                                                      IF auth.uid() IS NOT NULL AND coalesce(public.get_my_role()::text, '') <> 'owner' THEN
                                                                                                          RAISE EXCEPTION '%', TG_ARGV[0] USING ERRCODE = '42501';
                                                                                                            END IF;
                                                                                                              IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
                                                                                                                RETURN NEW;
                                                                                                                END $$;


ALTER FUNCTION public.owner_only_change() OWNER TO postgres;

--
-- Name: passport_handover_after(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.passport_handover_after() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                    DECLARE
                                      old_status text;
                                      BEGIN
                                        SELECT status::text INTO old_status FROM public.passports WHERE id = NEW.passport_id;
                                          IF NEW.to_holder = 'Embassy'
                                               AND old_status IN ('received','interview','medical','police_clearance','bmet','calling_list') THEN
                                                   UPDATE public.passports SET current_location = NEW.to_holder, status = 'visa_stamping'
                                                        WHERE id = NEW.passport_id;
                                                            INSERT INTO public.passport_workflow_logs (passport_id, from_status, to_status, note, changed_by)
                                                                VALUES (NEW.passport_id, old_status, 'visa_stamping', 'Handed to Embassy (' || NEW.receipt_no || ')', auth.uid());
                                                                  ELSE
                                                                      UPDATE public.passports SET current_location = NEW.to_holder WHERE id = NEW.passport_id;
                                                                        END IF;
                                                                          RETURN NULL;
                                                                          END $$;


ALTER FUNCTION public.passport_handover_after() OWNER TO postgres;

--
-- Name: passport_handover_before(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.passport_handover_before() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                      BEGIN
                        SELECT coalesce(nullif(p.current_location, ''), 'Office') INTO NEW.from_holder
                            FROM public.passports p WHERE p.id = NEW.passport_id FOR UPDATE;
                              NEW.receipt_no  := public.next_voucher_no('PH');
                                NEW.handed_at   := now();
                                  NEW.recorded_by := auth.uid();
                                    RETURN NEW;
                                    END $$;


ALTER FUNCTION public.passport_handover_before() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: payments; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.payments (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    invoice_id uuid,
    amount numeric(12,2) NOT NULL,
    method text DEFAULT 'cash'::text,
    reference text,
    received_by uuid,
    received_at timestamp with time zone DEFAULT now(),
    notes text,
    receipt_no text,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.payments OWNER TO postgres;

--
-- Name: payment_day(public.payments); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.payment_day(p public.payments) RETURNS date
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT COALESCE(
      NULLIF(to_jsonb(p) ->> 'payment_date', ''),
          NULLIF(to_jsonb(p) ->> 'paid_at', ''),
              NULLIF(to_jsonb(p) ->> 'received_at', ''),
                  NULLIF(to_jsonb(p) ->> 'paid_date', ''),
                      NULLIF(to_jsonb(p) ->> 'date', ''),
                          NULLIF(to_jsonb(p) ->> 'created_at', ''),
                              NULLIF(to_jsonb(p) ->> 'inserted_at', ''),
                                  CURRENT_DATE::text
                                    )::timestamptz::date;
                                    $$;


ALTER FUNCTION public.payment_day(p public.payments) OWNER TO postgres;

--
-- Name: post_agent_payroll(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.post_agent_payroll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                        DECLARE nm text;
                                                                                                                                                                                                                                                        BEGIN
                                                                                                                                                                                                                                                          IF NEW.status = 'paid' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
                                                                                                                                                                                                                                                              SELECT full_name INTO nm FROM public.sub_agents WHERE id = NEW.sub_agent_id;
                                                                                                                                                                                                                                                                  INSERT INTO public.expenses (date, category, description, amount, payment_method, source_type, source_id, payee_name)
                                                                                                                                                                                                                                                                      VALUES (COALESCE(NEW.paid_at::date, CURRENT_DATE), 'commission',
                                                                                                                                                                                                                                                                                  'Sub agent payroll - ' || COALESCE(nm, 'sub agent'),
                                                                                                                                                                                                                                                                                              COALESCE(NEW.net_amount, NEW.net_salary, 0), COALESCE(NEW.payment_method, 'cash'),
                                                                                                                                                                                                                                                                                                          'payroll', NEW.id, nm)
                                                                                                                                                                                                                                                                                                              ON CONFLICT (source_type, source_id) DO NOTHING;
                                                                                                                                                                                                                                                                                                                END IF;
                                                                                                                                                                                                                                                                                                                  RETURN NULL;
                                                                                                                                                                                                                                                                                                                  END $$;


ALTER FUNCTION public.post_agent_payroll() OWNER TO postgres;

--
-- Name: post_employee_payroll(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.post_employee_payroll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                      DECLARE nm text;
                                                                                                                                                                                      BEGIN
                                                                                                                                                                                        IF NEW.status = 'paid' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
                                                                                                                                                                                            SELECT name INTO nm FROM public.employees WHERE id = NEW.employee_id;
                                                                                                                                                                                                INSERT INTO public.expenses (date, category, description, amount, payment_method, source_type, source_id, payee_name)
                                                                                                                                                                                                    VALUES (COALESCE(NEW.payment_date, CURRENT_DATE), 'salary',
                                                                                                                                                                                                                'Salary - ' || COALESCE(nm, 'employee') || ' (' || NEW.month || '/' || NEW.year || ')',
                                                                                                                                                                                                                            COALESCE(NEW.net_salary, 0), COALESCE(NEW.payment_method, 'cash'),
                                                                                                                                                                                                                                        'employee_payroll', NEW.id, nm)
                                                                                                                                                                                                                                            ON CONFLICT (source_type, source_id) DO NOTHING;
                                                                                                                                                                                                                                              END IF;
                                                                                                                                                                                                                                                RETURN NULL;
                                                                                                                                                                                                                                                END $$;


ALTER FUNCTION public.post_employee_payroll() OWNER TO postgres;

--
-- Name: post_sub_agent_payout(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.post_sub_agent_payout() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                                                                                            DECLARE nm text;
                                                                                                                                                                                                                                                                                                                            BEGIN
                                                                                                                                                                                                                                                                                                                              SELECT full_name INTO nm FROM public.sub_agents WHERE id = NEW.sub_agent_id;
                                                                                                                                                                                                                                                                                                                                INSERT INTO public.expenses (date, category, description, amount, payment_method, source_type, source_id, payee_name)
                                                                                                                                                                                                                                                                                                                                  VALUES (COALESCE(NEW.paid_at::date, CURRENT_DATE), 'commission',
                                                                                                                                                                                                                                                                                                                                            'Commission payout - ' || COALESCE(nm, 'sub agent') || COALESCE(' (' || NULLIF(NEW.notes, '') || ')', ''),
                                                                                                                                                                                                                                                                                                                                                      NEW.amount, COALESCE(NEW.payment_method, 'cash'),
                                                                                                                                                                                                                                                                                                                                                                'sub_agent_payout', NEW.id, nm)
                                                                                                                                                                                                                                                                                                                                                                  ON CONFLICT (source_type, source_id) DO NOTHING;
                                                                                                                                                                                                                                                                                                                                                                    RETURN NULL;
                                                                                                                                                                                                                                                                                                                                                                    END $$;


ALTER FUNCTION public.post_sub_agent_payout() OWNER TO postgres;

--
-- Name: prevent_role_self_change(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.prevent_role_self_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  -- current_user is the role of the caller: 'authenticated'/'anon' for browser
    -- sessions; 'service_role' (API) or 'postgres' (SQL editor) are allowed.
      IF NEW.role IS DISTINCT FROM OLD.role
           AND current_user IN ('authenticated', 'anon') THEN
               RAISE EXCEPTION 'Changing a role is not allowed from a client session';
                 END IF;
                   RETURN NEW;
                   END;
                   $$;


ALTER FUNCTION public.prevent_role_self_change() OWNER TO postgres;

--
-- Name: recalc_invoice_status(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.recalc_invoice_status() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  inv_total  numeric;
    paid_total numeric;
    BEGIN
      -- Lock the invoice row so a concurrent payment insert on the same
        -- invoice has to wait for this transaction to finish first.
          SELECT total INTO inv_total
              FROM public.invoices
                  WHERE id = NEW.invoice_id
                      FOR UPDATE;

                        IF inv_total IS NULL THEN
                            RAISE EXCEPTION 'Invoice % not found', NEW.invoice_id;
                              END IF;

                                SELECT COALESCE(SUM(amount), 0) INTO paid_total
                                    FROM public.payments
                                        WHERE invoice_id = NEW.invoice_id;

                                          IF paid_total > inv_total + 0.01 THEN
                                              RAISE EXCEPTION 'Payment of % would exceed invoice total of % (already paid %)',
                                                    NEW.amount, inv_total, paid_total - NEW.amount;
                                                      END IF;

                                                        UPDATE public.invoices
                                                            SET status = CASE
                                                                  WHEN paid_total >= inv_total - 0.01 THEN 'paid'
                                                                        WHEN paid_total <= 0.01 THEN 'unpaid'
                                                                              ELSE 'partial'
                                                                                  END
                                                                                      WHERE id = NEW.invoice_id
                                                                                            AND status <> 'cancelled'; -- never resurrect a cancelled invoice

                                                                                              RETURN NEW;
                                                                                              END;
                                                                                              $$;


ALTER FUNCTION public.recalc_invoice_status() OWNER TO postgres;

--
-- Name: recycle_capture(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.recycle_capture() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                    DECLARE d jsonb := to_jsonb(OLD);
                    BEGIN
                      INSERT INTO public.recycle_bin (batch, table_name, row_data, label, deleted_by)
                        VALUES (txid_current(), TG_TABLE_NAME, d,
                                  coalesce(d->>'full_name', d->>'passport_no', d->>'company_name', d->>'name',
                                                     d->>'job_title', d->>'title', d->>'file_name', d->>'cheque_no', d->>'country'),
                                                               auth.uid());
                                                                 RETURN OLD;
                                                                 END $$;


ALTER FUNCTION public.recycle_capture() OWNER TO postgres;

--
-- Name: recycle_purge(bigint); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.recycle_purge(p_batch bigint) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


ALTER FUNCTION public.recycle_purge(p_batch bigint) OWNER TO postgres;

--
-- Name: recycle_restore(bigint); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.recycle_restore(p_batch bigint) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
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
                                                                                                                                                                                                                                                                                                                                       END $_$;


ALTER FUNCTION public.recycle_restore(p_batch bigint) OWNER TO postgres;

--
-- Name: refunds_before_write(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.refunds_before_write() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                                                                                                                                                DECLARE inv_paid numeric; already numeric;
                                                                                                                                                                                                                                                                                                                                                                                BEGIN
                                                                                                                                                                                                                                                                                                                                                                                  IF NEW.status = 'paid' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
                                                                                                                                                                                                                                                                                                                                                                                      -- A refund cannot exceed what was received on its invoice (minus earlier paid refunds).
                                                                                                                                                                                                                                                                                                                                                                                          IF NEW.invoice_id IS NOT NULL THEN
                                                                                                                                                                                                                                                                                                                                                                                                SELECT COALESCE(SUM(amount), 0) INTO inv_paid FROM public.payments WHERE invoice_id = NEW.invoice_id;
                                                                                                                                                                                                                                                                                                                                                                                                      SELECT COALESCE(SUM(amount), 0) INTO already FROM public.refunds
                                                                                                                                                                                                                                                                                                                                                                                                              WHERE invoice_id = NEW.invoice_id AND status = 'paid' AND id IS DISTINCT FROM NEW.id;
                                                                                                                                                                                                                                                                                                                                                                                                                    IF NEW.amount + already > inv_paid + 0.01 THEN
                                                                                                                                                                                                                                                                                                                                                                                                                            RAISE EXCEPTION 'Refund of % exceeds the % received on this invoice (already refunded %).',
                                                                                                                                                                                                                                                                                                                                                                                                                                      NEW.amount, inv_paid, already;
                                                                                                                                                                                                                                                                                                                                                                                                                                            END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                    IF NEW.voucher_no IS NULL THEN NEW.voucher_no := public.next_voucher_no('RV'); END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                        IF NEW.paid_at IS NULL THEN NEW.paid_at := now(); END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                          END IF;
                                                                                                                                                                                                                                                                                                                                                                                                                                                            RETURN NEW;
                                                                                                                                                                                                                                                                                                                                                                                                                                                            END $$;


ALTER FUNCTION public.refunds_before_write() OWNER TO postgres;

--
-- Name: refunds_candidate_match(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.refunds_candidate_match() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE inv_candidate uuid;
BEGIN
  IF NEW.invoice_id IS NOT NULL THEN
      SELECT candidate_id INTO inv_candidate FROM public.invoices WHERE id = NEW.invoice_id;
          IF NEW.candidate_id IS NULL THEN
                NEW.candidate_id := inv_candidate;
                    ELSIF inv_candidate IS DISTINCT FROM NEW.candidate_id THEN
                          RAISE EXCEPTION 'This invoice belongs to a different candidate. A refund can only be made against the same candidate''s own invoice.';
                              END IF;
                                END IF;
                                  RETURN NEW;
                                  END $$;


ALTER FUNCTION public.refunds_candidate_match() OWNER TO postgres;

--
-- Name: register_candidate(jsonb); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.register_candidate(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
        DECLARE
          k text := right(regexp_replace(coalesce(p->>'phone', ''), '[^0-9]', '', 'g'), 10);
            other record;
              new_id uuid;
              BEGIN
                PERFORM pg_advisory_xact_lock(hashtext(k));

                  SELECT id, full_name INTO other FROM candidates WHERE phone_key = k AND length(k) >= 8 LIMIT 1;

                    INSERT INTO candidates (
                        full_name, phone, email, nationality, address, date_of_birth, job_category_id, status,
                            trade_category, specific_role, experience, preferred_countries, passport_expiry, available_from,
                                education, languages, medical_certificate, trade_test, bmet_card, registration_note,
                                    source, consent_at, availability, last_confirmed_at, needs_review, review_note,
                                        utm_source, utm_medium, utm_campaign, heard_from)
                                          VALUES (
                                              p->>'full_name', p->>'phone', p->>'email', p->>'nationality', p->>'address',
                                                  (p->>'date_of_birth')::date,
                                                      (SELECT id FROM job_categories WHERE lower(name) = lower(p->>'job_category_name') LIMIT 1),
                                                          'new',
                                                              p->>'trade_category', p->>'specific_role', p->>'experience',
                                                                  ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'preferred_countries', '[]'::jsonb))),
                                                                      (p->>'passport_expiry')::date, (p->>'available_from')::date,
                                                                          p->>'education', p->>'languages', p->>'medical_certificate', p->>'trade_test', p->>'bmet_card',
                                                                              p->>'registration_note',
                                                                                  'website', now(), 'available', now(),
                                                                                      other.id IS NOT NULL,
                                                                                          CASE WHEN other.id IS NOT NULL THEN 'Same phone number as ' || coalesce(other.full_name, 'another candidate') END,
                                                                                              p->>'utm_source', p->>'utm_medium', p->>'utm_campaign', p->>'heard_from')
                                                                                                RETURNING id INTO new_id;

                                                                                                  IF coalesce(p->>'passport_no', '') <> '' THEN
                                                                                                      INSERT INTO candidate_private (candidate_id, passport_no) VALUES (new_id, p->>'passport_no');
                                                                                                        END IF;

                                                                                                          RETURN jsonb_build_object('id', new_id, 'duplicate', other.id IS NOT NULL);
                                                                                                          END $$;


ALTER FUNCTION public.register_candidate(p jsonb) OWNER TO postgres;

--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


ALTER FUNCTION public.rls_auto_enable() OWNER TO postgres;

--
-- Name: save_invoice_edit(uuid, date, text, jsonb); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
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


ALTER FUNCTION public.save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb) OWNER TO postgres;

--
-- Name: set_arrived_from_visa(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_arrived_from_visa() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                           BEGIN
                                             IF NEW.step_key = 'arrived' THEN
                                                 UPDATE public.candidates SET arrived_on = (now() AT TIME ZONE 'Asia/Dhaka')::date
                                                      WHERE id = NEW.candidate_id AND arrived_on IS NULL;
                                                        END IF;
                                                          RETURN NEW;
                                                          END $$;


ALTER FUNCTION public.set_arrived_from_visa() OWNER TO postgres;

--
-- Name: set_arrived_on(uuid, date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_arrived_on(p_candidate uuid, p_date date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                            BEGIN
                                                              IF coalesce(public.get_my_role()::text, '') NOT IN ('owner','manager','assistant') THEN
                                                                  RAISE EXCEPTION 'You cannot change the arrival date.';
                                                                    END IF;
                                                                      UPDATE public.candidates SET arrived_on = p_date WHERE id = p_candidate;
                                                                      END $$;


ALTER FUNCTION public.set_arrived_on(p_candidate uuid, p_date date) OWNER TO postgres;

--
-- Name: stamp_stage_changed(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.stamp_stage_changed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
                          BEGIN
                            IF NEW.status IS DISTINCT FROM OLD.status
                                 OR to_jsonb(NEW)->>'step_key' IS DISTINCT FROM to_jsonb(OLD)->>'step_key' THEN
                                     NEW.stage_changed_at := now();
                                       END IF;
                                         RETURN NEW;
                                         END $$;


ALTER FUNCTION public.stamp_stage_changed() OWNER TO postgres;

--
-- Name: sub_agent_names(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sub_agent_names() RETURNS TABLE(id uuid, full_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                    SELECT s.id, s.full_name::text FROM public.sub_agents s
                                                                                                                                                                                      WHERE public.get_my_role() IN ('owner','manager','assistant') OR s.profile_id = auth.uid()
                                                                                                                                                                                        ORDER BY s.full_name
                                                                                                                                                                                        $$;


ALTER FUNCTION public.sub_agent_names() OWNER TO postgres;

--
-- Name: sub_agent_visa_progress(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sub_agent_visa_progress(p_candidate uuid) RETURNS TABLE(id uuid, country text, visa_type text, status text, step_key text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                          SELECT v.id, v.country::text, v.visa_type::text, v.status::text, v.step_key
                                            FROM visa_applications v
                                              JOIN candidates c ON c.id = v.candidate_id
                                                JOIN sub_agents s ON s.id = c.sub_agent_id
                                                  WHERE v.candidate_id = p_candidate AND s.profile_id = auth.uid() AND get_my_role() = 'agent'
                                                    ORDER BY v.created_at DESC
                                                    $$;


ALTER FUNCTION public.sub_agent_visa_progress(p_candidate uuid) OWNER TO postgres;

--
-- Name: sync_candidate_passport_expiry(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_candidate_passport_expiry() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                  BEGIN
                                                                                                                                                                    IF NEW.candidate_id IS NOT NULL AND NEW.expiry_date IS NOT NULL THEN
                                                                                                                                                                        UPDATE candidates SET passport_expiry = NEW.expiry_date::date
                                                                                                                                                                             WHERE id = NEW.candidate_id
                                                                                                                                                                                    AND (passport_expiry IS NULL OR passport_expiry < NEW.expiry_date::date);
                                                                                                                                                                                      END IF;
                                                                                                                                                                                        RETURN NEW;
                                                                                                                                                                                        END $$;


ALTER FUNCTION public.sync_candidate_passport_expiry() OWNER TO postgres;

--
-- Name: sync_candidate_status(uuid, text, boolean); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_candidate_status(p_id uuid, p_target text, p_correct boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
      DECLARE cur text;
      BEGIN
        IF p_id IS NULL OR p_target IS NULL THEN RETURN; END IF;
          SELECT coalesce(status::text, 'new') INTO cur FROM candidates WHERE id = p_id FOR UPDATE;
            IF NOT FOUND OR cur IN ('cancelled', 'placed') OR cur = p_target THEN RETURN; END IF;

              IF candidate_stage_rank(p_target) > candidate_stage_rank(cur)
                   OR (p_correct AND cur IN ('visa_applied', 'visa_approved')) THEN
                       EXECUTE format('UPDATE candidates SET status = %L WHERE id = %L', p_target, p_id);
                         END IF;
                         END $$;


ALTER FUNCTION public.sync_candidate_status(p_id uuid, p_target text, p_correct boolean) OWNER TO postgres;

--
-- Name: sync_from_passport(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_from_passport() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                                                                                                                                                                                                                                                                                                                                                                                      BEGIN
                                                                                                                                                                                                                                                                                                                                                                                        PERFORM sync_candidate_status(NEW.candidate_id, CASE NEW.status::text
                                                                                                                                                                                                                                                                                                                                                                                              WHEN 'interview'        THEN 'interview'
                                                                                                                                                                                                                                                                                                                                                                                                    WHEN 'medical'          THEN 'medical'
                                                                                                                                                                                                                                                                                                                                                                                                          WHEN 'police_clearance' THEN 'documents'
                                                                                                                                                                                                                                                                                                                                                                                                                WHEN 'bmet'             THEN 'documents'
                                                                                                                                                                                                                                                                                                                                                                                                                      WHEN 'calling_list'     THEN 'documents'
                                                                                                                                                                                                                                                                                                                                                                                                                            WHEN 'visa_stamping'    THEN 'visa_applied'
                                                                                                                                                                                                                                                                                                                                                                                                                                  WHEN 'mofa'             THEN 'visa_applied'
                                                                                                                                                                                                                                                                                                                                                                                                                                        WHEN 'traveling'        THEN 'traveling'
                                                                                                                                                                                                                                                                                                                                                                                                                                            END, false);
                                                                                                                                                                                                                                                                                                                                                                                                                                              RETURN NULL;
                                                                                                                                                                                                                                                                                                                                                                                                                                              END $$;


ALTER FUNCTION public.sync_from_passport() OWNER TO postgres;

--
-- Name: sync_from_visa(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_from_visa() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                         DECLARE
                           cid uuid;
                             target text;
                               stage text;
                                 cur text;
                                   stages text[] := ARRAY['received','interview','medical','police_clearance','bmet',
                                                           'calling_list','visa_stamping','mofa','traveling'];
                                                           BEGIN
                                                             IF TG_OP = 'DELETE' THEN cid := OLD.candidate_id; ELSE cid := NEW.candidate_id; END IF;

                                                               -- The furthest point reached by any of this candidate's applications.
                                                                 SELECT CASE
                                                                            WHEN bool_or(step_key = 'arrived')  THEN 'placed'
                                                                                       WHEN bool_or(step_key = 'departed') THEN 'traveling'
                                                                                                  WHEN bool_or(status::text = 'approved') THEN 'visa_approved'
                                                                                                             WHEN bool_or(status::text IN ('submitted','in_review','at_embassy')) THEN 'visa_applied'
                                                                                                                        WHEN count(*) > 0 THEN 'documents'
                                                                                                                                 END
                                                                                                                                     INTO target
                                                                                                                                         FROM visa_applications
                                                                                                                                            WHERE candidate_id = cid AND status::text <> 'rejected';

                                                                                                                                              -- Every application rejected: back to documents.
                                                                                                                                                IF target IS NULL AND TG_OP <> 'DELETE' AND NEW.status::text = 'rejected' THEN
                                                                                                                                                    target := 'documents';
                                                                                                                                                      END IF;

                                                                                                                                                        PERFORM sync_candidate_status(cid, target, true);

                                                                                                                                                          -- Move the linked passport forward to match the visa step.
                                                                                                                                                            IF TG_OP <> 'DELETE' AND NEW.passport_id IS NOT NULL AND NEW.status::text <> 'rejected'
                                                                                                                                                                 AND (TG_OP = 'INSERT' OR NEW.step_key IS DISTINCT FROM OLD.step_key) THEN
                                                                                                                                                                     stage := CASE NEW.step_key
                                                                                                                                                                                    WHEN 'medical'  THEN 'medical'
                                                                                                                                                                                                   WHEN 'police'   THEN 'police_clearance'
                                                                                                                                                                                                                  WHEN 'bmet'     THEN 'bmet'
                                                                                                                                                                                                                                 WHEN 'stamping' THEN 'visa_stamping'
                                                                                                                                                                                                                                                WHEN 'departed' THEN 'traveling'
                                                                                                                                                                                                                                                             END;
                                                                                                                                                                                                                                                                 IF stage IS NOT NULL THEN
                                                                                                                                                                                                                                                                       SELECT status::text INTO cur FROM passports
                                                                                                                                                                                                                                                                              WHERE id = NEW.passport_id AND candidate_id = NEW.candidate_id FOR UPDATE;
                                                                                                                                                                                                                                                                                    IF FOUND AND coalesce(cur, 'received') NOT IN ('returned', 'cancelled')
                                                                                                                                                                                                                                                                                             AND array_position(stages, stage) > coalesce(array_position(stages, cur), 0) THEN
                                                                                                                                                                                                                                                                                                     EXECUTE format('UPDATE passports SET status = %L WHERE id = %L', stage, NEW.passport_id);
                                                                                                                                                                                                                                                                                                             IF auth.uid() IS NOT NULL THEN
                                                                                                                                                                                                                                                                                                                       EXECUTE format(
                                                                                                                                                                                                                                                                                                                                   'INSERT INTO passport_workflow_logs (passport_id, from_status, to_status, note, changed_by)
                                                                                                                                                                                                                                                                                                                                                VALUES (%L, %L, %L, %L, %L)',
                                                                                                                                                                                                                                                                                                                                                            NEW.passport_id, cur, stage, 'Updated from visa application', auth.uid());
                                                                                                                                                                                                                                                                                                                                                                    END IF;
                                                                                                                                                                                                                                                                                                                                                                          END IF;
                                                                                                                                                                                                                                                                                                                                                                              END IF;
                                                                                                                                                                                                                                                                                                                                                                                END IF;

                                                                                                                                                                                                                                                                                                                                                                                  RETURN NULL;
                                                                                                                                                                                                                                                                                                                                                                                  END $$;


ALTER FUNCTION public.sync_from_visa() OWNER TO postgres;

--
-- Name: terms_mark_signed(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.terms_mark_signed(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
                    BEGIN
                      IF coalesce(public.get_my_role()::text, '') NOT IN ('owner','manager') THEN
                          RAISE EXCEPTION 'Only the owner or a manager can mark a sheet as signed.';
                            END IF;
                              UPDATE public.candidate_terms SET signed_at = now(), signed_by = auth.uid() WHERE id = p_id AND signed_at IS NULL;
                              END $$;


ALTER FUNCTION public.terms_mark_signed(p_id uuid) OWNER TO postgres;

--
-- Name: touch_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                        BEGIN
                                                                          NEW.updated_at = now();
                                                                            RETURN NEW;
                                                                            END;
                                                                            $$;


ALTER FUNCTION public.touch_updated_at() OWNER TO postgres;

--
-- Name: update_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.update_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  BEGIN
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    NEW.updated_at = NOW();
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      RETURN NEW;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      END;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      $$;


ALTER FUNCTION public.update_updated_at() OWNER TO postgres;

--
-- Name: update_vendor_balance(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.update_vendor_balance() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                                                                    BEGIN
                                                                      IF TG_OP = 'INSERT' AND NEW.vendor_id IS NOT NULL THEN
                                                                          UPDATE vendors SET balance = balance + NEW.amount WHERE id = NEW.vendor_id;
                                                                            ELSIF TG_OP = 'DELETE' AND OLD.vendor_id IS NOT NULL THEN
                                                                                UPDATE vendors SET balance = balance - OLD.amount WHERE id = OLD.vendor_id;
                                                                                  ELSIF TG_OP = 'UPDATE' THEN
                                                                                      IF OLD.vendor_id IS NOT NULL THEN UPDATE vendors SET balance = balance - OLD.amount WHERE id = OLD.vendor_id; END IF;
                                                                                          IF NEW.vendor_id IS NOT NULL THEN UPDATE vendors SET balance = balance + NEW.amount WHERE id = NEW.vendor_id; END IF;
                                                                                            END IF;
                                                                                              RETURN COALESCE(NEW, OLD);
                                                                                              END;
                                                                                              $$;


ALTER FUNCTION public.update_vendor_balance() OWNER TO postgres;

--
-- Name: user_role(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.user_role() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid()
  $$;


ALTER FUNCTION public.user_role() OWNER TO postgres;

--
-- Name: vendor_bills_guard(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.vendor_bills_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


ALTER FUNCTION public.vendor_bills_guard() OWNER TO postgres;

--
-- Name: agent_commissions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.agent_commissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    agent_id uuid NOT NULL,
    employer_id uuid NOT NULL,
    rate_per_worker numeric(14,2) NOT NULL,
    workers integer NOT NULL,
    amount numeric(14,2) GENERATED ALWAYS AS ((rate_per_worker * (workers)::numeric)) STORED,
    due_date date NOT NULL,
    notes text,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_commissions_rate_per_worker_check CHECK ((rate_per_worker > (0)::numeric)),
    CONSTRAINT agent_commissions_workers_check CHECK ((workers > 0))
);


ALTER TABLE public.agent_commissions OWNER TO postgres;

--
-- Name: agent_payouts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.agent_payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    commission_id uuid NOT NULL,
    amount numeric(14,2) NOT NULL,
    payment_method text DEFAULT 'cash'::text NOT NULL,
    notes text,
    paid_by uuid DEFAULT auth.uid(),
    paid_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_payouts_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT agent_payouts_payment_method_check CHECK ((payment_method = ANY (ARRAY['cash'::text, 'bank'::text, 'mobile'::text])))
);


ALTER TABLE public.agent_payouts OWNER TO postgres;

--
-- Name: agents; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.agents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    country text,
    corridor text,
    contact_name text,
    contact_phone text,
    contact_email text,
    registry_status text DEFAULT 'pending'::text NOT NULL,
    address_type text DEFAULT 'unknown'::text NOT NULL,
    chain_depth text DEFAULT 'direct'::text NOT NULL,
    years_active numeric,
    status text DEFAULT 'active'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid
);


ALTER TABLE public.agents OWNER TO postgres;

--
-- Name: arrival_followups; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.arrival_followups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    candidate_id uuid NOT NULL,
    day integer NOT NULL,
    outcome text NOT NULL,
    salary text,
    contract_same text,
    has_passport text,
    note text,
    done_by uuid DEFAULT auth.uid(),
    contacted_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    CONSTRAINT arrival_followups_contract_same_check CHECK ((contract_same = ANY (ARRAY['yes'::text, 'no'::text]))),
    CONSTRAINT arrival_followups_day_check CHECK ((day = ANY (ARRAY[7, 30, 90]))),
    CONSTRAINT arrival_followups_has_passport_check CHECK ((has_passport = ANY (ARRAY['yes'::text, 'no'::text]))),
    CONSTRAINT arrival_followups_outcome_check CHECK ((outcome = ANY (ARRAY['ok'::text, 'problem'::text, 'no_answer'::text]))),
    CONSTRAINT arrival_followups_salary_check CHECK ((salary = ANY (ARRAY['yes'::text, 'no'::text, 'not_due'::text])))
);


ALTER TABLE public.arrival_followups OWNER TO postgres;

--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    action text NOT NULL,
    table_name text NOT NULL,
    record_id uuid,
    old_values jsonb,
    new_values jsonb,
    ip_address text,
    created_at timestamp with time zone DEFAULT now(),
    old_data jsonb,
    new_data jsonb,
    changed_by uuid
);


ALTER TABLE public.audit_logs OWNER TO postgres;

--
-- Name: candidate_checklist; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.candidate_checklist (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    visa_id uuid NOT NULL,
    item_id uuid NOT NULL,
    status text DEFAULT 'missing'::text NOT NULL,
    note text,
    document_id uuid,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT candidate_checklist_status_check CHECK ((status = ANY (ARRAY['missing'::text, 'received'::text, 'checked'::text, 'returned'::text])))
);


ALTER TABLE public.candidate_checklist OWNER TO postgres;

--
-- Name: candidate_documents; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.candidate_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    candidate_id uuid,
    name text NOT NULL,
    type text NOT NULL,
    storage_path text NOT NULL,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.candidate_documents OWNER TO postgres;

--
-- Name: candidate_private; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.candidate_private (
    candidate_id uuid NOT NULL,
    passport_no text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.candidate_private OWNER TO postgres;

--
-- Name: candidate_status_links; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.candidate_status_links (
    candidate_id uuid NOT NULL,
    token uuid DEFAULT gen_random_uuid() NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    fail_count integer DEFAULT 0 NOT NULL
);


ALTER TABLE public.candidate_status_links OWNER TO postgres;

--
-- Name: candidate_terms; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.candidate_terms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    candidate_id uuid NOT NULL,
    details jsonb NOT NULL,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    signed_at timestamp with time zone,
    signed_by uuid
);


ALTER TABLE public.candidate_terms OWNER TO postgres;

--
-- Name: candidates; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.candidates (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    full_name text NOT NULL,
    phone text,
    nationality text DEFAULT 'Bangladeshi'::text,
    address text,
    date_of_birth date,
    sub_agent_id uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    name text,
    status text DEFAULT 'new'::text,
    job_category_id uuid,
    archived_at timestamp with time zone,
    email text,
    trade_category text,
    specific_role text,
    experience text,
    preferred_countries text[] DEFAULT '{}'::text[] NOT NULL,
    passport_expiry date,
    available_from date,
    education text,
    languages text,
    medical_certificate text,
    trade_test text,
    bmet_card text,
    registration_note text,
    source text,
    consent_at timestamp with time zone,
    availability text,
    last_confirmed_at timestamp with time zone,
    needs_review boolean DEFAULT false NOT NULL,
    review_note text,
    phone_key text GENERATED ALWAYS AS ("right"(regexp_replace(translate(phone, '০১২৩৪৫৬৭৮৯'::text, '0123456789'::text), '[^0-9]'::text, ''::text, 'g'::text), 10)) STORED,
    owner_assigned boolean DEFAULT false NOT NULL,
    utm_source text,
    utm_medium text,
    utm_campaign text,
    heard_from text,
    arrived_on date,
    current_location text,
    CONSTRAINT candidates_availability_check CHECK (((availability IS NULL) OR (availability = ANY (ARRAY['available'::text, 'not_now'::text, 'unavailable'::text]))))
);


ALTER TABLE public.candidates OWNER TO postgres;

--
-- Name: checklist_items; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.checklist_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    country text,
    job_category_id uuid,
    needed_by text,
    sort_order integer DEFAULT 100 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checklist_items_name_check CHECK ((btrim(name) <> ''::text))
);


ALTER TABLE public.checklist_items OWNER TO postgres;

--
-- Name: cheques; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.cheques (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cheque_no text NOT NULL,
    type text NOT NULL,
    party_name text NOT NULL,
    bank_name text,
    amount numeric(12,2) NOT NULL,
    issue_date date,
    due_date date NOT NULL,
    status text DEFAULT 'pending'::text,
    candidate_id uuid,
    agent_id uuid,
    invoice_id uuid,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    reason_category text,
    reason text,
    linked_type text,
    linked_id uuid,
    cleared_at timestamp with time zone,
    bill_id uuid,
    vendor_id uuid,
    CONSTRAINT cheques_reason_required CHECK (((reason IS NOT NULL) AND (btrim(reason) <> ''::text) AND (reason_category IS NOT NULL)))
);


ALTER TABLE public.cheques OWNER TO postgres;

--
-- Name: country_holidays; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.country_holidays (
    id bigint NOT NULL,
    country text NOT NULL,
    holiday_date date NOT NULL,
    name text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.country_holidays OWNER TO postgres;

--
-- Name: country_holidays_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.country_holidays_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.country_holidays_id_seq OWNER TO postgres;

--
-- Name: country_holidays_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.country_holidays_id_seq OWNED BY public.country_holidays.id;


--
-- Name: employee_payroll; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.employee_payroll (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id uuid,
    month integer NOT NULL,
    year integer NOT NULL,
    basic_salary numeric(12,2) DEFAULT 0,
    bonus numeric(12,2) DEFAULT 0,
    deduction numeric(12,2) DEFAULT 0,
    net_salary numeric(12,2),
    payment_method text DEFAULT 'cash'::text,
    payment_date date,
    status text DEFAULT 'pending'::text,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT employee_payroll_month_check CHECK (((month >= 1) AND (month <= 12))),
    CONSTRAINT employee_payroll_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text])))
);


ALTER TABLE public.employee_payroll OWNER TO postgres;

--
-- Name: employees; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.employees (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    role text NOT NULL,
    phone text,
    email text,
    join_date date,
    basic_salary numeric(12,2) DEFAULT 0,
    status text DEFAULT 'active'::text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT employees_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))
);


ALTER TABLE public.employees OWNER TO postgres;

--
-- Name: employer_jobs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.employer_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employer_id uuid NOT NULL,
    job_title text NOT NULL,
    workers_needed integer NOT NULL,
    salary text,
    contract_months integer,
    deadline date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employer_jobs_workers_needed_check CHECK ((workers_needed > 0))
);


ALTER TABLE public.employer_jobs OWNER TO postgres;

--
-- Name: employer_lead_activities; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.employer_lead_activities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    lead_id uuid NOT NULL,
    kind text NOT NULL,
    summary text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    body text,
    mailbox text DEFAULT 'primary'::text NOT NULL,
    CONSTRAINT employer_lead_activities_kind_chk CHECK ((kind = ANY (ARRAY['note'::text, 'email_sent'::text, 'reply'::text, 'whatsapp_opened'::text, 'call'::text, 'stage_change'::text, 'vetting'::text, 'converted'::text])))
);


ALTER TABLE public.employer_lead_activities OWNER TO postgres;

--
-- Name: employer_leads; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.employer_leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_name text NOT NULL,
    country text,
    industry text,
    website text,
    source_type text DEFAULT 'other'::text NOT NULL,
    source_url text,
    contact_name text,
    contact_role text,
    contact_email text,
    contact_phone text,
    roles_needed text,
    stage text DEFAULT 'new'::text NOT NULL,
    next_follow_up date,
    first_contacted_at timestamp with time zone,
    last_contacted_at timestamp with time zone,
    registry_checked boolean DEFAULT false NOT NULL,
    address_type text DEFAULT 'unknown'::text NOT NULL,
    vetting_status text DEFAULT 'pending'::text NOT NULL,
    vetting_notes text,
    do_not_contact boolean DEFAULT false NOT NULL,
    converted_employer_id uuid,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    draft_subject text,
    draft_body text,
    email_bounced boolean DEFAULT false NOT NULL,
    email_bounced_at timestamp with time zone,
    scheduled_send_at timestamp with time zone,
    scheduled_subject text,
    scheduled_body text,
    scheduled_by uuid,
    auto_vetted boolean DEFAULT false NOT NULL,
    auto_follow_up_off boolean DEFAULT false NOT NULL,
    auto_follow_up_attempts integer DEFAULT 0 NOT NULL,
    consent_on_record boolean DEFAULT false NOT NULL,
    queued_once boolean DEFAULT false NOT NULL,
    cc_email text,
    sender_mailbox text,
    CONSTRAINT employer_leads_address_chk CHECK ((address_type = ANY (ARRAY['commercial'::text, 'residential'::text, 'unknown'::text]))),
    CONSTRAINT employer_leads_source_chk CHECK ((source_type = ANY (ARRAY['registry'::text, 'job_board'::text, 'referral'::text, 'event'::text, 'website'::text, 'other'::text]))),
    CONSTRAINT employer_leads_stage_chk CHECK ((stage = ANY (ARRAY['new'::text, 'researching'::text, 'vetted'::text, 'contacted'::text, 'replied'::text, 'negotiating'::text, 'won'::text, 'lost'::text]))),
    CONSTRAINT employer_leads_vetting_chk CHECK ((vetting_status = ANY (ARRAY['pending'::text, 'passed'::text, 'hold'::text, 'refused'::text])))
);


ALTER TABLE public.employer_leads OWNER TO postgres;

--
-- Name: employers; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.employers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_name text NOT NULL,
    country text,
    industry text,
    contact_name text,
    contact_phone text,
    contact_email text,
    contract_status text DEFAULT 'prospect'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    agent_id uuid,
    owner_direct boolean DEFAULT false NOT NULL,
    CONSTRAINT employers_one_source CHECK ((NOT (owner_direct AND (agent_id IS NOT NULL))))
);


ALTER TABLE public.employers OWNER TO postgres;

--
-- Name: expenses; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.expenses (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    category text NOT NULL,
    amount numeric(12,2) NOT NULL,
    vendor_id uuid,
    description text,
    date date DEFAULT CURRENT_DATE,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    payment_method text DEFAULT 'cash'::text,
    reference_no text,
    source_type text,
    source_id uuid,
    voucher_no text,
    payee_name text,
    bill_id uuid,
    candidate_id uuid
);


ALTER TABLE public.expenses OWNER TO postgres;

--
-- Name: invoice_items; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.invoice_items (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    invoice_id uuid,
    description text NOT NULL,
    quantity numeric(8,2) DEFAULT 1,
    unit_price numeric(12,2) DEFAULT 0,
    total numeric(12,2) DEFAULT 0
);


ALTER TABLE public.invoice_items OWNER TO postgres;

--
-- Name: invoices; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.invoices (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    invoice_no text NOT NULL,
    candidate_id uuid,
    sub_agent_id uuid,
    subtotal numeric(12,2) DEFAULT 0,
    tax numeric(12,2) DEFAULT 0,
    discount numeric(12,2) DEFAULT 0,
    total numeric(12,2) DEFAULT 0,
    status text DEFAULT 'unpaid'::text,
    due_date date,
    notes text,
    created_by uuid,
    issued_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    cancelled_at timestamp with time zone,
    cancel_reason text,
    receipt_no text,
    invoice_number text,
    verify_token uuid DEFAULT gen_random_uuid() NOT NULL,
    CONSTRAINT invoices_status_check CHECK ((status = ANY (ARRAY['unpaid'::text, 'partial'::text, 'paid'::text, 'cancelled'::text, 'refunded'::text])))
);


ALTER TABLE public.invoices OWNER TO postgres;

--
-- Name: job_categories; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.job_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    icon text,
    description text,
    color text DEFAULT 'bg-slate-500/15 text-slate-400'::text,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    group_name text
);


ALTER TABLE public.job_categories OWNER TO postgres;

--
-- Name: loan_repayments; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.loan_repayments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    loan_id uuid,
    amount numeric(12,2) NOT NULL,
    paid_date date DEFAULT CURRENT_DATE NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.loan_repayments OWNER TO postgres;

--
-- Name: loans; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.loans (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    sub_agent_id uuid,
    amount numeric(12,2) NOT NULL,
    balance numeric(12,2) DEFAULT 0,
    reason text,
    issued_at timestamp with time zone DEFAULT now(),
    created_by uuid,
    due_date date,
    purpose text,
    issued_date date DEFAULT CURRENT_DATE,
    notes text,
    status text DEFAULT 'active'::text,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.loans OWNER TO postgres;

--
-- Name: receipt_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.receipt_seq
    START WITH 1001
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.receipt_seq OWNER TO postgres;

--
-- Name: money_receipts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.money_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    receipt_no text DEFAULT ('RCP-'::text || (nextval('public.receipt_seq'::regclass))::text) NOT NULL,
    invoice_id uuid,
    candidate_id uuid,
    amount numeric(12,2) NOT NULL,
    received_date date DEFAULT CURRENT_DATE NOT NULL,
    payment_method text DEFAULT 'cash'::text,
    reference_no text,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.money_receipts OWNER TO postgres;

--
-- Name: notifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.notifications (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    title text NOT NULL,
    message text NOT NULL,
    type text DEFAULT 'info'::text,
    is_read boolean DEFAULT false,
    link text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT notifications_type_check CHECK ((type = ANY (ARRAY['info'::text, 'warning'::text, 'success'::text, 'error'::text])))
);


ALTER TABLE public.notifications OWNER TO postgres;

--
-- Name: passport_handovers; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.passport_handovers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    passport_id uuid NOT NULL,
    receipt_no text NOT NULL,
    from_holder text NOT NULL,
    to_holder text NOT NULL,
    given_by text NOT NULL,
    received_by text NOT NULL,
    receiver_phone text,
    note text,
    handed_at timestamp with time zone DEFAULT now() NOT NULL,
    recorded_by uuid,
    CONSTRAINT passport_handovers_given_by_check CHECK ((btrim(given_by) <> ''::text)),
    CONSTRAINT passport_handovers_received_by_check CHECK ((btrim(received_by) <> ''::text)),
    CONSTRAINT passport_handovers_to_holder_check CHECK ((to_holder = ANY (ARRAY['Office'::text, 'Embassy'::text, 'Sub Agent'::text, 'Candidate'::text, 'Other'::text])))
);


ALTER TABLE public.passport_handovers OWNER TO postgres;

--
-- Name: passport_workflow_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.passport_workflow_logs (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    passport_id uuid,
    from_status text,
    to_status text NOT NULL,
    note text,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.passport_workflow_logs OWNER TO postgres;

--
-- Name: passports; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.passports (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    candidate_id uuid,
    passport_no text NOT NULL,
    issue_date date,
    expiry_date date,
    place_of_issue text,
    status text DEFAULT 'received'::text,
    current_location text DEFAULT 'office'::text,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    full_name text,
    dob date,
    issue_country text,
    stage_changed_at timestamp with time zone DEFAULT now(),
    CONSTRAINT passports_status_check CHECK ((status = ANY (ARRAY['received'::text, 'interview'::text, 'medical'::text, 'police_clearance'::text, 'bmet'::text, 'calling_list'::text, 'visa_stamping'::text, 'mofa'::text, 'traveling'::text, 'returned'::text, 'cancelled'::text])))
);


ALTER TABLE public.passports OWNER TO postgres;

--
-- Name: payroll; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.payroll (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    sub_agent_id uuid,
    period_start date NOT NULL,
    period_end date NOT NULL,
    base_amount numeric(12,2) DEFAULT 0,
    commission_amount numeric(12,2) DEFAULT 0,
    deductions numeric(12,2) DEFAULT 0,
    net_amount numeric(12,2) DEFAULT 0,
    status text DEFAULT 'pending'::text,
    paid_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    net_salary numeric(12,2),
    basic_salary numeric(12,2) DEFAULT 0,
    allowance numeric(12,2) DEFAULT 0,
    overtime numeric(12,2) DEFAULT 0,
    payment_method text DEFAULT 'cash'::text,
    bonus numeric(12,2) DEFAULT 0,
    deduction numeric(12,2) DEFAULT 0,
    payment_date date,
    notes text,
    CONSTRAINT payroll_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text])))
);


ALTER TABLE public.payroll OWNER TO postgres;

--
-- Name: profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    full_name text NOT NULL,
    phone text,
    role text DEFAULT 'agent'::text NOT NULL,
    avatar_url text,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT profiles_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text, 'agent'::text, 'assistant'::text, 'client'::text])))
);


ALTER TABLE public.profiles OWNER TO postgres;

--
-- Name: TABLE profiles; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public.profiles IS 'User profile rows. No client-facing DELETE policy is defined — deletion is handled only by the service role on account removal. This is intentional, not an omission.';


--
-- Name: recycle_bin; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.recycle_bin (
    id bigint NOT NULL,
    batch bigint NOT NULL,
    table_name text NOT NULL,
    row_data jsonb NOT NULL,
    label text,
    deleted_by uuid,
    deleted_at timestamp with time zone DEFAULT now() NOT NULL,
    restored_at timestamp with time zone,
    restored_by uuid
);


ALTER TABLE public.recycle_bin OWNER TO postgres;

--
-- Name: recycle_bin_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

ALTER TABLE public.recycle_bin ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.recycle_bin_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: refunds; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.refunds (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    invoice_id uuid,
    amount numeric(12,2) NOT NULL,
    reason text,
    refunded_by uuid,
    refunded_at timestamp with time zone DEFAULT now(),
    refund_date date DEFAULT CURRENT_DATE,
    payment_method text DEFAULT 'cash'::text,
    candidate_id uuid,
    status text DEFAULT 'pending'::text,
    created_at timestamp with time zone DEFAULT now(),
    voucher_no text,
    paid_at timestamp with time zone,
    CONSTRAINT refunds_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'paid'::text])))
);


ALTER TABLE public.refunds OWNER TO postgres;

--
-- Name: sub_agent_payouts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.sub_agent_payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sub_agent_id uuid,
    amount numeric NOT NULL,
    notes text,
    paid_by uuid,
    paid_at timestamp with time zone DEFAULT now(),
    payment_method text DEFAULT 'cash'::text
);


ALTER TABLE public.sub_agent_payouts OWNER TO postgres;

--
-- Name: sub_agents; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.sub_agents (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    profile_id uuid,
    company text,
    trade_license text,
    commission_rate numeric(5,2) DEFAULT 0,
    commission_type text DEFAULT 'percentage'::text,
    balance numeric(12,2) DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    full_name text,
    phone text,
    email text,
    CONSTRAINT agents_commission_type_check CHECK ((commission_type = ANY (ARRAY['percentage'::text, 'flat'::text])))
);


ALTER TABLE public.sub_agents OWNER TO postgres;

--
-- Name: vendors; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.vendors (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    name text NOT NULL,
    type text,
    phone text,
    email text,
    address text,
    balance numeric(12,2) DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    category text DEFAULT 'general'::text,
    notes text
);


ALTER TABLE public.vendors OWNER TO postgres;

--
-- Name: vendor_balances; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.vendor_balances WITH (security_invoker='on') AS
 SELECT v.id,
    v.name,
    v.phone,
    v.email,
    v.address,
    v.category,
    v.notes,
    v.created_at,
    COALESCE(sum(vt.amount), (0)::numeric) AS total_spent
   FROM (public.vendors v
     LEFT JOIN public.expenses vt ON ((vt.vendor_id = v.id)))
  GROUP BY v.id, v.name, v.phone, v.email, v.address, v.category, v.notes, v.created_at;


ALTER VIEW public.vendor_balances OWNER TO postgres;

--
-- Name: vendor_bill_balances; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.vendor_bill_balances AS
SELECT
    NULL::uuid AS id,
    NULL::uuid AS vendor_id,
    NULL::date AS bill_date,
    NULL::text AS category,
    NULL::text AS description,
    NULL::numeric(14,2) AS amount,
    NULL::text AS bill_no,
    NULL::uuid AS created_by,
    NULL::timestamp with time zone AS created_at,
    NULL::numeric AS paid,
    NULL::numeric AS due;


ALTER VIEW public.vendor_bill_balances OWNER TO postgres;

--
-- Name: vendor_bills; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.vendor_bills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor_id uuid NOT NULL,
    bill_date date DEFAULT ((now() AT TIME ZONE 'Asia/Dhaka'::text))::date NOT NULL,
    category text NOT NULL,
    description text NOT NULL,
    amount numeric(14,2) NOT NULL,
    bill_no text,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT vendor_bills_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT vendor_bills_category_check CHECK ((category = ANY (ARRAY['rent'::text, 'embassy_fee'::text, 'medical'::text, 'travel'::text, 'office'::text, 'other'::text]))),
    CONSTRAINT vendor_bills_description_check CHECK ((btrim(description) <> ''::text))
);


ALTER TABLE public.vendor_bills OWNER TO postgres;

--
-- Name: vendor_transactions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.vendor_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor_id uuid,
    amount numeric(12,2) NOT NULL,
    type text DEFAULT 'debit'::text,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


ALTER TABLE public.vendor_transactions OWNER TO postgres;

--
-- Name: visa_applications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.visa_applications (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    candidate_id uuid,
    passport_id uuid,
    visa_type text,
    country text,
    status text DEFAULT 'draft'::text,
    agent_id uuid,
    deadline date,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    step_key text,
    employer_id uuid,
    rejection_type text,
    rejection_reason text,
    permit_submitted_on date,
    permit_issued_on date,
    permit_expires_on date,
    visa_submitted_on date,
    visa_issued_on date,
    visa_expires_on date,
    documents jsonb DEFAULT '{}'::jsonb NOT NULL,
    stage_changed_at timestamp with time zone DEFAULT now(),
    CONSTRAINT visa_applications_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'in_review'::text, 'at_embassy'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))
);


ALTER TABLE public.visa_applications OWNER TO postgres;

--
-- Name: voucher_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.voucher_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.voucher_seq OWNER TO postgres;

--
-- Name: country_holidays id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.country_holidays ALTER COLUMN id SET DEFAULT nextval('public.country_holidays_id_seq'::regclass);


--
-- Name: agent_commissions agent_commissions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agent_commissions
    ADD CONSTRAINT agent_commissions_pkey PRIMARY KEY (id);


--
-- Name: sub_agent_payouts agent_payouts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.sub_agent_payouts
    ADD CONSTRAINT agent_payouts_pkey PRIMARY KEY (id);


--
-- Name: agent_payouts agent_payouts_pkey1; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agent_payouts
    ADD CONSTRAINT agent_payouts_pkey1 PRIMARY KEY (id);


--
-- Name: sub_agents agents_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.sub_agents
    ADD CONSTRAINT agents_pkey PRIMARY KEY (id);


--
-- Name: agents agents_pkey1; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agents
    ADD CONSTRAINT agents_pkey1 PRIMARY KEY (id);


--
-- Name: sub_agents agents_profile_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.sub_agents
    ADD CONSTRAINT agents_profile_id_key UNIQUE (profile_id);


--
-- Name: arrival_followups arrival_followups_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.arrival_followups
    ADD CONSTRAINT arrival_followups_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: candidate_checklist candidate_checklist_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_checklist
    ADD CONSTRAINT candidate_checklist_pkey PRIMARY KEY (id);


--
-- Name: candidate_checklist candidate_checklist_visa_id_item_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_checklist
    ADD CONSTRAINT candidate_checklist_visa_id_item_id_key UNIQUE (visa_id, item_id);


--
-- Name: candidate_documents candidate_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_documents
    ADD CONSTRAINT candidate_documents_pkey PRIMARY KEY (id);


--
-- Name: candidate_private candidate_private_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_private
    ADD CONSTRAINT candidate_private_pkey PRIMARY KEY (candidate_id);


--
-- Name: candidate_status_links candidate_status_links_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_status_links
    ADD CONSTRAINT candidate_status_links_pkey PRIMARY KEY (candidate_id);


--
-- Name: candidate_status_links candidate_status_links_token_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_status_links
    ADD CONSTRAINT candidate_status_links_token_key UNIQUE (token);


--
-- Name: candidate_terms candidate_terms_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_terms
    ADD CONSTRAINT candidate_terms_pkey PRIMARY KEY (id);


--
-- Name: candidates candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidates
    ADD CONSTRAINT candidates_pkey PRIMARY KEY (id);


--
-- Name: checklist_items checklist_items_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.checklist_items
    ADD CONSTRAINT checklist_items_pkey PRIMARY KEY (id);


--
-- Name: cheques cheques_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cheques
    ADD CONSTRAINT cheques_pkey PRIMARY KEY (id);


--
-- Name: country_holidays country_holidays_country_holiday_date_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.country_holidays
    ADD CONSTRAINT country_holidays_country_holiday_date_key UNIQUE (country, holiday_date);


--
-- Name: country_holidays country_holidays_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.country_holidays
    ADD CONSTRAINT country_holidays_pkey PRIMARY KEY (id);


--
-- Name: employee_payroll employee_payroll_employee_id_month_year_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employee_payroll
    ADD CONSTRAINT employee_payroll_employee_id_month_year_key UNIQUE (employee_id, month, year);


--
-- Name: employee_payroll employee_payroll_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employee_payroll
    ADD CONSTRAINT employee_payroll_pkey PRIMARY KEY (id);


--
-- Name: employees employees_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employees
    ADD CONSTRAINT employees_pkey PRIMARY KEY (id);


--
-- Name: employer_jobs employer_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_jobs
    ADD CONSTRAINT employer_jobs_pkey PRIMARY KEY (id);


--
-- Name: employer_lead_activities employer_lead_activities_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_lead_activities
    ADD CONSTRAINT employer_lead_activities_pkey PRIMARY KEY (id);


--
-- Name: employer_leads employer_leads_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_leads
    ADD CONSTRAINT employer_leads_pkey PRIMARY KEY (id);


--
-- Name: employers employers_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employers
    ADD CONSTRAINT employers_pkey PRIMARY KEY (id);


--
-- Name: expenses expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_pkey PRIMARY KEY (id);


--
-- Name: invoice_items invoice_items_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT invoice_items_pkey PRIMARY KEY (id);


--
-- Name: invoices invoices_invoice_no_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_invoice_no_key UNIQUE (invoice_no);


--
-- Name: invoices invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);


--
-- Name: job_categories job_categories_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.job_categories
    ADD CONSTRAINT job_categories_name_key UNIQUE (name);


--
-- Name: job_categories job_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.job_categories
    ADD CONSTRAINT job_categories_pkey PRIMARY KEY (id);


--
-- Name: loan_repayments loan_repayments_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.loan_repayments
    ADD CONSTRAINT loan_repayments_pkey PRIMARY KEY (id);


--
-- Name: loans loans_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_pkey PRIMARY KEY (id);


--
-- Name: money_receipts money_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.money_receipts
    ADD CONSTRAINT money_receipts_pkey PRIMARY KEY (id);


--
-- Name: money_receipts money_receipts_receipt_no_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.money_receipts
    ADD CONSTRAINT money_receipts_receipt_no_key UNIQUE (receipt_no);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: passport_handovers passport_handovers_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passport_handovers
    ADD CONSTRAINT passport_handovers_pkey PRIMARY KEY (id);


--
-- Name: passport_handovers passport_handovers_receipt_no_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passport_handovers
    ADD CONSTRAINT passport_handovers_receipt_no_key UNIQUE (receipt_no);


--
-- Name: passport_workflow_logs passport_workflow_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passport_workflow_logs
    ADD CONSTRAINT passport_workflow_logs_pkey PRIMARY KEY (id);


--
-- Name: passports passports_passport_no_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passports
    ADD CONSTRAINT passports_passport_no_key UNIQUE (passport_no);


--
-- Name: passports passports_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passports
    ADD CONSTRAINT passports_pkey PRIMARY KEY (id);


--
-- Name: payments payments_method_check; Type: CHECK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE public.payments
    ADD CONSTRAINT payments_method_check CHECK ((method = ANY (ARRAY['cash'::text, 'bank_transfer'::text, 'bank'::text, 'cheque'::text, 'bkash'::text, 'nagad'::text, 'mobile'::text, 'card'::text, 'other'::text]))) NOT VALID;


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: payroll payroll_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payroll
    ADD CONSTRAINT payroll_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: recycle_bin recycle_bin_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.recycle_bin
    ADD CONSTRAINT recycle_bin_pkey PRIMARY KEY (id);


--
-- Name: refunds refunds_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (id);


--
-- Name: vendor_bills vendor_bills_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.vendor_bills
    ADD CONSTRAINT vendor_bills_pkey PRIMARY KEY (id);


--
-- Name: vendor_transactions vendor_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.vendor_transactions
    ADD CONSTRAINT vendor_transactions_pkey PRIMARY KEY (id);


--
-- Name: vendors vendors_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.vendors
    ADD CONSTRAINT vendors_pkey PRIMARY KEY (id);


--
-- Name: visa_applications visa_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.visa_applications
    ADD CONSTRAINT visa_applications_pkey PRIMARY KEY (id);


--
-- Name: arrival_followups_candidate; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX arrival_followups_candidate ON public.arrival_followups USING btree (candidate_id);


--
-- Name: candidate_terms_candidate; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX candidate_terms_candidate ON public.candidate_terms USING btree (candidate_id, created_at);


--
-- Name: candidates_job_category_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX candidates_job_category_idx ON public.candidates USING btree (job_category_id);


--
-- Name: checklist_items_once; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX checklist_items_once ON public.checklist_items USING btree (lower(name), COALESCE(country, ''::text), COALESCE((job_category_id)::text, ''::text)) WHERE active;


--
-- Name: employer_lead_activities_kind_mailbox_created_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX employer_lead_activities_kind_mailbox_created_idx ON public.employer_lead_activities USING btree (kind, mailbox, created_at);


--
-- Name: employer_leads_company_country_uq; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX employer_leads_company_country_uq ON public.employer_leads USING btree (lower(company_name), COALESCE(lower(country), ''::text));


--
-- Name: expenses_bill_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX expenses_bill_idx ON public.expenses USING btree (bill_id);


--
-- Name: expenses_candidate; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX expenses_candidate ON public.expenses USING btree (candidate_id);


--
-- Name: expenses_source_unique; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX expenses_source_unique ON public.expenses USING btree (source_type, source_id);


--
-- Name: expenses_voucher_unique; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX expenses_voucher_unique ON public.expenses USING btree (voucher_no) WHERE (voucher_no IS NOT NULL);


--
-- Name: idx_agent_commissions_agent; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_agent_commissions_agent ON public.agent_commissions USING btree (agent_id);


--
-- Name: idx_agent_payouts_commission; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_agent_payouts_commission ON public.agent_payouts USING btree (commission_id);


--
-- Name: idx_agents_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_agents_status ON public.agents USING btree (status);


--
-- Name: idx_candidates_archived_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_candidates_archived_at ON public.candidates USING btree (archived_at);


--
-- Name: idx_candidates_countries; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_candidates_countries ON public.candidates USING gin (preferred_countries);


--
-- Name: idx_candidates_owner_assigned; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_candidates_owner_assigned ON public.candidates USING btree (owner_assigned) WHERE owner_assigned;


--
-- Name: idx_candidates_phone_key; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_candidates_phone_key ON public.candidates USING btree (phone_key);


--
-- Name: idx_cheques_due; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_cheques_due ON public.cheques USING btree (due_date);


--
-- Name: idx_employer_lead_activities_email_sent; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employer_lead_activities_email_sent ON public.employer_lead_activities USING btree (created_at DESC) WHERE (kind = 'email_sent'::text);


--
-- Name: idx_employer_lead_activities_lead; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employer_lead_activities_lead ON public.employer_lead_activities USING btree (lead_id, created_at DESC);


--
-- Name: idx_employer_leads_follow_up; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employer_leads_follow_up ON public.employer_leads USING btree (next_follow_up) WHERE (next_follow_up IS NOT NULL);


--
-- Name: idx_employer_leads_scheduled_send; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employer_leads_scheduled_send ON public.employer_leads USING btree (scheduled_send_at) WHERE (scheduled_send_at IS NOT NULL);


--
-- Name: idx_employer_leads_stage; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employer_leads_stage ON public.employer_leads USING btree (stage);


--
-- Name: idx_employers_agent_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employers_agent_id ON public.employers USING btree (agent_id);


--
-- Name: idx_employers_contract_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_employers_contract_status ON public.employers USING btree (contract_status);


--
-- Name: idx_expenses_date; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_expenses_date ON public.expenses USING btree (date DESC);


--
-- Name: idx_loans_agent; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_loans_agent ON public.loans USING btree (sub_agent_id);


--
-- Name: idx_receipts_invoice; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_receipts_invoice ON public.money_receipts USING btree (invoice_id);


--
-- Name: invoices_verify_token_key; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX invoices_verify_token_key ON public.invoices USING btree (verify_token);


--
-- Name: one_active_employer_per_candidate; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX one_active_employer_per_candidate ON public.visa_applications USING btree (candidate_id) WHERE ((employer_id IS NOT NULL) AND (status <> 'rejected'::text) AND (step_key IS DISTINCT FROM 'arrived'::text));


--
-- Name: passport_handovers_passport; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX passport_handovers_passport ON public.passport_handovers USING btree (passport_id, handed_at DESC);


--
-- Name: recycle_bin_batch; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX recycle_bin_batch ON public.recycle_bin USING btree (batch);


--
-- Name: sub_agents_profile_id_unique; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX sub_agents_profile_id_unique ON public.sub_agents USING btree (profile_id) WHERE (profile_id IS NOT NULL);


--
-- Name: vendor_bill_balances _RETURN; Type: RULE; Schema: public; Owner: postgres
--

CREATE OR REPLACE VIEW public.vendor_bill_balances WITH (security_invoker='on') AS
 SELECT b.id,
    b.vendor_id,
    b.bill_date,
    b.category,
    b.description,
    b.amount,
    b.bill_no,
    b.created_by,
    b.created_at,
    COALESCE(sum(e.amount), (0)::numeric) AS paid,
    (b.amount - COALESCE(sum(e.amount), (0)::numeric)) AS due
   FROM (public.vendor_bills b
     LEFT JOIN public.expenses e ON ((e.bill_id = b.id)))
  GROUP BY b.id;


--
-- Name: candidates aa_assistant_status_only; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_assistant_status_only BEFORE UPDATE ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.assistant_status_only('status', 'sub_agent_id', 'arrived_on', 'updated_at');


--
-- Name: passports aa_assistant_status_only; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_assistant_status_only BEFORE UPDATE ON public.passports FOR EACH ROW EXECUTE FUNCTION public.assistant_status_only('status', 'updated_at');


--
-- Name: sub_agents aa_owner_only_change; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_change BEFORE INSERT OR DELETE OR UPDATE ON public.sub_agents FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can add, change or remove sub agents.');


--
-- Name: agent_commissions aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.agent_commissions FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: agent_payouts aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.agent_payouts FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: cheques aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: employee_payroll aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.employee_payroll FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: expenses aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: invoices aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: loan_repayments aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.loan_repayments FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: loans aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.loans FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: money_receipts aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.money_receipts FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: payments aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: payroll aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.payroll FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: refunds aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: sub_agent_payouts aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.sub_agent_payouts FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: vendor_bills aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.vendor_bills FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: vendor_transactions aa_owner_only_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER aa_owner_only_delete BEFORE DELETE ON public.vendor_transactions FOR EACH ROW EXECUTE FUNCTION public.owner_only_change('Only the owner can delete money records.');


--
-- Name: agents agents_touch_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER agents_touch_updated_at BEFORE UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: agent_commissions audit_agent_commissions; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_agent_commissions AFTER INSERT OR DELETE OR UPDATE ON public.agent_commissions FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: agent_payouts audit_agent_payouts; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_agent_payouts AFTER INSERT OR DELETE OR UPDATE ON public.agent_payouts FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: agents audit_agents; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_agents AFTER INSERT OR DELETE OR UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: arrival_followups audit_arrival_followups; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_arrival_followups AFTER INSERT OR DELETE OR UPDATE ON public.arrival_followups FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: candidate_checklist audit_candidate_checklist; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_candidate_checklist AFTER INSERT OR DELETE OR UPDATE ON public.candidate_checklist FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: candidate_documents audit_candidate_documents; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_candidate_documents AFTER INSERT OR DELETE OR UPDATE ON public.candidate_documents FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: candidate_terms audit_candidate_terms; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_candidate_terms AFTER INSERT OR DELETE OR UPDATE ON public.candidate_terms FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: candidates audit_candidates; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_candidates AFTER INSERT OR DELETE OR UPDATE ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: checklist_items audit_checklist_items; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_checklist_items AFTER INSERT OR DELETE OR UPDATE ON public.checklist_items FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: cheques audit_cheques; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_cheques AFTER INSERT OR DELETE OR UPDATE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: employee_payroll audit_employee_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_employee_payroll AFTER INSERT OR DELETE OR UPDATE ON public.employee_payroll FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: employees audit_employees; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_employees AFTER INSERT OR DELETE OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: employers audit_employers; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_employers AFTER INSERT OR DELETE OR UPDATE ON public.employers FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: expenses audit_expenses; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_expenses AFTER INSERT OR DELETE OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: invoice_items audit_invoice_items; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_invoice_items AFTER INSERT OR DELETE OR UPDATE ON public.invoice_items FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: invoices audit_invoices; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_invoices AFTER INSERT OR DELETE OR UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: loans audit_loans; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_loans AFTER INSERT OR DELETE OR UPDATE ON public.loans FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: passport_handovers audit_passport_handovers; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_passport_handovers AFTER INSERT OR DELETE OR UPDATE ON public.passport_handovers FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: passports audit_passports; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_passports AFTER INSERT OR DELETE OR UPDATE ON public.passports FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: payments audit_payments; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_payments AFTER INSERT OR DELETE OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: payroll audit_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_payroll AFTER INSERT OR DELETE OR UPDATE ON public.payroll FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: refunds audit_refunds; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_refunds AFTER INSERT OR DELETE OR UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: sub_agent_payouts audit_sub_agent_payouts; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_sub_agent_payouts AFTER INSERT OR DELETE OR UPDATE ON public.sub_agent_payouts FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: sub_agents audit_sub_agents; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_sub_agents AFTER INSERT OR DELETE OR UPDATE ON public.sub_agents FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: vendor_bills audit_vendor_bills; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_vendor_bills AFTER INSERT OR DELETE OR UPDATE ON public.vendor_bills FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: vendors audit_vendors; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_vendors AFTER INSERT OR DELETE OR UPDATE ON public.vendors FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: visa_applications audit_visa_applications; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER audit_visa_applications AFTER INSERT OR DELETE OR UPDATE ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_fn();


--
-- Name: candidates candidates_owner_assigned_guard; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER candidates_owner_assigned_guard BEFORE UPDATE ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.candidates_owner_assigned_guard();


--
-- Name: candidates candidates_owner_assigned_insert; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER candidates_owner_assigned_insert BEFORE INSERT ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.candidates_owner_assigned_insert();


--
-- Name: candidates candidates_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER candidates_updated_at BEFORE UPDATE ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: employer_leads employer_leads_queued_once; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER employer_leads_queued_once BEFORE INSERT OR UPDATE OF scheduled_send_at ON public.employer_leads FOR EACH ROW EXECUTE FUNCTION public.mark_lead_queued_once();


--
-- Name: employer_leads employer_leads_touch_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER employer_leads_touch_updated_at BEFORE UPDATE ON public.employer_leads FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: employers employers_touch_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER employers_touch_updated_at BEFORE UPDATE ON public.employers FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: invoices invoices_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER invoices_updated_at BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: payments on_payment_inserted; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER on_payment_inserted AFTER INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.notify_payment_received();


--
-- Name: passports passports_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER passports_updated_at BEFORE UPDATE ON public.passports FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: passports sync_candidate_passport_expiry; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER sync_candidate_passport_expiry AFTER INSERT OR UPDATE OF expiry_date, candidate_id ON public.passports FOR EACH ROW EXECUTE FUNCTION public.sync_candidate_passport_expiry();


--
-- Name: passports sync_from_passport; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER sync_from_passport AFTER INSERT OR UPDATE OF status, candidate_id ON public.passports FOR EACH ROW EXECUTE FUNCTION public.sync_from_passport();


--
-- Name: visa_applications sync_from_visa; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER sync_from_visa AFTER INSERT OR DELETE OR UPDATE OF status, step_key, candidate_id ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.sync_from_visa();


--
-- Name: agent_commissions trg_agent_commission_before; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_agent_commission_before BEFORE INSERT ON public.agent_commissions FOR EACH ROW EXECUTE FUNCTION public.agent_commission_before();


--
-- Name: agent_payouts trg_agent_payout_before; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_agent_payout_before BEFORE INSERT ON public.agent_payouts FOR EACH ROW EXECUTE FUNCTION public.agent_payout_before();


--
-- Name: agent_payouts trg_agent_payout_post; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_agent_payout_post AFTER INSERT ON public.agent_payouts FOR EACH ROW EXECUTE FUNCTION public.agent_payout_post();


--
-- Name: candidate_checklist trg_candidate_checklist_stamp; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_candidate_checklist_stamp BEFORE INSERT OR UPDATE ON public.candidate_checklist FOR EACH ROW EXECUTE FUNCTION public.candidate_checklist_stamp();


--
-- Name: cheques trg_cheques_before_write; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_cheques_before_write BEFORE INSERT OR UPDATE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.cheques_before_write();


--
-- Name: cheques trg_cheques_vendor_rules; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_cheques_vendor_rules BEFORE INSERT OR UPDATE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.cheques_vendor_rules();


--
-- Name: expenses trg_expenses_before_insert; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_expenses_before_insert BEFORE INSERT ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.expenses_before_insert();


--
-- Name: expenses trg_expenses_lock; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_expenses_lock BEFORE DELETE OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.expenses_lock_system_rows();


--
-- Name: expenses trg_expenses_vendor_rules; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_expenses_vendor_rules BEFORE INSERT OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.expenses_vendor_rules();


--
-- Name: agent_payouts trg_guard_agent_payout; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guard_agent_payout BEFORE DELETE OR UPDATE ON public.agent_payouts FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('id', '*');


--
-- Name: payroll trg_guard_agent_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guard_agent_payroll BEFORE DELETE OR UPDATE ON public.payroll FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('status', 'paid');


--
-- Name: cheques trg_guard_cheques_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guard_cheques_delete BEFORE DELETE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('status', 'cleared');


--
-- Name: employee_payroll trg_guard_employee_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guard_employee_payroll BEFORE DELETE OR UPDATE ON public.employee_payroll FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('status', 'paid');


--
-- Name: refunds trg_guard_refunds; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guard_refunds BEFORE DELETE OR UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('status', 'paid');


--
-- Name: sub_agent_payouts trg_guard_sub_agent_payout; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guard_sub_agent_payout BEFORE DELETE OR UPDATE ON public.sub_agent_payouts FOR EACH ROW EXECUTE FUNCTION public.guard_posted_row('id', '*');


--
-- Name: payroll trg_net_salary; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_net_salary BEFORE INSERT OR UPDATE ON public.payroll FOR EACH ROW EXECUTE FUNCTION public.calc_net_salary();


--
-- Name: passport_handovers trg_passport_handover_after; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_passport_handover_after AFTER INSERT ON public.passport_handovers FOR EACH ROW EXECUTE FUNCTION public.passport_handover_after();


--
-- Name: passport_handovers trg_passport_handover_before; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_passport_handover_before BEFORE INSERT ON public.passport_handovers FOR EACH ROW EXECUTE FUNCTION public.passport_handover_before();


--
-- Name: payroll trg_post_agent_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_post_agent_payroll AFTER INSERT OR UPDATE ON public.payroll FOR EACH ROW EXECUTE FUNCTION public.post_agent_payroll();


--
-- Name: employee_payroll trg_post_employee_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_post_employee_payroll AFTER INSERT OR UPDATE ON public.employee_payroll FOR EACH ROW EXECUTE FUNCTION public.post_employee_payroll();


--
-- Name: sub_agent_payouts trg_post_sub_agent_payout; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_post_sub_agent_payout AFTER INSERT ON public.sub_agent_payouts FOR EACH ROW EXECUTE FUNCTION public.post_sub_agent_payout();


--
-- Name: profiles trg_prevent_role_self_change; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_prevent_role_self_change BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.prevent_role_self_change();


--
-- Name: payments trg_recalc_invoice_status; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_recalc_invoice_status AFTER INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.recalc_invoice_status();


--
-- Name: payments trg_receipt_no; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_receipt_no BEFORE INSERT ON public.payments FOR EACH ROW WHEN ((new.receipt_no IS NULL)) EXECUTE FUNCTION public.generate_receipt_no();


--
-- Name: payments trg_receipt_on_payment; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_receipt_on_payment AFTER INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.create_receipt_on_payment();


--
-- Name: refunds trg_refunds_before_write; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_refunds_before_write BEFORE INSERT OR UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.refunds_before_write();


--
-- Name: refunds trg_refunds_candidate_match; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_refunds_candidate_match BEFORE INSERT OR UPDATE OF invoice_id, candidate_id ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.refunds_candidate_match();


--
-- Name: visa_applications trg_set_arrived; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_set_arrived AFTER INSERT OR UPDATE OF step_key ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.set_arrived_from_visa();


--
-- Name: passports trg_stage_changed; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_stage_changed BEFORE UPDATE ON public.passports FOR EACH ROW EXECUTE FUNCTION public.stamp_stage_changed();


--
-- Name: visa_applications trg_stage_changed; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_stage_changed BEFORE UPDATE ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.stamp_stage_changed();


--
-- Name: expenses trg_vendor_balance; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_vendor_balance AFTER INSERT OR DELETE OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.update_vendor_balance();


--
-- Name: vendor_bills trg_vendor_bills_guard; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_vendor_bills_guard BEFORE UPDATE ON public.vendor_bills FOR EACH ROW EXECUTE FUNCTION public.vendor_bills_guard();


--
-- Name: visa_applications visa_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER visa_updated_at BEFORE UPDATE ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


--
-- Name: candidates zz_notify_sub_agent; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE CONSTRAINT TRIGGER zz_notify_sub_agent AFTER UPDATE ON public.candidates DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION public.notify_sub_agent();


--
-- Name: passports zz_notify_sub_agent; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE CONSTRAINT TRIGGER zz_notify_sub_agent AFTER UPDATE ON public.passports DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION public.notify_sub_agent();


--
-- Name: visa_applications zz_notify_sub_agent; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE CONSTRAINT TRIGGER zz_notify_sub_agent AFTER UPDATE ON public.visa_applications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((old.status IS DISTINCT FROM new.status) OR (old.step_key IS DISTINCT FROM new.step_key))) EXECUTE FUNCTION public.notify_sub_agent();


--
-- Name: visa_applications zz_notify_sub_agent_new; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE CONSTRAINT TRIGGER zz_notify_sub_agent_new AFTER INSERT ON public.visa_applications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.notify_sub_agent();


--
-- Name: agent_commissions zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.agent_commissions FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: agents zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.agents FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: arrival_followups zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.arrival_followups FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: candidate_checklist zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidate_checklist FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: candidate_documents zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidate_documents FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: candidate_private zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidate_private FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: candidate_status_links zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidate_status_links FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: candidate_terms zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidate_terms FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: candidates zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.candidates FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: cheques zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.cheques FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: employee_payroll zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.employee_payroll FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: employees zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.employees FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: employer_jobs zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.employer_jobs FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: employer_lead_activities zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.employer_lead_activities FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: employer_leads zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.employer_leads FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: employers zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.employers FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: loan_repayments zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.loan_repayments FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: loans zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.loans FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: passport_workflow_logs zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.passport_workflow_logs FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: passports zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.passports FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: payroll zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.payroll FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: sub_agent_payouts zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.sub_agent_payouts FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: sub_agents zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.sub_agents FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: vendor_transactions zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.vendor_transactions FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: vendors zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.vendors FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: visa_applications zz_recycle; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER zz_recycle BEFORE DELETE ON public.visa_applications FOR EACH ROW EXECUTE FUNCTION public.recycle_capture();


--
-- Name: agent_commissions agent_commissions_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agent_commissions
    ADD CONSTRAINT agent_commissions_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id);


--
-- Name: agent_commissions agent_commissions_employer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agent_commissions
    ADD CONSTRAINT agent_commissions_employer_id_fkey FOREIGN KEY (employer_id) REFERENCES public.employers(id);


--
-- Name: sub_agent_payouts agent_payouts_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.sub_agent_payouts
    ADD CONSTRAINT agent_payouts_agent_id_fkey FOREIGN KEY (sub_agent_id) REFERENCES public.sub_agents(id) ON DELETE CASCADE;


--
-- Name: agent_payouts agent_payouts_commission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agent_payouts
    ADD CONSTRAINT agent_payouts_commission_id_fkey FOREIGN KEY (commission_id) REFERENCES public.agent_commissions(id);


--
-- Name: sub_agent_payouts agent_payouts_paid_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.sub_agent_payouts
    ADD CONSTRAINT agent_payouts_paid_by_fkey FOREIGN KEY (paid_by) REFERENCES auth.users(id);


--
-- Name: agents agents_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.agents
    ADD CONSTRAINT agents_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: sub_agents agents_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.sub_agents
    ADD CONSTRAINT agents_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: arrival_followups arrival_followups_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.arrival_followups
    ADD CONSTRAINT arrival_followups_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: audit_logs audit_logs_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES auth.users(id);


--
-- Name: audit_logs audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: candidate_checklist candidate_checklist_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_checklist
    ADD CONSTRAINT candidate_checklist_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.candidate_documents(id) ON DELETE SET NULL;


--
-- Name: candidate_checklist candidate_checklist_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_checklist
    ADD CONSTRAINT candidate_checklist_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.checklist_items(id);


--
-- Name: candidate_checklist candidate_checklist_visa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_checklist
    ADD CONSTRAINT candidate_checklist_visa_id_fkey FOREIGN KEY (visa_id) REFERENCES public.visa_applications(id) ON DELETE CASCADE;


--
-- Name: candidate_documents candidate_documents_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_documents
    ADD CONSTRAINT candidate_documents_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: candidate_documents candidate_documents_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_documents
    ADD CONSTRAINT candidate_documents_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id);


--
-- Name: candidate_private candidate_private_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_private
    ADD CONSTRAINT candidate_private_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: candidate_status_links candidate_status_links_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_status_links
    ADD CONSTRAINT candidate_status_links_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: candidate_terms candidate_terms_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidate_terms
    ADD CONSTRAINT candidate_terms_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: candidates candidates_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidates
    ADD CONSTRAINT candidates_agent_id_fkey FOREIGN KEY (sub_agent_id) REFERENCES public.sub_agents(id) ON DELETE SET NULL;


--
-- Name: candidates candidates_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidates
    ADD CONSTRAINT candidates_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: candidates candidates_job_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.candidates
    ADD CONSTRAINT candidates_job_category_id_fkey FOREIGN KEY (job_category_id) REFERENCES public.job_categories(id) ON DELETE SET NULL;


--
-- Name: checklist_items checklist_items_job_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.checklist_items
    ADD CONSTRAINT checklist_items_job_category_id_fkey FOREIGN KEY (job_category_id) REFERENCES public.job_categories(id) ON DELETE CASCADE;


--
-- Name: cheques cheques_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cheques
    ADD CONSTRAINT cheques_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.sub_agents(id) ON DELETE SET NULL;


--
-- Name: cheques cheques_bill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cheques
    ADD CONSTRAINT cheques_bill_id_fkey FOREIGN KEY (bill_id) REFERENCES public.vendor_bills(id) ON DELETE RESTRICT;


--
-- Name: cheques cheques_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cheques
    ADD CONSTRAINT cheques_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE SET NULL;


--
-- Name: cheques cheques_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cheques
    ADD CONSTRAINT cheques_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE SET NULL;


--
-- Name: cheques cheques_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.cheques
    ADD CONSTRAINT cheques_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE RESTRICT;


--
-- Name: employee_payroll employee_payroll_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employee_payroll
    ADD CONSTRAINT employee_payroll_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE;


--
-- Name: employer_jobs employer_jobs_employer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_jobs
    ADD CONSTRAINT employer_jobs_employer_id_fkey FOREIGN KEY (employer_id) REFERENCES public.employers(id) ON DELETE CASCADE;


--
-- Name: employer_lead_activities employer_lead_activities_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_lead_activities
    ADD CONSTRAINT employer_lead_activities_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: employer_lead_activities employer_lead_activities_lead_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_lead_activities
    ADD CONSTRAINT employer_lead_activities_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.employer_leads(id) ON DELETE CASCADE;


--
-- Name: employer_leads employer_leads_converted_employer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_leads
    ADD CONSTRAINT employer_leads_converted_employer_id_fkey FOREIGN KEY (converted_employer_id) REFERENCES public.employers(id) ON DELETE SET NULL;


--
-- Name: employer_leads employer_leads_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_leads
    ADD CONSTRAINT employer_leads_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: employer_leads employer_leads_scheduled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employer_leads
    ADD CONSTRAINT employer_leads_scheduled_by_fkey FOREIGN KEY (scheduled_by) REFERENCES public.profiles(id);


--
-- Name: employers employers_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employers
    ADD CONSTRAINT employers_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id);


--
-- Name: employers employers_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.employers
    ADD CONSTRAINT employers_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: expenses expenses_bill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_bill_id_fkey FOREIGN KEY (bill_id) REFERENCES public.vendor_bills(id) ON DELETE RESTRICT;


--
-- Name: expenses expenses_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE RESTRICT;


--
-- Name: expenses expenses_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: expenses expenses_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE SET NULL;


--
-- Name: invoice_items invoice_items_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;


--
-- Name: invoices invoices_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_agent_id_fkey FOREIGN KEY (sub_agent_id) REFERENCES public.sub_agents(id) ON DELETE SET NULL;


--
-- Name: invoices invoices_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE SET NULL;


--
-- Name: invoices invoices_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: loan_repayments loan_repayments_loan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.loan_repayments
    ADD CONSTRAINT loan_repayments_loan_id_fkey FOREIGN KEY (loan_id) REFERENCES public.loans(id) ON DELETE CASCADE;


--
-- Name: loans loans_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_agent_id_fkey FOREIGN KEY (sub_agent_id) REFERENCES public.sub_agents(id) ON DELETE CASCADE;


--
-- Name: loans loans_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.loans
    ADD CONSTRAINT loans_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: money_receipts money_receipts_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.money_receipts
    ADD CONSTRAINT money_receipts_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE SET NULL;


--
-- Name: money_receipts money_receipts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.money_receipts
    ADD CONSTRAINT money_receipts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: money_receipts money_receipts_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.money_receipts
    ADD CONSTRAINT money_receipts_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE SET NULL;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: passport_handovers passport_handovers_passport_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passport_handovers
    ADD CONSTRAINT passport_handovers_passport_id_fkey FOREIGN KEY (passport_id) REFERENCES public.passports(id) ON DELETE RESTRICT;


--
-- Name: passport_workflow_logs passport_workflow_logs_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passport_workflow_logs
    ADD CONSTRAINT passport_workflow_logs_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.profiles(id);


--
-- Name: passport_workflow_logs passport_workflow_logs_passport_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passport_workflow_logs
    ADD CONSTRAINT passport_workflow_logs_passport_id_fkey FOREIGN KEY (passport_id) REFERENCES public.passports(id) ON DELETE CASCADE;


--
-- Name: passports passports_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passports
    ADD CONSTRAINT passports_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: passports passports_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.passports
    ADD CONSTRAINT passports_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: payments payments_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;


--
-- Name: payments payments_received_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_received_by_fkey FOREIGN KEY (received_by) REFERENCES public.profiles(id);


--
-- Name: payroll payroll_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payroll
    ADD CONSTRAINT payroll_agent_id_fkey FOREIGN KEY (sub_agent_id) REFERENCES public.sub_agents(id) ON DELETE CASCADE;


--
-- Name: payroll payroll_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payroll
    ADD CONSTRAINT payroll_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: refunds refunds_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id);


--
-- Name: refunds refunds_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;


--
-- Name: refunds refunds_refunded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_refunded_by_fkey FOREIGN KEY (refunded_by) REFERENCES public.profiles(id);


--
-- Name: vendor_bills vendor_bills_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.vendor_bills
    ADD CONSTRAINT vendor_bills_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE RESTRICT;


--
-- Name: vendor_transactions vendor_transactions_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.vendor_transactions
    ADD CONSTRAINT vendor_transactions_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE CASCADE;


--
-- Name: visa_applications visa_applications_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.visa_applications
    ADD CONSTRAINT visa_applications_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.sub_agents(id) ON DELETE SET NULL;


--
-- Name: visa_applications visa_applications_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.visa_applications
    ADD CONSTRAINT visa_applications_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.candidates(id) ON DELETE CASCADE;


--
-- Name: visa_applications visa_applications_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.visa_applications
    ADD CONSTRAINT visa_applications_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);


--
-- Name: visa_applications visa_applications_employer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.visa_applications
    ADD CONSTRAINT visa_applications_employer_id_fkey FOREIGN KEY (employer_id) REFERENCES public.employers(id);


--
-- Name: visa_applications visa_applications_passport_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.visa_applications
    ADD CONSTRAINT visa_applications_passport_id_fkey FOREIGN KEY (passport_id) REFERENCES public.passports(id) ON DELETE SET NULL;


--
-- Name: notifications Users see own notifications; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Users see own notifications" ON public.notifications USING ((auth.uid() = user_id));


--
-- Name: agent_commissions; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.agent_commissions ENABLE ROW LEVEL SECURITY;

--
-- Name: agent_commissions agent_commissions: owner add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "agent_commissions: owner add" ON public.agent_commissions FOR INSERT WITH CHECK (public.is_owner());


--
-- Name: agent_commissions agent_commissions: owner delete; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "agent_commissions: owner delete" ON public.agent_commissions FOR DELETE USING (public.is_owner());


--
-- Name: agent_commissions agent_commissions: owner read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "agent_commissions: owner read" ON public.agent_commissions FOR SELECT USING (public.is_owner());


--
-- Name: agent_payouts; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.agent_payouts ENABLE ROW LEVEL SECURITY;

--
-- Name: agent_payouts agent_payouts: owner add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "agent_payouts: owner add" ON public.agent_payouts FOR INSERT WITH CHECK (public.is_owner());


--
-- Name: agent_payouts agent_payouts: owner read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "agent_payouts: owner read" ON public.agent_payouts FOR SELECT USING (public.is_owner());


--
-- Name: agents; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;

--
-- Name: agents agents (intermediaries): owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "agents (intermediaries): owner only" ON public.agents USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: arrival_followups; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.arrival_followups ENABLE ROW LEVEL SECURITY;

--
-- Name: arrival_followups arrival_followups: owner+manager resolve; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "arrival_followups: owner+manager resolve" ON public.arrival_followups FOR UPDATE TO authenticated USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: arrival_followups arrival_followups: staff add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "arrival_followups: staff add" ON public.arrival_followups FOR INSERT TO authenticated WITH CHECK (((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])) AND (done_by = auth.uid())));


--
-- Name: arrival_followups arrival_followups: staff read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "arrival_followups: staff read" ON public.arrival_followups FOR SELECT TO authenticated USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])));


--
-- Name: audit_logs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_logs audit_logs: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "audit_logs: owner only" ON public.audit_logs AS RESTRICTIVE FOR SELECT USING ((public.get_my_role() = 'owner'::text));


--
-- Name: audit_logs audit_logs: owner read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "audit_logs: owner read" ON public.audit_logs FOR SELECT USING ((public.get_my_role() = 'owner'::text));


--
-- Name: audit_logs audit_logs: partner rows owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "audit_logs: partner rows owner only" ON public.audit_logs AS RESTRICTIVE FOR SELECT USING ((public.is_owner() OR (table_name IS NULL) OR (table_name <> ALL (ARRAY['agents'::text, 'employers'::text, 'agent_commissions'::text, 'agent_payouts'::text]))));


--
-- Name: audit_logs audit_logs: staff append; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "audit_logs: staff append" ON public.audit_logs FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text, 'agent'::text])));


--
-- Name: candidate_checklist; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.candidate_checklist ENABLE ROW LEVEL SECURITY;

--
-- Name: candidate_checklist candidate_checklist: staff add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_checklist: staff add" ON public.candidate_checklist FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])));


--
-- Name: candidate_checklist candidate_checklist: staff change; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_checklist: staff change" ON public.candidate_checklist FOR UPDATE USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])));


--
-- Name: candidate_checklist candidate_checklist: staff read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_checklist: staff read" ON public.candidate_checklist FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])));


--
-- Name: candidate_documents; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.candidate_documents ENABLE ROW LEVEL SECURITY;

--
-- Name: candidate_documents candidate_documents: assistant insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_documents: assistant insert" ON public.candidate_documents FOR INSERT WITH CHECK (public.is_assistant());


--
-- Name: candidate_documents candidate_documents: assistant read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_documents: assistant read" ON public.candidate_documents FOR SELECT USING (public.is_assistant());


--
-- Name: candidate_documents candidate_documents: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_documents: owner+manager all" ON public.candidate_documents USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_private; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.candidate_private ENABLE ROW LEVEL SECURITY;

--
-- Name: candidate_private candidate_private: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_private: owner+manager all" ON public.candidate_private USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_status_links; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.candidate_status_links ENABLE ROW LEVEL SECURITY;

--
-- Name: candidate_status_links candidate_status_links: owner+manager; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_status_links: owner+manager" ON public.candidate_status_links TO authenticated USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_terms; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.candidate_terms ENABLE ROW LEVEL SECURITY;

--
-- Name: candidate_terms candidate_terms: owner+manager add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_terms: owner+manager add" ON public.candidate_terms FOR INSERT TO authenticated WITH CHECK (((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])) AND (created_by = auth.uid()) AND (signed_at IS NULL)));


--
-- Name: candidate_terms candidate_terms: owner+manager read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidate_terms: owner+manager read" ON public.candidate_terms FOR SELECT TO authenticated USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidates; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;

--
-- Name: candidates candidates: assistant insert own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidates: assistant insert own" ON public.candidates FOR INSERT WITH CHECK ((public.is_assistant() AND (created_by = auth.uid())));


--
-- Name: candidates candidates: assistant read all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidates: assistant read all" ON public.candidates FOR SELECT USING (public.is_assistant());


--
-- Name: candidates candidates: assistant update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidates: assistant update" ON public.candidates FOR UPDATE USING (public.is_assistant()) WITH CHECK (public.is_assistant());


--
-- Name: candidates candidates: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidates: owner+manager all" ON public.candidates USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidates candidates: sub-agent read assigned; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "candidates: sub-agent read assigned" ON public.candidates FOR SELECT USING (((public.get_my_role() = 'agent'::text) AND (sub_agent_id = ( SELECT sub_agents.id
   FROM public.sub_agents
  WHERE (sub_agents.profile_id = auth.uid())
 LIMIT 1))));


--
-- Name: checklist_items; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.checklist_items ENABLE ROW LEVEL SECURITY;

--
-- Name: checklist_items checklist_items: owner+manager add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "checklist_items: owner+manager add" ON public.checklist_items FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: checklist_items checklist_items: owner+manager change; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "checklist_items: owner+manager change" ON public.checklist_items FOR UPDATE USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: checklist_items checklist_items: staff read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "checklist_items: staff read" ON public.checklist_items FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])));


--
-- Name: cheques; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.cheques ENABLE ROW LEVEL SECURITY;

--
-- Name: cheques cheques: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "cheques: owner+manager all" ON public.cheques USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: country_holidays; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.country_holidays ENABLE ROW LEVEL SECURITY;

--
-- Name: agent_commissions delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.agent_commissions AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: agent_payouts delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.agent_payouts AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: agents delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.agents AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: arrival_followups delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.arrival_followups AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: audit_logs delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.audit_logs AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_checklist delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.candidate_checklist AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_documents delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.candidate_documents AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_private delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.candidate_private AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_status_links delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.candidate_status_links AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidate_terms delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.candidate_terms AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: candidates delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.candidates AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: checklist_items delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.checklist_items AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: cheques delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.cheques AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: country_holidays delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.country_holidays AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employee_payroll delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.employee_payroll AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employees delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.employees AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employer_jobs delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.employer_jobs AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employer_lead_activities delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.employer_lead_activities AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employer_leads delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.employer_leads AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employers delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.employers AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: expenses delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.expenses AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: invoice_items delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.invoice_items AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: invoices delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.invoices AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: job_categories delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.job_categories AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: loan_repayments delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.loan_repayments AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: loans delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.loans AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: money_receipts delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.money_receipts AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: passport_handovers delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.passport_handovers AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: passport_workflow_logs delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.passport_workflow_logs AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: passports delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.passports AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: payments delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.payments AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: payroll delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.payroll AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: profiles delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.profiles AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: recycle_bin delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.recycle_bin AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: refunds delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.refunds AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: sub_agent_payouts delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.sub_agent_payouts AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: sub_agents delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.sub_agents AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: vendor_bills delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.vendor_bills AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: vendor_transactions delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.vendor_transactions AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: vendors delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.vendors AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: visa_applications delete: owner+manager only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "delete: owner+manager only" ON public.visa_applications AS RESTRICTIVE FOR DELETE USING ((COALESCE(public.get_my_role(), ''::text) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employee_payroll; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.employee_payroll ENABLE ROW LEVEL SECURITY;

--
-- Name: employee_payroll employee_payroll: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "employee_payroll: owner+manager all" ON public.employee_payroll USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employees; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

--
-- Name: employees employees: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "employees: owner+manager all" ON public.employees USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: employer_jobs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.employer_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: employer_jobs employer_jobs: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "employer_jobs: owner only" ON public.employer_jobs USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: employer_lead_activities; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.employer_lead_activities ENABLE ROW LEVEL SECURITY;

--
-- Name: employer_lead_activities employer_lead_activities: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "employer_lead_activities: owner only" ON public.employer_lead_activities USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: employer_leads; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.employer_leads ENABLE ROW LEVEL SECURITY;

--
-- Name: employer_leads employer_leads: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "employer_leads: owner only" ON public.employer_leads USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: employers; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.employers ENABLE ROW LEVEL SECURITY;

--
-- Name: employers employers: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "employers: owner only" ON public.employers USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: expenses; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

--
-- Name: expenses expenses: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "expenses: owner+manager all" ON public.expenses USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: invoice_items; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_items invoice_items: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "invoice_items: owner+manager all" ON public.invoice_items USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: invoices; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: invoices invoices: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "invoices: owner+manager all" ON public.invoices USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: job_categories; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.job_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: job_categories job_categories: authenticated read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "job_categories: authenticated read" ON public.job_categories FOR SELECT USING ((auth.uid() IS NOT NULL));


--
-- Name: job_categories job_categories: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "job_categories: owner+manager all" ON public.job_categories USING ((( SELECT profiles.role
   FROM public.profiles
  WHERE (profiles.id = auth.uid())) = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((( SELECT profiles.role
   FROM public.profiles
  WHERE (profiles.id = auth.uid())) = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: loan_repayments; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.loan_repayments ENABLE ROW LEVEL SECURITY;

--
-- Name: loan_repayments loan_repayments: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "loan_repayments: owner+manager all" ON public.loan_repayments USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: loans; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;

--
-- Name: loans loans: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "loans: owner+manager all" ON public.loans USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: money_receipts; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.money_receipts ENABLE ROW LEVEL SECURITY;

--
-- Name: money_receipts money_receipts: owner+manager read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "money_receipts: owner+manager read" ON public.money_receipts FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications notifications: own delete; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "notifications: own delete" ON public.notifications FOR DELETE USING ((user_id = auth.uid()));


--
-- Name: notifications notifications: own select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "notifications: own select" ON public.notifications FOR SELECT USING ((user_id = auth.uid()));


--
-- Name: notifications notifications: own update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "notifications: own update" ON public.notifications FOR UPDATE USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));


--
-- Name: notifications notifications: service role insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "notifications: service role insert" ON public.notifications FOR INSERT WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: notifications notifications_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY notifications_own ON public.notifications USING ((user_id = auth.uid()));


--
-- Name: passport_handovers; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.passport_handovers ENABLE ROW LEVEL SECURITY;

--
-- Name: passport_handovers passport_handovers: staff add; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passport_handovers: staff add" ON public.passport_handovers FOR INSERT WITH CHECK (((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])) OR (public.is_assistant() AND (EXISTS ( SELECT 1
   FROM public.passports p
  WHERE ((p.id = passport_handovers.passport_id) AND (p.created_by = auth.uid())))))));


--
-- Name: passport_handovers passport_handovers: staff read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passport_handovers: staff read" ON public.passport_handovers FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text, 'assistant'::text])));


--
-- Name: passport_workflow_logs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.passport_workflow_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: passport_workflow_logs passport_workflow_logs: assistant insert own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passport_workflow_logs: assistant insert own" ON public.passport_workflow_logs FOR INSERT WITH CHECK ((public.is_assistant() AND (changed_by = auth.uid())));


--
-- Name: passport_workflow_logs passport_workflow_logs: assistant read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passport_workflow_logs: assistant read" ON public.passport_workflow_logs FOR SELECT USING (public.is_assistant());


--
-- Name: passport_workflow_logs passport_workflow_logs: owner+manager insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passport_workflow_logs: owner+manager insert" ON public.passport_workflow_logs FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: passport_workflow_logs passport_workflow_logs: owner+manager read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passport_workflow_logs: owner+manager read" ON public.passport_workflow_logs FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: passports; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.passports ENABLE ROW LEVEL SECURITY;

--
-- Name: passports passports: assistant insert own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passports: assistant insert own" ON public.passports FOR INSERT WITH CHECK ((public.is_assistant() AND (created_by = auth.uid())));


--
-- Name: passports passports: assistant read all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passports: assistant read all" ON public.passports FOR SELECT USING (public.is_assistant());


--
-- Name: passports passports: assistant update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passports: assistant update" ON public.passports FOR UPDATE USING (public.is_assistant()) WITH CHECK (public.is_assistant());


--
-- Name: passports passports: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "passports: owner+manager all" ON public.passports USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: agent_commissions pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.agent_commissions AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: agent_payouts pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.agent_payouts AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: employee_payroll pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.employee_payroll AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: employees pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.employees AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: expenses pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.expenses AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: payroll pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.payroll AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: sub_agent_payouts pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.sub_agent_payouts AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: vendor_bills pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.vendor_bills AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: vendor_transactions pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.vendor_transactions AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: vendors pay: owner reads; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads" ON public.vendors AS RESTRICTIVE FOR SELECT USING (public.is_owner());


--
-- Name: cheques pay: owner reads payable cheques; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "pay: owner reads payable cheques" ON public.cheques AS RESTRICTIVE FOR SELECT USING ((public.is_owner() OR (type = 'receivable'::text)));


--
-- Name: payments; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

--
-- Name: payments payments: owner+manager insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "payments: owner+manager insert" ON public.payments FOR INSERT WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: payments payments: owner+manager read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "payments: owner+manager read" ON public.payments FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: payroll; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.payroll ENABLE ROW LEVEL SECURITY;

--
-- Name: payroll payroll: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "payroll: owner only" ON public.payroll AS RESTRICTIVE USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: payroll payroll: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "payroll: owner+manager all" ON public.payroll USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles profiles: assistant read all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "profiles: assistant read all" ON public.profiles FOR SELECT USING (public.is_assistant());


--
-- Name: profiles profiles: own read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "profiles: own read" ON public.profiles FOR SELECT USING ((id = auth.uid()));


--
-- Name: profiles profiles: own update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "profiles: own update" ON public.profiles FOR UPDATE USING ((id = auth.uid())) WITH CHECK ((id = auth.uid()));


--
-- Name: profiles profiles: owner+manager read all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "profiles: owner+manager read all" ON public.profiles FOR SELECT USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: profiles profiles: service role insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "profiles: service role insert" ON public.profiles FOR INSERT WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: recycle_bin; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.recycle_bin ENABLE ROW LEVEL SECURITY;

--
-- Name: recycle_bin recycle_bin: owner read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "recycle_bin: owner read" ON public.recycle_bin FOR SELECT USING ((public.get_my_role() = 'owner'::text));


--
-- Name: refunds; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;

--
-- Name: refunds refunds: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "refunds: owner+manager all" ON public.refunds USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: sub_agent_payouts; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.sub_agent_payouts ENABLE ROW LEVEL SECURITY;

--
-- Name: sub_agent_payouts sub_agent_payouts: owner only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "sub_agent_payouts: owner only" ON public.sub_agent_payouts AS RESTRICTIVE USING (public.is_owner()) WITH CHECK (public.is_owner());


--
-- Name: sub_agent_payouts sub_agent_payouts: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "sub_agent_payouts: owner+manager all" ON public.sub_agent_payouts USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: sub_agents; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.sub_agents ENABLE ROW LEVEL SECURITY;

--
-- Name: sub_agents sub_agents: assistant read; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "sub_agents: assistant read" ON public.sub_agents FOR SELECT USING (public.is_assistant());


--
-- Name: sub_agents sub_agents: owner or self only; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "sub_agents: owner or self only" ON public.sub_agents AS RESTRICTIVE FOR SELECT USING ((public.is_owner() OR (profile_id = auth.uid())));


--
-- Name: sub_agents sub_agents: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "sub_agents: owner+manager all" ON public.sub_agents USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: sub_agents sub_agents: sub-agent read own row; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "sub_agents: sub-agent read own row" ON public.sub_agents FOR SELECT USING ((profile_id = auth.uid()));


--
-- Name: vendor_bills; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.vendor_bills ENABLE ROW LEVEL SECURITY;

--
-- Name: vendor_bills vendor_bills: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "vendor_bills: owner+manager all" ON public.vendor_bills USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: vendor_transactions; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.vendor_transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: vendor_transactions vendor_transactions: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "vendor_transactions: owner+manager all" ON public.vendor_transactions USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: vendors; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

--
-- Name: vendors vendors: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "vendors: owner+manager all" ON public.vendors USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: visa_applications; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.visa_applications ENABLE ROW LEVEL SECURITY;

--
-- Name: visa_applications visa_applications: assistant insert own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "visa_applications: assistant insert own" ON public.visa_applications FOR INSERT WITH CHECK ((public.is_assistant() AND (created_by = auth.uid())));


--
-- Name: visa_applications visa_applications: assistant read all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "visa_applications: assistant read all" ON public.visa_applications FOR SELECT USING (public.is_assistant());


--
-- Name: visa_applications visa_applications: assistant update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "visa_applications: assistant update" ON public.visa_applications FOR UPDATE USING (public.is_assistant()) WITH CHECK (public.is_assistant());


--
-- Name: visa_applications visa_applications: owner+manager all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "visa_applications: owner+manager all" ON public.visa_applications USING ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text]))) WITH CHECK ((public.get_my_role() = ANY (ARRAY['owner'::text, 'manager'::text])));


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION agent_commission_before(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.agent_commission_before() TO anon;
GRANT ALL ON FUNCTION public.agent_commission_before() TO authenticated;
GRANT ALL ON FUNCTION public.agent_commission_before() TO service_role;


--
-- Name: FUNCTION agent_payout_before(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.agent_payout_before() TO anon;
GRANT ALL ON FUNCTION public.agent_payout_before() TO authenticated;
GRANT ALL ON FUNCTION public.agent_payout_before() TO service_role;


--
-- Name: FUNCTION agent_payout_post(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.agent_payout_post() TO anon;
GRANT ALL ON FUNCTION public.agent_payout_post() TO authenticated;
GRANT ALL ON FUNCTION public.agent_payout_post() TO service_role;


--
-- Name: FUNCTION assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.assign_candidate_sub_agent(p_candidate_id uuid, p_sub_agent_id uuid) TO service_role;


--
-- Name: FUNCTION assistant_status_only(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.assistant_status_only() TO anon;
GRANT ALL ON FUNCTION public.assistant_status_only() TO authenticated;
GRANT ALL ON FUNCTION public.assistant_status_only() TO service_role;


--
-- Name: FUNCTION audit_trigger_fn(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.audit_trigger_fn() TO anon;
GRANT ALL ON FUNCTION public.audit_trigger_fn() TO authenticated;
GRANT ALL ON FUNCTION public.audit_trigger_fn() TO service_role;


--
-- Name: FUNCTION calc_net_salary(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.calc_net_salary() TO anon;
GRANT ALL ON FUNCTION public.calc_net_salary() TO authenticated;
GRANT ALL ON FUNCTION public.calc_net_salary() TO service_role;


--
-- Name: FUNCTION candidate_checklist_stamp(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.candidate_checklist_stamp() TO anon;
GRANT ALL ON FUNCTION public.candidate_checklist_stamp() TO authenticated;
GRANT ALL ON FUNCTION public.candidate_checklist_stamp() TO service_role;


--
-- Name: FUNCTION candidate_stage_rank(s text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.candidate_stage_rank(s text) TO anon;
GRANT ALL ON FUNCTION public.candidate_stage_rank(s text) TO authenticated;
GRANT ALL ON FUNCTION public.candidate_stage_rank(s text) TO service_role;


--
-- Name: FUNCTION candidate_status(p_token uuid, p_last4 text); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.candidate_status(p_token uuid, p_last4 text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.candidate_status(p_token uuid, p_last4 text) TO anon;
GRANT ALL ON FUNCTION public.candidate_status(p_token uuid, p_last4 text) TO authenticated;
GRANT ALL ON FUNCTION public.candidate_status(p_token uuid, p_last4 text) TO service_role;


--
-- Name: FUNCTION candidates_owner_assigned_guard(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.candidates_owner_assigned_guard() TO anon;
GRANT ALL ON FUNCTION public.candidates_owner_assigned_guard() TO authenticated;
GRANT ALL ON FUNCTION public.candidates_owner_assigned_guard() TO service_role;


--
-- Name: FUNCTION candidates_owner_assigned_insert(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.candidates_owner_assigned_insert() TO anon;
GRANT ALL ON FUNCTION public.candidates_owner_assigned_insert() TO authenticated;
GRANT ALL ON FUNCTION public.candidates_owner_assigned_insert() TO service_role;


--
-- Name: FUNCTION cheques_before_write(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.cheques_before_write() TO anon;
GRANT ALL ON FUNCTION public.cheques_before_write() TO authenticated;
GRANT ALL ON FUNCTION public.cheques_before_write() TO service_role;


--
-- Name: FUNCTION cheques_vendor_rules(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.cheques_vendor_rules() TO anon;
GRANT ALL ON FUNCTION public.cheques_vendor_rules() TO authenticated;
GRANT ALL ON FUNCTION public.cheques_vendor_rules() TO service_role;


--
-- Name: FUNCTION create_receipt_on_payment(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.create_receipt_on_payment() TO anon;
GRANT ALL ON FUNCTION public.create_receipt_on_payment() TO authenticated;
GRANT ALL ON FUNCTION public.create_receipt_on_payment() TO service_role;


--
-- Name: FUNCTION employer_options(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.employer_options() FROM PUBLIC;
GRANT ALL ON FUNCTION public.employer_options() TO authenticated;
GRANT ALL ON FUNCTION public.employer_options() TO service_role;


--
-- Name: FUNCTION expenses_before_insert(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.expenses_before_insert() TO anon;
GRANT ALL ON FUNCTION public.expenses_before_insert() TO authenticated;
GRANT ALL ON FUNCTION public.expenses_before_insert() TO service_role;


--
-- Name: FUNCTION expenses_lock_system_rows(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.expenses_lock_system_rows() TO anon;
GRANT ALL ON FUNCTION public.expenses_lock_system_rows() TO authenticated;
GRANT ALL ON FUNCTION public.expenses_lock_system_rows() TO service_role;


--
-- Name: FUNCTION expenses_vendor_rules(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.expenses_vendor_rules() TO anon;
GRANT ALL ON FUNCTION public.expenses_vendor_rules() TO authenticated;
GRANT ALL ON FUNCTION public.expenses_vendor_rules() TO service_role;


--
-- Name: FUNCTION finance_monthly(p_from date, p_to date); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.finance_monthly(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.finance_monthly(p_from date, p_to date) TO authenticated;
GRANT ALL ON FUNCTION public.finance_monthly(p_from date, p_to date) TO service_role;


--
-- Name: FUNCTION finance_summary(p_from date, p_to date); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.finance_summary(p_from date, p_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.finance_summary(p_from date, p_to date) TO authenticated;
GRANT ALL ON FUNCTION public.finance_summary(p_from date, p_to date) TO service_role;


--
-- Name: FUNCTION generate_receipt_no(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.generate_receipt_no() TO anon;
GRANT ALL ON FUNCTION public.generate_receipt_no() TO authenticated;
GRANT ALL ON FUNCTION public.generate_receipt_no() TO service_role;


--
-- Name: FUNCTION get_candidate_stage_counts(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.get_candidate_stage_counts() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_candidate_stage_counts() TO authenticated;
GRANT ALL ON FUNCTION public.get_candidate_stage_counts() TO service_role;


--
-- Name: FUNCTION get_my_role(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_my_role() TO anon;
GRANT ALL ON FUNCTION public.get_my_role() TO authenticated;
GRANT ALL ON FUNCTION public.get_my_role() TO service_role;


--
-- Name: FUNCTION get_user_role(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_user_role() TO anon;
GRANT ALL ON FUNCTION public.get_user_role() TO authenticated;
GRANT ALL ON FUNCTION public.get_user_role() TO service_role;


--
-- Name: FUNCTION guard_posted_row(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.guard_posted_row() TO anon;
GRANT ALL ON FUNCTION public.guard_posted_row() TO authenticated;
GRANT ALL ON FUNCTION public.guard_posted_row() TO service_role;


--
-- Name: FUNCTION handle_new_user(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.handle_new_user() TO anon;
GRANT ALL ON FUNCTION public.handle_new_user() TO authenticated;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;


--
-- Name: FUNCTION invoice_verify(p_token uuid); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.invoice_verify(p_token uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.invoice_verify(p_token uuid) TO anon;
GRANT ALL ON FUNCTION public.invoice_verify(p_token uuid) TO authenticated;
GRANT ALL ON FUNCTION public.invoice_verify(p_token uuid) TO service_role;


--
-- Name: FUNCTION is_assistant(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_assistant() TO anon;
GRANT ALL ON FUNCTION public.is_assistant() TO authenticated;
GRANT ALL ON FUNCTION public.is_assistant() TO service_role;


--
-- Name: FUNCTION is_owner(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_owner() TO anon;
GRANT ALL ON FUNCTION public.is_owner() TO authenticated;
GRANT ALL ON FUNCTION public.is_owner() TO service_role;


--
-- Name: FUNCTION is_service_role(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_service_role() TO anon;
GRANT ALL ON FUNCTION public.is_service_role() TO authenticated;
GRANT ALL ON FUNCTION public.is_service_role() TO service_role;


--
-- Name: FUNCTION log_audit(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.log_audit() TO anon;
GRANT ALL ON FUNCTION public.log_audit() TO authenticated;
GRANT ALL ON FUNCTION public.log_audit() TO service_role;


--
-- Name: FUNCTION mark_lead_queued_once(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.mark_lead_queued_once() TO anon;
GRANT ALL ON FUNCTION public.mark_lead_queued_once() TO authenticated;
GRANT ALL ON FUNCTION public.mark_lead_queued_once() TO service_role;


--
-- Name: FUNCTION next_voucher_no(prefix text); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.next_voucher_no(prefix text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.next_voucher_no(prefix text) TO authenticated;
GRANT ALL ON FUNCTION public.next_voucher_no(prefix text) TO service_role;


--
-- Name: FUNCTION notify_expiring_passports(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.notify_expiring_passports() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_expiring_passports() TO service_role;


--
-- Name: FUNCTION notify_overdue_invoices(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.notify_overdue_invoices() FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify_overdue_invoices() TO service_role;


--
-- Name: FUNCTION notify_payment_received(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.notify_payment_received() TO anon;
GRANT ALL ON FUNCTION public.notify_payment_received() TO authenticated;
GRANT ALL ON FUNCTION public.notify_payment_received() TO service_role;


--
-- Name: FUNCTION notify_sub_agent(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.notify_sub_agent() TO anon;
GRANT ALL ON FUNCTION public.notify_sub_agent() TO authenticated;
GRANT ALL ON FUNCTION public.notify_sub_agent() TO service_role;


--
-- Name: FUNCTION owner_only_change(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.owner_only_change() TO anon;
GRANT ALL ON FUNCTION public.owner_only_change() TO authenticated;
GRANT ALL ON FUNCTION public.owner_only_change() TO service_role;


--
-- Name: FUNCTION passport_handover_after(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.passport_handover_after() TO anon;
GRANT ALL ON FUNCTION public.passport_handover_after() TO authenticated;
GRANT ALL ON FUNCTION public.passport_handover_after() TO service_role;


--
-- Name: FUNCTION passport_handover_before(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.passport_handover_before() TO anon;
GRANT ALL ON FUNCTION public.passport_handover_before() TO authenticated;
GRANT ALL ON FUNCTION public.passport_handover_before() TO service_role;


--
-- Name: TABLE payments; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.payments TO anon;
GRANT ALL ON TABLE public.payments TO authenticated;
GRANT ALL ON TABLE public.payments TO service_role;


--
-- Name: FUNCTION payment_day(p public.payments); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.payment_day(p public.payments) FROM PUBLIC;
GRANT ALL ON FUNCTION public.payment_day(p public.payments) TO authenticated;
GRANT ALL ON FUNCTION public.payment_day(p public.payments) TO service_role;


--
-- Name: FUNCTION post_agent_payroll(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.post_agent_payroll() TO anon;
GRANT ALL ON FUNCTION public.post_agent_payroll() TO authenticated;
GRANT ALL ON FUNCTION public.post_agent_payroll() TO service_role;


--
-- Name: FUNCTION post_employee_payroll(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.post_employee_payroll() TO anon;
GRANT ALL ON FUNCTION public.post_employee_payroll() TO authenticated;
GRANT ALL ON FUNCTION public.post_employee_payroll() TO service_role;


--
-- Name: FUNCTION post_sub_agent_payout(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.post_sub_agent_payout() TO anon;
GRANT ALL ON FUNCTION public.post_sub_agent_payout() TO authenticated;
GRANT ALL ON FUNCTION public.post_sub_agent_payout() TO service_role;


--
-- Name: FUNCTION prevent_role_self_change(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.prevent_role_self_change() TO anon;
GRANT ALL ON FUNCTION public.prevent_role_self_change() TO authenticated;
GRANT ALL ON FUNCTION public.prevent_role_self_change() TO service_role;


--
-- Name: FUNCTION recalc_invoice_status(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.recalc_invoice_status() TO anon;
GRANT ALL ON FUNCTION public.recalc_invoice_status() TO authenticated;
GRANT ALL ON FUNCTION public.recalc_invoice_status() TO service_role;


--
-- Name: FUNCTION recycle_capture(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.recycle_capture() TO anon;
GRANT ALL ON FUNCTION public.recycle_capture() TO authenticated;
GRANT ALL ON FUNCTION public.recycle_capture() TO service_role;


--
-- Name: FUNCTION recycle_purge(p_batch bigint); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.recycle_purge(p_batch bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.recycle_purge(p_batch bigint) TO authenticated;
GRANT ALL ON FUNCTION public.recycle_purge(p_batch bigint) TO service_role;


--
-- Name: FUNCTION recycle_restore(p_batch bigint); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.recycle_restore(p_batch bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.recycle_restore(p_batch bigint) TO authenticated;
GRANT ALL ON FUNCTION public.recycle_restore(p_batch bigint) TO service_role;


--
-- Name: FUNCTION refunds_before_write(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.refunds_before_write() TO anon;
GRANT ALL ON FUNCTION public.refunds_before_write() TO authenticated;
GRANT ALL ON FUNCTION public.refunds_before_write() TO service_role;


--
-- Name: FUNCTION refunds_candidate_match(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.refunds_candidate_match() TO anon;
GRANT ALL ON FUNCTION public.refunds_candidate_match() TO authenticated;
GRANT ALL ON FUNCTION public.refunds_candidate_match() TO service_role;


--
-- Name: FUNCTION register_candidate(p jsonb); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.register_candidate(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.register_candidate(p jsonb) TO service_role;


--
-- Name: FUNCTION rls_auto_enable(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.rls_auto_enable() TO anon;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO authenticated;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO service_role;


--
-- Name: FUNCTION save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb) TO anon;
GRANT ALL ON FUNCTION public.save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.save_invoice_edit(p_id uuid, p_due date, p_notes text, p_items jsonb) TO service_role;


--
-- Name: FUNCTION set_arrived_from_visa(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.set_arrived_from_visa() TO anon;
GRANT ALL ON FUNCTION public.set_arrived_from_visa() TO authenticated;
GRANT ALL ON FUNCTION public.set_arrived_from_visa() TO service_role;


--
-- Name: FUNCTION set_arrived_on(p_candidate uuid, p_date date); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.set_arrived_on(p_candidate uuid, p_date date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_arrived_on(p_candidate uuid, p_date date) TO authenticated;
GRANT ALL ON FUNCTION public.set_arrived_on(p_candidate uuid, p_date date) TO service_role;


--
-- Name: FUNCTION stamp_stage_changed(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.stamp_stage_changed() TO anon;
GRANT ALL ON FUNCTION public.stamp_stage_changed() TO authenticated;
GRANT ALL ON FUNCTION public.stamp_stage_changed() TO service_role;


--
-- Name: FUNCTION sub_agent_names(); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.sub_agent_names() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sub_agent_names() TO authenticated;
GRANT ALL ON FUNCTION public.sub_agent_names() TO service_role;


--
-- Name: FUNCTION sub_agent_visa_progress(p_candidate uuid); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.sub_agent_visa_progress(p_candidate uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sub_agent_visa_progress(p_candidate uuid) TO authenticated;
GRANT ALL ON FUNCTION public.sub_agent_visa_progress(p_candidate uuid) TO service_role;


--
-- Name: FUNCTION sync_candidate_passport_expiry(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.sync_candidate_passport_expiry() TO anon;
GRANT ALL ON FUNCTION public.sync_candidate_passport_expiry() TO authenticated;
GRANT ALL ON FUNCTION public.sync_candidate_passport_expiry() TO service_role;


--
-- Name: FUNCTION sync_candidate_status(p_id uuid, p_target text, p_correct boolean); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.sync_candidate_status(p_id uuid, p_target text, p_correct boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_candidate_status(p_id uuid, p_target text, p_correct boolean) TO service_role;


--
-- Name: FUNCTION sync_from_passport(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.sync_from_passport() TO anon;
GRANT ALL ON FUNCTION public.sync_from_passport() TO authenticated;
GRANT ALL ON FUNCTION public.sync_from_passport() TO service_role;


--
-- Name: FUNCTION sync_from_visa(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.sync_from_visa() TO anon;
GRANT ALL ON FUNCTION public.sync_from_visa() TO authenticated;
GRANT ALL ON FUNCTION public.sync_from_visa() TO service_role;


--
-- Name: FUNCTION terms_mark_signed(p_id uuid); Type: ACL; Schema: public; Owner: postgres
--

REVOKE ALL ON FUNCTION public.terms_mark_signed(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.terms_mark_signed(p_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.terms_mark_signed(p_id uuid) TO service_role;


--
-- Name: FUNCTION touch_updated_at(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.touch_updated_at() TO anon;
GRANT ALL ON FUNCTION public.touch_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.touch_updated_at() TO service_role;


--
-- Name: FUNCTION update_updated_at(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.update_updated_at() TO anon;
GRANT ALL ON FUNCTION public.update_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.update_updated_at() TO service_role;


--
-- Name: FUNCTION update_vendor_balance(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.update_vendor_balance() TO anon;
GRANT ALL ON FUNCTION public.update_vendor_balance() TO authenticated;
GRANT ALL ON FUNCTION public.update_vendor_balance() TO service_role;


--
-- Name: FUNCTION user_role(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.user_role() TO anon;
GRANT ALL ON FUNCTION public.user_role() TO authenticated;
GRANT ALL ON FUNCTION public.user_role() TO service_role;


--
-- Name: FUNCTION vendor_bills_guard(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.vendor_bills_guard() TO anon;
GRANT ALL ON FUNCTION public.vendor_bills_guard() TO authenticated;
GRANT ALL ON FUNCTION public.vendor_bills_guard() TO service_role;


--
-- Name: TABLE agent_commissions; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.agent_commissions TO anon;
GRANT ALL ON TABLE public.agent_commissions TO authenticated;
GRANT ALL ON TABLE public.agent_commissions TO service_role;


--
-- Name: TABLE agent_payouts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.agent_payouts TO anon;
GRANT ALL ON TABLE public.agent_payouts TO authenticated;
GRANT ALL ON TABLE public.agent_payouts TO service_role;


--
-- Name: TABLE agents; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.agents TO anon;
GRANT ALL ON TABLE public.agents TO authenticated;
GRANT ALL ON TABLE public.agents TO service_role;


--
-- Name: TABLE arrival_followups; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.arrival_followups TO anon;
GRANT ALL ON TABLE public.arrival_followups TO authenticated;
GRANT ALL ON TABLE public.arrival_followups TO service_role;


--
-- Name: TABLE audit_logs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.audit_logs TO anon;
GRANT ALL ON TABLE public.audit_logs TO authenticated;
GRANT ALL ON TABLE public.audit_logs TO service_role;


--
-- Name: TABLE candidate_checklist; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.candidate_checklist TO authenticated;
GRANT ALL ON TABLE public.candidate_checklist TO service_role;


--
-- Name: TABLE candidate_documents; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.candidate_documents TO anon;
GRANT ALL ON TABLE public.candidate_documents TO authenticated;
GRANT ALL ON TABLE public.candidate_documents TO service_role;


--
-- Name: TABLE candidate_private; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.candidate_private TO authenticated;
GRANT ALL ON TABLE public.candidate_private TO service_role;


--
-- Name: TABLE candidate_status_links; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.candidate_status_links TO anon;
GRANT ALL ON TABLE public.candidate_status_links TO authenticated;
GRANT ALL ON TABLE public.candidate_status_links TO service_role;


--
-- Name: TABLE candidate_terms; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.candidate_terms TO anon;
GRANT ALL ON TABLE public.candidate_terms TO authenticated;
GRANT ALL ON TABLE public.candidate_terms TO service_role;


--
-- Name: TABLE candidates; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.candidates TO anon;
GRANT ALL ON TABLE public.candidates TO authenticated;
GRANT ALL ON TABLE public.candidates TO service_role;


--
-- Name: TABLE checklist_items; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.checklist_items TO authenticated;
GRANT ALL ON TABLE public.checklist_items TO service_role;


--
-- Name: TABLE cheques; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.cheques TO anon;
GRANT ALL ON TABLE public.cheques TO authenticated;
GRANT ALL ON TABLE public.cheques TO service_role;


--
-- Name: TABLE country_holidays; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.country_holidays TO anon;
GRANT ALL ON TABLE public.country_holidays TO authenticated;
GRANT ALL ON TABLE public.country_holidays TO service_role;


--
-- Name: SEQUENCE country_holidays_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.country_holidays_id_seq TO anon;
GRANT ALL ON SEQUENCE public.country_holidays_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.country_holidays_id_seq TO service_role;


--
-- Name: TABLE employee_payroll; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.employee_payroll TO anon;
GRANT ALL ON TABLE public.employee_payroll TO authenticated;
GRANT ALL ON TABLE public.employee_payroll TO service_role;


--
-- Name: TABLE employees; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.employees TO anon;
GRANT ALL ON TABLE public.employees TO authenticated;
GRANT ALL ON TABLE public.employees TO service_role;


--
-- Name: TABLE employer_jobs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.employer_jobs TO anon;
GRANT ALL ON TABLE public.employer_jobs TO authenticated;
GRANT ALL ON TABLE public.employer_jobs TO service_role;


--
-- Name: TABLE employer_lead_activities; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.employer_lead_activities TO anon;
GRANT ALL ON TABLE public.employer_lead_activities TO authenticated;
GRANT ALL ON TABLE public.employer_lead_activities TO service_role;


--
-- Name: TABLE employer_leads; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.employer_leads TO anon;
GRANT ALL ON TABLE public.employer_leads TO authenticated;
GRANT ALL ON TABLE public.employer_leads TO service_role;


--
-- Name: TABLE employers; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.employers TO anon;
GRANT ALL ON TABLE public.employers TO authenticated;
GRANT ALL ON TABLE public.employers TO service_role;


--
-- Name: TABLE expenses; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.expenses TO anon;
GRANT ALL ON TABLE public.expenses TO authenticated;
GRANT ALL ON TABLE public.expenses TO service_role;


--
-- Name: TABLE invoice_items; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.invoice_items TO anon;
GRANT ALL ON TABLE public.invoice_items TO authenticated;
GRANT ALL ON TABLE public.invoice_items TO service_role;


--
-- Name: TABLE invoices; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.invoices TO anon;
GRANT ALL ON TABLE public.invoices TO authenticated;
GRANT ALL ON TABLE public.invoices TO service_role;


--
-- Name: TABLE job_categories; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.job_categories TO anon;
GRANT ALL ON TABLE public.job_categories TO authenticated;
GRANT ALL ON TABLE public.job_categories TO service_role;


--
-- Name: TABLE loan_repayments; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.loan_repayments TO anon;
GRANT ALL ON TABLE public.loan_repayments TO authenticated;
GRANT ALL ON TABLE public.loan_repayments TO service_role;


--
-- Name: TABLE loans; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.loans TO anon;
GRANT ALL ON TABLE public.loans TO authenticated;
GRANT ALL ON TABLE public.loans TO service_role;


--
-- Name: SEQUENCE receipt_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.receipt_seq TO anon;
GRANT ALL ON SEQUENCE public.receipt_seq TO authenticated;
GRANT ALL ON SEQUENCE public.receipt_seq TO service_role;


--
-- Name: TABLE money_receipts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.money_receipts TO anon;
GRANT ALL ON TABLE public.money_receipts TO authenticated;
GRANT ALL ON TABLE public.money_receipts TO service_role;


--
-- Name: TABLE notifications; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.notifications TO anon;
GRANT ALL ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;


--
-- Name: TABLE passport_handovers; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.passport_handovers TO service_role;
GRANT SELECT,INSERT ON TABLE public.passport_handovers TO authenticated;


--
-- Name: TABLE passport_workflow_logs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.passport_workflow_logs TO anon;
GRANT ALL ON TABLE public.passport_workflow_logs TO authenticated;
GRANT ALL ON TABLE public.passport_workflow_logs TO service_role;


--
-- Name: TABLE passports; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.passports TO anon;
GRANT ALL ON TABLE public.passports TO authenticated;
GRANT ALL ON TABLE public.passports TO service_role;


--
-- Name: TABLE payroll; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.payroll TO anon;
GRANT ALL ON TABLE public.payroll TO authenticated;
GRANT ALL ON TABLE public.payroll TO service_role;


--
-- Name: TABLE profiles; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.profiles TO anon;
GRANT ALL ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;


--
-- Name: TABLE recycle_bin; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.recycle_bin TO service_role;
GRANT SELECT ON TABLE public.recycle_bin TO authenticated;


--
-- Name: SEQUENCE recycle_bin_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.recycle_bin_id_seq TO anon;
GRANT ALL ON SEQUENCE public.recycle_bin_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.recycle_bin_id_seq TO service_role;


--
-- Name: TABLE refunds; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.refunds TO anon;
GRANT ALL ON TABLE public.refunds TO authenticated;
GRANT ALL ON TABLE public.refunds TO service_role;


--
-- Name: TABLE sub_agent_payouts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.sub_agent_payouts TO anon;
GRANT ALL ON TABLE public.sub_agent_payouts TO authenticated;
GRANT ALL ON TABLE public.sub_agent_payouts TO service_role;


--
-- Name: TABLE sub_agents; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.sub_agents TO anon;
GRANT ALL ON TABLE public.sub_agents TO authenticated;
GRANT ALL ON TABLE public.sub_agents TO service_role;


--
-- Name: TABLE vendors; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.vendors TO anon;
GRANT ALL ON TABLE public.vendors TO authenticated;
GRANT ALL ON TABLE public.vendors TO service_role;


--
-- Name: TABLE vendor_balances; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.vendor_balances TO anon;
GRANT ALL ON TABLE public.vendor_balances TO authenticated;
GRANT ALL ON TABLE public.vendor_balances TO service_role;


--
-- Name: TABLE vendor_bill_balances; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.vendor_bill_balances TO anon;
GRANT ALL ON TABLE public.vendor_bill_balances TO authenticated;
GRANT ALL ON TABLE public.vendor_bill_balances TO service_role;


--
-- Name: TABLE vendor_bills; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.vendor_bills TO anon;
GRANT ALL ON TABLE public.vendor_bills TO authenticated;
GRANT ALL ON TABLE public.vendor_bills TO service_role;


--
-- Name: TABLE vendor_transactions; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.vendor_transactions TO anon;
GRANT ALL ON TABLE public.vendor_transactions TO authenticated;
GRANT ALL ON TABLE public.vendor_transactions TO service_role;


--
-- Name: TABLE visa_applications; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.visa_applications TO anon;
GRANT ALL ON TABLE public.visa_applications TO authenticated;
GRANT ALL ON TABLE public.visa_applications TO service_role;


--
-- Name: SEQUENCE voucher_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.voucher_seq TO anon;
GRANT ALL ON SEQUENCE public.voucher_seq TO authenticated;
GRANT ALL ON SEQUENCE public.voucher_seq TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--

\unrestrict IiUEenBLeDTmQf2MbFgLUAkdKDe67e31vHlbwfmdGVwQDbKCdGTUn10faI2QX7P

