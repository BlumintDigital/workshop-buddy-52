-- Field workers and callouts (20261202100000_field_callouts.sql).
-- A field worker sees and acts on only the callouts they're going on: not other
-- callouts, not workshop projects (even ones they led before), not stock, goals or team
-- reports, and team grants don't widen that. Signing off skips the shipping queue, makes
-- the draft invoice, and follows the workshop's "Payment before hand-over" rule.

begin;
select plan(57);

select public.provision_account('fc-worker1@example.test', 'staff'),
       public.provision_account('fc-worker2@example.test', 'staff'),
       public.provision_account('fc-reception@example.test', 'staff'),
       public.provision_account('fc-tech@example.test', 'staff'),
       public.provision_account('fc-admin@example.test', 'admin');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000fc001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-worker1@example.test', 'x', now(), '{"full_name":"Fern Field"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-worker2@example.test', 'x', now(), '{"full_name":"Wes Worker"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-reception@example.test', 'x', now(), '{"full_name":"Rita Reception"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-tech@example.test', 'x', now(), '{"full_name":"Tom Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now());
update public.workshop_settings set timer_closing_time = null, handover_payment = 'off' where id = 1;

-- A workshop project field worker 1 led before they became a field worker, with a team task.
select set_config('shoplane.stage_rpc', 'on', true);
insert into public.jobs (id, title, status, contact_name, assigned_staff_id) values
  ('00000000-0000-0000-0000-0000000fc101', 'Workshop project', 'in_progress', 'Walk-in', '00000000-0000-0000-0000-0000000fc001');
select set_config('shoplane.stage_rpc', 'off', true);
insert into public.job_tasks (id, job_id, title, status, assigned_to) values
  ('00000000-0000-0000-0000-0000000fc201', '00000000-0000-0000-0000-0000000fc101', 'Bench work', 'pending', '00000000-0000-0000-0000-0000000fc004');

insert into public.user_permissions (user_id, permission) values
  ('00000000-0000-0000-0000-0000000fc001', 'field_work'),
  ('00000000-0000-0000-0000-0000000fc001', 'take_payment'),
  ('00000000-0000-0000-0000-0000000fc002', 'field_work'),
  ('00000000-0000-0000-0000-0000000fc003', 'reception');
-- A team that would grant reception and take_payment, with field worker 1 and the tech in it.
insert into public.departments (id, name) values ('00000000-0000-0000-0000-0000000fc401', 'Front desk');
insert into public.department_permissions (department_id, permission) values
  ('00000000-0000-0000-0000-0000000fc401', 'reception'), ('00000000-0000-0000-0000-0000000fc401', 'take_payment');
insert into public.department_members (department_id, user_id) values
  ('00000000-0000-0000-0000-0000000fc401', '00000000-0000-0000-0000-0000000fc001'),
  ('00000000-0000-0000-0000-0000000fc401', '00000000-0000-0000-0000-0000000fc004');
insert into public.inventory_items (name, unit, quantity) values ('FC copper pipe', 'm', 12);
insert into public.monthly_revenue_goals (year, month, goal_amount) values (2026, 12, 50000);

select ok(public.is_field_worker('00000000-0000-0000-0000-0000000fc001'), 'a staff member with field_work is a field worker');
select ok(not public.is_field_worker('00000000-0000-0000-0000-0000000fc004'), 'an ordinary technician is not');
select throws_ok($$ update public.job_tasks set assigned_to = '00000000-0000-0000-0000-0000000fc001' where id = '00000000-0000-0000-0000-0000000fc201' $$, '22023', null,
  'a field worker can''t be given a workshop task');
select ok(not public.has_permission('00000000-0000-0000-0000-0000000fc001', 'reception'), 'a team grant doesn''t give a field worker reception');
select ok(public.has_permission('00000000-0000-0000-0000-0000000fc001', 'take_payment'), 'a field worker can still hold take_payment');
select ok(public.has_permission('00000000-0000-0000-0000-0000000fc004', 'reception'), 'the same team grant still works for a technician');
select throws_ok($$ update public.jobs set assigned_staff_id = '00000000-0000-0000-0000-0000000fc002' where id = '00000000-0000-0000-0000-0000000fc101' $$, '22023', null,
  'a field worker can''t be made lead of a workshop project');
select throws_ok($$ insert into public.jobs (title, status, contact_name, assigned_staff_id) values ('X', 'received', 'Y', '00000000-0000-0000-0000-0000000fc002') $$, '22023', null,
  'nor be the lead on a new workshop project');
select throws_ok($$ insert into public.jobs (title, status, contact_name, callout_crew) values ('X', 'received', 'Y', array['00000000-0000-0000-0000-0000000fc002'::uuid]) $$, '22023', null,
  'a workshop project has nobody going on it');

-- ---------------------------------------------------------------- Reception books callouts
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc301')::text, true);
set local role authenticated;

select lives_ok($$ select set_config('fc.one', public.create_callout(jsonb_build_object(
    'title', 'Boiler service', 'contact_name', 'Sam Lee', 'contact_phone', '07700 900123',
    'site_address', '1 High Street, Leeds', 'visit_date', current_date, 'visit_from', '09:00', 'visit_to', '11:00',
    'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc001'), 'fixed_price', 120))::text, true) $$,
  'reception books a fixed-price callout for field worker 1');
select is(public.create_callout(jsonb_build_object(
    'title', 'Boiler service', 'contact_name', 'Sam Lee', 'contact_phone', '07700 900123',
    'site_address', '1 High Street, Leeds', 'visit_date', current_date, 'visit_from', '09:00', 'visit_to', '11:00',
    'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc001'), 'fixed_price', 120)), current_setting('fc.one')::uuid,
  'a double press returns the same callout');
select is((select count(*)::int from public.jobs where title = 'Boiler service'), 1, 'and books it only once');
select lives_ok($$ select set_config('fc.two', public.create_callout(jsonb_build_object(
    'title', 'Leak check', 'contact_name', 'Ann Ash', 'site_address', '2 Low Road, York', 'visit_date', current_date,
    'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc002')))::text, true) $$,
  'reception books a quote-on-site callout for field worker 2');
select throws_ok($$ select public.create_callout(jsonb_build_object(
    'title', 'X', 'contact_name', 'Y', 'site_address', 'Z', 'visit_date', current_date,
    'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc004'))) $$, '22023', null,
  'only field workers can go on a callout');
