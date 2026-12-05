-- Per-person permissions: the owner ticks what each person can do on that person.
--
-- The person-level table already exists: public.user_permissions (20260927100000_projects_phase_b.sql),
-- with admin-only RLS, the 2FA restrictive rule every table has (20261008100000_security_hardening.sql)
-- and the log_access_change trigger that writes "Permission ... granted/removed" to the activity log.
-- has_permission() and my_permissions() already read it: a staff member's permissions are their
-- personal ticks OR their teams' permissions, and field workers still hold only take_payment
-- (20261202100000_field_callouts.sql). None of that changes here, so has_permission keeps its
-- definition and signature.
--
-- What's new: one admin-only call that sets a person's ticks as a whole, so the People screen
-- saves in one step, can't grant field_work (a role, set separately) and can't widen a field
-- worker's access.

CREATE OR REPLACE FUNCTION public.set_person_permissions(_user_id uuid, _permissions text[])
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _wanted text[] := COALESCE((SELECT array_agg(DISTINCT p) FROM unnest(_permissions) p), '{}'::text[]);
  _bad text;
BEGIN
  PERFORM public.assert_verified_session();
  IF _uid IS NULL OR NOT public.has_role(_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an admin can change what someone can do' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user_id AND r.role = 'staff')
     OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user_id AND r.role <> 'staff') THEN
    -- Admins and managers already hold every permission; clients never hold any.
    RAISE EXCEPTION 'Permissions are set for staff only' USING ERRCODE = '22023';
  END IF;

  SELECT p INTO _bad FROM unnest(_wanted) p
  WHERE p IS NULL OR p = 'field_work' OR NOT (p = ANY (public.permission_keys())) LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Unknown permission: %', COALESCE(_bad, 'null') USING ERRCODE = '22023';
  END IF;

  IF public.is_field_worker(_user_id) AND EXISTS (SELECT 1 FROM unnest(_wanted) p WHERE p <> 'take_payment') THEN
    RAISE EXCEPTION 'A field worker can only be given Take payment' USING ERRCODE = '22023';
  END IF;

  -- Each insert and delete is written to the activity log by the user_permissions_log trigger.
  DELETE FROM public.user_permissions
  WHERE user_id = _user_id AND permission <> 'field_work' AND NOT (permission = ANY (_wanted));
  INSERT INTO public.user_permissions (user_id, permission, granted_by)
  SELECT _user_id, p, _uid FROM unnest(_wanted) p
  ON CONFLICT (user_id, permission) DO NOTHING;

  RETURN (SELECT COALESCE(array_agg(permission ORDER BY permission), '{}'::text[])
          FROM public.user_permissions WHERE user_id = _user_id AND permission <> 'field_work');
END;
$$;

REVOKE ALL ON FUNCTION public.set_person_permissions(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_person_permissions(uuid, text[]) TO authenticated;
