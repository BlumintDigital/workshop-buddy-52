-- Shipping and hand-over fixes (back-office audit, November 2026).
--
-- BO1: a project counts as paid only when every non-cancelled invoice on it is
--      paid. A paid deposit no longer hides an unpaid final invoice.
--      project_billing_status also returns how many invoices are open and how
--      much is still owed, and mark_shipped uses it.
-- BO5: a project that leaves Ready to ship (moved back or closed) leaves the
--      shipping queue. Shipping is told, and so is a client who was told it was
--      ready. Closing a project cancels its draft invoices.
-- BO14: a courier cost recorded at hand-over is sent to billing, so it gets
--      charged.

-- ─── BO1: payment status across all of a project's invoices ─────────────────

DROP FUNCTION IF EXISTS public.project_billing_status(uuid[]);
CREATE OR REPLACE FUNCTION public.project_billing_status(_job_ids uuid[])
RETURNS TABLE (
  job_id uuid, invoice_id uuid, invoice_number text, status text, total numeric, currency text,
  client_marked_paid boolean, invoice_count integer, open_count integer, outstanding numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_permission(auth.uid(), 'shipping') OR public.has_permission(auth.uid(), 'billing')) THEN RETURN; END IF;
  -- status is 'paid' only when every invoice is paid; otherwise it is the most pressing
  -- unpaid invoice's status. client_marked_paid: the client says they paid every unpaid one.
  RETURN QUERY
  SELECT j, h.id, h.invoice_number, h.status, h.total, h.currency,
         COALESCE(a.client_says_paid, false), COALESCE(a.n_all, 0)::integer, COALESCE(a.n_open, 0)::integer, COALESCE(a.owed, 0)::numeric
  FROM unnest(_job_ids) AS j
  LEFT JOIN LATERAL (
    SELECT count(*) AS n_all,
           count(*) FILTER (WHERE v.status <> 'paid') AS n_open,
           sum(v.total) FILTER (WHERE v.status <> 'paid') AS owed,
           bool_and(v.client_marked_paid_at IS NOT NULL) FILTER (WHERE v.status <> 'paid') AS client_says_paid
    FROM public.invoices v
    WHERE v.job_id = j AND v.status <> 'cancelled'
  ) a ON true
  LEFT JOIN LATERAL (
    SELECT v.id, v.invoice_number, v.status, v.total, v.currency
    FROM public.invoices v
    WHERE v.job_id = j AND v.status <> 'cancelled'
    ORDER BY (v.status <> 'paid') DESC, (v.status = 'overdue') DESC, (v.status = 'sent') DESC, v.created_at DESC
    LIMIT 1
  ) h ON true;
