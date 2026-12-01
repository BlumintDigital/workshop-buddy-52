-- Field workers and callouts (20261202100000_field_callouts.sql).
-- A field worker sees and acts on only the callouts they're going on: not other
-- callouts, not workshop projects (even with a task on one), and can't sign off
-- someone else's. Signing off skips the shipping queue and still makes the draft invoice.

begin;
select plan(28);

select public.provision_account('fc-worker1@example.test', 'staff'),
       public.provision_account('fc-worker2@example.test', 'staff'),
       public.provision_account('fc-reception@example.test', 'staff'),
       public.provision_account('fc-tech@example.test', 'staff');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000fc001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-worker1@example.test', 'x', now(), '{"full_name":"Fern Field"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-worker2@example.test', 'x', now(), '{"full_name":"Wes Worker"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-reception@example.test', 'x', now(), '{"full_name":"Rita Reception"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000fc004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fc-tech@example.test', 'x', now(), '{"full_name":"Tom Tech"}', '{}', now(), now());
insert into public.user_permissions (user_id, permission) values
  ('00000000-0000-0000-0000-0000000fc001', 'field_work'),
  ('00000000-0000-0000-0000-0000000fc002', 'field_work'),
  ('00000000-0000-0000-0000-0000000fc003', 'reception');
update public.workshop_settings set timer_closing_time = null where id = 1;

-- A workshop project with a team task. Field worker 1 can't be given a task on it.
select set_config('shoplane.stage_rpc', 'on', true);
insert into public.jobs (id, title, status, contact_name, assigned_staff_id) values
  ('00000000-0000-0000-0000-0000000fc101', 'Workshop project', 'in_progress', 'Walk-in', '00000000-0000-0000-0000-0000000fc001');
select set_config('shoplane.stage_rpc', 'off', true);
insert into public.job_tasks (id, job_id, title, status, assigned_to) values
  ('00000000-0000-0000-0000-0000000fc201', '00000000-0000-0000-0000-0000000fc101', 'Bench work', 'pending', '00000000-0000-0000-0000-0000000fc004');

select ok(public.is_field_worker('00000000-0000-0000-0000-0000000fc001'), 'a staff member with field_work is a field worker');
select ok(not public.is_field_worker('00000000-0000-0000-0000-0000000fc004'), 'an ordinary technician is not');
select throws_ok($$ update public.job_tasks set assigned_to = '00000000-0000-0000-0000-0000000fc001' where id = '00000000-0000-0000-0000-0000000fc201' $$, '22023', null,
  'a field worker can''t be given a workshop task');

-- ---------------------------------------------------------------- Reception books callouts
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc301')::text, true);
set local role authenticated;

select lives_ok($$ select set_config('fc.one', public.create_callout(jsonb_build_object(
    'title', 'Boiler service', 'contact_name', 'Sam Lee', 'contact_phone', '07700 900123',
    'site_address', '1 High Street, Leeds', 'visit_date', current_date, 'visit_from', '09:00', 'visit_to', '11:00',
    'crew', jsonb_build_array('00000000-0000-0000-0000-0000000fc001'), 'fixed_price', 120))::text, true) $$,
  'reception books a fixed-price callout for field worker 1');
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
select is(public.can_view_job(auth.uid(), current_setting('fc.two')::uuid), false, 'can_view_job refuses someone else''s callout');
select is((select count(*)::int from public.job_tasks), 1, 'they see just their site-visit task');
select is((select count(*)::int from public.project_quote_items), 0, 'quote lines are hidden from field workers');
select throws_ok($$ select public.start_task_timer('00000000-0000-0000-0000-0000000fc201') $$, '42501', null,
  'they can''t time a workshop task');
select lives_ok($$ select public.start_task_timer((select id from public.job_tasks where job_id = current_setting('fc.one')::uuid)) $$,
  'they start the timer on their callout');
select throws_ok($$ select public.start_task_timer((select t.id from public.job_tasks t where t.job_id = current_setting('fc.two')::uuid)) $$, 'P0002', null,
  'they can''t start a task on someone else''s callout (it doesn''t exist for them)');
select lives_ok($$ select public.callout_on_my_way(current_setting('fc.one')::uuid) $$, 'they say they''re on the way');
select throws_ok($$ select public.callout_on_my_way(current_setting('fc.two')::uuid) $$, '42501', null,
  'not for someone else''s callout');
select throws_ok($$ select public.sign_off_callout(current_setting('fc.two')::uuid, 'Ann Ash', current_setting('fc.two') || '/delivery/sig.png') $$, '42501', null,
  'they can''t sign off someone else''s callout');
select throws_ok($$ select public.sign_off_callout(current_setting('fc.one')::uuid, 'Sam Lee', current_setting('fc.one') || '/delivery/none.png') $$, '22023', null,
  'sign-off needs the signature to be saved first');
select lives_ok($$ insert into public.job_attachments (job_id, uploaded_by, file_name, file_path, file_type, file_size, kind)
    values (current_setting('fc.one')::uuid, auth.uid(), 'signature.png', current_setting('fc.one') || '/delivery/sig.png', 'image/png', 100, 'delivery') $$,
  'they store the signature on their callout');
select lives_ok($$ select public.sign_off_callout(current_setting('fc.one')::uuid, 'Sam Lee', current_setting('fc.one') || '/delivery/sig.png', 'All good') $$,
  'they sign off their callout');

-- ---------------------------------------------------------------- Field worker 2: hand-off doesn't go to QC
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000fc002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000fc303')::text, true);
select lives_ok($$ select public.handoff_task((select id from public.job_tasks where job_id = current_setting('fc.two')::uuid), 'Done, needs sign-off') $$,
  'field worker 2 hands off their only task');
select is((select status from public.jobs where id = current_setting('fc.two')::uuid), 'in_progress',
  'a callout waits for sign-off instead of going to the quality check');

-- ---------------------------------------------------------------- After sign-off
reset role;
select is((select status from public.jobs where id = current_setting('fc.one')::uuid), 'shipped', 'the signed-off callout is closed');
select is((select count(*)::int from public.shipments where job_id = current_setting('fc.one')::uuid), 0, 'it never joined the shipping queue');
select results_eq($$ select status, round(subtotal, 2) from public.invoices where job_id = current_setting('fc.one')::uuid $$,
  $$ values ('draft'::text, 120.00::numeric) $$,
  'the automatic draft invoice bills the fixed price');
select results_eq($$ select kind from public.project_events where job_id = current_setting('fc.one')::uuid and kind in ('callout_booked', 'on_my_way', 'signed_off') order by id $$,
  $$ values ('callout_booked'::text), ('on_my_way'), ('signed_off') $$,
  'the activity shows the visit, on my way and the sign-off');

select * from finish();
rollback;
