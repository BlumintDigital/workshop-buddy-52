-- Workshop board (audit SF5) and planning work from an accepted quote (audit SF13).
--
-- 1. shop_board(): every open task across projects, who is on a timer right now, and the
--    people who can take work. task_timers stays readable only by its owner; planners get
--    what they need through this function, which checks the Project planning permission.
-- 2. plan_work_from_quote(): turns an accepted quote's lines into tasks and one parts
--    request, after the planner has picked and checked them. Tasks and request lines keep
--    the quote line they came from (quote_item_id), for quoted against actual later.

-- ============================================================ 1. Where work came from
ALTER TABLE public.job_tasks
  ADD COLUMN IF NOT EXISTS quote_item_id uuid REFERENCES public.project_quote_items(id) ON DELETE SET NULL;
ALTER TABLE public.stock_request_items
  ADD COLUMN IF NOT EXISTS quote_item_id uuid REFERENCES public.project_quote_items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS job_tasks_quote_item_idx ON public.job_tasks (quote_item_id) WHERE quote_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS stock_request_items_quote_item_idx ON public.stock_request_items (quote_item_id) WHERE quote_item_id IS NOT NULL;

-- ============================================================ 2. The workshop board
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

  RETURN jsonb_build_object(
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
        'timer_started_at', (SELECT min(tt.started_at) FROM public.task_timers tt WHERE tt.task_id = t.id),
        'parts_waiting', (
          SELECT count(*) FROM public.stock_request_items i
          JOIN public.stock_requests r ON r.id = i.request_id
          WHERE r.task_id = t.id AND i.status IN ('open', 'ordering')
        )
      ) ORDER BY COALESCE(t.due_date, j.due_date) ASC NULLS LAST, t.created_at)
      FROM public.job_tasks t
      JOIN public.jobs j ON j.id = t.job_id
      WHERE t.status <> 'completed'
        AND j.status IN ('received', 'evaluation', 'quote', 'pending', 'in_progress', 'review')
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
        SELECT t.assigned_to FROM public.job_tasks t JOIN public.jobs j ON j.id = t.job_id
        WHERE t.assigned_to IS NOT NULL AND t.status <> 'completed'
          AND j.status IN ('received', 'evaluation', 'quote', 'pending', 'in_progress', 'review')
        UNION
        SELECT user_id FROM public.task_timers
      )
    ), '[]'::jsonb),

    'teams', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) ORDER BY d.name) FROM public.departments d
    ), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.shop_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_board() TO authenticated;

