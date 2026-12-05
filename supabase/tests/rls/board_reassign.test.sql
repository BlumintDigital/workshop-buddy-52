-- Regression: reassign_task() and the board's new fields (simplicity audit B7, B8)
-- Only planners who have passed 2FA can move a task, never to someone outside the task's team
-- (or off the crew, for a callout task with no team), never on a closed project, and every
-- move is written to the project's Activity. A running timer is stopped and its time logged.
-- shop_board() carries last activity, stage-since and per-project task counts.

begin;
select plan(31);

select public.provision_account('br-planner@example.test', 'staff'),
       public.provision_account('br-tech@example.test', 'staff'),
       public.provision_account('br-other@example.test', 'staff'),
       public.provision_account('br-client@example.test', 'client'),
       public.provision_account('br-mate@example.test', 'staff'),
       public.provision_account('br-field@example.test', 'staff'),
       public.provision_account('br-mfa@example.test', 'staff');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000e0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-planner@example.test', 'x', now(), '{"full_name":"Pat Planner"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-tech@example.test', 'x', now(), '{"full_name":"Tia Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-other@example.test', 'x', now(), '{"full_name":"Oli Other"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-client@example.test', 'x', now(), '{"full_name":"Cal Client"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-mate@example.test', 'x', now(), '{"full_name":"Max Mate"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-field@example.test', 'x', now(), '{"full_name":"Fay Field"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-mfa@example.test', 'x', now(), '{"full_name":"Mo Mfa"}', '{}', now(), now());

insert into public.user_permissions (user_id, permission) values
  ('00000000-0000-0000-0000-0000000e0001', 'planning'),
  ('00000000-0000-0000-0000-0000000e0006', 'field_work'),
  ('00000000-0000-0000-0000-0000000e0007', 'planning');
-- Mo has turned 2FA on, so a session that hasn't passed it is refused.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000e7001', '00000000-0000-0000-0000-0000000e0007', 'phone', 'totp', 'verified', now(), now());

insert into public.departments (id, name) values ('00000000-0000-0000-0000-0000000e6001', 'Board test motor shop');
insert into public.department_members (department_id, user_id) values
  ('00000000-0000-0000-0000-0000000e6001', '00000000-0000-0000-0000-0000000e0002'),
  ('00000000-0000-0000-0000-0000000e6001', '00000000-0000-0000-0000-0000000e0005');

select set_config('shoplane.stage_rpc', 'on', true);
insert into public.jobs (id, title, status, client_id, is_callout, callout_crew) values
  ('00000000-0000-0000-0000-0000000e1001', 'Reassign test project', 'in_progress', '00000000-0000-0000-0000-0000000e0004', false, '{}'),
  ('00000000-0000-0000-0000-0000000e1002', 'Shipped project', 'shipped', '00000000-0000-0000-0000-0000000e0004', false, '{}'),
  ('00000000-0000-0000-0000-0000000e1003', 'Cancelled project', 'cancelled', '00000000-0000-0000-0000-0000000e0004', false, '{}'),
  ('00000000-0000-0000-0000-0000000e1004', 'Callout project', 'in_progress', '00000000-0000-0000-0000-0000000e0004', true, array['00000000-0000-0000-0000-0000000e0006'::uuid]);
insert into public.job_tasks (id, job_id, title, status, assigned_to, department_id) values
  ('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e1001', 'Rewind motor', 'pending', null, '00000000-0000-0000-0000-0000000e6001'),
  ('00000000-0000-0000-0000-0000000e2002', '00000000-0000-0000-0000-0000000e1001', 'Clean casing', 'completed', '00000000-0000-0000-0000-0000000e0002', null),
  ('00000000-0000-0000-0000-0000000e2003', '00000000-0000-0000-0000-0000000e1001', 'Fit bearings', 'in_progress', '00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-0000000e6001'),
  ('00000000-0000-0000-0000-0000000e2004', '00000000-0000-0000-0000-0000000e1002', 'Late paperwork', 'pending', null, null),
  ('00000000-0000-0000-0000-0000000e2005', '00000000-0000-0000-0000-0000000e1003', 'Never started', 'pending', null, null),
  ('00000000-0000-0000-0000-0000000e2006', '00000000-0000-0000-0000-0000000e1001', 'Sweep up', 'pending', null, null),
  ('00000000-0000-0000-0000-0000000e2007', '00000000-0000-0000-0000-0000000e1004', 'Site check', 'pending', null, null);
select set_config('shoplane.stage_rpc', 'off', true);
insert into public.task_timers (user_id, task_id, job_id, started_at)
values ('00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-0000000e2003', '00000000-0000-0000-0000-0000000e1001', now() - interval '2 hours');

-- ---------------------------------------------------------------- who can't reassign
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5002')::text, true);
set local role authenticated;
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0002') $$,
  '42501', null, 'staff without Project planning can''t reassign, even to themselves');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0004',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5004')::text, true);
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', null) $$,
  '42501', null, 'a client can''t reassign');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0007',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5007')::text, true);
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0002') $$,
  '42501', null, 'a planner with 2FA turned on who hasn''t passed it this session is refused');

