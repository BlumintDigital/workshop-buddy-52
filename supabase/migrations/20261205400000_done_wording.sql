-- Staff now say "Done" where they used to say "Hand off" (simplicity audit glossary).
-- Only the messages people read change; each function is otherwise copied as is from its
-- latest migration: job_tasks_reserved_title (20261118100000_stage_integrity), start_task_timer
-- (20261201700000_shop_floor_time_tasks_qc), job_tasks_after_delete and handoff_task
-- (20261202100000_field_callouts). src/lib/taskTitles.ts mirrors the reserved-title message.
-- 'Logged at handoff' stays: src/lib/timer.ts reads it to tell where the time came from.

CREATE OR REPLACE FUNCTION public.job_tasks_reserved_title()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR NEW.title IS DISTINCT FROM OLD.title) AND public.is_reserved_task_title(NEW.title) THEN
    RAISE EXCEPTION 'Quality check and shipping are stages, not tasks. They start automatically when every task is done.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.job_tasks_reserved_title() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS job_tasks_reserved_title ON public.job_tasks;
CREATE TRIGGER job_tasks_reserved_title BEFORE INSERT OR UPDATE OF title ON public.job_tasks
  FOR EACH ROW EXECUTE FUNCTION public.job_tasks_reserved_title();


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
  IF _task.status = 'completed' THEN RAISE EXCEPTION 'This task is already done' USING ERRCODE = '22023'; END IF;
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


CREATE OR REPLACE FUNCTION public.job_tasks_after_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _job public.jobs%ROWTYPE;
BEGIN
  IF OLD.status = 'completed' THEN RETURN OLD; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = OLD.job_id AND status = 'in_progress' AND NOT is_callout FOR UPDATE;
  IF NOT FOUND THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM public.job_tasks WHERE job_id = OLD.job_id AND status <> 'completed')
     OR NOT EXISTS (SELECT 1 FROM public.job_tasks WHERE job_id = OLD.job_id) THEN
    RETURN OLD;
  END IF;
  PERFORM public.set_project_stage(OLD.job_id, ARRAY['in_progress'], 'review');
  PERFORM public.notify_users(
    COALESCE(NULLIF(ARRAY(SELECT public.permission_holders('quality')), '{}'),
             ARRAY(SELECT user_id FROM public.user_roles WHERE role IN ('admin', 'manager'))),
    'Ready for quality check: ' || _job.ref,
    'Every task on "' || _job.title || '" is done.',
    '/projects/' || OLD.job_id);
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.job_tasks_after_delete() FROM PUBLIC, anon, authenticated;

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
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in to mark a task done' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _task FROM public.job_tasks WHERE id = _task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0002'; END IF;
  IF _task.status = 'completed' THEN RAISE EXCEPTION 'This task is already done' USING ERRCODE = '22023'; END IF;
  IF _note IS NULL OR length(trim(_note)) = 0 THEN RAISE EXCEPTION 'Add a note' USING ERRCODE = '22023'; END IF;

  -- The assignee marks it done; so can anyone in the task's team if nobody is assigned, and planners or managers.
  IF NOT (
    _task.assigned_to = _uid
    OR (_task.assigned_to IS NULL AND _task.department_id IN (SELECT department_id FROM public.department_members WHERE user_id = _uid))
    OR public.has_permission(_uid, 'planning')
  ) THEN
    RAISE EXCEPTION 'Only the person assigned to this task can mark it done' USING ERRCODE = '42501';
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
      'Every task on "' || _job.title || '" is done.',
      '/projects/' || _task.job_id);
  ELSIF _job.status = 'pending' THEN
    -- The first handoff means work has started.
    PERFORM public.set_project_stage(_task.job_id, ARRAY['pending'], 'in_progress');
  END IF;

  RETURN _id;
END;
$$;

-- Quality-check notifications already sent read the same way.
UPDATE public.notifications
  SET message = left(message, length(message) - length('is handed off.')) || 'is done.'
  WHERE title LIKE 'Ready for quality check: %' AND message LIKE 'Every task on "%" is handed off.';
