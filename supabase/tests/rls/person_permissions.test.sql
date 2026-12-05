-- Per-person permissions (20261205200000_person_permissions.sql).
-- The owner ticks what a person can do; a person's permissions are their own ticks OR their
-- teams'. Only an admin with 2FA can set them, every change is logged, and a field worker
-- still holds nothing but take_payment.

begin;
select plan(26);

select public.provision_account('pp-admin@example.test', 'admin'),
       public.provision_account('pp-manager@example.test', 'manager'),
       public.provision_account('pp-tech@example.test', 'staff'),
       public.provision_account('pp-team@example.test', 'staff'),
       public.provision_account('pp-plain@example.test', 'staff'),
       public.provision_account('pp-field@example.test', 'staff'),
       public.provision_account('pp-client@example.test', 'client');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000ee001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-admin@example.test', 'x', now(), '{"full_name":"Pat Owner"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000ee002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-manager@example.test', 'x', now(), '{"full_name":"Max Manager"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000ee003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-tech@example.test', 'x', now(), '{"full_name":"Tia Tech"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000ee004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-team@example.test', 'x', now(), '{"full_name":"Ted Team"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000ee005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-plain@example.test', 'x', now(), '{"full_name":"Pia Plain"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000ee006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-field@example.test', 'x', now(), '{"full_name":"Finn Field"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000ee007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-client@example.test', 'x', now(), '{"full_name":"Cal Client"}', '{}', now(), now());

-- Ted gets shipping from a team; Finn is a field worker in that same team.
insert into public.departments (id, name) values ('00000000-0000-0000-0000-0000000ee401', 'PP Dispatch');
insert into public.department_permissions (department_id, permission) values ('00000000-0000-0000-0000-0000000ee401', 'shipping');
insert into public.department_members (department_id, user_id) values
  ('00000000-0000-0000-0000-0000000ee401', '00000000-0000-0000-0000-0000000ee004'),
  ('00000000-0000-0000-0000-0000000ee401', '00000000-0000-0000-0000-0000000ee006');
insert into public.user_permissions (user_id, permission) values
  ('00000000-0000-0000-0000-0000000ee006', 'field_work'),
  ('00000000-0000-0000-0000-0000000ee006', 'take_payment');

-- ---------------------------------------------------------------- The owner, with 2FA
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ee001',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000ee301')::text, true);
set local role authenticated;

select is(public.set_person_permissions('00000000-0000-0000-0000-0000000ee003', array['planning', 'billing', 'billing']),
  array['billing', 'planning'], 'the owner ticks Can plan work and Can invoice on a person');
select is(public.set_person_permissions('00000000-0000-0000-0000-0000000ee003', array['planning', 'quality']),
  array['planning', 'quality'], 'unticking billing removes it, ticking quality adds it');
select is((select count(*)::int from public.activity_logs where table_name = 'user_permissions'
    and record_id = '00000000-0000-0000-0000-0000000ee003'), 4,
  'each grant and removal is in the activity log');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee003', array['field_work']) $$, '22023', null,
  'field work is a role, not a tick');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee003', array['admin']) $$, '22023', null,
  'unknown permissions are refused');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee007', array['billing']) $$, '22023', null,
  'a client can''t be given permissions');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee002', array['billing']) $$, '22023', null,
  'a manager target is refused');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee001', array['billing']) $$, '22023', null,
  'an admin target is refused');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee003', array['planning', null]) $$, '22023', null,
  'a null in the list is refused');
select is((select count(*)::int from public.activity_logs where table_name = 'user_permissions'
    and record_id = '00000000-0000-0000-0000-0000000ee003' and user_id = '00000000-0000-0000-0000-0000000ee001'), 4,
  'and the log names the admin as the one who made the change');
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee006', array['reception', 'take_payment']) $$, '22023', null,
  'a field worker can''t be given reception');
select is(public.set_person_permissions('00000000-0000-0000-0000-0000000ee006', array[]::text[]), '{}'::text[],
  'unticking take payment on a field worker works');
select ok(public.is_field_worker('00000000-0000-0000-0000-0000000ee006'), 'and leaves them a field worker');

-- ---------------------------------------------------------------- has_permission
reset role;
select ok(public.has_permission('00000000-0000-0000-0000-0000000ee003', 'planning'), 'has_permission is true from a personal tick');
select ok(public.has_permission('00000000-0000-0000-0000-0000000ee004', 'shipping'), 'has_permission is true from a team');
select ok(not public.has_permission('00000000-0000-0000-0000-0000000ee004', 'billing'), 'and false for what neither gives');
select ok(not public.has_permission('00000000-0000-0000-0000-0000000ee005', 'planning'), 'a staff member with no ticks and no team holds nothing');
select ok(not public.has_permission('00000000-0000-0000-0000-0000000ee006', 'shipping'), 'a field worker''s team grant still doesn''t count');
insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000ee006', 'take_payment');
select ok(public.has_permission('00000000-0000-0000-0000-0000000ee006', 'take_payment'), 'a field worker can still take payment');
select ok(public.has_permission('00000000-0000-0000-0000-0000000ee006', 'field_work'), 'and still holds field work');
-- Even a row written straight into the table (as an admin can) doesn't open reception to a field worker.
set local role authenticated;  -- still the owner's aal2 session
insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000ee006', 'reception');
reset role;
select ok(not public.has_permission('00000000-0000-0000-0000-0000000ee006', 'reception'), 'a direct reception grant still doesn''t count for a field worker');

-- ---------------------------------------------------------------- Nobody else can set them
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ee001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000ee302')::text, true);
set local role authenticated;
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee005', array['planning']) $$, '42501', null,
  'the owner without their 2FA code can''t');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ee002',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000ee303')::text, true);
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee005', array['planning']) $$, '42501', null,
  'a manager can''t');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ee003',
  'role', 'authenticated', 'aal', 'aal2', 'session_id', '00000000-0000-0000-0000-0000000ee304')::text, true);
select throws_ok($$ select public.set_person_permissions('00000000-0000-0000-0000-0000000ee003', array['billing']) $$, '42501', null,
  'a staff member can''t give themselves more');
select throws_ok($$ insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000ee003', 'billing') $$, '42501', null,
  'nor write the table directly');

reset role;
select ok(not public.has_permission('00000000-0000-0000-0000-0000000ee005', 'planning'), 'so the refused calls changed nothing');

select * from finish();
rollback;
