-- Regression: invoice correctness (audit BO7, BO9, BO11, BO13).
-- save_invoice replaces lines and totals in one go; status changes follow a
-- fixed path with a trail; sending fills the due date from the payment terms;
-- only drafts can be deleted; new invoices get the workshop's how-to-pay text.

begin;
select plan(14);

select public.provision_account('inv-admin@example.test', 'admin'),
       public.provision_account('inv-client@example.test', 'client');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv-client@example.test', 'x', now(), '{"full_name":"Cara Client"}', '{}', now(), now());

update public.workshop_settings set payment_terms_days = 14, default_payment_instructions = 'Bank transfer, ref the invoice number' where id = 1;

insert into public.invoices (id, invoice_number, client_id, status)
values ('00000000-0000-0000-0000-0000000f1001', 'INV-TEST-1', '00000000-0000-0000-0000-0000000f0002', 'draft');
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
  $$ select from_status, to_status, reason from public.invoice_events where invoice_id = '00000000-0000-0000-0000-0000000f1001' order by id $$,
  $$ values ('draft'::text, 'sent'::text, null::text), ('sent', 'paid', null), ('paid', 'sent', 'Transfer bounced') $$,
  'every status change is in the history, with the reason');

delete from public.invoices where id = '00000000-0000-0000-0000-0000000f1001';
reset role;
select is((select count(*)::int from public.invoices where id = '00000000-0000-0000-0000-0000000f1001'), 1,
  'a sent invoice can''t be deleted');

select * from finish();
rollback;