END;
$$;
REVOKE ALL ON FUNCTION public.project_billing_status(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_billing_status(uuid[]) TO authenticated;

-- Hand over: record who collected it or which courier took it.
CREATE OR REPLACE FUNCTION public.mark_shipped(_job_id uuid, _d jsonb, _reason text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _s public.shipments%ROWTYPE;
  _job public.jobs%ROWTYPE;
  _method text;
  _detail text;
  _policy text;
  _pay record;
  _inv_status text;
  _client_says_paid boolean := false;
  _why text := NULLIF(trim(COALESCE(_reason, '')), '');
  _override boolean := false;
  _cost numeric;
  _cur text;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(_uid, 'shipping') THEN RAISE EXCEPTION 'Only shipping can mark items as shipped' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _s FROM public.shipments WHERE job_id = _job_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This project isn''t ready to ship' USING ERRCODE = 'P0002'; END IF;
  -- A second click, or a retry after a dropped connection, changes nothing.
  IF _s.status = 'shipped' THEN RETURN false; END IF;
  _method := COALESCE(NULLIF(_d->>'method', ''), _s.method);
  IF _method = 'pickup' AND length(trim(COALESCE(_d->>'collector_name', ''))) = 0 THEN RAISE EXCEPTION 'Record who collected it' USING ERRCODE = '22023'; END IF;
  IF _method = 'courier' AND length(trim(COALESCE(_d->>'carrier', ''))) = 0 THEN RAISE EXCEPTION 'Record the courier' USING ERRCODE = '22023'; END IF;
  IF _method IS NULL THEN RAISE EXCEPTION 'Choose collection or courier' USING ERRCODE = '22023'; END IF;
  IF length(_why) > 2000 THEN RAISE EXCEPTION 'Keep the reason under 2000 characters' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _job FROM public.jobs WHERE id = _job_id FOR UPDATE;

  -- Payment before hand-over: every invoice on the project, as project_billing_status sees it.
  _policy := public.handover_payment_policy();
  SELECT * INTO _pay FROM public.project_billing_status(ARRAY[_job_id]);
  _inv_status := _pay.status;
  _client_says_paid := COALESCE(_pay.client_marked_paid, false);
  IF _policy <> 'off' AND _inv_status IS DISTINCT FROM 'paid' THEN
    IF _policy = 'block' AND NOT (_job.client_id IS NULL AND _inv_status IS NULL) THEN
      IF NOT public.has_role(_uid, 'admin') THEN
        RAISE EXCEPTION 'This project must be paid for before it leaves. Confirm the payment, or ask an admin.' USING ERRCODE = '42501';
      END IF;
      IF _why IS NULL THEN RAISE EXCEPTION 'Say why it''s leaving before it''s paid for' USING ERRCODE = '22023'; END IF;
      _override := true;
    ELSIF _why IS NULL AND NOT _client_says_paid THEN
      RAISE EXCEPTION 'Say why it''s leaving before it''s paid for' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Stage changes on jobs are only allowed from stage functions like this one.
  PERFORM set_config('shoplane.stage_rpc', 'on', true);
  UPDATE public.jobs SET status = 'shipped' WHERE id = _job_id AND status = 'completed';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This project is no longer ready to ship. Reload the page to see what changed.' USING ERRCODE = '22023';
  END IF;

  _cost := NULLIF(_d->>'shipping_cost', '')::numeric;
  _cur := COALESCE(NULLIF(_d->>'currency', ''), _s.currency);
  UPDATE public.shipments SET
    status = 'shipped', method = _method,
    collector_name = NULLIF(trim(COALESCE(_d->>'collector_name', '')), ''),
    collector_id_number = NULLIF(trim(COALESCE(_d->>'collector_id_number', '')), ''),
    collector_phone = NULLIF(trim(COALESCE(_d->>'collector_phone', '')), ''),
    vehicle_make = NULLIF(trim(COALESCE(_d->>'vehicle_make', '')), ''),
    vehicle_registration = NULLIF(upper(trim(COALESCE(_d->>'vehicle_registration', ''))), ''),
    carrier = NULLIF(trim(COALESCE(_d->>'carrier', '')), ''),
    tracking_number = NULLIF(trim(COALESCE(_d->>'tracking_number', '')), ''),
    tracking_url = NULLIF(trim(COALESCE(_d->>'tracking_url', '')), ''),
    shipping_cost = _cost,
    currency = _cur,
    shipped_at = now(), shipped_by = _uid
  WHERE id = _s.id;

  IF _why IS NOT NULL AND _inv_status IS DISTINCT FROM 'paid' THEN
    INSERT INTO public.job_comments (job_id, user_id, body, is_internal)
    VALUES (_job_id, _uid, left('Handed over before payment' || CASE WHEN _override THEN ' (admin override)' ELSE '' END || ': ' || _why, 2000), true);
    PERFORM public.add_project_event(_job_id, 'unpaid_handover', jsonb_build_object('reason', _why, 'override', _override));
  END IF;

  -- BO14: the courier cost isn't on the invoice, which was drafted at the quality check. Tell billing.
  IF COALESCE(_cost, 0) > 0 THEN
    PERFORM public.notify_users(
      ARRAY(SELECT public.permission_holders('billing') UNION SELECT r.user_id FROM public.user_roles r WHERE r.role IN ('admin', 'manager')),
      'Bill the delivery: ' || _job.ref,
      'Courier cost ' || to_char(_cost, 'FM999999990.00') || COALESCE(' ' || _cur, '') || ' for ' || _job.title || '. ' ||
      CASE
        WHEN _pay.invoice_id IS NULL THEN 'There''s no invoice yet. Include it when you bill the customer.'
        WHEN _pay.status = 'draft' THEN 'Add it to ' || _pay.invoice_number || ' before you send it.'
        ELSE _pay.invoice_number || ' has already gone to the client. Raise a new invoice if you charge for delivery.'
      END,
      CASE WHEN _pay.invoice_id IS NULL THEN '/projects/' || _job_id ELSE '/invoices/' || _pay.invoice_id END);
  END IF;

  _detail := CASE WHEN _method = 'pickup'
    THEN 'Collected by ' || trim(_d->>'collector_name')
    ELSE trim(_d->>'carrier') || COALESCE(' · ' || NULLIF(trim(COALESCE(_d->>'tracking_number', '')), ''), '') END;
  PERFORM public.add_project_event(_job_id, 'shipped', jsonb_build_object('method', _method, 'detail', _detail), true);
  IF _job.client_id IS NOT NULL THEN
    PERFORM public.notify_users(ARRAY[_job.client_id],
      CASE WHEN _method = 'pickup' THEN 'Collected: ' ELSE 'On its way: ' END || _job.ref, _detail, '/projects/' || _job_id);
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_shipped(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_shipped(uuid, jsonb, text) TO authenticated;

-- ─── BO5: leaving Ready to ship takes a project off the shipping queue ──────

CREATE OR REPLACE FUNCTION public.jobs_withdraw_shipment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _told timestamptz;
  _drafts text;
  _label text := COALESCE(NEW.ref || ' · ', '') || NEW.title;
BEGIN
  IF OLD.status = 'completed' AND NEW.status NOT IN ('completed', 'shipped') THEN
    DELETE FROM public.shipments WHERE job_id = NEW.id AND status <> 'shipped' RETURNING notified_at INTO _told;
    IF FOUND THEN
      PERFORM public.notify_users(ARRAY(SELECT public.permission_holders('shipping')),
        'Off the shipping queue: ' || NEW.ref,
        NEW.title || CASE WHEN NEW.status = 'cancelled' THEN '. The project was closed.' ELSE '. It went back for more work.' END,
        '/projects/' || NEW.id);
      -- The client was told it was ready, so tell them it isn't yet.
      IF NEW.status <> 'cancelled' AND _told IS NOT NULL AND NEW.client_id IS NOT NULL THEN
        PERFORM public.notify_users(ARRAY[NEW.client_id], 'Not ready yet: ' || NEW.ref,
          'We need to do a bit more work on ' || NEW.title || '. We''ll tell you when it''s ready.', '/projects/' || NEW.id);
      END IF;
    END IF;
  END IF;

  -- A closed project shouldn't leave a draft invoice waiting to be sent.
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    WITH c AS (
      UPDATE public.invoices SET status = 'cancelled' WHERE job_id = NEW.id AND status = 'draft' RETURNING invoice_number
    ) SELECT string_agg(invoice_number, ', ') INTO _drafts FROM c;
    IF _drafts IS NOT NULL THEN
      PERFORM public.notify_users(
        ARRAY(SELECT public.permission_holders('billing') UNION SELECT r.user_id FROM public.user_roles r WHERE r.role IN ('admin', 'manager')),
        'Draft invoice cancelled', _label || ' was closed, so its draft ' || _drafts || ' was cancelled.', '/projects/' || NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.jobs_withdraw_shipment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS jobs_withdraw_shipment ON public.jobs;
CREATE TRIGGER jobs_withdraw_shipment AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_withdraw_shipment();

-- Projects already moved back or closed leave the queue now.
DELETE FROM public.shipments s
USING public.jobs j
WHERE s.job_id = j.id AND s.status <> 'shipped' AND j.status <> 'completed';