select throws_ok($$ select public.create_callout(jsonb_build_object(
    'title', 'X', 'contact_name', 'Y', 'visit_date', current_date,
    'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc001'))) $$, '22023', null,
  'a callout needs a site address');
select results_eq($$ select status, is_callout, callout_crew from public.jobs where id = current_setting('fc.one')::uuid $$,
  $$ values ('pending'::text, true, array['00000000-0000-0000-0000-0000000fc001'::uuid]) $$,
  'a callout that goes straight to the visit starts approved, with its crew');

-- ---------------------------------------------------------------- Field worker 1
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc302')::text, true);

select results_eq($$ select id from public.jobs $$, $$ select current_setting('fc.one')::uuid $$,
  'a field worker sees only their own callout: not the other callout, not the workshop project they lead');
select is(public.can_view_job(auth.uid(), '00000000-0000-0000-0000-0000000fc101'), false,
  'can_view_job refuses the workshop project, even though they''re its lead');
select is((select count(*)::int from public.project_people('00000000-0000-0000-0000-0000000fc101')), 0,
  'project_people refuses it too');
select is(public.can_view_job(auth.uid(), current_setting('fc.two')::uuid), false, 'can_view_job refuses someone else''s callout');
select is((select count(*)::int from public.job_tasks), 1, 'they see just their site-visit task');
select is((select count(*)::int from pg_policies where tablename in ('job_updates', 'inventory_items', 'monthly_revenue_goals', 'department_permissions', 'department_members')
    and policyname = 'Field workers see only their callouts'),
  (select count(*)::int from unnest(array['job_updates', 'inventory_items', 'monthly_revenue_goals', 'department_permissions', 'department_members']) t
    where to_regclass('public.' || t) is not null),
  'every one of these tables that exists has the field-worker rule');