-- ============================================================ 3. Work from an accepted quote
-- _tasks: [{ "quote_item_id", "title", "estimated_hours"?, "department_id"? }]
-- _parts: [{ "quote_item_id", "description", "quantity", "item_id"? }]
-- Each quote line can be planned once. Returns {"tasks": n, "parts": n}.
CREATE OR REPLACE FUNCTION public.plan_work_from_quote(_quote_id uuid, _tasks jsonb DEFAULT '[]'::jsonb, _parts jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _q public.project_quotes%ROWTYPE;
  _job public.jobs%ROWTYPE;
  _x jsonb;
  _line uuid;
  _lines uuid[] := '{}';
  _order integer;
  _title text;
  _hours numeric;
  _dept uuid;
  _desc text;
  _qty numeric;
  _item uuid;
  _request uuid;
  _tasks_made integer := 0;
  _parts_made integer := 0;
  _summary text;
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL OR public.has_role(_uid, 'client'::public.app_role) OR NOT public.has_permission(_uid, 'planning') THEN
    RAISE EXCEPTION 'You need the Project planning permission to plan work' USING ERRCODE = '42501';
  END IF;
  _tasks := COALESCE(_tasks, '[]'::jsonb);
  _parts := COALESCE(_parts, '[]'::jsonb);
  IF jsonb_typeof(_tasks) <> 'array' OR jsonb_typeof(_parts) <> 'array' THEN
    RAISE EXCEPTION 'Tasks and parts must be lists' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_tasks) + jsonb_array_length(_parts) = 0 THEN
    RAISE EXCEPTION 'Pick at least one line' USING ERRCODE = '22023';
  END IF;

  -- The lock stops two planners turning the same quote into work at once.
  SELECT * INTO _q FROM public.project_quotes WHERE id = _quote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote not found' USING ERRCODE = 'P0002'; END IF;
  IF _q.status <> 'accepted' THEN RAISE EXCEPTION 'Only an accepted quote can become work' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _q.job_id;
  IF _job.status NOT IN ('pending', 'in_progress') THEN
    RAISE EXCEPTION 'Work can only be added while the project is approved or in progress' USING ERRCODE = '22023';
  END IF;

  -- Every line given must be on this quote, given once, and not planned before.
  FOR _x IN SELECT * FROM jsonb_array_elements(_tasks) UNION ALL SELECT * FROM jsonb_array_elements(_parts) LOOP
    _line := NULLIF(_x->>'quote_item_id', '')::uuid;
    IF _line IS NULL OR NOT EXISTS (SELECT 1 FROM public.project_quote_items WHERE id = _line AND quote_id = _quote_id) THEN
      RAISE EXCEPTION 'A line isn''t on this quote' USING ERRCODE = '22023';
    END IF;
    IF _line = ANY (_lines) THEN RAISE EXCEPTION 'Each line can only be used once' USING ERRCODE = '22023'; END IF;
    _lines := _lines || _line;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.job_tasks WHERE quote_item_id = ANY (_lines))
     OR EXISTS (SELECT 1 FROM public.stock_request_items WHERE quote_item_id = ANY (_lines)) THEN
    RAISE EXCEPTION 'Some of these lines are already planned. Reload the page.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(max(order_index), 0) INTO _order FROM public.job_tasks WHERE job_id = _job.id;
  FOR _x IN SELECT * FROM jsonb_array_elements(_tasks) LOOP
    _title := trim(COALESCE(_x->>'title', ''));
    IF length(_title) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Each task needs a title of up to 200 characters' USING ERRCODE = '22023'; END IF;
    _hours := NULLIF(_x->>'estimated_hours', '')::numeric;
    IF _hours IS NOT NULL AND (_hours < 0 OR _hours > 1000) THEN RAISE EXCEPTION 'Estimated hours must be between 0 and 1000' USING ERRCODE = '22023'; END IF;
    _dept := NULLIF(_x->>'department_id', '')::uuid;
    IF _dept IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments WHERE id = _dept) THEN
      RAISE EXCEPTION 'That team doesn''t exist' USING ERRCODE = '22023';
    END IF;
    _order := _order + 1;
    INSERT INTO public.job_tasks (job_id, title, department_id, estimated_hours, order_index, quote_item_id)
    VALUES (_job.id, _title, _dept, _hours, _order, (_x->>'quote_item_id')::uuid);
    _tasks_made := _tasks_made + 1;
  END LOOP;

  IF jsonb_array_length(_parts) > 0 THEN
    INSERT INTO public.stock_requests (job_id, requested_by, notes)
    VALUES (_job.id, _uid, 'From ' || public.project_quote_label(_job.id, _q.kind, _q.number))
    RETURNING id INTO _request;
    FOR _x IN SELECT * FROM jsonb_array_elements(_parts) LOOP
      _item := NULLIF(_x->>'item_id', '')::uuid;
      IF _item IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.inventory_items WHERE id = _item) THEN
        RAISE EXCEPTION 'That stock item doesn''t exist' USING ERRCODE = '22023';
      END IF;
      _desc := trim(COALESCE(NULLIF(trim(_x->>'description'), ''), (SELECT name FROM public.inventory_items WHERE id = _item), ''));
      IF length(_desc) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Each part needs a description of up to 300 characters' USING ERRCODE = '22023'; END IF;
      _qty := COALESCE(NULLIF(_x->>'quantity', '')::numeric, 1);
      IF _qty <= 0 THEN RAISE EXCEPTION 'Each part needs a quantity above 0' USING ERRCODE = '22023'; END IF;
      INSERT INTO public.stock_request_items (request_id, item_id, description, quantity, quote_item_id)
      VALUES (_request, _item, _desc, _qty, (_x->>'quote_item_id')::uuid);
      _parts_made := _parts_made + 1;
    END LOOP;

    SELECT string_agg(description || ' × ' || trim(to_char(quantity, 'FM999999990.##')), ', ') INTO _summary
      FROM public.stock_request_items WHERE request_id = _request;
    PERFORM public.add_project_event(_job.id, 'parts_requested', jsonb_build_object('summary', left(_summary, 200)));
    PERFORM public.notify_users(ARRAY(SELECT public.permission_holders('inventory')),
      'Parts requested for ' || _job.ref, left(_summary, 160), '/inventory');
  END IF;

  PERFORM public.add_project_event(_job.id, 'work_planned', jsonb_build_object(
    'label', public.project_quote_label(_job.id, _q.kind, _q.number), 'tasks', _tasks_made, 'parts', _parts_made));
  RETURN jsonb_build_object('tasks', _tasks_made, 'parts', _parts_made);
END;
$$;
REVOKE ALL ON FUNCTION public.plan_work_from_quote(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_work_from_quote(uuid, jsonb, jsonb) TO authenticated;
