-- Regression: shop-floor audit fixes SF3, SF4, SF11 and SF15.
-- Time can't be typed in while a timer runs on the task, planners can log and
-- fix time for someone else, closing a project or deleting a task logs and stops
-- its timers, closed projects can't be timed, and Pass needs open tasks
-- confirmed, the checklist ticked and (when asked) a different person.

begin;
select plan(24);

select public.provision_account('sf-tech@example.test', 'staff'),
       public.provision_account('sf-planner@example.test', 'staff'),
       public.provision_account('sf-inspector@example.test', 'staff'),
       public.provision_account('sf-client@example.test', 'client'),
       public.provision_account('sf-admin@example.test', 'admin');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sf-tech@example.test', 'x', now(), '{"full_name":"Tess Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sf-planner@example.test', 'x', now(), '{"full_name":"Paul Planner"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sf-inspector@example.test', 'x', now(), '{"full_name":"Ina Inspector"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sf-client@example.test', 'x', now(), '{"full_name":"Cy Client"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sf-admin@example.test', 'x', now(), '{"full_name":"Ada Admin"}', '{}', now(), now());
insert into public.user_permissions (user_id, permission) values
  ('00000000-0000-0000-0000-0000000f0002', 'planning'),
  ('00000000-0000-0000-0000-0000000f0003', 'quality');

-- Two projects in progress (one gets closed) and one at its quality check.
select set_config('shoplane.stage_rpc', 'on', true);
insert into public.jobs (id, title, client_id, status) values
  ('00000000-0000-0000-0000-0000000f1001', 'Time project', '00000000-0000-0000-0000-0000000f0004', 'in_progress'),
  ('00000000-0000-0000-0000-0000000f1002', 'Closed project', '00000000-0000-0000-0000-0000000f0004', 'in_progress'),
  ('00000000-0000-0000-0000-0000000f1003', 'QC project', '00000000-0000-0000-0000-0000000f0004', 'review');
select set_config('shoplane.stage_rpc', 'off', true);
-- No closing time, so the timers below log exactly what they ran whatever time the test runs.
update public.workshop_settings set timer_closing_time = null where id = 1;
insert into public.job_tasks (id, job_id, title, status, assigned_to) values
  ('00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f1001', 'Strip gearbox', 'pending', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f2002', '00000000-0000-0000-0000-0000000f1001', 'Fit bearings', 'pending', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f2003', '00000000-0000-0000-0000-0000000f1002', 'Paint', 'pending', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f2004', '00000000-0000-0000-0000-0000000f1001', 'Clean up', 'pending', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f2005', '00000000-0000-0000-0000-0000000f1003', 'Machine sleeve', 'completed', '00000000-0000-0000-0000-0000000f0001'),
  ('00000000-0000-0000-0000-0000000f2006', '00000000-0000-0000-0000-0000000f1003', 'Fit grease nipple', 'pending', '00000000-0000-0000-0000-0000000f0001');

-- ---------------------------------------------------------------- SF3: the technician
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f3001')::text, true);
set local role authenticated;

select lives_ok($$ select public.start_task_timer('00000000-0000-0000-0000-0000000f2001') $$,
  'the technician starts a timer');
select throws_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2001', 3) $$, '22023', null,
  'typing time on a task while its timer runs is refused');
select throws_ok($$ insert into public.time_entries (job_id, task_id, user_id, hours)
  values ('00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f0001', 3) $$, '22023', null,
  'inserting time straight into the table while the timer runs is refused too');
select throws_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2002', 1, null, null, '00000000-0000-0000-0000-0000000f0003') $$, '42501', null,
  'someone without planning can''t log time for someone else');

-- ---------------------------------------------------------------- SF3: the planner
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f3002')::text, true);
select throws_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2001', 2, null, null, '00000000-0000-0000-0000-0000000f0001') $$, '22023', null,
  'a planner can''t add time for the technician on the task they are timing');
select lives_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2002', 1.5, null, 'Forgot to log', '00000000-0000-0000-0000-0000000f0001') $$,
  'a planner logs time for the technician on another task');
select results_eq($$ select user_id, hours from public.time_entries where task_id = '00000000-0000-0000-0000-0000000f2002' $$,
  $$ values ('00000000-0000-0000-0000-0000000f0001'::uuid, 1.5::numeric) $$,
  'the entry is under the technician''s name');
select lives_ok($$ select public.update_time_entry((select id from public.time_entries where task_id = '00000000-0000-0000-0000-0000000f2002'), 2, current_date, null) $$,
  'a planner corrects the technician''s hours');
select throws_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2002', 0.001) $$, '22023', null,
  'hours that round to nothing are refused');
