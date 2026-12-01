-- Regression: invoice correctness (audit BO7, BO9, BO11, BO13).
-- save_invoice replaces lines and totals in one go; status changes follow a
-- fixed path with a trail; sending fills the due date from the payment terms;
-- only drafts can be deleted; new invoices get the workshop's how-to-pay text.

begin;
select plan(23);

select public.provision_account('inv-admin@example.test', 'admin'),
       public.provision_account('inv-client@example.test', 'client'),
       public.provision_account('inv-manager@example.test', 'manager');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv-client@example.test', 'x', now(), '{"full_name":"Cara Client"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv-manager@example.test', 'x', now(), '{"full_name":"Max Manager"}', '{}', now(), now());

update public.workshop_settings set payment_terms_days = 14, default_payment_instructions = 'Bank transfer, ref the invoice number' where id = 1;

insert into public.invoices (id, invoice_number, client_id, status)
values ('00000000-0000-0000-0000-0000000f1001', 'INV-TEST-1', '00000000-0000-0000-0000-0000000f0002', 'draft');
insert into public.invoices (id, invoice_number, client_id, status, is_demo)
values ('00000000-0000-0000-0000-0000000f1002', 'DEMO-TEST-1', '00000000-0000-0000-0000-0000000f0002', 'sent', true);
insert into public.invoice_items (invoice_id, description, quantity, unit_price, total)
values ('00000000-0000-0000-0000-0000000f1001', 'Old line', 1, 10, 10);

select is((select payment_instructions from public.invoices where id = '00000000-0000-0000-0000-0000000f1001'),
  'Bank transfer, ref the invoice number', 'a new invoice gets the workshop''s how-to-pay text');

-- ---------------------------------------------------------------- admin, after 2FA
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f2001')::text, true);
set local role authenticated;

select lives_ok($$ select public.save_invoice('00000000-0000-0000-0000-0000000f1001',
  '{"tax_rate": 20, "discount_type": "percent", "discount_value": 10, "notes": "Thanks"}',
  '[{"description": "Labour", "quantity": 2, "unit_price": 50}, {"description": "Parts", "quantity": 1, "unit_price": 100}, {"description": "", "quantity": 1, "unit_price": 5}]') $$,
  'billing can save a draft');
select results_eq(
  $$ select subtotal, discount_amount, tax_amount, total from public.invoices where id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values (200::numeric, 20::numeric, 36::numeric, 216::numeric) $$,
  'totals are worked out on the server: discount off first, then tax');
select is((select count(*)::int from public.invoice_items where invoice_id = '00000000-0000-0000-0000-0000000f1001'), 2,
  'the old line is replaced and blank lines are skipped');

select throws_ok($$ select public.save_invoice('00000000-0000-0000-0000-0000000f1001', '{}', '[]') $$, '22023', null,
  'saving with no lines is refused');
select is((select count(*)::int from public.invoice_items where invoice_id = '00000000-0000-0000-0000-0000000f1001'), 2,
  'a refused save leaves the lines as they were');

select lives_ok($$ select public.set_invoice_status('00000000-0000-0000-0000-0000000f1001', 'sent') $$, 'billing can send a draft');
select is((select due_date from public.invoices where id = '00000000-0000-0000-0000-0000000f1001'),
  (now() at time zone 'Europe/London')::date + 14, 'sending with no due date uses the payment terms');

select throws_ok($$ select public.set_invoice_status('00000000-0000-0000-0000-0000000f1001', 'draft') $$, '22023', null,
  'a sent invoice can''t go back to draft');

select lives_ok($$ select public.set_invoice_status('00000000-0000-0000-0000-0000000f1001', 'paid') $$, 'billing can mark it paid');
select throws_ok($$ select public.set_invoice_status('00000000-0000-0000-0000-0000000f1001', 'sent') $$, '22023', null,
  'un-paying without a reason is refused');
select lives_ok($$ select public.set_invoice_status('00000000-0000-0000-0000-0000000f1001', 'sent', 'Transfer bounced') $$,
  'un-paying with a reason works');
select results_eq(
  $$ select from_status, to_status, reason from public.invoice_events where invoice_id = '00000000-0000-0000-0000-0000000f1001' and kind = 'status' order by id $$,
  $$ values ('draft'::text, 'sent'::text, null::text), ('sent', 'paid', null), ('paid', 'sent', 'Transfer bounced') $$,
  'every status change is in the history, with the reason');

-- Once sent, only the payment link and how-to-pay text change.
select throws_ok($$ select public.save_invoice('00000000-0000-0000-0000-0000000f1001', '{"tax_rate": 0}', '[{"description": "Sneaky", "quantity": 1, "unit_price": 1}]') $$,
  '22023', null, 'a sent invoice''s lines and totals can''t be saved');
select lives_ok($$ select public.save_invoice('00000000-0000-0000-0000-0000000f1001', '{"payment_instructions": "Pay by card"}') $$,
  'a sent invoice''s how-to-pay text can be saved');
update public.invoices set total = 1, notes = 'changed' where id = '00000000-0000-0000-0000-0000000f1001';
select throws_ok($$ insert into public.invoice_items (invoice_id, description, quantity, unit_price, total)
  values ('00000000-0000-0000-0000-0000000f1001', 'Extra', 1, 1, 1) $$, '42501', null,
  'lines can''t be added to a sent invoice through the API');

select lives_ok($$ select public.clear_demo_invoices() $$, 'an admin can clear the sample invoices');

delete from public.invoices where id = '00000000-0000-0000-0000-0000000f1001';
reset role;
select is((select count(*)::int from public.invoices where id = '00000000-0000-0000-0000-0000000f1001'), 1,
  'a sent invoice can''t be deleted');
select results_eq(
  $$ select total, notes, payment_instructions from public.invoices where id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values (216::numeric, 'Thanks'::text, 'Pay by card'::text) $$,
  'a sent invoice can''t be edited directly through the API');
select is((select count(*)::int from public.invoices where id = '00000000-0000-0000-0000-0000000f1002'), 0,
  'clearing the sample invoices removes a sent sample invoice');
select ok('invoice_events' = any(public.workshop_data_tables()), 'reset, backup and restore include the invoice history');


-- Only an admin (or the server) can mark an invoice as a sample.
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f2003')::text, true);
set local role authenticated;
insert into public.invoices (id, invoice_number, client_id, status, is_demo)
values ('00000000-0000-0000-0000-0000000f1003', 'INV-TEST-3', '00000000-0000-0000-0000-0000000f0002', 'draft', true);
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f2001')::text, true);
insert into public.invoices (id, invoice_number, client_id, status, is_demo)
values ('00000000-0000-0000-0000-0000000f1004', 'DEMO-TEST-4', '00000000-0000-0000-0000-0000000f0002', 'draft', true);
reset role;
select is((select is_demo from public.invoices where id = '00000000-0000-0000-0000-0000000f1003'), false,
  'a manager can''t mark an invoice as a sample');
select is((select is_demo from public.invoices where id = '00000000-0000-0000-0000-0000000f1004'), true,
  'an admin can mark an invoice as a sample');

select * from finish();
rollback;
