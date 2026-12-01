-- Front of house (workflow audit FH2, FH3, FH13).
-- Reception staff see bookings; other staff still don't. Clients book through book_appointment,
-- which refuses a taken slot, a past or off-grid time and a 4th unconfirmed booking. Clients can't insert
-- or update bookings directly. Reception can list returning one-off customers; other staff can't.

begin;
select plan(15);

select public.provision_account('foh-reception@example.test', 'staff'),
       public.provision_account('foh-plain@example.test', 'staff'),
       public.provision_account('foh-client@example.test', 'client'),
       public.provision_account('foh-other@example.test', 'client');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000f0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'foh-reception@example.test', 'x', now(), '{"full_name":"Rita Reception"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'foh-plain@example.test', 'x', now(), '{"full_name":"Pat Plain"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'foh-client@example.test', 'x', now(), '{"full_name":"Cara Client"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000f0004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'foh-other@example.test', 'x', now(), '{"full_name":"Otto Other"}', '{}', now(), now());
insert into public.user_permissions (user_id, permission) values ('00000000-0000-0000-0000-0000000f0001', 'reception');

insert into public.appointments (id, client_id, title, appointment_date, appointment_time, status)
values ('00000000-0000-0000-0000-0000000f1001', '00000000-0000-0000-0000-0000000f0003', 'FOH drop-off', current_date + 30, '10:00', 'pending');
insert into public.jobs (title, contact_name, contact_phone) values ('FOH walk-in job', 'Wanda Walkin', '07700 900999');

-- ---------------------------------------------------------------- reception staff
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0001',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2001')::text, true);
set local role authenticated;
select isnt_empty($$ select 1 from public.appointments where id = '00000000-0000-0000-0000-0000000f1001' $$,
  'reception staff can see a client''s booking');
select isnt_empty($$ select 1 from public.reception_recent_contacts() where name = 'Wanda Walkin' $$,
  'reception staff can find a returning one-off customer');
select is(public.appointment_client_name('00000000-0000-0000-0000-0000000f1001'), 'Cara Client',
  'reception staff see the booking''s client name');

-- ---------------------------------------------------------------- staff without reception
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0002',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2002')::text, true);
select is_empty($$ select 1 from public.appointments where id = '00000000-0000-0000-0000-0000000f1001' $$,
  'staff without reception or planning still can''t see bookings');
select is_empty($$ select 1 from public.reception_recent_contacts() $$,
  'staff without reception can''t list one-off customers');

-- ---------------------------------------------------------------- clients can't edit bookings
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0003',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2003')::text, true);
update public.appointments set appointment_date = current_date + 31, appointment_time = '11:00', status = 'confirmed'
  where id = '00000000-0000-0000-0000-0000000f1001';
select results_eq($$ select appointment_date - current_date, appointment_time, status from public.appointments
                     where id = '00000000-0000-0000-0000-0000000f1001' $$,
  $$ values (30, '10:00'::time, 'pending'::text) $$,
  'a client''s direct update of date, time or status changes nothing');

-- ---------------------------------------------------------------- clients booking
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0004',
  'role', 'authenticated', 'aal', 'aal1', 'session_id', '00000000-0000-0000-0000-0000000f2004')::text, true);
select results_eq($$ select * from public.taken_appointment_slots(current_date + 30) $$, $$ values ('10:00'::text) $$,
  'another client sees the time as taken, without whose it is');
select throws_ok($$ select public.book_appointment('Clash', 'consultation', current_date + 30, '10:00') $$, '23505', null,
  'a taken slot can''t be booked');
select lives_ok($$ select public.book_appointment('Free slot', 'consultation', current_date + 30, '10:30') $$,
  'a free slot can be booked');
select throws_ok($$ insert into public.appointments (client_id, title, appointment_date, appointment_time)
                    values ('00000000-0000-0000-0000-0000000f0004', 'Direct', current_date + 30, '10:00') $$, '42501', null,
  'clients can''t insert bookings directly, so the clash check can''t be skipped');
select isnt_empty($$ select 1 from public.appointments where title = 'Free slot' and status = 'pending' $$,
  'the client sees their new booking, waiting to be confirmed');
select throws_ok($$ select public.book_appointment('Past', 'consultation', current_date - 1, '10:00') $$, '22023', null,
  'a time in the past can''t be booked');
select throws_ok($$ select public.book_appointment('Odd time', 'consultation', current_date + 30, '10:15') $$, '22023', null,
  'a time off the booking grid can''t be booked');
select lives_ok($$ select public.book_appointment('Second', 'consultation', current_date + 30, '11:00'),
                          public.book_appointment('Third', 'consultation', current_date + 30, '11:30') $$,
  'a client can have 3 bookings waiting to be confirmed');
select throws_ok($$ select public.book_appointment('Fourth', 'consultation', current_date + 30, '12:00') $$, '22023', null,
  'a 4th unconfirmed booking is refused');

select * from finish();
rollback;
