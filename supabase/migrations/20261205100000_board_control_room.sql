-- Workshop board as a control room (simplicity audit B1–B8).
--
-- 1. shop_board() now also returns, per task, when it last had any activity and when its project
--    entered its current stage (for "Stuck"), and one row per open project with its client, who
--    is going on it if it's a callout, and tasks done out of total (for the progress bar).
-- 2. reassign_task(): give a task to someone else, or put it back in its team's queue, from the
--    board. Planners only, never outside the task's team, logged in the project's Activity.

-- ============================================================ 1. The workshop board
CREATE OR REPLACE FUNCTION public.shop_board()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL OR public.has_role(_uid, 'client'::public.app_role) OR NOT public.has_permission(_uid, 'planning') THEN
    RAISE EXCEPTION 'You need the Project planning permission to see the workshop board' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH open_jobs AS (
      SELECT j.*,
        -- The same rule as Today's "Stuck" count (dashboard_todo_projects('stuck')).
        COALESCE(
          (SELECT max(e.created_at) FROM public.project_events e WHERE e.job_id = j.id AND e.kind = 'status'),
          j.received_at,
          j.created_at
        ) AS stage_since,
        COALESCE(NULLIF(cp.company_name, ''), cp.full_name, j.contact_name) AS client_name
      FROM public.jobs j
      LEFT JOIN public.profiles cp ON cp.id = j.client_id
      WHERE j.status IN ('received', 'evaluation', 'quote', 'pending', 'in_progress', 'review')
    )
    SELECT jsonb_build_object(
      -- Open tasks on open projects, with any running timer and parts still to come.
      'tasks', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', t.id,
          'title', t.title,
          'status', t.status,
          'assigned_to', t.assigned_to,
          'department_id', t.department_id,
          'due_date', COALESCE(t.due_date, j.due_date),
          'estimated_hours', t.estimated_hours,
          'job_id', j.id,
          'job_ref', j.ref,
          'job_title', j.title,
          'job_status', j.status,
          'job_stage_since', j.stage_since,
          'last_activity_at', GREATEST(t.updated_at, t.created_at,
            (SELECT max(te.created_at) FROM public.time_entries te WHERE te.task_id = t.id)),
          'timer_started_at', (SELECT min(tt.started_at) FROM public.task_timers tt WHERE tt.task_id = t.id),
          'parts_waiting', (
            SELECT count(*) FROM public.stock_request_items i
            JOIN public.stock_requests r ON r.id = i.request_id
            WHERE r.task_id = t.id AND i.status IN ('open', 'ordering')
          )
        ) ORDER BY COALESCE(t.due_date, j.due_date) ASC NULLS LAST, t.created_at)
        FROM public.job_tasks t
        JOIN open_jobs j ON j.id = t.job_id
        WHERE t.status <> 'completed'
      ), '[]'::jsonb),

      -- Every open project, including ones with no open tasks left (for example at quality check).
      'projects', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', j.id,
          'ref', j.ref,
          'title', j.title,
          'status', j.status,
          'client', j.client_name,
          'due_date', j.due_date,
          'stage_since', j.stage_since,
          'is_callout', j.is_callout,
          'callout_crew', to_jsonb(j.callout_crew),
          'tasks_done', (SELECT count(*) FROM public.job_tasks t WHERE t.job_id = j.id AND t.status = 'completed'),
          'tasks_total', (SELECT count(*) FROM public.job_tasks t WHERE t.job_id = j.id)
        ) ORDER BY j.due_date ASC NULLS LAST, j.created_at)
        FROM open_jobs j
      ), '[]'::jsonb),

      -- Every running timer, including one left on a task that has since closed.
      'timers', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'user_id', tt.user_id,
          'task_id', tt.task_id,
          'task_title', t.title,
          'task_status', t.status,
          'job_id', j.id,
          'job_ref', j.ref,
          'job_status', j.status,
          'started_at', tt.started_at
        ) ORDER BY tt.started_at)
        FROM public.task_timers tt
        JOIN public.job_tasks t ON t.id = tt.task_id
        JOIN public.jobs j ON j.id = tt.job_id
      ), '[]'::jsonb),

      -- People who can be given work: active staff, plus anyone holding an open task or a timer.
      'people', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', p.id,
          'name', COALESCE(NULLIF(trim(p.full_name), ''), 'Unnamed'),
          'teams', COALESCE((SELECT jsonb_agg(m.department_id) FROM public.department_members m WHERE m.user_id = p.id), '[]'::jsonb)
        ) ORDER BY p.full_name)
        FROM public.profiles p
        WHERE p.id IN (
          SELECT r.user_id FROM public.user_roles r
          JOIN public.profiles pp ON pp.id = r.user_id
          WHERE r.role = 'staff' AND pp.is_active AND NOT COALESCE(pp.is_super_admin, false)
          UNION
          SELECT t.assigned_to FROM public.job_tasks t JOIN open_jobs j ON j.id = t.job_id
          WHERE t.assigned_to IS NOT NULL AND t.status <> 'completed'
          UNION
          SELECT user_id FROM public.task_timers
        )
      ), '[]'::jsonb),

      'teams', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) ORDER BY d.name) FROM public.departments d
      ), '[]'::jsonb)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.shop_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_board() TO authenticated;

