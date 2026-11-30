-- Regression: stores and purchasing fixes from the November 2026 shop-floor audit.
-- Decimal stock, the cost a part moved at, one live order per request line,
-- cancelling and over-receiving purchase orders, no self-approval, issuing on
-- receipt, requesters cancelling their own lines, and 2FA on every stores function.

begin;
select plan(21);

-- People: a storekeeper, a technician on the project, a manager (approves) and an admin.
select public.provision_account('sp-stores@example.test', 'staff'),
       public.provision_account('sp-tech@example.test', 'staff'),
       public.provision_account('sp-manager@example.test', 'manager'),
       public.provision_account('sp-admin@example.test', 'admin'),
       public.provision_account('sp-client@example.test', 'client');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-stores@example.test', 'x', now(), '{"full_name":"Sam Stores"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-tech@example.test', 'x', now(), '{"full_name":"Tia Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-manager@example.test', 'x', now(), '{"full_name":"Max Manager"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-client@example.test', 'x', now(), '{"full_name":"Cal Client"}', '{}', now(), now());
insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000f0001', 'inventory');
update public.workshop_settings set purchase_manager_limit = 1000 where id = 1;
insert into public.jobs (id, title, client_id, assigned_staff_id)
values ('00000000-0000-0000-0000-0000000f1001', 'Stores test project', '00000000-0000-0000-0000-0000000f0005', '00000000-0000-0000-0000-0000000f0002');
insert into public.suppliers (id, name) values ('00000000-0000-0000-0000-0000000f1002', 'SP Supplies');
insert into public.inventory_items (id, name, unit, unit_cost, quantity, min_stock)
values ('00000000-0000-0000-0000-0000000f1003', 'SP hydraulic oil', 'L', 4, 10, 0.5);

select is((select string_agg(data_type, ',' order by table_name, column_name) from information_schema.columns
           where table_schema = 'public' and ((table_name = 'inventory_items' and column_name in ('quantity', 'min_stock'))
              or (table_name = 'inventory_transactions' and column_name = 'quantity'))),
  'numeric,numeric,numeric', 'stock quantities hold decimals');

-- ---------------------------------------------------------------- the technician asks for parts
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2002')::text, true);
set local role authenticated;
select public.request_parts('00000000-0000-0000-0000-0000000f1001',
  '[{"item_id":"00000000-0000-0000-0000-0000000f1003","quantity":2.5},{"description":"SP hose","quantity":1},{"description":"SP filter","quantity":2}]'::jsonb);
reset role;
create temp table sp_lines as
  select l.id, l.description from public.stock_request_items l join public.stock_requests r on r.id = l.request_id
  where r.job_id = '00000000-0000-0000-0000-0000000f1001';
grant select on sp_lines to authenticated;

-- ---------------------------------------------------------------- stores issues and adjusts
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2001')::text, true);
set local role authenticated;
select lives_ok($$ select public.issue_parts((select id from sp_lines where description = 'SP hydraulic oil'), 2.5) $$,
  'stores issues 2.5 L');
select is((select quantity from public.inventory_items where id = '00000000-0000-0000-0000-0000000f1003'), 7.5::numeric,
  'stock goes down by exactly 2.5');
select is((select unit_cost from public.inventory_transactions where job_id = '00000000-0000-0000-0000-0000000f1001' and type = 'out'), 4::numeric,
  'the issue keeps the cost it went out at');
select is(public.adjust_stock('00000000-0000-0000-0000-0000000f1003', 'in', 0.5), 8::numeric,
  'adjusting adds 0.5 to the stock as it is now');
select throws_ok($$ select public.adjust_stock('00000000-0000-0000-0000-0000000f1003', 'out', 1) $$, '22023', null,
  'taking stock away needs a reason');
reset role;
update public.inventory_items set unit_cost = 10 where id = '00000000-0000-0000-0000-0000000f1003';
set local role authenticated;
select lives_ok($$ select public.return_parts('00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000f1003', 1) $$,
  'stores takes 1 L back');
select is((select unit_cost from public.inventory_transactions where job_id = '00000000-0000-0000-0000-0000000f1001' and type = 'in'), 4::numeric,
  'the return comes off the project at the cost it went on at, not today''s');

-- ---------------------------------------------------------------- one live order per line
insert into public.purchase_orders (id, supplier_id, created_by) values
  ('00000000-0000-0000-0000-0000000f3001', '00000000-0000-0000-0000-0000000f1002', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f3002', '00000000-0000-0000-0000-0000000f1002', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f3003', '00000000-0000-0000-0000-0000000f1002', '00000000-0000-0000-0000-0000000f0001');
insert into public.purchase_order_items (id, po_id, request_item_id, description, quantity, unit_cost)
values ('00000000-0000-0000-0000-0000000f4001', '00000000-0000-0000-0000-0000000f3001', (select id from sp_lines where description = 'SP hose'), 'SP hose', 1, 5);
select is((select status from public.stock_request_items where id = (select id from sp_lines where description = 'SP hose')), 'ordering',
  'a line on a draft purchase order shows as being ordered');
select throws_ok($$ insert into public.purchase_order_items (po_id, request_item_id, description, quantity)
                    values ('00000000-0000-0000-0000-0000000f3002', (select id from sp_lines where description = 'SP hose'), 'SP hose', 1) $$,
  '23505', null, 'the same line cannot go on a second order');
insert into public.purchase_order_items (po_id, request_item_id, description, quantity, unit_cost)
values ('00000000-0000-0000-0000-0000000f3003', (select id from sp_lines where description = 'SP filter'), 'SP filter', 2, 3);
select public.submit_purchase_order('00000000-0000-0000-0000-0000000f3001'),
       public.submit_purchase_order('00000000-0000-0000-0000-0000000f3003');

-- ---------------------------------------------------------------- approval
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f2003')::text, true);
select is(public.decide_purchase_order('00000000-0000-0000-0000-0000000f3001', true), 'approved',
  'a manager approves an order stores started');
select public.decide_purchase_order('00000000-0000-0000-0000-0000000f3003', true);
insert into public.purchase_orders (id, supplier_id, created_by)
values ('00000000-0000-0000-0000-0000000f3004', '00000000-0000-0000-0000-0000000f1002', '00000000-0000-0000-0000-0000000f0003');
insert into public.purchase_order_items (po_id, description, quantity, unit_cost) values ('00000000-0000-0000-0000-0000000f3004', 'SP rags', 1, 2);
select public.submit_purchase_order('00000000-0000-0000-0000-0000000f3004');
select throws_ok($$ select public.decide_purchase_order('00000000-0000-0000-0000-0000000f3004', true) $$, '42501', null,
  'a manager cannot approve an order they started');

-- ---------------------------------------------------------------- receiving and cancelling
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2001')::text, true);
select throws_ok($$ select public.receive_purchase_order('00000000-0000-0000-0000-0000000f3001',
                      '[{"line_id":"00000000-0000-0000-0000-0000000f4001","quantity":3}]'::jsonb) $$,
  '22023', null, 'receiving more than was ordered is refused');
select is(public.receive_purchase_order('00000000-0000-0000-0000-0000000f3001',
            '[{"line_id":"00000000-0000-0000-0000-0000000f4001","quantity":1}]'::jsonb, false, true), 'received',
  'receiving what was ordered closes the order');
select is((select status from public.stock_request_items where id = (select id from sp_lines where description = 'SP hose')), 'issued',
  'parts ordered for the project are issued to it on receipt');
select lives_ok($$ select public.cancel_purchase_order('00000000-0000-0000-0000-0000000f3003', 'Supplier has none') $$,
  'stores cancels an approved order');
select is((select status from public.stock_request_items where id = (select id from sp_lines where description = 'SP filter')), 'open',
  'its parts go back to waiting for stores');

-- ---------------------------------------------------------------- the technician cancels their own line
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2002')::text, true);
select lives_ok($$ select public.cancel_request_line((select id from sp_lines where description = 'SP filter')) $$,
  'the technician cancels a part they asked for');
select throws_ok($$ select public.cancel_request_line((select id from sp_lines where description = 'SP hydraulic oil')) $$, '42501', null,
  'but not one stores has already issued');

-- ---------------------------------------------------------------- 2FA
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0004',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2004')::text, true);
select throws_ok($$ select public.adjust_stock('00000000-0000-0000-0000-0000000f1003', 'in', 1) $$, '42501', null,
  'an admin who has not passed 2FA cannot change stock');
reset role;

select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('request_parts', 'issue_parts', 'return_parts', 'adjust_stock', 'cancel_request_line',
    'submit_purchase_order', 'decide_purchase_order', 'mark_purchase_ordered', 'receive_purchase_order', 'cancel_purchase_order')
    and position('assert_verified_session' in p.prosrc) = 0 $$,
  'every stores and purchasing function checks 2FA');

select * from finish();
rollback;