select is((select count(*)::int from public.project_quote_items), 0, 'quote lines are hidden from field workers');
select is((select count(*)::int from public.inventory_items), 0, 'stock (with costs and suppliers) is hidden');
select is((select quantity from public.stock_picker() where name = 'FC copper pipe'), 12::numeric, 'the parts picker still lists it, with what''s in stock');
select is((select count(*)::int from public.monthly_revenue_goals), 0, 'revenue goals are hidden');
select is((select count(*)::int from public.department_permissions), 0, 'team permissions are hidden');
select is((select count(*)::int from public.department_members), 1, 'of team memberships, only their own');
select is((select count(*)::int from public.team_performance(now() - interval '1 year', now())), 0, 'team performance is refused');
select is((select count(*)::int from public.goal_summary(now() - interval '1 year', now())), 0, 'the goal summary is refused');
select throws_ok($$ select public.start_task_timer('00000000-0000-0000-0000-0000000fc201') $$, '42501', null,
  'they can''t time a workshop task');
select throws_ok($$ select public.create_callout(jsonb_build_object('title', 'X', 'contact_name', 'Y', 'site_address', 'Z',
    'visit_date', current_date, 'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc001'))) $$, '42501', null,
  'a team''s reception grant doesn''t let them book callouts');
select lives_ok($$ select public.start_task_timer((select id from public.job_tasks where job_id = current_setting('fc.one')::uuid)) $$,
  'they start the timer on their callout');
select throws_ok($$ select public.start_task_timer((select t.id from public.job_tasks t where t.job_id = current_setting('fc.two')::uuid)) $$, 'P0002', null,
  'they can''t start a task on someone else''s callout (it doesn''t exist for them)');
select lives_ok($$ select public.callout_on_my_way(current_setting('fc.one')::uuid) $$, 'they say they''re on the way');
select throws_ok($$ select public.callout_on_my_way(current_setting('fc.one')::uuid) $$, '22023', null,
  'not again within 15 minutes');
select throws_ok($$ select public.callout_on_my_way(current_setting('fc.two')::uuid) $$, '42501', null,
  'not for someone else''s callout');
select throws_ok($$ select public.sign_off_callout(current_setting('fc.two')::uuid, 'Ann Ash', current_setting('fc.two') || '/delivery/sig.png') $$, '42501', null,
  'they can''t sign off someone else''s callout');
select throws_ok($$ select public.sign_off_callout(current_setting('fc.one')::uuid, 'Sam Lee', current_setting('fc.one') || '/delivery/none.png') $$, '22023', null,
  'sign-off needs the signature to be saved first');
select lives_ok($$ insert into public.job_attachments (job_id, uploaded_by, file_name, file_path, file_type, file_size, kind)
    values (current_setting('fc.one')::uuid, auth.uid(), 'signature.png', current_setting('fc.one') || '/delivery/sig.png', 'image/png', 100, 'delivery') $$,
  'they store the signature on their callout');

-- Payment before hand-over: Warn. Signed, but not closed until it's paid (or there's a reason).
reset role;
select set_config('request.jwt.claims', '', true);
update public.workshop_settings set handover_payment = 'warn' where id = 1;
select throws_ok($$ update public.job_tasks set job_id = '00000000-0000-0000-0000-0000000fc101'
    where job_id = current_setting('fc.one')::uuid $$, '22023', null,
  'a field worker''s task can''t be moved onto a workshop project');
