-- Regression: payments, walk-in invoices and the P&L "Charged" figure (audit BO3, BO4, BO8, BO10).
-- Also: a wrong payment is voided (kept, with a reason) and the invoice reopens; money on an
-- invoice blocks cancelling it and lowering its total below what's paid.
-- A walk-in gets an automatic draft at quality check. Shipping staff need the Take payment
-- permission to take payment at the counter; a part payment keeps the invoice open and the
-- rest marks it paid. Billing records a payment with a date and method. Marking an invoice
-- paid from the status menu records the rest as a payment. P&L Charged uses the invoice
-- after discount and before tax, including extra lines.
-- With the invoice History (20261201400000) and automatic drafts (20261201300000): a void that
-- un-pays an invoice is in its History; the receipt goes once, when it's fully paid; closing a
-- project leaves an automatic draft with money on it; backups cover both tables.

begin;
select plan(39);

select public.provision_account('pay-ship@example.test', 'staff'),
       public.provision_account('pay-bill@example.test', 'staff'),
       public.provision_account('pay-admin@example.test', 'admin');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pay-ship@example.test', 'x', now(), '{"full_name":"Sam Shipping"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pay-bill@example.test', 'x', now(), '{"full_name":"Bea Billing"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pay-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now());
insert into public.user_permissions (user_id, permission) values
  ('00000000-0000-0000-0000-0000000f0001', 'shipping'),
  ('00000000-0000-0000-0000-0000000f0002', 'billing');

-- A walk-in project passes its quality check.
insert into public.jobs (id, title, contact_name, contact_email)
values ('00000000-0000-0000-0000-0000000f1001', 'Walk-in pump', 'Wendy Walkin', 'wendy@example.test');
select set_config('shoplane.stage_rpc', 'on', true);
update public.jobs set status = 'completed' where id = '00000000-0000-0000-0000-0000000f1001';

select results_eq(
  $$ select client_id, bill_to_name, bill_to_email, status from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values (null::uuid, 'Wendy Walkin'::text, 'wendy@example.test'::text, 'draft'::text) $$,
  'a walk-in gets a draft invoice billed to the project contact');

-- Billing priced it: 200 of lines (150 quoted plus 50 extra), 20 off, 20% tax = 216.
update public.invoices set subtotal = 200, discount_type = 'amount', discount_value = 20, discount_amount = 20,
  tax_rate = 20, tax_amount = 36, total = 216
where job_id = '00000000-0000-0000-0000-0000000f1001';

select throws_ok(
  $$ insert into public.invoices (invoice_number, status, total) values ('INV-NOBODY', 'draft', 10) $$,
  '23514', null, 'an invoice needs a client or a bill-to name');

-- ---------------------------------------------------------------- shipping at the counter
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2001')::text, true);
set local role authenticated;

select results_eq(
  $$ select owed, can_take from public.handover_balance('00000000-0000-0000-0000-0000000f1001') $$,
  $$ values (216::numeric, false) $$,
  'shipping sees what is owed, and that they cannot take payment yet');
select throws_ok(
  $$ select public.record_handover_payment('00000000-0000-0000-0000-0000000f1001', 100, 'card') $$,
  '42501', null, 'shipping without Take payment cannot take payment');
select is_empty($$ select 1 from public.invoice_payments $$, 'shipping cannot read payments');

reset role;
insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000f0001', 'take_payment');
set local role authenticated;

select throws_ok(
  $$ select public.record_handover_payment('00000000-0000-0000-0000-0000000f1001', 300, 'card') $$,
  '22023', null, 'more than is owed is refused');
select is(public.record_handover_payment('00000000-0000-0000-0000-0000000f1001', 100, 'card', 'Terminal 1'), 116::numeric,
  'a part payment at the counter leaves 116 to pay');

reset role;
select results_eq(
  $$ select status, amount_paid from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values ('draft'::text, 100::numeric) $$,
  'a part payment keeps the invoice open');
set local role authenticated;

select is(public.record_handover_payment('00000000-0000-0000-0000-0000000f1001', 116, 'cash'), 0::numeric,
  'the rest at the counter leaves nothing to pay');

reset role;
select results_eq(
  $$ select status, amount_paid, paid_at is not null from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values ('paid'::text, 216::numeric, true) $$,
  'payments covering the total mark the invoice paid');
select results_eq(
  $$ select amount, method from public.invoice_payments p join public.invoices i on i.id = p.invoice_id
     where i.job_id = '00000000-0000-0000-0000-0000000f1001' order by p.created_at, p.amount $$,
  $$ values (100::numeric, 'card'::text), (116::numeric, 'cash'::text) $$,
  'each payment is kept with its amount and method');

-- ---------------------------------------------------------------- billing
-- Two invoices raised by hand for a counter customer.
insert into public.invoices (id, invoice_number, bill_to_name, status, subtotal, tax_amount, total)
values ('00000000-0000-0000-0000-0000000f3001', 'INV-PAY-2', 'Counter Customer', 'sent', 500, 0, 500),
       ('00000000-0000-0000-0000-0000000f3002', 'INV-PAY-3', 'Counter Customer', 'sent', 80, 0, 80),
       ('00000000-0000-0000-0000-0000000f3004', 'INV-PAY-5', 'Counter Customer', 'draft', 100, 0, 100);
insert into public.invoices (id, invoice_number, client_id, status, subtotal, tax_amount, total)
values ('00000000-0000-0000-0000-0000000f3005', 'INV-PAY-6', '00000000-0000-0000-0000-0000000f0003', 'sent', 100, 0, 100);
-- Both are known to an accounting system; Shoplane recorded f3001's payment there.
insert into public.accounting_connections (provider) values ('webhook') on conflict do nothing;
insert into public.accounting_links (provider, entity_type, local_id, external_id) values
  ('webhook', 'invoice', '00000000-0000-0000-0000-0000000f3001', 'ext-inv-1'),
  ('webhook', 'payment', '00000000-0000-0000-0000-0000000f3001', 'ext-pay-1'),
  ('webhook', 'invoice', '00000000-0000-0000-0000-0000000f3002', 'ext-inv-2');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2002')::text, true);
set local role authenticated;

select throws_ok(
  $$ select public.record_invoice_payment('00000000-0000-0000-0000-0000000f3001', 50, current_date + 5, 'bank_transfer') $$,
  '22023', null, 'a payment date in the future is refused');
select is(
  (public.record_invoice_payment('00000000-0000-0000-0000-0000000f3001', 500, current_date - 3, 'bank_transfer', 'BACS 123'))->>'status',
  'paid', 'billing records a back-dated bank transfer that pays it in full');
select is((select paid_at::date from public.invoices where id = '00000000-0000-0000-0000-0000000f3001'), current_date - 3,
  'paid on the day the money arrived, not the day it was recorded');
select throws_ok(
  $$ update public.invoices set amount_paid = 80 where id = '00000000-0000-0000-0000-0000000f3004' $$,
  '42501', null, 'billing cannot type in the amount paid');

-- The status menu marks the other one paid: the rest is recorded as a payment.
select public.set_invoice_status('00000000-0000-0000-0000-0000000f3002', 'paid');
select results_eq(
  $$ select amount, method from public.invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000f3002' $$,
  $$ values (80::numeric, 'other'::text) $$,
  'marking paid from the status menu records the rest as one payment');

-- A payment entered by mistake is voided with a reason; the invoice reopens.
select throws_ok(
  $$ select public.void_invoice_payment((select id from public.invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000f3001'), '  ') $$,
  '22023', null, 'voiding a payment needs a reason');
select is(
  (public.void_invoice_payment((select id from public.invoice_payments where invoice_id = '00000000-0000-0000-0000-0000000f3001'), 'Entered on the wrong invoice'))->>'status',
  'sent', 'voiding the payment reopens a paid invoice');
reset role;
select results_eq(
  $$ select from_status, to_status, reason from public.invoice_events
     where invoice_id = '00000000-0000-0000-0000-0000000f3001' and kind = 'status' order by id desc limit 1 $$,
  $$ values ('paid'::text, 'sent'::text, 'Payment void: Entered on the wrong invoice'::text) $$,
  'the void that un-paid it is in the invoice History, with the reason');
select results_eq(
  $$ select entity_type from public.accounting_links where local_id = '00000000-0000-0000-0000-0000000f3001' order by entity_type $$,
  $$ values ('invoice'::text), ('payment'::text) $$,
  'a payment Shoplane recorded in the accounting system keeps its link for the unpay job, with no void marker');
set local role authenticated;
select results_eq(
  $$ select i.amount_paid, i.paid_at is null, p.voided_at is not null from public.invoices i join public.invoice_payments p on p.invoice_id = i.id
     where i.id = '00000000-0000-0000-0000-0000000f3001' $$,
  $$ values (0::numeric, true, true) $$,
  'the voided payment stays listed but no longer counts');

-- A part-paid invoice can't be cancelled while money is on it.
select lives_ok(
  $$ select public.record_invoice_payment('00000000-0000-0000-0000-0000000f3001', 50, current_date, 'cash') $$,
  'a part payment on the reopened invoice');
select throws_ok(
  $$ select public.set_invoice_status('00000000-0000-0000-0000-0000000f3001', 'cancelled') $$,
  '22023', null, 'an invoice with payments on it cannot be cancelled');
-- A walk-in's draft can be edited and paid into; its total can't drop below what's paid.
select lives_ok(
  $$ select public.record_invoice_payment('00000000-0000-0000-0000-0000000f3004', 60, current_date, 'cash') $$,
  'a part payment on a walk-in draft');
select throws_ok(
  $$ update public.invoices set total = 40 where id = '00000000-0000-0000-0000-0000000f3004' $$,
  '22023', null, 'the total cannot drop below what has been paid');

-- Moving a paid invoice back to sent voids its payments.
select public.set_invoice_status('00000000-0000-0000-0000-0000000f3002', 'sent', 'Marked paid by mistake');
select results_eq(
  $$ select i.amount_paid, (select count(*) from public.invoice_payments p where p.invoice_id = i.id and p.voided_at is null)
     from public.invoices i where i.id = '00000000-0000-0000-0000-0000000f3002' $$,
  $$ values (0::numeric, 0::bigint) $$,
  'un-paying from the status menu voids the automatic payments');
reset role;
select ok(exists (select 1 from public.accounting_links where local_id = '00000000-0000-0000-0000-0000000f3002' and entity_type = 'payment_void'),
  'with no Shoplane payment there, un-paying leaves a void marker so the sync does not re-pay it');
set local role authenticated;

-- With real payments recorded, un-paying from the menu is refused: void them one by one.
select throws_ok(
  $$ select public.set_invoice_status((select id from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1001'), 'sent', 'Testing') $$,
  '22023', null, 'a paid invoice with real payments is not un-paid from the status menu');
-- Its currency is fixed once money is on it.
select throws_ok(
  $$ update public.invoices set fx_rate = 2 where id = '00000000-0000-0000-0000-0000000f3004' $$,
  '22023', null, 'the exchange rate cannot change once paid into');

-- The receipt email goes once, when the payments cover the total, not on a part payment.
select lives_ok(
  $$ select public.record_invoice_payment('00000000-0000-0000-0000-0000000f3005', 40, current_date, 'card') $$,
  'a part payment on a portal client''s invoice');
reset role;
select is((select count(*) from public.invoice_events where invoice_id = '00000000-0000-0000-0000-0000000f3005' and kind = 'receipt'), 0::bigint,
  'a part payment sends no receipt');
set local role authenticated;
select is((public.record_invoice_payment('00000000-0000-0000-0000-0000000f3005', 60, current_date, 'card'))->>'status', 'paid',
  'the rest pays it');
reset role;
select is((select count(*) from public.invoice_events where invoice_id = '00000000-0000-0000-0000-0000000f3005' and kind = 'receipt'), 1::bigint,
  'paying it in full asks for one receipt (not set up here, so History says it was not sent)');
set local role authenticated;

reset role;
-- Payments stay with their invoice, whoever deletes it.
select throws_ok(
  $$ delete from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1001' $$,
  '22023', null, 'an invoice with payments cannot be deleted');
-- A portal client's draft can't be paid before it's sent.
insert into public.invoices (id, invoice_number, client_id, status, subtotal, tax_amount, total)
values ('00000000-0000-0000-0000-0000000f3003', 'INV-PAY-4', '00000000-0000-0000-0000-0000000f0003', 'draft', 40, 0, 40);
set local role authenticated;
select throws_ok(
  $$ select public.record_invoice_payment('00000000-0000-0000-0000-0000000f3003', 10, current_date, 'cash') $$,
  '22023', null, 'a portal client''s unsent draft cannot be paid');

-- ---------------------------------------------------------------- closing a project
-- A walk-in's automatic draft with a part payment on it survives the project being closed
-- (cancelling it would fail); billing decides.
reset role;
insert into public.jobs (id, title, contact_name)
values ('00000000-0000-0000-0000-0000000f1002', 'Walk-in valve', 'Val Walkin');
select set_config('shoplane.stage_rpc', 'on', true);
update public.jobs set status = 'completed' where id = '00000000-0000-0000-0000-0000000f1002';
update public.invoices set subtotal = 90, total = 90 where job_id = '00000000-0000-0000-0000-0000000f1002';
set local role authenticated;
select lives_ok(
  $$ select public.record_invoice_payment((select id from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1002'), 30, current_date, 'cash') $$,
  'a part payment on the walk-in''s automatic draft');
reset role;
select set_config('shoplane.stage_rpc', 'on', true);
update public.jobs set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000f1002';
select results_eq(
  $$ select status, auto_drafted from public.invoices where job_id = '00000000-0000-0000-0000-0000000f1002' $$,
  $$ values ('draft'::text, true) $$,
  'closing the project leaves an automatic draft that has a payment on it');

select ok(public.workshop_data_tables() @> array['invoices', 'invoice_events', 'invoice_items', 'invoice_payments'],
  'reset, backup and restore cover the invoice History and payments');

-- ---------------------------------------------------------------- P&L
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f2003')::text, true);
set local role authenticated;
select results_eq(
  $$ select charged, paid from public.project_financials() where id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values (180::numeric, 216::numeric) $$,
  'P&L Charged is the invoice after discount and before tax');

select * from finish();
rollback;
