-- Field workers and callouts.
--
-- A callout is a project done at the customer's site instead of in the workshop.
-- It has a site address, a visit date and time window, and the field workers who
-- are going. It can go through quote and approval, or straight to the visit
-- (fixed price, or quoted on site). It finishes with the customer signing on site
-- instead of the shipping queue; the automatic draft invoice still happens.
--
-- A field worker is a staff member with the field_work permission, shown as the
-- role "Field worker". They see only the callouts they're going on (and their
-- tasks there), enforced here by restrictive policies and in can_view_job, which
-- most staff policies, the storage rules and the RPCs already go through.
--
-- Redefined from earlier migrations (latest definition copied, change marked):
--   permission_keys          20261201500000_invoice_payments.sql   + field_work
--   can_view_job             20260927100000_projects_phase_b.sql   + field worker branch
--   jobs_open_shipment       20260930100000_projects_phase_e.sql   callouts never join the shipping queue
--   handoff_task             20261118100000_stage_integrity.sql    callouts don't go to quality check
--   handover_balance         20261201500000_invoice_payments.sql   field workers on the callout, with Take payment
--   record_handover_payment  20261201500000_invoice_payments.sql   the same, for callouts instead of the shipping queue

-- ---------------------------------------------------------------- 1. Field workers

CREATE OR REPLACE FUNCTION public.permission_keys()
RETURNS text[]
LANGUAGE sql IMMUTABLE
AS $$
  SELECT ARRAY['reception', 'planning', 'quality', 'inventory', 'inventory_approve', 'shipping', 'reports', 'billing', 'take_payment', 'field_work']::text[];
$$;

-- A staff member granted field work directly (it's a role in the People screens, not a team
-- permission). Reads the tables, not has_role, so it holds whatever state the session is in.
CREATE OR REPLACE FUNCTION public.is_field_worker(_uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _uid AND r.role = 'staff')
    AND EXISTS (SELECT 1 FROM public.user_permissions p WHERE p.user_id = _uid AND p.permission = 'field_work');
