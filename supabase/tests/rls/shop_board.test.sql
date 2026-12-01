-- Regression: shop_board() and plan_work_from_quote() (audit SF5, SF13)
-- Planners see every open task and who is on a timer, without reading task_timers directly.
-- Staff without Project planning, clients and visitors get nothing. An accepted quote's lines
-- become tasks and one parts request, once each.

begin;
select plan(16);

select public.provision_account('sb-planner@example.test', 'staff'),
       public.provision_account('sb-tech@example.test', 'staff'),
       public.provision_account('sb-client@example.test', 'client'),
       public.provision_account('sb-admin@example.test', 'admin');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sb-planner@example.test', 'x', now(), '{"full_name":"Pia Planner"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sb-tech@example.test', 'x', now(), '{"full_name":"Tom Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sb-client@example.test', 'x', now(), '{"full_name":"Cleo Client"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sb-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now());

insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000f0001', 'planning');
insert into public.jobs (id, title, status, client_id)
values ('00000000-0000-0000-0000-0000000f1001', 'Board test project', 'pending', '00000000-0000-0000-0000-0000000f0003');
insert into public.job_tasks (id, job_id, title, status, assigned_to)
values ('00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f1001', 'Strip gearbox', 'in_progress', '00000000-0000-0000-0000-0000000f0002'),
       ('00000000-0000-0000-0000-0000000f2002', '00000000-0000-0000-0000-0000000f1001', 'Paint frame', 'pending', null);
insert into public.task_timers (user_id, task_id, job_id, started_at)
values ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f1001', now() - interval '2 hours');
insert into public.project_quotes (id, job_id, kind, title, status)
values ('00000000-0000-0000-0000-0000000f3001', '00000000-0000-0000-0000-0000000f1001', 'quote', 'Gearbox rebuild', 'accepted'),
       ('00000000-0000-0000-0000-0000000f3002', '00000000-0000-0000-0000-0000000f1001', 'quote', 'Old draft', 'draft');
insert into public.project_quote_items (id, quote_id, description, quantity, unit_price, position)
values ('00000000-0000-0000-0000-0000000f4001', '00000000-0000-0000-0000-0000000f3001', 'Labour: rebuild gearbox', 4, 60, 0),
       ('00000000-0000-0000-0000-0000000f4002', '00000000-0000-0000-0000-0000000f3001', 'Bearing 6204', 2, 12, 1),
       ('00000000-0000-0000-0000-0000000f4003', '00000000-0000-0000-0000-0000000f3002', 'Draft line', 1, 1, 0);

-- ---------------------------------------------------------------- the planner
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f5001')::text, true);
set local role authenticated;

select is_empty($$ select 1 from public.task_timers where user_id = '00000000-0000-0000-0000-0000000f0002' $$,
  'the planner still cannot read someone else''s timer directly');
select ok((select jsonb_path_exists(public.shop_board(), '$.timers[*] ? (@.user_id == "00000000-0000-0000-0000-0000000f0002")')),
  'the planner sees the technician''s running timer on the board');
select ok((select jsonb_path_exists(public.shop_board(), '$.tasks[*] ? (@.id == "00000000-0000-0000-0000-0000000f2002" && @.assigned_to == null)')),
  'the planner sees the unassigned task');
select ok((select jsonb_path_exists(public.shop_board(), '$.tasks[*] ? (@.id == "00000000-0000-0000-0000-0000000f2001" && @.timer_started_at != null)')),
  'the timed task carries when its timer started');
select ok((select jsonb_path_exists(public.shop_board(), '$.people[*] ? (@.name == "Tom Tech")')),
  'the technician is listed with their name');

select throws_ok($$ select public.plan_work_from_quote('00000000-0000-0000-0000-0000000f3002',
  '[{"quote_item_id":"00000000-0000-0000-0000-0000000f4003","title":"Draft"}]'::jsonb, '[]'::jsonb) $$,
  '22023', 'Only an accepted quote can become work', 'a quote that isn''t accepted can''t become work');
select throws_ok($$ select public.plan_work_from_quote('00000000-0000-0000-0000-0000000f3001',
  '[{"quote_item_id":"00000000-0000-0000-0000-0000000f4003","title":"Wrong"}]'::jsonb, '[]'::jsonb) $$,
  '22023', 'A line isn''t on this quote', 'lines from another quote are refused');

select is(public.plan_work_from_quote('00000000-0000-0000-0000-0000000f3001',
  '[{"quote_item_id":"00000000-0000-0000-0000-0000000f4001","title":"Rebuild gearbox","estimated_hours":4}]'::jsonb,
  '[{"quote_item_id":"00000000-0000-0000-0000-0000000f4002","description":"Bearing 6204","quantity":2}]'::jsonb),
  '{"tasks": 1, "parts": 1}'::jsonb, 'the planner turns the quote into one task and one part');
select results_eq(
  $$ select title, estimated_hours, status from public.job_tasks where quote_item_id = '00000000-0000-0000-0000-0000000f4001' $$,
  $$ values ('Rebuild gearbox'::text, 4::numeric, 'pending'::text) $$,
  'the task keeps its quote line and hours');
select results_eq(
  $$ select i.description, i.quantity, r.status from public.stock_request_items i join public.stock_requests r on r.id = i.request_id
     where i.quote_item_id = '00000000-0000-0000-0000-0000000f4002' $$,
  $$ values ('Bearing 6204'::text, 2::numeric, 'open'::text) $$,
  'the part becomes an open parts request line');
select throws_ok($$ select public.plan_work_from_quote('00000000-0000-0000-0000-0000000f3001',
  '[{"quote_item_id":"00000000-0000-0000-0000-0000000f4001","title":"Again"}]'::jsonb, '[]'::jsonb) $$,
  '22023', 'Some of these lines are already planned. Reload the page.', 'a line can''t be planned twice');

-- ---------------------------------------------------------------- staff without planning
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f5002')::text, true);
select throws_ok($$ select public.shop_board() $$, '42501', null, 'staff without Project planning can''t see the board');
select throws_ok($$ select public.plan_work_from_quote('00000000-0000-0000-0000-0000000f3001', '[]'::jsonb, '[]'::jsonb) $$,
  '42501', null, 'staff without Project planning can''t plan work');

-- ---------------------------------------------------------------- clients and 2FA
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f5003')::text, true);
select throws_ok($$ select public.shop_board() $$, '42501', null, 'a client can''t see the board');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0004',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f5004')::text, true);
select throws_ok($$ select public.shop_board() $$, '42501', null, 'an admin who has not passed 2FA is refused');

-- ---------------------------------------------------------------- visitors
reset role;
select ok(not has_function_privilege('anon', 'public.shop_board()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.plan_work_from_quote(uuid, jsonb, jsonb)', 'EXECUTE'),
  'visitors can''t call either function');

select * from finish();
rollback;
