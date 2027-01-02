\ir helpers.sql
\set VERBOSITY terse
SELECT t.login('owner');
INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I1'), 400, 'cash');
SELECT t.ok((SELECT status FROM public.invoices WHERE id = t.id('I1')) = 'partial', 'part payment marks the invoice partial');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I1'), 601, 'cash')$q$,
  'exceed', 'cannot collect more than the invoice total');
INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I1'), 600, 'bkash');
SELECT t.ok((SELECT status FROM public.invoices WHERE id = t.id('I1')) = 'paid', 'full payment marks the invoice paid');
SELECT t.ok((SELECT count(*) = 2 AND sum(amount) = 1000 FROM public.money_receipts WHERE invoice_id = t.id('I1')), 'every payment creates a receipt');
SELECT t.ok((SELECT revenue FROM public.finance_summary()) = 1000, 'revenue equals money received');

-- Manager: needs his own receipt file, used once, on his own invoice.
SELECT t.login('manager');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I2'), 100, 'cash')$q$,
  'Attach the receipt', 'manager cannot record money without a receipt');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method, receipt_path) VALUES (t.id('I2'), 100, 'cash', auth.uid()::text || '/missing.jpg')$q$,
  'not found', 'a receipt path with no file is refused');
INSERT INTO storage.objects (bucket_id, name) VALUES ('money-receipts', auth.uid()::text || '/a.jpg');
INSERT INTO public.payments (invoice_id, amount, method, receipt_path) VALUES (t.id('I2'), 100, 'cash', auth.uid()::text || '/a.jpg');
SELECT t.ok((SELECT received_by FROM public.payments WHERE invoice_id = t.id('I2')) = auth.uid(), 'payment is recorded under the manager');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method, receipt_path) VALUES (t.id('I2'), 100, 'cash', auth.uid()::text || '/a.jpg')$q$,
  'already used', 'one receipt cannot back two payments');
INSERT INTO storage.objects (bucket_id, name) VALUES ('money-receipts', auth.uid()::text || '/b.jpg');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method, receipt_path) VALUES (t.id('I1'), 1, 'cash', auth.uid()::text || '/b.jpg')$q$,
  'row-level security|not found|exceed', 'manager cannot add money to the owner''s invoice');
SELECT t.affects($q$DELETE FROM public.payments WHERE invoice_id = t.id('I2')$q$, 0, 'manager cannot delete a payment');
SELECT t.affects($q$UPDATE public.payments SET amount = 1 WHERE invoice_id = t.id('I2')$q$, 0, 'manager cannot edit a payment');

SELECT t.login('assistant');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I2'), 1, 'cash')$q$, 'row-level security|not found', 'assistant cannot record money');
SELECT t.login('sub1');
SELECT t.fails($q$INSERT INTO public.payments (invoice_id, amount, method) VALUES (t.id('I1'), 1, 'cash')$q$, 'row-level security|not found|exceed', 'sub agent cannot record money');

-- An invoice cannot say it is paid, or shrink, without the owner or the money.
SELECT t.login('manager');
UPDATE public.invoices SET status = 'paid' WHERE id = t.id('I2');
SELECT t.ok((SELECT status FROM public.invoices WHERE id = t.id('I2')) = 'partial', 'manager cannot mark an invoice paid without money');
SELECT t.fails($q$UPDATE public.invoices SET total = 1 WHERE id = t.id('I2')$q$, 'Only the owner', 'manager cannot lower a total');
SELECT t.affects($q$UPDATE public.invoices SET total = 900 WHERE id = t.id('I2')$q$, 1, 'manager can still raise a total');

-- Nobody can delete a payment from the app. If it is done in the SQL editor,
-- its receipt and the paid status go with it.
SELECT t.login('owner');
SELECT t.affects($q$DELETE FROM public.payments WHERE invoice_id = t.id('I1')$q$, 0, 'payments cannot be deleted from the app');
SELECT t.admin();
DELETE FROM public.payments WHERE invoice_id = t.id('I1') AND amount = 600;
SELECT t.ok((SELECT status FROM public.invoices WHERE id = t.id('I1')) = 'partial', 'deleting a payment reopens the invoice');
SELECT t.ok((SELECT count(*) = 1 AND sum(amount) = 400 FROM public.money_receipts WHERE invoice_id = t.id('I1')), 'deleting a payment removes its receipt only');
DELETE FROM public.payments WHERE invoice_id = t.id('I1');
SELECT t.ok((SELECT status FROM public.invoices WHERE id = t.id('I1')) = 'unpaid', 'no money means unpaid');

SELECT t.login('manager');
SELECT t.fails($q$UPDATE public.invoices SET status = 'refunded' WHERE id = t.id('I2')$q$, 'Only the owner', 'manager cannot mark an invoice refunded');
UPDATE public.invoices SET status = 'cancelled', cancel_reason = 'x' WHERE id = t.id('I2');
SELECT t.ok((SELECT status FROM public.invoices WHERE id = t.id('I2')) = 'cancelled', 'manager can still cancel');
