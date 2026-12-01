-- Shop-floor audit fixes (November 2026): time, tasks and the quality check.
--
-- SF3  Logged time can be corrected, and a planner can log it for someone else.
--      Typed time can't be added while that person's timer runs on the task,
--      so the same hours are never counted twice. Corrections record who and when.
-- SF4  Closing a project, moving it back out of the work stages or deleting a
--      task pauses any timer on it and logs the time so far. A closed project's
--      tasks can't be timed. No stop logs past closing time. Task photos
--      survive their task being deleted.
-- SF11 Pass refuses while tasks are still open, unless the inspector confirms
--      closing them. Send back works with no rework tasks when tasks are open.
-- SF15 A per-workshop quality-check checklist that must be ticked on Pass, and
--      an option that stops people passing work they did themselves.

-- ---------------------------------------------------------------- SF3 time

-- No double counting: while someone's timer runs on a task, no other time can
-- be logged for them on it. The timer's own entries are written after its row
-- is deleted (_stop_task_timer), and a hand-off stops the timer before it logs
-- typed hours, so neither trips this.
CREATE OR REPLACE FUNCTION public.time_entries_refuse_while_timing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.task_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.task_timers WHERE user_id = NEW.user_id AND task_id = NEW.task_id
  ) THEN
    RAISE EXCEPTION 'The timer is running on this task. Pause it first, then add any extra time.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.time_entries_refuse_while_timing() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS time_entries_refuse_while_timing ON public.time_entries;
CREATE TRIGGER time_entries_refuse_while_timing BEFORE INSERT ON public.time_entries
  FOR EACH ROW EXECUTE FUNCTION public.time_entries_refuse_while_timing();