-- ============================================================ 2. Reassign from the board
-- _to NULL puts the task back in its team's queue (a started task goes back to not started). A running timer on the task is stopped and its
-- time logged by the job_tasks_stop_timer trigger, as for any other change of assignee.
CREATE OR REPLACE FUNCTION public.reassign_task(_task_id uuid, _to uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _t public.job_tasks%ROWTYPE;
  _job public.jobs%ROWTYPE;
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL OR public.has_role(_uid, 'client'::public.app_role) OR NOT public.has_permission(_uid, 'planning') THEN
    RAISE EXCEPTION 'You need the Project planning permission to reassign work' USING ERRCODE = '42501';
  END IF;

  -- The lock stops two planners moving the same task at once.
  SELECT * INTO _t FROM public.job_tasks WHERE id = _task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0002'; END IF;
  IF _t.status = 'completed' THEN RAISE EXCEPTION 'That task is already done' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _t.job_id;
  IF _job.status NOT IN ('received', 'evaluation', 'quote', 'pending', 'in_progress', 'review') THEN
    RAISE EXCEPTION 'That project is closed' USING ERRCODE = '22023';
  END IF;
  IF _t.assigned_to IS NOT DISTINCT FROM _to THEN RETURN; END IF;

  IF _to IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _to AND p.is_active)
       OR public.has_role(_to, 'client'::public.app_role)
       OR NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _to AND r.role IN ('admin', 'manager', 'staff')) THEN
      RAISE EXCEPTION 'That person can''t be given work' USING ERRCODE = '22023';
    END IF;
    IF _t.department_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.department_members m WHERE m.department_id = _t.department_id AND m.user_id = _to) THEN
        RAISE EXCEPTION 'That person isn''t in this task''s team' USING ERRCODE = '22023';
      END IF;
    -- A callout task with no team goes to someone going on the callout.
    ELSIF _job.is_callout AND NOT (_to = ANY (_job.callout_crew)) THEN
      RAISE EXCEPTION 'That person isn''t going on this callout' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Back in the queue, a started task waits to be picked up again.
  UPDATE public.job_tasks
  SET assigned_to = _to,
      status = CASE WHEN _to IS NULL AND status = 'in_progress' THEN 'pending' ELSE status END,
      updated_at = now()
  WHERE id = _task_id;

  PERFORM public.add_project_event(_t.job_id, 'task_reassigned', jsonb_build_object(
    'task', _t.title, 'task_id', _t.id, 'from', _t.assigned_to, 'to', _to));
  IF _to IS NOT NULL THEN
    PERFORM public.notify_users(ARRAY[_to], 'New task for you', _t.title, '/projects/' || _t.job_id);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.reassign_task(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reassign_task(uuid, uuid) TO authenticated;
