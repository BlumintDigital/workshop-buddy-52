-- Quotes and approval: audit fixes FH6, FH7, FH8 and FH12.
--
-- FH7  Every quote carries the tax rate it will be invoiced at, so every quote
--      surface can show tax and the total including tax.
-- FH6  A client can't accept a quote after its "valid until" date.
-- FH8  "Approve without a quote" withdraws open quotes and revokes their links.
-- FH12 Saving a draft quote (header and lines) happens in one transaction.

-- ============================================================ FH7: tax rate on the quote
ALTER TABLE public.project_quotes ADD COLUMN IF NOT EXISTS tax_rate numeric;

-- The workshop's default tax rate, kept fresh while the quote is a draft and
-- fixed when it's sent. Staff below admin can't read workshop_settings, so the
-- rate has to live on the quote for them and for the client to see it.
CREATE OR REPLACE FUNCTION public.project_quotes_tax_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('draft', 'pending_approval')
     OR NEW.tax_rate IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.status = 'sent' AND OLD.status <> 'sent') THEN
    SELECT COALESCE(default_tax_rate, 0) INTO NEW.tax_rate FROM public.workshop_settings WHERE id = 1;
    NEW.tax_rate := COALESCE(NEW.tax_rate, 0);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.project_quotes_tax_rate() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS project_quotes_tax_rate ON public.project_quotes;
CREATE TRIGGER project_quotes_tax_rate BEFORE INSERT OR UPDATE ON public.project_quotes
  FOR EACH ROW EXECUTE FUNCTION public.project_quotes_tax_rate();

-- Existing quotes take today's rate (the rate their invoice would use).
UPDATE public.project_quotes SET tax_rate = (SELECT COALESCE(default_tax_rate, 0) FROM public.workshop_settings WHERE id = 1)
  WHERE tax_rate IS NULL;
UPDATE public.project_quotes SET tax_rate = 0 WHERE tax_rate IS NULL;

