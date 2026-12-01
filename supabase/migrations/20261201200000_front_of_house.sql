-- Front of house fixes (workflow audit, November 2026).
--
-- FH2  Reception and planning can see and update appointments.
-- FH3  Clients book through book_appointment, which refuses a slot that's taken, a time in the
--      past or off the booking grid, and a 4th booking waiting to be confirmed. Clients can no longer insert
--      or update appointment rows directly. The workshop is told about new bookings (if "New
--      appointments" is on), and the client is told when a booking is confirmed or cancelled.
--      Staff may double-book on purpose (several bays): the app warns them, the database doesn't stop them.
-- FH9  Reception can accept a portal request and book the drop-off.
-- FH10 Reception and planning can correct intake details after the project is logged.
-- FH11 A spend limit and who agreed it can be recorded on a project.
-- FH13 Reception can find returning one-off customers.
-- FH14 A booking can name the asset it's for and the request it came from.

-- Settings the app already reads. Prod has them; a database built only from migrations didn't.
ALTER TABLE public.workshop_settings ADD COLUMN IF NOT EXISTS notify_new_appointment boolean DEFAULT true;
ALTER TABLE public.workshop_settings ADD COLUMN IF NOT EXISTS notify_low_inventory boolean DEFAULT true;

-- ============================================================ Appointments: new columns
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS asset_id uuid REFERENCES public.assets(id) ON DELETE SET NULL;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.client_requests(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS appointments_date_time_idx ON public.appointments (appointment_date, appointment_time);

-- ============================================================ FH2: reception and planning see bookings
DROP POLICY IF EXISTS "Reception and planning read appointments" ON public.appointments;
CREATE POLICY "Reception and planning read appointments" ON public.appointments
  FOR SELECT TO authenticated
  USING (public.has_permission((SELECT auth.uid()), 'reception') OR public.has_permission((SELECT auth.uid()), 'planning'));

DROP POLICY IF EXISTS "Reception and planning update appointments" ON public.appointments;
CREATE POLICY "Reception and planning update appointments" ON public.appointments
  FOR UPDATE TO authenticated
  USING (public.has_permission((SELECT auth.uid()), 'reception') OR public.has_permission((SELECT auth.uid()), 'planning'))
  WITH CHECK (public.has_permission((SELECT auth.uid()), 'reception') OR public.has_permission((SELECT auth.uid()), 'planning'));

-- ============================================================ FH3: booking without clashes
-- Clients book through book_appointment only, so the clash check can't be skipped. They can't
-- update their rows either: a direct update could move a booking onto a taken time, or change
-- its status or links. (There is no client cancel in the app; add an RPC if one is wanted.)
DROP POLICY IF EXISTS "Clients can create appointments" ON public.appointments;
DROP POLICY IF EXISTS "Clients can update own appointments" ON public.appointments;

-- Times already taken on a day. Only the times: never whose booking it is.
CREATE OR REPLACE FUNCTION public.taken_appointment_slots(_date date)
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT to_char(appointment_time, 'HH24:MI')
  FROM public.appointments
  WHERE public.session_verified() AND auth.uid() IS NOT NULL
    AND appointment_date = _date AND status <> 'cancelled'
  ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION public.taken_appointment_slots(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.taken_appointment_slots(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.book_appointment(
  _title text, _type text, _date date, _time time, _description text DEFAULT NULL, _asset_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _id uuid;
  _notify boolean;
  _now timestamp := now() AT TIME ZONE 'Europe/London';
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL OR NOT public.has_role(_uid, 'client'::public.app_role) THEN
    RAISE EXCEPTION 'Only clients book here' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_feature_enabled('appointments') OR NOT public.is_feature_enabled('client_portal') THEN
    RAISE EXCEPTION 'Booking is switched off' USING ERRCODE = '42501';
  END IF;
  IF length(trim(COALESCE(_title, ''))) = 0 THEN RAISE EXCEPTION 'Say what the booking is for' USING ERRCODE = '22023'; END IF;
  IF _type NOT IN ('consultation', 'repair', 'inspection') THEN RAISE EXCEPTION 'Unknown booking type' USING ERRCODE = '22023'; END IF;
  IF _date IS NULL OR _time IS NULL OR (_date + _time) <= _now THEN RAISE EXCEPTION 'Pick a time that hasn''t passed' USING ERRCODE = '22023'; END IF;
  -- The same grid the booking screen offers: every half hour from 09:00 to 17:00.
  IF _time < time '09:00' OR _time > time '17:00' OR extract(minute FROM _time) NOT IN (0, 30) OR extract(second FROM _time) <> 0 THEN
    RAISE EXCEPTION 'Pick one of the times shown' USING ERRCODE = '22023';
  END IF;
  -- Cap self-bookings nobody has looked at yet (the spam risk). Bookings the workshop confirmed or
  -- made are its own choice, so they don't count.
  IF (SELECT count(*) FROM public.appointments
      WHERE client_id = _uid AND status = 'pending' AND (appointment_date + appointment_time) > _now) >= 3 THEN
    RAISE EXCEPTION 'You already have 3 bookings waiting to be confirmed. Contact the workshop to book more.' USING ERRCODE = '22023';
  END IF;
  IF _asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.assets WHERE id = _asset_id AND client_id = _uid) THEN
    RAISE EXCEPTION 'That asset isn''t yours' USING ERRCODE = '42501';
  END IF;

  -- One booking per slot for clients. The lock makes bookings for the same slot take turns
  -- (book_request_dropoff takes it too), so two can't both see the slot free.
  PERFORM pg_advisory_xact_lock(hashtext('appointment-slot:' || _date::text || ' ' || _time::text));
  IF EXISTS (SELECT 1 FROM public.appointments WHERE appointment_date = _date AND appointment_time = _time AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'That time has just been taken. Pick another.' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.appointments (client_id, title, type, appointment_date, appointment_time, description, asset_id, status)
  VALUES (_uid, left(trim(_title), 200), _type, _date, _time, NULLIF(left(trim(COALESCE(_description, '')), 2000), ''), _asset_id, 'pending')
  RETURNING id INTO _id;

  SELECT COALESCE(notify_new_appointment, true) INTO _notify FROM public.workshop_settings WHERE id = 1;
  IF COALESCE(_notify, true) THEN
    PERFORM public.notify_users(
      ARRAY(SELECT user_id FROM public.user_roles WHERE role IN ('admin', 'manager')
            UNION SELECT public.permission_holders('reception')),
      'New booking: ' || to_char(_date, 'DD Mon') || ' ' || to_char(_time, 'HH24:MI'),
      left(trim(_title), 200), '/appointments/' || _id);
  END IF;
  RETURN _id;
END;
$$;
REVOKE ALL ON FUNCTION public.book_appointment(text, text, date, time, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_appointment(text, text, date, time, text, uuid) TO authenticated;

-- Tell the client when the workshop confirms or cancels their booking. Linking it to a project at
-- reception also confirms it, but the client already hears "We've received your item" then.
CREATE OR REPLACE FUNCTION public.appointments_notify_client()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('confirmed', 'cancelled')
     AND NEW.job_id IS NOT DISTINCT FROM OLD.job_id THEN
    PERFORM public.notify_users(ARRAY[NEW.client_id],
      CASE NEW.status WHEN 'confirmed' THEN 'Booking confirmed' ELSE 'Booking cancelled' END,
      NEW.title || U&' \00B7 ' || to_char(NEW.appointment_date, 'DD Mon') || ' ' || to_char(NEW.appointment_time, 'HH24:MI'),
      '/appointments/' || NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.appointments_notify_client() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS appointments_notify_client ON public.appointments;
CREATE TRIGGER appointments_notify_client AFTER UPDATE OF status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.appointments_notify_client();

-- ============================================================ FH9: accept a request and book the drop-off
-- The request becomes "approved" (create_project already turns approved requests into projects).
CREATE OR REPLACE FUNCTION public.book_request_dropoff(_request_id uuid, _date date, _time time)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _r public.client_requests%ROWTYPE;
  _appt uuid;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(_uid, 'reception') THEN RAISE EXCEPTION 'Reception access required' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_feature_enabled('appointments') THEN RAISE EXCEPTION 'Appointments are switched off' USING ERRCODE = '42501'; END IF;
  IF _date IS NULL OR _time IS NULL OR _date < (now() AT TIME ZONE 'Europe/London')::date THEN RAISE EXCEPTION 'Pick a drop-off date from today on' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _r FROM public.client_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR _r.status <> 'pending' THEN RAISE EXCEPTION 'Request not found or already dealt with' USING ERRCODE = 'P0002'; END IF;

  -- Staff may double-book on purpose (the app warns them), but take the slot lock so a client
  -- booking the same time at once sees this drop-off.
  PERFORM pg_advisory_xact_lock(hashtext('appointment-slot:' || _date::text || ' ' || _time::text));
  UPDATE public.client_requests SET status = 'approved', reviewed_by = _uid, reviewed_at = now(), updated_at = now() WHERE id = _request_id;
  INSERT INTO public.appointments (client_id, title, type, appointment_date, appointment_time, description, asset_id, request_id, status)
  VALUES (_r.client_id, left('Drop-off: ' || _r.title, 200), CASE WHEN _r.request_type = 'quote' THEN 'inspection' ELSE 'repair' END,
          _date, _time, _r.description, _r.asset_id, _r.id, 'confirmed')
  RETURNING id INTO _appt;
  PERFORM public.notify_users(ARRAY[_r.client_id], 'Request accepted: bring it in',
    _r.title || U&' \00B7 ' || to_char(_date, 'DD Mon') || ' ' || to_char(_time, 'HH24:MI'), '/appointments/' || _appt);
  RETURN _appt;
END;
$$;
REVOKE ALL ON FUNCTION public.book_request_dropoff(uuid, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_request_dropoff(uuid, date, time) TO authenticated;

-- ============================================================ FH10: correct intake details
CREATE OR REPLACE FUNCTION public.update_project_intake(_job_id uuid, _p jsonb, _update_asset boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
  _meter numeric := NULLIF(_p->>'meter_reading', '')::numeric;
  _reg text := NULLIF(upper(trim(COALESCE(_p->>'registration', ''))), '');
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_permission(_uid, 'reception') OR public.has_permission(_uid, 'planning')) THEN
    RAISE EXCEPTION 'You can''t edit intake details' USING ERRCODE = '42501';
  END IF;
  IF _meter IS NOT NULL AND _meter < 0 THEN RAISE EXCEPTION 'The reading can''t be negative' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0002'; END IF;

  UPDATE public.jobs SET
    -- Contact details belong to one-off customers; a registered client's live on their record.
    contact_name  = CASE WHEN client_id IS NULL THEN NULLIF(trim(COALESCE(_p->>'contact_name', '')), '') ELSE contact_name END,
    contact_phone = CASE WHEN client_id IS NULL THEN NULLIF(trim(COALESCE(_p->>'contact_phone', '')), '') ELSE contact_phone END,
    contact_email = CASE WHEN client_id IS NULL THEN NULLIF(trim(COALESCE(_p->>'contact_email', '')), '') ELSE contact_email END,
    make_model = NULLIF(trim(COALESCE(_p->>'make_model', '')), ''),
    serial_number = NULLIF(trim(COALESCE(_p->>'serial_number', '')), ''),
    registration = _reg,
    meter_reading = _meter,
    accessories = NULLIF(trim(COALESCE(_p->>'accessories', '')), ''),
    condition_notes = NULLIF(trim(COALESCE(_p->>'condition_notes', '')), ''),
    updated_at = now()
  WHERE id = _job_id;

  IF _update_asset AND _job.asset_id IS NOT NULL THEN
    UPDATE public.assets SET
      make_model = COALESCE(NULLIF(trim(COALESCE(_p->>'make_model', '')), ''), make_model),
      serial_number = COALESCE(NULLIF(trim(COALESCE(_p->>'serial_number', '')), ''), serial_number),
      registration = COALESCE(_reg, registration),
      updated_at = now()
    WHERE id = _job.asset_id;
  END IF;
  PERFORM public.add_project_event(_job_id, 'intake_edited', '{}'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.update_project_intake(uuid, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_project_intake(uuid, jsonb, boolean) TO authenticated;

-- ============================================================ FH11: who agreed, and up to how much
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS authorised_limit numeric(12, 2);
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS authorised_by text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS authorised_via text;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS authorised_at timestamptz;
DO $$ BEGIN
  ALTER TABLE public.jobs ADD CONSTRAINT jobs_authorised_via_check CHECK (authorised_via IN ('in_person', 'phone', 'email'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.jobs ADD CONSTRAINT jobs_authorised_limit_check CHECK (authorised_limit IS NULL OR authorised_limit >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.record_project_authorisation(_job_id uuid, _agreed_by text, _via text, _limit numeric DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _by text := NULLIF(left(trim(COALESCE(_agreed_by, '')), 200), '');
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_permission(_uid, 'reception') OR public.has_permission(_uid, 'planning')) THEN
    RAISE EXCEPTION 'You can''t record the client''s go-ahead' USING ERRCODE = '42501';
  END IF;
  IF _by IS NULL THEN RAISE EXCEPTION 'Say who agreed' USING ERRCODE = '22023'; END IF;
  IF _via NOT IN ('in_person', 'phone', 'email') THEN RAISE EXCEPTION 'Say how they agreed' USING ERRCODE = '22023'; END IF;
  IF _limit IS NOT NULL AND _limit < 0 THEN RAISE EXCEPTION 'The limit can''t be negative' USING ERRCODE = '22023'; END IF;
  UPDATE public.jobs SET authorised_limit = _limit, authorised_by = _by, authorised_via = _via, authorised_at = now(), updated_at = now()
    WHERE id = _job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.add_project_event(_job_id, 'authorised',
    jsonb_build_object('by', _by, 'via', _via, 'limit', _limit::text));
END;
$$;
REVOKE ALL ON FUNCTION public.record_project_authorisation(uuid, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_project_authorisation(uuid, text, text, numeric) TO authenticated;

-- ============================================================ FH13: returning one-off customers
-- One-off customers live only on their projects and assets. This lists them so reception can
-- pick one again instead of typing them in. Newest first, one row per person.
CREATE OR REPLACE FUNCTION public.reception_recent_contacts()
RETURNS TABLE (name text, phone text, email text, last_seen timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- DISTINCT ON keeps one row per person; the outer query keeps the newest 1000 people.
  SELECT * FROM (
  SELECT DISTINCT ON (lower(COALESCE(NULLIF(regexp_replace(c.phone, '\D', '', 'g'), ''), c.email, c.name)))
         c.name, c.phone, c.email, c.seen
  FROM (
    SELECT j.contact_name AS name, j.contact_phone AS phone, j.contact_email AS email, j.created_at AS seen
    FROM public.jobs j
    WHERE j.client_id IS NULL AND (j.contact_name IS NOT NULL OR j.contact_phone IS NOT NULL)
    UNION ALL
    SELECT a.owner_name, a.owner_phone, a.owner_email, a.updated_at
    FROM public.assets a
    WHERE a.client_id IS NULL AND (a.owner_name IS NOT NULL OR a.owner_phone IS NOT NULL)
  ) c
  WHERE public.session_verified() AND public.has_permission(auth.uid(), 'reception')
  ORDER BY lower(COALESCE(NULLIF(regexp_replace(c.phone, '\D', '', 'g'), ''), c.email, c.name)), c.seen DESC
  ) x
  ORDER BY x.seen DESC
  LIMIT 1000;
$$;
REVOKE ALL ON FUNCTION public.reception_recent_contacts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reception_recent_contacts() TO authenticated;

-- ============================================================ Booking page: the client's name
-- Staff without "view all profiles" (reception, planning) couldn't read it and saw "Unknown".
CREATE OR REPLACE FUNCTION public.appointment_client_name(_appointment_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(NULLIF(p.company_name, ''), p.full_name)
  FROM public.appointments a
  JOIN public.profiles p ON p.id = a.client_id
  WHERE a.id = _appointment_id
    AND public.session_verified()
    AND (a.client_id = auth.uid()
         OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'manager'::public.app_role)
         OR public.has_permission(auth.uid(), 'reception') OR public.has_permission(auth.uid(), 'planning'));
$$;
REVOKE ALL ON FUNCTION public.appointment_client_name(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.appointment_client_name(uuid) TO authenticated;