-- Who can correct a time entry: the person it belongs to, planners, admins and managers.
CREATE OR REPLACE FUNCTION public.can_fix_time(_uid uuid, _owner uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _uid IS NOT NULL AND (
    _uid = _owner
    OR public.has_role(_uid, 'admin'::public.app_role)
    OR public.has_role(_uid, 'manager'::public.app_role)
    OR public.has_permission(_uid, 'planning')
  );
$$;
REVOKE ALL ON FUNCTION public.can_fix_time(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_fix_time(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "People fix their own time" ON public.time_entries;
CREATE POLICY "People fix their own time" ON public.time_entries
  FOR DELETE TO authenticated USING (public.can_fix_time((SELECT auth.uid()), user_id));

-- Who last corrected an entry, and when.
ALTER TABLE public.time_entries
  ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz;

-- Hours rounded to 2 decimals first, then checked, so 0.001 can't slip through as 0. Internal.
CREATE OR REPLACE FUNCTION public._check_hours(_hours numeric)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  _h numeric := round(_hours, 2);
BEGIN
  IF _h IS NULL OR _h <= 0 OR _h > 24 THEN
    RAISE EXCEPTION 'Hours must be between 0 and 24' USING ERRCODE = '22023';
  END IF;
  RETURN _h;
END;
$$;
REVOKE ALL ON FUNCTION public._check_hours(numeric) FROM PUBLIC, anon, authenticated;

-- The day must be in the last year and not in the future (the workshop's day). Internal.
CREATE OR REPLACE FUNCTION public._check_work_date(_work_date date)
RETURNS date
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  _today date := (now() AT TIME ZONE 'Europe/London')::date;
BEGIN
  IF _work_date IS NULL THEN RETURN _today; END IF;
  IF _work_date > _today OR _work_date < _today - 365 THEN
    RAISE EXCEPTION 'Pick a day in the last year, not in the future' USING ERRCODE = '22023';
  END IF;
  RETURN _work_date;
END;
$$;
REVOKE ALL ON FUNCTION public._check_work_date(date) FROM PUBLIC, anon, authenticated;

-- Log time on a task. Planners can log it for someone else (it goes under that
-- person's name); everyone else logs their own.
CREATE OR REPLACE FUNCTION public.log_task_time(
  _task_id uuid,
  _hours numeric,
  _work_date date DEFAULT NULL,
  _note text DEFAULT NULL,
  _user_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _who uuid := COALESCE(_user_id, auth.uid());
  _task public.job_tasks%ROWTYPE;
  _id uuid;
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL OR public.has_role(_uid, 'client'::public.app_role) THEN
    RAISE EXCEPTION 'You can''t log time' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _task FROM public.job_tasks WHERE id = _task_id;
  IF NOT FOUND OR NOT public.can_view_job(_uid, _task.job_id) THEN
    RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0002';
  END IF;
  IF _who <> _uid THEN
    IF NOT public.has_permission(_uid, 'planning') THEN
      RAISE EXCEPTION 'Only a planner can log time for someone else' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _who AND role IN ('admin', 'manager', 'staff')) THEN
      RAISE EXCEPTION 'Choose someone on the team' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.time_entries (job_id, task_id, user_id, hours, work_date, note)
  VALUES (_task.job_id, _task_id, _who, public._check_hours(_hours), public._check_work_date(_work_date),
          NULLIF(left(trim(COALESCE(_note, '')), 500), ''))
  RETURNING id INTO _id;
  RETURN _id;
END;
$$;
REVOKE ALL ON FUNCTION public.log_task_time(uuid, numeric, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_task_time(uuid, numeric, date, text, uuid) TO authenticated;

-- Correct one time entry: its hours, day and note. Who and where stay put.
CREATE OR REPLACE FUNCTION public.update_time_entry(_id uuid, _hours numeric, _work_date date, _note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _e public.time_entries%ROWTYPE;
  _h numeric;
  _n text;
BEGIN
  PERFORM public.assert_verified_session();
  SELECT * INTO _e FROM public.time_entries WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_fix_time(_uid, _e.user_id) THEN
    RAISE EXCEPTION 'You can''t change this time entry' USING ERRCODE = '42501';
  END IF;
  _h := public._check_hours(_hours);
  _n := NULLIF(left(trim(COALESCE(_note, '')), 500), '');
  -- A corrected timer entry no longer shows what the timer measured.
  IF _h <> _e.hours AND _n LIKE 'Timer%' THEN _n := 'Timer (corrected)'; END IF;
  UPDATE public.time_entries
    SET hours = _h,
        work_date = CASE WHEN _work_date IS NULL OR _work_date = _e.work_date THEN _e.work_date ELSE public._check_work_date(_work_date) END,
        note = _n,
        edited_by = _uid,
        edited_at = now()
    WHERE id = _id;
END;
$$;
REVOKE ALL ON FUNCTION public.update_time_entry(uuid, numeric, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_time_entry(uuid, numeric, date, text) TO authenticated;

-- ---------------------------------------------------------------- SF4 timers on closed work

-- As in timer_closing_time, plus: a stop with no _until (Pause, hand-off, a
-- closed project) never logs past the workshop's closing time either, so a
-- timer the 15-minute job hasn't reached yet can't log the evening. When the
-- cap applies, the entry gets the closing-time note. auto_pause_task_timers
-- passes _until, so it's unchanged.
CREATE OR REPLACE FUNCTION public._stop_task_timer(
  _user_id uuid,
  _task_id uuid DEFAULT NULL,
  _until timestamptz DEFAULT NULL,
  _note text DEFAULT 'Timer'
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _t public.task_timers%ROWTYPE;
  _cutoff timestamptz;
  _end timestamptz := COALESCE(_until, now());
  _minutes numeric;
  _hours numeric;
BEGIN
  DELETE FROM public.task_timers
    WHERE user_id = _user_id AND (_task_id IS NULL OR task_id = _task_id)
    RETURNING * INTO _t;
  IF NOT FOUND THEN RETURN 0; END IF;

  IF _until IS NULL THEN
    _cutoff := public.timer_closing_cutoff(_t.started_at, (SELECT timer_closing_time FROM public.workshop_settings WHERE id = 1));
    IF _cutoff IS NOT NULL AND _cutoff < now() THEN
      _end := _cutoff;
      _note := 'Timer (paused at closing time)';
    END IF;
  END IF;

  _minutes := LEAST(round(extract(epoch FROM (LEAST(_end, now()) - _t.started_at)) / 60), 24 * 60);
  IF _minutes < 1 THEN RETURN 0; END IF;
  _hours := round(_minutes / 60, 2);

  INSERT INTO public.time_entries (job_id, task_id, user_id, hours, work_date, note)
  -- The workshop's day, not UTC's: a timer started at 00:30 in summer belongs to that day.
  VALUES (_t.job_id, _t.task_id, _t.user_id, _hours, (_t.started_at AT TIME ZONE 'Europe/London')::date, _note);
  RETURN _hours;
END;
$$;
REVOKE ALL ON FUNCTION public._stop_task_timer(uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;

-- My day photos are saved on a task; deleting the task must not delete them.
DO $$
DECLARE
  _name text;
BEGIN
  SELECT c.conname INTO _name
  FROM pg_constraint c
  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
  WHERE c.conrelid = 'public.job_attachments'::regclass AND c.contype = 'f'
    AND c.confrelid = 'public.job_tasks'::regclass AND a.attname = 'task_id'
  LIMIT 1;
  IF _name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.job_attachments DROP CONSTRAINT %I', _name);
  END IF;
  ALTER TABLE public.job_attachments
    ADD CONSTRAINT job_attachments_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.job_tasks(id) ON DELETE SET NULL;
END $$;

-- Pauses every timer on a project and logs the time so far. Internal.
CREATE OR REPLACE FUNCTION public._stop_job_timers(_job_id uuid, _note text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _t record;
  _n integer := 0;
BEGIN
  FOR _t IN SELECT user_id, task_id FROM public.task_timers WHERE job_id = _job_id LOOP
    PERFORM public._stop_task_timer(_t.user_id, _t.task_id, NULL, _note);
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END;
$$;
REVOKE ALL ON FUNCTION public._stop_job_timers(uuid, text) FROM PUBLIC, anon, authenticated;

-- Deleting a task that's being timed logs the time first (it stays on the project).
CREATE OR REPLACE FUNCTION public.job_tasks_stop_timer_on_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _u uuid;
BEGIN
  -- The whole project is being deleted: its time goes with it.
  IF NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = OLD.job_id) THEN RETURN OLD; END IF;
  FOR _u IN SELECT user_id FROM public.task_timers WHERE task_id = OLD.id LOOP
    PERFORM public._stop_task_timer(_u, OLD.id, NULL, 'Timer (task deleted)');
  END LOOP;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.job_tasks_stop_timer_on_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS job_tasks_stop_timer_on_delete ON public.job_tasks;
CREATE TRIGGER job_tasks_stop_timer_on_delete BEFORE DELETE ON public.job_tasks
  FOR EACH ROW EXECUTE FUNCTION public.job_tasks_stop_timer_on_delete();

-- Same as task_timers, plus: a project that is closed, ready to ship or shipped
-- has nothing left to time.
CREATE OR REPLACE FUNCTION public.start_task_timer(_task_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _task public.job_tasks%ROWTYPE;
  _started timestamptz;
  _stage text;
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in to start a task' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _task FROM public.job_tasks WHERE id = _task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0002'; END IF;
  IF _task.assigned_to IS DISTINCT FROM _uid THEN
    RAISE EXCEPTION 'You can only time your own tasks' USING ERRCODE = '42501';
  END IF;
  IF _task.status = 'completed' THEN RAISE EXCEPTION 'This task is already handed off' USING ERRCODE = '22023'; END IF;
  -- FOR SHARE: a close or stage move running now waits for this start, or this waits for it.
  SELECT status INTO _stage FROM public.jobs WHERE id = _task.job_id FOR SHARE;
  IF _stage IN ('cancelled', 'completed', 'shipped') THEN
    RAISE EXCEPTION 'This project is closed for work, so its tasks can''t be timed' USING ERRCODE = '22023';
  END IF;

  -- Already timing this task: keep the timer that's running.
  SELECT started_at INTO _started FROM public.task_timers WHERE user_id = _uid AND task_id = _task_id;
  IF FOUND THEN RETURN _started; END IF;

  PERFORM public._stop_task_timer(_uid);
  IF _task.status <> 'in_progress' THEN
    UPDATE public.job_tasks SET status = 'in_progress' WHERE id = _task_id;
  END IF;
  INSERT INTO public.task_timers (user_id, task_id, job_id) VALUES (_uid, _task_id, _task.job_id)
    RETURNING started_at INTO _started;
  RETURN _started;
END;
$$;
REVOKE ALL ON FUNCTION public.start_task_timer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_task_timer(uuid) TO authenticated;

-- close_project, as in stage_integrity, plus: running timers on it are paused
-- and their time logged. Open tasks stay as they are, so a reopened project
-- still has its plan; My day and the nav badge leave closed projects out.
CREATE OR REPLACE FUNCTION public.close_project(_job_id uuid, _reason text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
  _why text := NULLIF(left(trim(COALESCE(_reason, '')), 1000), '');
  _boss boolean := public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'manager'::public.app_role);
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (_boss OR public.can_quote(_uid)) THEN RAISE EXCEPTION 'You can''t close projects' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0002'; END IF;
  IF _job.status = 'cancelled' THEN RETURN 'cancelled'; END IF;
  IF _job.status = 'shipped' THEN RAISE EXCEPTION 'A shipped project can''t be closed' USING ERRCODE = '22023'; END IF;
  IF NOT _boss AND _job.status NOT IN ('received', 'evaluation', 'quote') THEN
    RAISE EXCEPTION 'Only an admin or manager can close a project once it''s approved' USING ERRCODE = '42501';
  END IF;
  PERFORM public._stop_job_timers(_job_id, 'Timer (paused: project closed)');
  PERFORM public.set_project_stage(_job_id, ARRAY['received', 'evaluation', 'quote', 'pending', 'in_progress', 'review', 'completed'], 'cancelled');
  INSERT INTO public.job_comments (job_id, user_id, body, is_internal)
  VALUES (_job_id, _uid, 'Closed' || COALESCE(': ' || _why, ''), true);
  RETURN 'cancelled';
END;
$$;
REVOKE ALL ON FUNCTION public.close_project(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_project(uuid, text) TO authenticated;

-- move_project_back, as in stage_integrity, plus: running timers on it are
-- paused and their time logged, so nobody times work the project has stepped back from.
CREATE OR REPLACE FUNCTION public.move_project_back(_job_id uuid, _to text, _reason text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
  _order text[] := ARRAY['received', 'evaluation', 'quote', 'pending', 'in_progress', 'review', 'completed'];
  _labels jsonb := '{"received":"Received","evaluation":"Evaluating","quote":"Quote sent","pending":"Approved","in_progress":"In progress","review":"Quality check","completed":"Ready to ship","cancelled":"Cancelled"}';
  _why text := NULLIF(left(trim(COALESCE(_reason, '')), 1000), '');
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_role(_uid, 'admin'::public.app_role) OR public.has_role(_uid, 'manager'::public.app_role)) THEN
    RAISE EXCEPTION 'Only an admin or manager can move a project back' USING ERRCODE = '42501';
  END IF;
  IF _why IS NULL THEN RAISE EXCEPTION 'Say why it''s moving back' USING ERRCODE = '22023'; END IF;
  IF NOT (COALESCE(_to, '') = ANY (_order)) THEN
    RAISE EXCEPTION 'Choose an earlier stage to move the project back to' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0002'; END IF;
  IF _job.status = _to THEN RETURN _to; END IF;
  IF _job.status = 'shipped' THEN RAISE EXCEPTION 'A shipped project can''t be moved back' USING ERRCODE = '22023'; END IF;
  IF _job.status = 'cancelled' THEN
    IF _to <> 'received' THEN RAISE EXCEPTION 'A closed project can only be reopened at Received' USING ERRCODE = '22023'; END IF;
  ELSIF COALESCE(array_position(_order, _to), 0) >= COALESCE(array_position(_order, _job.status), 0) THEN
    RAISE EXCEPTION 'A project can only move back a stage here. Use the stage buttons to move it forward' USING ERRCODE = '22023';
  END IF;
  -- Every stage before Ready to ship can be worked on (assessment included), so
  -- only a move back to Ready to ship leaves the work stages and stops timers.
  IF NOT (_to = ANY (ARRAY['received', 'evaluation', 'quote', 'pending', 'in_progress', 'review'])) THEN
    PERFORM public._stop_job_timers(_job_id, 'Timer (paused: project moved back)');
  END IF;
  PERFORM public.set_project_stage(_job_id, ARRAY[_job.status], _to);
  INSERT INTO public.job_comments (job_id, user_id, body, is_internal)
  VALUES (_job_id, _uid, left('Moved back from ' || (_labels->>_job.status) || ' to ' || (_labels->>_to) || ': ' || _why, 2000), true);
  RETURN _to;
END;
$$;
REVOKE ALL ON FUNCTION public.move_project_back(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_project_back(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------- SF15 settings

ALTER TABLE public.workshop_settings
  ADD COLUMN IF NOT EXISTS qc_checklist text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS qc_block_self_pass boolean NOT NULL DEFAULT false;
ALTER TABLE public.workshop_settings DROP CONSTRAINT IF EXISTS workshop_settings_qc_checklist_size;
ALTER TABLE public.workshop_settings ADD CONSTRAINT workshop_settings_qc_checklist_size
  CHECK (cardinality(qc_checklist) <= 30);

-- workshop_settings is readable by admins only, so the inspector reads the
-- quality-check settings through this.
CREATE OR REPLACE FUNCTION public.quality_check_settings()
RETURNS TABLE (checklist text[], block_self_pass boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'client'::public.app_role) THEN
    RAISE EXCEPTION 'You can''t read these settings' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT COALESCE(s.qc_checklist, '{}'::text[]), COALESCE(s.qc_block_self_pass, false)
    FROM public.workshop_settings s WHERE s.id = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.quality_check_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quality_check_settings() TO authenticated;

-- ---------------------------------------------------------------- SF11 + SF15 quality_check

-- As in stage_integrity, but Pass:
--  * needs every checklist item ticked (_checklist holds the ticked items);
--  * is refused for someone who did work on the project, when the workshop asks for that;
--  * refuses while tasks are open unless _close_open_tasks confirms closing them.
DROP FUNCTION IF EXISTS public.quality_check(uuid, boolean, text, uuid[]);
CREATE OR REPLACE FUNCTION public.quality_check(
  _job_id uuid,
  _pass boolean,
  _note text DEFAULT NULL,
  _rework_task_ids uuid[] DEFAULT NULL,
  _close_open_tasks boolean DEFAULT false,
  _checklist text[] DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
  _t public.job_tasks%ROWTYPE;
  _order integer;
  _list text[];
  _block boolean;
  _open integer;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(_uid, 'quality') THEN RAISE EXCEPTION 'You can''t sign off quality' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0002'; END IF;
  -- A second press of Pass after it worked changes nothing.
  IF _pass AND _job.status IN ('completed', 'shipped') THEN RETURN _job.status; END IF;
  IF _job.status <> 'review' THEN RAISE EXCEPTION 'This project isn''t waiting for a quality check' USING ERRCODE = '22023'; END IF;

  IF _pass THEN
    SELECT COALESCE(qc_checklist, '{}'), COALESCE(qc_block_self_pass, false) INTO _list, _block
      FROM public.workshop_settings WHERE id = 1;
    _list := COALESCE(_list, '{}');
    IF COALESCE(_block, false) AND (
      -- Did the work in any way: handed off, was given a task (open or done), or logged time.
      EXISTS (SELECT 1 FROM public.job_tasks WHERE job_id = _job_id AND (completed_by = _uid OR assigned_to = _uid))
      OR EXISTS (SELECT 1 FROM public.task_handoffs WHERE job_id = _job_id AND from_user = _uid)
      OR EXISTS (SELECT 1 FROM public.time_entries WHERE job_id = _job_id AND user_id = _uid)
    ) THEN
      RAISE EXCEPTION 'You did work on this project, so someone else must pass its quality check' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(_list) AS i WHERE NOT (i = ANY (COALESCE(_checklist, '{}')))) THEN
      RAISE EXCEPTION 'Tick every item on the checklist' USING ERRCODE = '22023';
    END IF;
    -- Work added during the check isn't closed without saying so.
    SELECT count(*) INTO _open FROM public.job_tasks
      WHERE job_id = _job_id AND status <> 'completed' AND NOT public.is_reserved_task_title(title);
    IF _open > 0 AND NOT COALESCE(_close_open_tasks, false) THEN
      RAISE EXCEPTION '% still open. Hand it off or send the project back first', CASE WHEN _open = 1 THEN '1 task is' ELSE _open || ' tasks are' END
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.job_tasks SET status = 'completed', completed_at = now() WHERE job_id = _job_id AND status <> 'completed';
    PERFORM public.set_project_stage(_job_id, ARRAY['review'], 'completed');
    PERFORM public.add_project_event(_job_id, 'qc_passed',
      jsonb_build_object('note', _note, 'checklist', to_jsonb(_list), 'closed_tasks', _open));
    IF _note IS NOT NULL AND length(trim(_note)) > 0 THEN
      INSERT INTO public.job_comments (job_id, user_id, body, is_internal) VALUES (_job_id, _uid, left('Quality check passed: ' || trim(_note), 2000), true);
    END IF;
    PERFORM public.notify_users(ARRAY(SELECT public.permission_holders('shipping')),
      'Ready to ship: ' || _job.ref, _job.title, '/projects/' || _job_id);
    RETURN 'completed';
  END IF;

  -- With tasks still open, sending back without new rework tasks is fine: the open tasks are the work.
  IF (_rework_task_ids IS NULL OR array_length(_rework_task_ids, 1) IS NULL) AND NOT EXISTS (
    SELECT 1 FROM public.job_tasks WHERE job_id = _job_id AND status <> 'completed' AND NOT public.is_reserved_task_title(title)
  ) THEN
    RAISE EXCEPTION 'Choose the tasks that need rework' USING ERRCODE = '22023';
  END IF;
  IF _note IS NULL OR length(trim(_note)) = 0 THEN RAISE EXCEPTION 'Say what needs fixing' USING ERRCODE = '22023'; END IF;

  SELECT COALESCE(max(order_index), 0) INTO _order FROM public.job_tasks WHERE job_id = _job_id;
  FOR _t IN SELECT * FROM public.job_tasks WHERE job_id = _job_id AND id = ANY (_rework_task_ids) LOOP
    _order := _order + 1;
    INSERT INTO public.job_tasks (job_id, title, description, status, department_id, assigned_to, rework_of, order_index)
    VALUES (_job_id, left('Rework: ' || _t.title, 200), trim(_note), 'pending', _t.department_id, _t.assigned_to, _t.id, _order);
    PERFORM public.add_project_event(_job_id, 'task_returned', jsonb_build_object('task', _t.title, 'reason', trim(_note)));
    PERFORM public.notify_users(
      CASE WHEN _t.assigned_to IS NOT NULL THEN ARRAY[_t.assigned_to]
           ELSE ARRAY(SELECT user_id FROM public.department_members WHERE department_id = _t.department_id) END,
      'Rework needed: ' || _t.title, _job.ref || ' · ' || left(trim(_note), 120), '/projects/' || _job_id);
  END LOOP;
  INSERT INTO public.job_comments (job_id, user_id, body, is_internal) VALUES (_job_id, _uid, left('Sent back from quality check: ' || trim(_note), 2000), true);
  PERFORM public.set_project_stage(_job_id, ARRAY['review'], 'in_progress');
  RETURN 'in_progress';
END;
$$;
REVOKE ALL ON FUNCTION public.quality_check(uuid, boolean, text, uuid[], boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quality_check(uuid, boolean, text, uuid[], boolean, text[]) TO authenticated;