-- The quote link page shows tax too.
CREATE OR REPLACE FUNCTION public.quote_link_view(_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  _l public.quote_links%ROWTYPE;
  _q public.project_quotes%ROWTYPE;
  _j public.jobs%ROWTYPE;
  _ws public.workshop_settings%ROWTYPE;
  _customer text;
BEGIN
  SELECT * INTO _l FROM public.quote_links WHERE token_hash = encode(digest(COALESCE(_token, ''), 'sha256'), 'hex');
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
  SELECT * INTO _q FROM public.project_quotes WHERE id = _l.quote_id;
  SELECT * INTO _j FROM public.jobs WHERE id = _q.job_id;
  SELECT * INTO _ws FROM public.workshop_settings WHERE id = 1;

  UPDATE public.quote_links SET view_count = view_count + 1, first_viewed_at = COALESCE(first_viewed_at, now()) WHERE id = _l.id;
  IF _l.first_viewed_at IS NULL THEN
    PERFORM public.add_project_event(_q.job_id, 'quote_link_opened',
      jsonb_build_object('label', public.project_quote_label(_q.job_id, _q.kind, _q.number)));
  END IF;

  SELECT COALESCE(NULLIF(p.company_name, ''), p.full_name) INTO _customer FROM public.profiles p WHERE p.id = _j.client_id;
  RETURN jsonb_build_object(
    'state', CASE
      WHEN _l.revoked_at IS NOT NULL THEN 'revoked'
      WHEN _q.status IN ('accepted', 'declined') THEN _q.status
      WHEN _q.status <> 'sent' THEN 'withdrawn'
      WHEN _l.expires_at < now() THEN 'expired'
      ELSE 'open' END,
    'workshop', jsonb_build_object('name', _ws.workshop_name, 'logo_url', _ws.logo_url, 'phone', _ws.phone,
                                   'email', _ws.contact_email, 'address', _ws.address,
                                   'brand_primary_hsl', _ws.brand_primary_hsl, 'brand_accent_hsl', _ws.brand_accent_hsl),
    'project', jsonb_build_object('ref', _j.ref, 'title', _j.title, 'make_model', _j.make_model,
                                  'registration', _j.registration, 'serial_number', _j.serial_number),
    'customer', COALESCE(_customer, _j.contact_name),
    'quote', jsonb_build_object(
      'label', public.project_quote_label(_q.job_id, _q.kind, _q.number),
      'kind', _q.kind, 'title', _q.title, 'reason', _q.reason, 'notes', _q.notes,
      'currency', _q.currency, 'subtotal', _q.subtotal, 'tax_rate', COALESCE(_q.tax_rate, 0), 'valid_until', _q.valid_until,
      'schedule_impact_days', _q.schedule_impact_days, 'sent_at', _q.sent_at, 'decided_at', _q.decided_at,
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('description', i.description, 'quantity', i.quantity, 'unit_price', i.unit_price) ORDER BY i.position)
                         FROM public.project_quote_items i WHERE i.quote_id = _q.id), '[]'::jsonb)),
    'expires_at', _l.expires_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.quote_link_view(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quote_link_view(text) TO service_role;

-- ============================================================ FH6: no client acceptance after "valid until"
CREATE OR REPLACE FUNCTION public.decide_project_quote(_quote_id uuid, _accept boolean, _note text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _q public.project_quotes%ROWTYPE;
  _job public.jobs%ROWTYPE;
  _label text;
  _status text := CASE WHEN _accept THEN 'accepted' ELSE 'declined' END;
BEGIN
  PERFORM public.assert_verified_session();
  SELECT * INTO _q FROM public.project_quotes WHERE id = _quote_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _q.job_id FOR UPDATE;
  IF NOT (_job.client_id = _uid OR (NOT public.has_role(_uid, 'client'::public.app_role) AND public.can_quote(_uid))) THEN
    RAISE EXCEPTION 'Only the client can decide on this quote' USING ERRCODE = '42501';
  END IF;
  IF _q.status <> 'sent' THEN RAISE EXCEPTION 'This quote isn''t waiting for a decision' USING ERRCODE = '22023'; END IF;
  -- The client can't accept an out-of-date price. The team can still record an acceptance they agreed.
  IF _accept AND _job.client_id = _uid AND _q.valid_until IS NOT NULL
     AND _q.valid_until < (now() AT TIME ZONE 'Europe/London')::date THEN
    RAISE EXCEPTION 'This quote has expired. Ask the workshop for an updated quote' USING ERRCODE = '22023';
  END IF;
  _label := public.project_quote_label(_q.job_id, _q.kind, _q.number);

  UPDATE public.project_quotes
    SET status = _status, decided_at = now(), decided_by = _uid, decision_note = NULLIF(trim(COALESCE(_note, '')), '')
    WHERE id = _quote_id;
  PERFORM public.add_project_event(_q.job_id, CASE WHEN _accept THEN 'quote_accepted' ELSE 'quote_declined' END,
    jsonb_build_object('label', CASE WHEN _q.kind = 'quote' THEN 'Quote ' ELSE 'Change request ' END || _label, 'reason', _note,
                       'recorded_by_team', _job.client_id IS DISTINCT FROM _uid), true);

  IF _q.kind = 'quote' AND _accept THEN
    -- One accepted quote per project: any other open quote is superseded.
    UPDATE public.project_quotes SET status = 'withdrawn' WHERE job_id = _q.job_id AND kind = 'quote' AND id <> _quote_id AND status IN ('draft', 'pending_approval', 'sent');
    IF _job.status IN ('received', 'evaluation', 'quote') THEN
      PERFORM public.set_project_stage(_q.job_id, ARRAY['received', 'evaluation', 'quote'], 'pending');
    END IF;
  END IF;

  PERFORM public.notify_users(
    ARRAY(SELECT public.permission_holders('planning')) || ARRAY[_q.created_by, _job.assigned_staff_id],
    CASE WHEN _accept THEN 'Accepted: ' ELSE 'Declined: ' END || _label,
    _job.title || CASE WHEN _note IS NOT NULL AND length(trim(_note)) > 0 THEN ' · ' || left(trim(_note), 120) ELSE '' END,
    '/projects/' || _q.job_id);
  RETURN _status;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_project_quote(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_project_quote(uuid, boolean, text) TO authenticated;

-- ============================================================ FH8: approving without a quote closes open quotes
CREATE OR REPLACE FUNCTION public.approve_project_without_quote(_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _job public.jobs%ROWTYPE;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.can_quote(_uid) THEN RAISE EXCEPTION 'You can''t approve projects' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found' USING ERRCODE = 'P0002'; END IF;
  IF _job.status = 'pending' THEN RETURN 'pending'; END IF;
  IF _job.status NOT IN ('received', 'evaluation', 'quote') THEN
    RAISE EXCEPTION 'This project is already past approval' USING ERRCODE = '22023';
  END IF;
  -- The client agreed another way, so no open quote can still be accepted or declined.
  UPDATE public.quote_links SET revoked_at = now()
    WHERE revoked_at IS NULL AND used_at IS NULL
      AND quote_id IN (SELECT id FROM public.project_quotes WHERE job_id = _job_id AND kind = 'quote' AND status IN ('pending_approval', 'sent'));
  UPDATE public.project_quotes SET status = 'withdrawn'
    WHERE job_id = _job_id AND kind = 'quote' AND status IN ('pending_approval', 'sent');
  PERFORM public.set_project_stage(_job_id, ARRAY['received', 'evaluation', 'quote'], 'pending');
  PERFORM public.notify_users(ARRAY(SELECT public.permission_holders('planning')),
    'New project to plan: ' || _job.ref, _job.title, '/projects/' || _job_id);
  RETURN 'pending';
END;
$$;
REVOKE ALL ON FUNCTION public.approve_project_without_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_project_without_quote(uuid) TO authenticated;

-- ============================================================ FH12: save a draft quote in one go
-- Creates (when _quote_id is null) or updates a draft quote and replaces its lines,
-- all or nothing. Runs as the caller, so the draft policies still decide who may.
-- _fields: title, reason, notes, currency, schedule_impact_days, valid_until.
-- _lines: [{description, quantity, unit_price}], in order.
CREATE OR REPLACE FUNCTION public.save_project_quote(_quote_id uuid, _job_id uuid, _kind text, _fields jsonb, _lines jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  _id uuid := _quote_id;
BEGIN
  PERFORM public.assert_verified_session();
  IF jsonb_typeof(_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(_lines) = 0 THEN
    RAISE EXCEPTION 'Add at least one line' USING ERRCODE = '22023';
  END IF;

  IF _id IS NULL THEN
    INSERT INTO public.project_quotes (job_id, kind, created_by, title, reason, notes, currency, schedule_impact_days, valid_until)
    VALUES (_job_id, _kind, auth.uid(),
            COALESCE(_fields->>'title', ''), _fields->>'reason', _fields->>'notes', _fields->>'currency',
            (_fields->>'schedule_impact_days')::integer, (_fields->>'valid_until')::date)
    RETURNING id INTO _id;
  ELSE
    UPDATE public.project_quotes
      SET title = COALESCE(_fields->>'title', ''), reason = _fields->>'reason', notes = _fields->>'notes',
          currency = _fields->>'currency', schedule_impact_days = (_fields->>'schedule_impact_days')::integer,
          valid_until = (_fields->>'valid_until')::date
      WHERE id = _id AND status = 'draft';
    IF NOT FOUND THEN RAISE EXCEPTION 'Only a draft can be edited' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.project_quote_items WHERE quote_id = _id;
  END IF;

  INSERT INTO public.project_quote_items (quote_id, description, quantity, unit_price, position)
  SELECT _id, trim(l.value->>'description'), (l.value->>'quantity')::numeric, (l.value->>'unit_price')::numeric, (l.ordinality - 1)::integer
  FROM jsonb_array_elements(_lines) WITH ORDINALITY AS l(value, ordinality);
  RETURN _id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_project_quote(uuid, uuid, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_project_quote(uuid, uuid, text, jsonb, jsonb) TO authenticated;
