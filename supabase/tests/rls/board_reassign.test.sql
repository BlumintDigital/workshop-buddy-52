-- Regression: reassign_task() and the board's new fields (simplicity audit B7, B8)
-- Only planners can move a task, never to someone outside the task's team, and every move is
-- written to the project's Activity. shop_board() carries last activity, stage-since and
-- per-project task counts.

begin;
select plan(13);

select public.provision_account('br-planner@example.test', 'staff'),
       public.provision_account('br-tech@example.test', 'staff'),
       public.provision_account('br-other@example.test', 'staff'),
       public.provision_account('br-client@example.test', 'client');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000e0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-planner@example.test', 'x', now(), '{"full_name":"Pat Planner"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-tech@example.test', 'x', now(), '{"full_name":"Tia Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-other@example.test', 'x', now(), '{"full_name":"Oli Other"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000e0004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'br-client@example.test', 'x', now(), '{"full_name":"Cal Client"}', '{}', now(), now());

insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000e0001', 'planning');
insert into public.departments (id, name) values ('00000000-0000-0000-0000-0000000e6001', 'Board test motor shop');
insert into public.department_members (department_id, user_id) values ('00000000-0000-0000-0000-0000000e6001', '00000000-0000-0000-0000-0000000e0002');
insert into public.jobs (id, title, status, client_id)
values ('00000000-0000-0000-0000-0000000e1001', 'Reassign test project', 'in_progress', '00000000-0000-0000-0000-0000000e0004');
insert into public.job_tasks (id, job_id, title, status, assigned_to, department_id)
values ('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e1001', 'Rewind motor', 'pending', null, '00000000-0000-0000-0000-0000000e6001'),
       ('00000000-0000-0000-0000-0000000e2002', '00000000-0000-0000-0000-0000000e1001', 'Clean casing', 'completed', '00000000-0000-0000-0000-0000000e0002', null);

-- ---------------------------------------------------------------- staff without planning
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5002')::text, true);
set local role authenticated;
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0002') $$,
  '42501', null, 'staff without Project planning can''t reassign, even to themselves');

-- ---------------------------------------------------------------- a client
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0004',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5004')::text, true);
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', null) $$,
  '42501', null, 'a client can''t reassign');

-- ---------------------------------------------------------------- the planner
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000e0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000e5001')::text, true);

select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0003') $$,
  '22023', 'That person isn''t in this task''s team', 'a task can''t go to someone outside its team');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0004') $$,
  '22023', 'That person can''t be given work', 'a task can''t go to a client');
select throws_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2002', null) $$,
  '22023', 'That task is already done', 'a finished task can''t be moved');

select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', '00000000-0000-0000-0000-0000000e0002') $$,
  'the planner gives the task to someone in its team');
select is((select assigned_to from public.job_tasks where id = '00000000-0000-0000-0000-0000000e2001'),
  '00000000-0000-0000-0000-0000000e0002'::uuid, 'the task now belongs to the technician');
select ok(exists(select 1 from public.project_events where job_id = '00000000-0000-0000-0000-0000000e1001'
  and kind = 'task_reassigned' and data->>'to' = '00000000-0000-0000-0000-0000000e0002' and data->>'task' = 'Rewind motor'),
  'the move is written to the project''s Activity');

select lives_ok($$ select public.reassign_task('00000000-0000-0000-0000-0000000e2001', null) $$,
  'the planner puts the task back in the team queue');
select is((select assigned_to from public.job_tasks where id = '00000000-0000-0000-0000-0000000e2001'),
  null::uuid, 'the task has nobody on it again');

select ok((select jsonb_path_exists(public.shop_board(),
  '$.tasks[*] ? (@.id == "00000000-0000-0000-0000-0000000e2001" && @.last_activity_at != null && @.job_stage_since != null)')),
  'board tasks carry last activity and when the project entered its stage');
select ok((select jsonb_path_exists(public.shop_board(),
  '$.projects[*] ? (@.id == "00000000-0000-0000-0000-0000000e1001" && @.tasks_done == 1 && @.tasks_total == 2 && @.client == "Cal Client")')),
  'board projects carry tasks done out of total and the client');

-- ---------------------------------------------------------------- visitors
reset role;
select ok(not has_function_privilege('anon', 'public.reassign_task(uuid, uuid)', 'EXECUTE'),
  'visitors can''t call reassign_task');

select * from finish();
rollback;