$$;
REVOKE ALL ON FUNCTION public.is_field_worker(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_field_worker(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------- 2. Callouts on projects

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS is_callout boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS site_address text,
  ADD COLUMN IF NOT EXISTS visit_date date,
  ADD COLUMN IF NOT EXISTS visit_from time,
  ADD COLUMN IF NOT EXISTS visit_to time,
  ADD COLUMN IF NOT EXISTS callout_crew uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_site_address_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_site_address_check CHECK (site_address IS NULL OR length(site_address) <= 500);
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_visit_window_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_visit_window_check CHECK (visit_from IS NULL OR visit_to IS NULL OR visit_to > visit_from);
CREATE INDEX IF NOT EXISTS jobs_callout_crew_idx ON public.jobs USING gin (callout_crew) WHERE is_callout;
CREATE INDEX IF NOT EXISTS jobs_visit_date_idx ON public.jobs (visit_date) WHERE is_callout;

-- Is this person going on this callout?
CREATE OR REPLACE FUNCTION public.is_callout_crew(_uid uuid, _job_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job_id AND j.is_callout AND _uid = ANY (j.callout_crew));
$$;
REVOKE ALL ON FUNCTION public.is_callout_crew(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_callout_crew(uuid, uuid) TO authenticated, service_role;

-- A project can't become a callout later (or stop being one), and field workers can't
-- change where, when or who. The office changes those.
CREATE OR REPLACE FUNCTION public.jobs_guard_callout()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.is_callout IS DISTINCT FROM OLD.is_callout THEN
    RAISE EXCEPTION 'A project can''t be turned into a callout or back' USING ERRCODE = '22023';
  END IF;
  IF public.is_field_worker(auth.uid()) AND (
       NEW.callout_crew IS DISTINCT FROM OLD.callout_crew OR NEW.site_address IS DISTINCT FROM OLD.site_address
       OR NEW.visit_date IS DISTINCT FROM OLD.visit_date OR NEW.visit_from IS DISTINCT FROM OLD.visit_from
       OR NEW.visit_to IS DISTINCT FROM OLD.visit_to) THEN
    RAISE EXCEPTION 'Only the office can change the visit or who''s going' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.jobs_guard_callout() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS jobs_guard_callout ON public.jobs;
CREATE TRIGGER jobs_guard_callout BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_guard_callout();

-- Field workers only work on callouts they're going on, so a planner can't give them a
-- workshop task (which they couldn't see, but could still time through start_task_timer).
CREATE OR REPLACE FUNCTION public.job_tasks_guard_field_worker()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     AND public.is_field_worker(NEW.assigned_to) AND NOT public.is_callout_crew(NEW.assigned_to, NEW.job_id) THEN
    RAISE EXCEPTION 'Field workers only take tasks on callouts they''re going on' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.job_tasks_guard_field_worker() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS job_tasks_guard_field_worker ON public.job_tasks;
CREATE TRIGGER job_tasks_guard_field_worker BEFORE INSERT OR UPDATE OF assigned_to, job_id ON public.job_tasks
  FOR EACH ROW EXECUTE FUNCTION public.job_tasks_guard_field_worker();

-- ---------------------------------------------------------------- 3. What a field worker can see

-- As in 20260927100000_projects_phase_b.sql, plus: a field worker sees only the callouts they're going on.
CREATE OR REPLACE FUNCTION public.can_view_job(_user_id uuid, _job_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN _user_id IS NULL OR _job_id IS NULL THEN false
    WHEN public.has_role(_user_id, 'admin'::public.app_role) OR public.has_role(_user_id, 'manager'::public.app_role) THEN true
    WHEN public.has_role(_user_id, 'client'::public.app_role) THEN EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job_id AND j.client_id = _user_id)
    WHEN public.is_field_worker(_user_id) THEN public.is_callout_crew(_user_id, _job_id)
    ELSE
      EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = _job_id AND j.assigned_staff_id = _user_id)
      OR EXISTS (
        SELECT 1 FROM public.job_tasks t
        WHERE t.job_id = _job_id
          AND (t.assigned_to = _user_id
               OR t.department_id IN (SELECT m.department_id FROM public.department_members m WHERE m.user_id = _user_id))
      )
      OR public.has_permission(_user_id, 'reception')
      OR public.has_permission(_user_id, 'planning')
      OR public.has_permission(_user_id, 'quality')
      OR public.has_permission(_user_id, 'shipping')
      OR public.has_permission(_user_id, 'inventory')
  END;
$$;

-- Restrictive rules, so no older permissive rule (assigned lead, team tasks, a permission
-- given by mistake) can widen what a field worker sees. Everyone else is unaffected: the
-- first test runs once per statement and is false for them.
DO $$
DECLARE
  _t record;
  _expr text;
BEGIN
  FOR _t IN
    SELECT * FROM (VALUES
      -- Rows of one project: only their callouts.
      ('jobs', 'public.is_callout_crew((SELECT auth.uid()), id)'),
      ('job_tasks', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('job_comments', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('job_attachments', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('job_ratings', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('project_events', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('project_quotes', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('task_handoffs', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('time_entries', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('task_timers', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('shipments', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('stock_requests', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('invoices', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('inventory_transactions', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('appointments', 'public.is_callout_crew((SELECT auth.uid()), job_id)'),
      ('job_task_notes', 'public.is_callout_crew((SELECT auth.uid()), (SELECT t.job_id FROM public.job_tasks t WHERE t.id = task_id))'),
      ('stock_request_items', 'public.is_callout_crew((SELECT auth.uid()), (SELECT r.job_id FROM public.stock_requests r WHERE r.id = request_id))'),
      -- The rest of the business: none of it.
      ('client_requests', 'false'),
      ('request_quote_items', 'false'),
      ('project_quote_items', 'false'),
      ('purchase_orders', 'false'),
      ('purchase_order_items', 'false'),
      ('suppliers', 'false'),
      ('invoice_items', 'false'),
      ('invoice_payments', 'false'),
      ('invoice_events', 'false'),
      ('invoice_pdf_versions', 'false'),
      ('assets', 'false'),
      ('asset_reminders', 'false'),
      ('labour_rates', 'false'),
      ('accounting_links', 'false'),
      ('accounting_queue', 'false')
    ) AS v(tbl, allow)
  LOOP
    CONTINUE WHEN to_regclass('public.' || _t.tbl) IS NULL;
    _expr := format('((SELECT public.is_field_worker((SELECT auth.uid()))) IS NOT TRUE OR %s)', _t.allow);
    EXECUTE format('DROP POLICY IF EXISTS "Field workers see only their callouts" ON public.%I', _t.tbl);
    EXECUTE format(
      'CREATE POLICY "Field workers see only their callouts" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING %s WITH CHECK %s',
      _t.tbl, _expr, _expr);
  END LOOP;
END $$;

-- The people a callout can be given to, for the New callout form. Reception can't read
-- other people's permissions, so this lists them.
CREATE OR REPLACE FUNCTION public.field_workers()
RETURNS TABLE (id uuid, full_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(auth.uid(), 'reception') THEN RETURN; END IF;
  RETURN QUERY
    SELECT p.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Unnamed')
    FROM public.user_permissions p
    JOIN public.user_roles r ON r.user_id = p.user_id AND r.role = 'staff'
    LEFT JOIN public.profiles pr ON pr.id = p.user_id
    WHERE p.permission = 'field_work' AND COALESCE(pr.is_active, true)
    ORDER BY 2;
END;
$$;
REVOKE ALL ON FUNCTION public.field_workers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.field_workers() TO authenticated;

-- ---------------------------------------------------------------- 4. Booking a callout

-- _p: title, description, priority, client_id, contact_name, contact_phone, contact_email,
--     site_address, visit_date, visit_from, visit_to, crew (uuid array),
--     needs_quote (true: assess and quote first), fixed_price (optional, when not quoting first).
CREATE OR REPLACE FUNCTION public.create_callout(_p jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _id uuid;
  _ref text;
  _title text := left(trim(COALESCE(_p->>'title', '')), 200);
  _client uuid := NULLIF(_p->>'client_id', '')::uuid;
  _address text := NULLIF(trim(COALESCE(_p->>'site_address', '')), '');
  _date date := NULLIF(_p->>'visit_date', '')::date;
  _from time := NULLIF(_p->>'visit_from', '')::time;
  _to time := NULLIF(_p->>'visit_to', '')::time;
  _quote_first boolean := COALESCE((_p->>'needs_quote')::boolean, false);
  _price numeric := NULLIF(_p->>'fixed_price', '')::numeric;
  _crew uuid[];
  _w uuid;
  _quote uuid;
  _currency text;
  _order integer := 0;
  _when text;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(_uid, 'reception') THEN RAISE EXCEPTION 'You can''t book callouts' USING ERRCODE = '42501'; END IF;
  IF length(_title) = 0 THEN RAISE EXCEPTION 'Say what the job is' USING ERRCODE = '22023'; END IF;
  IF _address IS NULL THEN RAISE EXCEPTION 'Add the site address' USING ERRCODE = '22023'; END IF;
  IF length(_address) > 500 THEN RAISE EXCEPTION 'The site address is too long' USING ERRCODE = '22023'; END IF;
  IF _date IS NULL THEN RAISE EXCEPTION 'Choose the visit date' USING ERRCODE = '22023'; END IF;
  IF _from IS NOT NULL AND _to IS NOT NULL AND _to <= _from THEN
    RAISE EXCEPTION 'The visit must end after it starts' USING ERRCODE = '22023';
  END IF;
  IF _client IS NOT NULL AND NOT public.has_role(_client, 'client'::public.app_role) THEN
    RAISE EXCEPTION 'That person isn''t a client' USING ERRCODE = '22023';
  END IF;
  IF _client IS NULL AND length(trim(COALESCE(_p->>'contact_name', '') || COALESCE(_p->>'contact_phone', ''))) = 0 THEN
    RAISE EXCEPTION 'Add the customer''s name or phone number' USING ERRCODE = '22023';
  END IF;
  IF _price IS NOT NULL AND (_price < 0 OR _quote_first) THEN
    RAISE EXCEPTION 'A fixed price must be 0 or more, and only for a callout that goes straight to the visit' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY(SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(COALESCE(_p->'crew', '[]'::jsonb)) AS x) INTO _crew;
  IF COALESCE(array_length(_crew, 1), 0) = 0 THEN RAISE EXCEPTION 'Choose who''s going' USING ERRCODE = '22023'; END IF;
  FOREACH _w IN ARRAY _crew LOOP
    IF NOT public.is_field_worker(_w) THEN RAISE EXCEPTION 'Only field workers can go on a callout' USING ERRCODE = '22023'; END IF;
  END LOOP;

  INSERT INTO public.jobs (
    title, description, priority, status, intake_type, client_id, due_date,
    contact_name, contact_phone, contact_email, received_by, received_at,
    is_callout, site_address, visit_date, visit_from, visit_to, callout_crew
  ) VALUES (
    _title,
    NULLIF(trim(COALESCE(_p->>'description', '')), ''),
    COALESCE(NULLIF(_p->>'priority', ''), 'medium'),
    CASE WHEN _quote_first THEN 'evaluation' ELSE 'pending' END,
    CASE WHEN _quote_first THEN 'quote' ELSE 'approved' END,
    _client, _date,
    NULLIF(left(trim(COALESCE(_p->>'contact_name', '')), 200), ''),
    NULLIF(left(trim(COALESCE(_p->>'contact_phone', '')), 40), ''),
    NULLIF(left(trim(COALESCE(_p->>'contact_email', '')), 200), ''),
    _uid, now(),
    true, _address, _date, _from, _to, _crew
  ) RETURNING id, ref INTO _id, _ref;

  -- Each person going has a task to time and hand off, as on My day.
  FOREACH _w IN ARRAY _crew LOOP
    _order := _order + 1;
    INSERT INTO public.job_tasks (job_id, title, status, assigned_to, order_index)
    VALUES (_id, 'Site visit', 'pending', _w, _order);
  END LOOP;

  -- A fixed price is the agreed price, so the automatic draft invoice bills it.
  IF _price IS NOT NULL THEN
    SELECT COALESCE(currency, 'USD') INTO _currency FROM public.workshop_settings WHERE id = 1;
    INSERT INTO public.project_quotes (job_id, kind, created_by, title, status, currency, sent_at, decided_at, decided_by, decision_note)
    VALUES (_id, 'quote', _uid, 'Callout', 'accepted', _currency, now(), now(), _uid, 'Fixed-price callout')
    RETURNING id INTO _quote;
    INSERT INTO public.project_quote_items (quote_id, description, quantity, unit_price, position)
    VALUES (_quote, left('Callout: ' || _title, 500), 1, round(_price, 2), 1);
  END IF;

  _when := to_char(_date, 'FMDy FMDD FMMon') || COALESCE(' ' || to_char(_from, 'HH24:MI'), '') || COALESCE(U&'\2013' || to_char(_to, 'HH24:MI'), '');
  PERFORM public.add_project_event(_id, 'callout_booked',
    jsonb_build_object('date', _date, 'from', _from, 'to', _to, 'address', _address, 'crew', to_jsonb(_crew)), true);
  PERFORM public.notify_users(_crew, 'New callout: ' || _ref, _title || U&' \00B7 ' || _when, '/staff/callouts');
  IF _client IS NOT NULL THEN
    PERFORM public.notify_users(ARRAY[_client], 'Visit booked: ' || _ref, _title || U&' \00B7 ' || _when, '/projects/' || _id);
  END IF;
  IF _quote_first THEN
    PERFORM public.notify_users(ARRAY(SELECT public.permission_holders('planning')), 'Quote needed: ' || _ref, _title, '/projects/' || _id);
  END IF;
  RETURN _id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_callout(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_callout(jsonb) TO authenticated;

-- ---------------------------------------------------------------- 5. On the day

-- "On my way": recorded on the project and shown to the client in the portal. The email goes
-- from send-email (mode on_my_way), which checks the same things and the email setting.
CREATE OR REPLACE FUNCTION public.callout_on_my_way(_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
BEGIN
  PERFORM public.assert_verified_session();
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id;
  IF NOT FOUND OR NOT _job.is_callout THEN RAISE EXCEPTION 'Callout not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT (_uid = ANY (_job.callout_crew)) THEN RAISE EXCEPTION 'Only someone going on this callout can say they''re on the way' USING ERRCODE = '42501'; END IF;
  IF _job.status IN ('shipped', 'cancelled') THEN RAISE EXCEPTION 'This callout is finished' USING ERRCODE = '22023'; END IF;
  PERFORM public.add_project_event(_job_id, 'on_my_way', '{}'::jsonb, true);
  IF _job.client_id IS NOT NULL THEN
    PERFORM public.notify_users(ARRAY[_job.client_id], 'On the way: ' || _job.ref,
      'We''re on our way to you for ' || _job.title || '.', '/projects/' || _job_id);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.callout_on_my_way(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.callout_on_my_way(uuid) TO authenticated;

-- Callouts don't go to the quality check when their tasks are handed off: they finish with
-- the customer's sign-off. Otherwise as in 20261118100000_stage_integrity.sql.
CREATE OR REPLACE FUNCTION public.handoff_task(_task_id uuid, _note text, _hours numeric DEFAULT NULL, _next_task_id uuid DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _task public.job_tasks%ROWTYPE;
  _job public.jobs%ROWTYPE;
  _next public.job_tasks%ROWTYPE;
  _id uuid;
  _remaining int;
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in to hand off a task' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _task FROM public.job_tasks WHERE id = _task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0002'; END IF;
  IF _task.status = 'completed' THEN RAISE EXCEPTION 'This task is already handed off' USING ERRCODE = '22023'; END IF;
  IF _note IS NULL OR length(trim(_note)) = 0 THEN RAISE EXCEPTION 'Add a handoff note' USING ERRCODE = '22023'; END IF;

  -- The assignee hands off; so can anyone in the task's team if nobody is assigned, and planners or managers.
  IF NOT (
    _task.assigned_to = _uid
    OR (_task.assigned_to IS NULL AND _task.department_id IN (SELECT department_id FROM public.department_members WHERE user_id = _uid))
    OR public.has_permission(_uid, 'planning')
  ) THEN
    RAISE EXCEPTION 'Only the person assigned to this task can hand it off' USING ERRCODE = '42501';
  END IF;

  IF _next_task_id IS NOT NULL THEN
    SELECT * INTO _next FROM public.job_tasks WHERE id = _next_task_id;
    IF NOT FOUND OR _next.job_id <> _task.job_id OR _next.id = _task.id THEN
      RAISE EXCEPTION 'The next step must be another task on this project' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Lock the project before the task changes, so the stage is read once and stays put.
  SELECT * INTO _job FROM public.jobs WHERE id = _task.job_id FOR UPDATE;

  UPDATE public.job_tasks
    SET status = 'completed', completed_at = now(), completed_by = _uid,
        assigned_to = COALESCE(assigned_to, _uid)
    WHERE id = _task_id;

  INSERT INTO public.task_handoffs (task_id, job_id, from_user, note, hours, next_task_id)
  VALUES (_task_id, _task.job_id, _uid, trim(_note), _hours, _next_task_id)
  RETURNING id INTO _id;

  IF _hours IS NOT NULL AND _hours > 0 THEN
    INSERT INTO public.time_entries (job_id, task_id, user_id, hours, note)
    VALUES (_task.job_id, _task_id, _uid, _hours, 'Logged at handoff');
  END IF;

  PERFORM public.add_project_event(_task.job_id, 'handoff',
    jsonb_build_object('task', _task.title, 'task_id', _task_id, 'next', _next.title, 'hours', _hours));

  -- Tell whoever is next: the next task's person, or everyone in its team.
  IF _next.id IS NOT NULL THEN
    PERFORM public.notify_users(
      CASE WHEN _next.assigned_to IS NOT NULL THEN ARRAY[_next.assigned_to]
           ELSE ARRAY(SELECT user_id FROM public.department_members WHERE department_id = _next.department_id) END,
      'Your turn: ' || _next.title,
      '"' || _task.title || '" is done on ' || _job.ref || '. ' || left(trim(_note), 120),
      '/projects/' || _task.job_id);
  END IF;

  -- Every task done: the project is ready for its quality check (a callout waits for its sign-off).
  SELECT count(*) INTO _remaining FROM public.job_tasks WHERE job_id = _task.job_id AND status <> 'completed';
  IF _remaining = 0 AND _job.status IN ('pending', 'in_progress') AND NOT _job.is_callout THEN
    PERFORM public.set_project_stage(_task.job_id, ARRAY['pending', 'in_progress'], 'review');
    PERFORM public.notify_users(
      COALESCE(NULLIF(ARRAY(SELECT public.permission_holders('quality')), '{}'),
               ARRAY(SELECT user_id FROM public.user_roles WHERE role IN ('admin', 'manager'))),
      'Ready for quality check: ' || _job.ref,
      'Every task on "' || _job.title || '" is handed off.',
      '/projects/' || _task.job_id);
  ELSIF _job.status = 'pending' THEN
    -- The first handoff means work has started.
    PERFORM public.set_project_stage(_task.job_id, ARRAY['pending'], 'in_progress');
  END IF;

  RETURN _id;
END;
$$;

-- ---------------------------------------------------------------- 6. Signing off on site

-- Callouts never join the shipping queue. Otherwise as in 20260930100000_projects_phase_e.sql.
CREATE OR REPLACE FUNCTION public.jobs_open_shipment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' AND NOT NEW.is_callout THEN
    INSERT INTO public.shipments (job_id) VALUES (NEW.id) ON CONFLICT (job_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.jobs_open_shipment() FROM PUBLIC, anon, authenticated;

-- Delivery files (proof of hand-over) are otherwise for Shipping. On a callout the people
-- going store the customer's signature there.
DROP POLICY IF EXISTS "Field workers add callout sign-off files" ON public.job_attachments;
CREATE POLICY "Field workers add callout sign-off files" ON public.job_attachments
  FOR INSERT TO authenticated WITH CHECK (
    uploaded_by = (SELECT auth.uid())
    AND kind = 'delivery'
    AND public.is_callout_crew((SELECT auth.uid()), job_id)
  );

-- The customer signs on site. The signature is a PNG the caller has already stored as a
-- project file (job-attachments, under the project's folder). Finishes the callout: open
-- tasks are closed, timers paused and logged, and the project goes to Ready (the automatic
-- draft invoice) and straight on to Shipped, as there's nothing to hand over.
CREATE OR REPLACE FUNCTION public.sign_off_callout(_job_id uuid, _name text, _signature_path text, _note text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
  _who text := left(trim(COALESCE(_name, '')), 120);
  _why text := NULLIF(left(trim(COALESCE(_note, '')), 2000), '');
BEGIN
  PERFORM public.assert_verified_session();
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND OR NOT _job.is_callout THEN RAISE EXCEPTION 'Callout not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT (_uid = ANY (_job.callout_crew)
          OR public.has_role(_uid, 'admin'::public.app_role) OR public.has_role(_uid, 'manager'::public.app_role)) THEN
    RAISE EXCEPTION 'Only someone going on this callout can sign it off' USING ERRCODE = '42501';
  END IF;
  -- A second press after it worked changes nothing.
  IF _job.status = 'shipped' THEN RETURN 'shipped'; END IF;
  IF _job.status NOT IN ('pending', 'in_progress', 'review') THEN
    RAISE EXCEPTION 'This callout isn''t ready to sign off. It needs to be approved first' USING ERRCODE = '22023';
  END IF;
  IF length(_who) < 2 THEN RAISE EXCEPTION 'Add the customer''s name' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.job_attachments a
    WHERE a.job_id = _job_id AND a.file_path = _signature_path AND a.uploaded_by = _uid
      AND a.file_type = 'image/png' AND a.file_path LIKE _job_id::text || '/%'
  ) THEN
    RAISE EXCEPTION 'The signature didn''t save. Try again' USING ERRCODE = '22023';
  END IF;

  PERFORM public._stop_job_timers(_job_id, 'Timer (signed off)');
  UPDATE public.job_tasks SET status = 'completed', completed_at = now(), completed_by = COALESCE(completed_by, _uid)
    WHERE job_id = _job_id AND status <> 'completed';
  PERFORM public.set_project_stage(_job_id, ARRAY['pending', 'in_progress', 'review'], 'completed');
  PERFORM public.set_project_stage(_job_id, ARRAY['completed'], 'shipped');
  PERFORM public.add_project_event(_job_id, 'signed_off',
    jsonb_build_object('name', _who, 'note', _why, 'signature_path', _signature_path), true);
  IF _job.client_id IS NOT NULL THEN
    PERFORM public.notify_users(ARRAY[_job.client_id], 'Work signed off: ' || _job.ref,
      _job.title || U&' \00B7 signed by ' || _who, '/projects/' || _job_id);
  END IF;
  RETURN 'shipped';
END;
$$;
REVOKE ALL ON FUNCTION public.sign_off_callout(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_off_callout(uuid, text, text, text) TO authenticated;

-- ---------------------------------------------------------------- 7. Payment on site

-- As in 20261201500000_invoice_payments.sql, plus: a field worker on the callout with Take
-- payment can see what's owed and take it.
CREATE OR REPLACE FUNCTION public.handover_balance(_job_id uuid)
RETURNS TABLE (owed numeric, currency text, invoices integer, can_take boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _crew boolean := public.is_callout_crew(auth.uid(), _job_id);
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_permission(auth.uid(), 'shipping') OR public.has_permission(auth.uid(), 'billing') OR _crew) THEN RETURN; END IF;
  RETURN QUERY
    SELECT COALESCE(round(sum(i.total - i.amount_paid), 2), 0), min(i.currency), count(*)::integer,
           public.can_take_counter_payment(auth.uid()) OR (_crew AND public.has_permission(auth.uid(), 'take_payment'))
    FROM public.invoices i
    WHERE i.job_id = _job_id AND i.status NOT IN ('paid', 'cancelled')
      -- A portal client's draft isn't billed yet; a walk-in's is.
      AND (i.status <> 'draft' OR i.client_id IS NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.handover_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handover_balance(uuid) TO authenticated;

-- As in 20261201500000_invoice_payments.sql, plus: on a callout (which has no shipping queue)
-- the people going with Take payment, and anyone who can take counter payments, take it on site.
CREATE OR REPLACE FUNCTION public.record_handover_payment(_job_id uuid, _amount numeric, _method text, _reference text DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _left numeric := round(_amount, 2);
  _owed numeric;
  _currency text;
  _inv record;
  _part numeric;
  _callout boolean := EXISTS (SELECT 1 FROM public.jobs WHERE id = _job_id AND is_callout AND status <> 'cancelled');
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.can_take_counter_payment(auth.uid())
          OR (public.is_callout_crew(auth.uid(), _job_id) AND public.has_permission(auth.uid(), 'take_payment'))) THEN
    RAISE EXCEPTION 'You can''t take payments. Ask an admin for the Take payment permission.' USING ERRCODE = '42501';
  END IF;
  IF NOT _callout AND NOT EXISTS (SELECT 1 FROM public.shipments WHERE job_id = _job_id AND status <> 'shipped') THEN
    RAISE EXCEPTION 'This project isn''t waiting to be handed over' USING ERRCODE = '22023';
  END IF;
  IF _left IS NULL OR _left <= 0 THEN RAISE EXCEPTION 'Enter an amount above zero' USING ERRCODE = '22023'; END IF;
  -- Lock the open invoices first, so what's owed can't change underneath.
  PERFORM 1 FROM public.invoices WHERE job_id = _job_id AND status NOT IN ('paid', 'cancelled') ORDER BY created_at, id FOR UPDATE;
  IF (SELECT count(DISTINCT currency) FROM public.invoices
      WHERE job_id = _job_id AND status NOT IN ('paid', 'cancelled') AND (status <> 'draft' OR client_id IS NULL)) > 1 THEN
    RAISE EXCEPTION 'This project''s invoices are in different currencies. Ask billing to record the payment.' USING ERRCODE = '22023';
  END IF;
  SELECT round(sum(total - amount_paid), 2), min(currency) INTO _owed, _currency FROM public.invoices
    WHERE job_id = _job_id AND status NOT IN ('paid', 'cancelled') AND (status <> 'draft' OR client_id IS NULL);
  IF COALESCE(_owed, 0) <= 0 THEN
    RAISE EXCEPTION 'There''s no sent invoice to pay on this project. Ask billing to send one.' USING ERRCODE = '22023';
  END IF;
  IF _left > _owed THEN
    RAISE EXCEPTION 'That''s more than is owed. % % is left to pay.', _currency, to_char(_owed, 'FM999999990.00') USING ERRCODE = '22023';
  END IF;

  FOR _inv IN
    SELECT id, round(total - amount_paid, 2) AS owed FROM public.invoices
    WHERE job_id = _job_id AND status NOT IN ('paid', 'cancelled') AND (status <> 'draft' OR client_id IS NULL)
    ORDER BY created_at, id
  LOOP
    EXIT WHEN _left <= 0;
    _part := LEAST(_left, _inv.owed);
    IF _part > 0 THEN
      PERFORM public._add_invoice_payment(_inv.id, _part, NULL, _method, _reference);
      _left := _left - _part;
    END IF;
  END LOOP;
  IF _left > 0 THEN
    RAISE EXCEPTION 'Couldn''t place all of that payment. Try again.' USING ERRCODE = '22023';
  END IF;
  RETURN (SELECT COALESCE(round(sum(total - amount_paid), 2), 0) FROM public.invoices
    WHERE job_id = _job_id AND status NOT IN ('paid', 'cancelled') AND (status <> 'draft' OR client_id IS NULL));
END;
$$;
REVOKE ALL ON FUNCTION public.record_handover_payment(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_handover_payment(uuid, numeric, text, text) TO authenticated;