-- ---------------------------------------------------------------- the planner
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5001')::text, true);

select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0003') $$,
  '22023', 'That person isn''t in this task''s team', 'a task can''t go to someone outside its team');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0004') $$,
  '22023', 'That person can''t be given work', 'a task can''t go to a client');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2002', null) $$,
  '22023', 'That task is already done', 'a finished task can''t be moved');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2004', '00000000-0000-0000-0000-0000000e0003') $$,
  '22023', 'That project is closed', 'a task on a shipped project can''t be moved');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2005', '00000000-0000-0000-0000-0000000e0003') $$,
  '22023', 'That project is closed', 'a task on a cancelled project can''t be moved');

select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0002') $$,
  'the planner gives the task to someone in its team');
select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0005') $$,
  'and then to someone else in the team');
select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', null) $$,
  'and back to the team queue');

select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2003', '00000000-0000-0000-0000-0000000e0005') $$,
  'a task with a running timer can be moved');
select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2003', null) $$,
  'a started task can go back to the team queue');

select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2006', '00000000-0000-0000-0000-0000000e0003') $$,
  'a workshop task with no team can go to any staff member');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2007', '00000000-0000-0000-0000-0000000e0002') $$,
  '22023', 'That person isn''t going on this callout', 'a callout task with no team can''t go to someone off the crew');
select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2007', '00000000-0000-0000-0000-0000000e0006') $$,
  'a callout task with no team can go to someone on the crew');

select ok((select jsonb_path_exists(public.shop_board(),
  '$.tasks[*] ? (@.id == "00000000-0000-0000-0000-0000000e2001" && @.last_activity_at != null && @.job_stage_since != null)')),
  'board tasks carry last activity and when the project entered its stage');
select ok((select jsonb_path_exists(public.shop_board(),
  '$.projects[*] ? (@.id == "00000000-0000-0000-0000-0000000e1001" && @.tasks_done == 1 && @.tasks_total == 4 && @.client == "Cal Client")')),
  'board projects carry tasks done out of total and the client');
select ok((select jsonb_path_exists(public.shop_board(),
  '$.projects[*] ? (@.id == "00000000-0000-0000-0000-0000000e1004" && @.is_callout == true && @.callout_crew[0] == "00000000-0000-0000-0000-0000000e0006")')),
  'board projects say who is going on a callout');

-- ---------------------------------------------------------------- what was saved
reset role;
select is((select assigned_to from public.job_tasks where id = '00000000-0000-0000-0000-0000000e2001'),
  null::uuid, 'the first task has nobody on it again');
select ok(exists(select 1 from public.project_events where job_id = '00000000-0000-0000-0000-0000000e1001' and kind = 'task_reassigned'
  and data->>'task' = 'Rewind motor' and data->>'from' is null and data->>'to' = '00000000-0000-0000-0000-0000000e0002'),
  'Activity records the task given out of the queue, from nobody');
select ok(exists(select 1 from public.project_events where job_id = '00000000-0000-0000-0000-0000000e1001' and kind = 'task_reassigned'
  and data->>'from' = '00000000-0000-0000-0000-0000000e0002' and data->>'to' = '00000000-0000-0000-0000-0000000e0005'),
  'Activity records who the task moved from and to');
select ok(exists(select 1 from public.project_events where job_id = '00000000-0000-0000-0000-0000000e1001' and kind = 'task_reassigned'
  and data->>'from' = '00000000-0000-0000-0000-0000000e0005' and data->>'to' is null),
  'Activity records the task going back to the queue');
select is((select actor_id from public.project_events where kind = 'task_reassigned' and job_id = '00000000-0000-0000-0000-0000000e1001' limit 1),
  '00000000-0000-0000-0000-0000000e0001'::uuid, 'Activity names the planner who moved it');

select ok(exists(select 1 from public.time_entries where task_id = '00000000-0000-0000-0000-0000000e2003' and user_id = '00000000-0000-0000-0000-0000000e0002'),
  'moving a timed task logs the old person''s time');
select is_empty($$ select 1 from public.task_timers where user_id = '00000000-0000-0000-0000-0000000e0002' $$,
  'and leaves them no running timer');
select results_eq($$ select status, assigned_to from public.job_tasks where id = '00000000-0000-0000-0000-0000000e2003' $$,
  $$ values ('pending'::text, null::uuid) $$, 'a started task back in the queue is not started again');
select ok(exists(select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000e0005' and title = 'New task for you'),
  'the new person is told');
select is((select assigned_to from public.job_tasks where id = '00000000-0000-0000-0000-0000000e2006'),
  '00000000-0000-0000-0000-0000000e0003'::uuid, 'the no-team workshop task went to the staff member');
select is((select assigned_to from public.job_tasks where id = '00000000-0000-0000-0000-0000000e2007'),
  '00000000-0000-0000-0000-0000000e0006'::uuid, 'the callout task went to the crew member');

select ok(not has_function_privilege('anon', 'public.reassign_task(uuid, uuid)', 'EXECUTE'),
  'visitors can''t call reassign_task');

select * from finish();
rollback;