select throws_ok($$ update public.jobs set callout_crew = array['00000000-0000-0000-0000-0000000fc004'::uuid] where id = current_setting('fc.one')::uuid $$, '22023', null,
  'nobody but a field worker can be sent on a callout');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc302')::text, true);
set local role authenticated;
select is(public.sign_off_callout(current_setting('fc.one')::uuid, 'Sam Lee', current_setting('fc.one') || '/delivery/sig.png', 'All good'),
  'payment_due', 'Warn: signing an unpaid callout leaves payment due');
select is((select status from public.jobs where id = current_setting('fc.one')::uuid), 'completed', 'it waits at Ready, signed');
select is((select status from public.callout_billing_status(current_setting('fc.one')::uuid)), 'draft', 'they can see it isn''t paid');
select lives_ok($$ select public.record_handover_payment(current_setting('fc.one')::uuid,
    (select owed from public.handover_balance(current_setting('fc.one')::uuid)), 'cash') $$,
  'they take payment on site');
select is(public.sign_off_callout(current_setting('fc.one')::uuid, '', ''), 'shipped', 'paid, it closes without a new signature or a reason');

-- ---------------------------------------------------------------- Field worker 2: hand-off doesn't go to QC
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc303')::text, true);
select lives_ok($$ select public.handoff_task((select id from public.job_tasks where job_id = current_setting('fc.two')::uuid), 'Done, needs sign-off') $$,
  'field worker 2 hands off their only task');
select is((select status from public.jobs where id = current_setting('fc.two')::uuid), 'in_progress',
  'a callout waits for sign-off instead of going to the quality check');

-- Block: only paid, or an admin with a reason.
reset role;
update public.workshop_settings set handover_payment = 'block' where id = 1;
set local role authenticated;
insert into public.job_attachments (job_id, uploaded_by, file_name, file_path, file_type, file_size, kind)
  values (current_setting('fc.two')::uuid, auth.uid(), 'signature.png', current_setting('fc.two') || '/delivery/sig.png', 'image/png', 100, 'delivery');
select is(public.sign_off_callout(current_setting('fc.two')::uuid, 'Ann Ash', current_setting('fc.two') || '/delivery/sig.png', null, 'They''ll pay later'),
  'payment_due', 'Block: a field worker''s reason doesn''t close it unpaid');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc005',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc304')::text, true);
select is(public.sign_off_callout(current_setting('fc.two')::uuid, '', ''), 'payment_due', 'an admin without a reason can''t close it either');
select is(public.sign_off_callout(current_setting('fc.two')::uuid, '', '', null, 'Agreed with the owner'), 'shipped', 'an admin with a reason closes it');

-- ---------------------------------------------------------------- After sign-off
reset role;
select is((select status from public.jobs where id = current_setting('fc.one')::uuid), 'shipped', 'the signed-off callout is closed');
select is((select count(*)::int from public.shipments where job_id = current_setting('fc.one')::uuid), 0, 'it never joined the shipping queue');
select results_eq($$ select status, round(subtotal, 2) from public.invoices where job_id = current_setting('fc.one')::uuid $$,
  $$ values ('paid'::text, 120.00::numeric) $$,
  'the automatic invoice bills the fixed price, paid on site');
select results_eq($$ select kind from public.project_events where job_id = current_setting('fc.one')::uuid and kind in ('callout_booked', 'on_my_way', 'signed_off', 'unpaid_handover') order by id $$,
  $$ values ('callout_booked'::text), ('on_my_way'), ('signed_off') $$,
  'the activity shows the visit, on my way and the sign-off, and no unpaid hand-over');
select results_eq($$ select data->>'override' from public.project_events where job_id = current_setting('fc.two')::uuid and kind = 'unpaid_handover' $$,
  $$ values ('true'::text) $$,
  'the admin override is recorded with its reason');

select * from finish();
rollback;
