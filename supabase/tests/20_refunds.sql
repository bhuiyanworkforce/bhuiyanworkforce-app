\ir helpers.sql
\set VERBOSITY terse
SELECT t.login('owner');
INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I2'), 100, 'cash');
INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I1'), 600, 'cash');
SELECT t.fails($q$INSERT INTO public.refunds (invoice_id, amount, status, reason) VALUES (t.id('I1'), 601, 'paid', 'x')$q$,
  'exceeds', 'cannot refund more than was received');
SELECT t.fails($q$INSERT INTO public.refunds (invoice_id, candidate_id, amount, status, reason) VALUES (t.id('I1'), t.id('C2'), 10, 'paid', 'x')$q$,
  'different candidate', 'cannot refund against another candidate''s invoice');

SELECT t.login('manager');
SELECT t.fails($q$INSERT INTO public.refunds (invoice_id, amount, status, reason) VALUES (t.id('I2'), 10, 'paid', 'x')$q$,
  'row-level security', 'manager cannot pay a refund');
INSERT INTO public.refunds (id, invoice_id, amount, status, reason) VALUES (t.id('R1'), t.id('I2'), 10, 'pending', 'request');
SELECT t.affects($q$UPDATE public.refunds SET status = 'approved' WHERE id = t.id('R1')$q$, 0, 'manager cannot approve a refund');

SELECT t.login('owner');
INSERT INTO public.refunds (id, invoice_id, amount, status, reason) VALUES (t.id('R2'), t.id('I1'), 400, 'paid', 'visa refused');
SELECT t.ok((SELECT voucher_no IS NOT NULL AND candidate_id = t.id('C1') AND paid_at IS NOT NULL FROM public.refunds WHERE id = t.id('R2')),
  'a paid refund gets a voucher, a date and the candidate');
SELECT t.fails($q$INSERT INTO public.refunds (invoice_id, amount, status, reason) VALUES (t.id('I1'), 201, 'paid', 'x')$q$,
  'exceeds', 'two refunds together cannot exceed the money received');
SELECT t.ok((SELECT revenue - refunds FROM public.finance_summary()) = 300, 'refunds come off revenue once');
SELECT t.fails($q$UPDATE public.refunds SET status = 'pending' WHERE id = t.id('R2')$q$, 'reopened|posted', 'a paid refund cannot be reopened');
SELECT t.fails($q$DELETE FROM public.refunds WHERE id = t.id('R2')$q$, 'cannot be deleted', 'a paid refund cannot be deleted');

SELECT t.login('assistant');
SELECT t.ok((SELECT count(*) FROM public.refunds) = 0, 'assistant sees no refunds');
SELECT t.login('sub1');
SELECT t.ok((SELECT count(*) FROM public.refunds) = 0, 'sub agent sees no refunds');