select throws_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2002', 1, current_date + 2) $$, '22023', null,
  'time can''t be logged on a day in the future');
select throws_ok($$ select public.log_task_time('00000000-0000-0000-0000-0000000f2002', 1, current_date - 400) $$, '22023', null,
  'time can''t be logged more than a year back');

-- ---------------------------------------------------------------- SF3: someone else
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f3003')::text, true);
select throws_ok($$ select public.update_time_entry((select id from public.time_entries where task_id = '00000000-0000-0000-0000-0000000f2002'), 9, current_date, null) $$, '42501', null,
  'someone who isn''t the owner or a planner can''t change it');

-- ---------------------------------------------------------------- SF4
-- Timers on the project to close and on a task to delete, started an hour ago.
reset role;
insert into public.job_attachments (job_id, task_id, uploaded_by, file_name, file_path, file_type, file_size, kind)
values ('00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f0001',
        'bench.jpg', '00000000-0000-0000-0000-0000000f1001/work/bench.jpg', 'image/jpeg', 10, 'work');
update public.task_timers set started_at = now() - interval '1 hour' where user_id = '00000000-0000-0000-0000-0000000f0001';
update public.job_tasks set assigned_to = '00000000-0000-0000-0000-0000000f0002', status = 'in_progress' where id = '00000000-0000-0000-0000-0000000f2003';
insert into public.task_timers (user_id, task_id, job_id, started_at)
values ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-0000000f2003', '00000000-0000-0000-0000-0000000f1002', now() - interval '1 hour');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0005',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f3005')::text, true);
set local role authenticated;
select lives_ok($$ select public.close_project('00000000-0000-0000-0000-0000000f1002', 'Client pulled out') $$, 'an admin closes a project');
select is((select count(*)::int from public.time_entries where job_id = '00000000-0000-0000-0000-0000000f1002' and note = 'Timer (paused: project closed)'), 1,
  'closing it paused the running timer and logged its hour');
select lives_ok($$ delete from public.job_tasks where id = '00000000-0000-0000-0000-0000000f2001' $$, 'an admin deletes a task that is being timed');

reset role;
select is((select count(*)::int from public.task_timers), 0, 'no timers are left running');
select is((select count(*)::int from public.time_entries where job_id = '00000000-0000-0000-0000-0000000f1001' and note = 'Timer (task deleted)'), 1,
  'the deleted task''s time stays on the project');
select is((select count(*)::int from public.job_attachments where file_name = 'bench.jpg' and task_id is null), 1,
  'the deleted task''s photo stays on the project');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f3002')::text, true);
set local role authenticated;
select throws_ok($$ select public.start_task_timer('00000000-0000-0000-0000-0000000f2003') $$, '22023', null,
  'a task on a closed project can''t be timed');

-- ---------------------------------------------------------------- SF11 and SF15
reset role;
update public.workshop_settings set qc_checklist = array['Torque checked'], qc_block_self_pass = true where id = 1;
insert into public.task_handoffs (task_id, job_id, from_user, note)
values ('00000000-0000-0000-0000-0000000f2005', '00000000-0000-0000-0000-0000000f1003', '00000000-0000-0000-0000-0000000f0003', 'Did it myself');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000f3003')::text, true);
set local role authenticated;
select throws_ok($$ select public.quality_check('00000000-0000-0000-0000-0000000f1003', true, null, null, true, array['Torque checked']) $$, '42501', null,
  'someone who worked on the project can''t pass it when the workshop asks for that');

reset role;
delete from public.task_handoffs where from_user = '00000000-0000-0000-0000-0000000f0003';
insert into public.time_entries (job_id, user_id, hours) values ('00000000-0000-0000-0000-0000000f1003', '00000000-0000-0000-0000-0000000f0003', 1);
set local role authenticated;
select throws_ok($$ select public.quality_check('00000000-0000-0000-0000-0000000f1003', true, null, null, true, array['Torque checked']) $$, '42501', null,
  'logging time on the project counts as working on it');
reset role;
update public.workshop_settings set qc_block_self_pass = false where id = 1;
set local role authenticated;
select throws_ok($$ select public.quality_check('00000000-0000-0000-0000-0000000f1003', true, null, null, false, array['Torque checked']) $$, '22023', null,
  'Pass is refused while a task added at the check is still open');
select throws_ok($$ select public.quality_check('00000000-0000-0000-0000-0000000f1003', true, null, null, true, null) $$, '22023', null,
  'Pass is refused until the checklist is ticked');
select is(public.quality_check('00000000-0000-0000-0000-0000000f1003', true, 'All good', null, true, array['Torque checked']), 'completed',
  'with the open task confirmed and the checklist ticked, Pass works');

select * from finish();
rollback;
