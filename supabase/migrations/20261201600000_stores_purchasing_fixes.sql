-- Stores and purchasing fixes from the November 2026 shop-floor audit.
--
-- SF2  Stock in metres, kilos and litres: quantities become numeric, and stock
--      adjustments move to a server function that locks the row.
-- SF6  A parts request line can only sit on one live purchase order. Putting it
--      on a PO marks it "ordering" straight away, so the technician sees it.
-- SF7  Purchase orders can be cancelled, can't be over-received by accident,
--      and nobody but an admin approves an order they started.
-- SF8  Receiving can issue parts straight to the project that ordered them.
--      Whoever asked for a part can cancel it while stores hasn't acted.
-- SF12 Each stock movement keeps the unit cost it moved at, so a finished
--      job's parts cost no longer changes when new stock arrives.
--
-- Every function here checks the session has passed 2FA.

-- ─── SF2: decimal stock ─────────────────────────────────────────────────────

DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'quantity') = 'integer' THEN
    ALTER TABLE public.inventory_items ALTER COLUMN quantity TYPE numeric USING quantity::numeric;
  END IF;
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inventory_items' AND column_name = 'min_stock') = 'integer' THEN
    ALTER TABLE public.inventory_items ALTER COLUMN min_stock TYPE numeric USING min_stock::numeric;
  END IF;
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inventory_transactions' AND column_name = 'quantity') = 'integer' THEN
    ALTER TABLE public.inventory_transactions ALTER COLUMN quantity TYPE numeric USING quantity::numeric;
  END IF;
END $$;

-- ─── SF12: the cost a movement happened at ──────────────────────────────────

ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS unit_cost numeric CHECK (unit_cost IS NULL OR unit_cost >= 0);

-- Past movements: the best we know is today's cost.
UPDATE public.inventory_transactions t SET unit_cost = i.unit_cost
  FROM public.inventory_items i WHERE i.id = t.item_id AND t.unit_cost IS NULL;

-- Any movement written without a cost (issuing, adjusting, older app versions)
-- takes the item's cost at that moment.
CREATE OR REPLACE FUNCTION public.inventory_transactions_snapshot_cost()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.unit_cost IS NULL THEN
    NEW.unit_cost := (SELECT unit_cost FROM public.inventory_items WHERE id = NEW.item_id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.inventory_transactions_snapshot_cost() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS inventory_transactions_snapshot_cost ON public.inventory_transactions;
CREATE TRIGGER inventory_transactions_snapshot_cost BEFORE INSERT ON public.inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION public.inventory_transactions_snapshot_cost();

-- Stock adjustments. The change is applied to the row as it is now, not as it
-- was when the page loaded, so an issue made in between isn't overwritten.
--   in          add this many
--   out         take this many away (never below zero)
--   adjustment  set the count to this
-- Returns the new quantity.
CREATE OR REPLACE FUNCTION public.adjust_stock(_item_id uuid, _type text, _quantity numeric, _note text DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _qty numeric;
  _next numeric;
  _why text := NULLIF(trim(COALESCE(_note, '')), '');
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.is_storekeeper(_uid) THEN RAISE EXCEPTION 'Only stores can change stock' USING ERRCODE = '42501'; END IF;
  IF _type NOT IN ('in', 'out', 'adjustment') THEN RAISE EXCEPTION 'Pick how the stock is changing' USING ERRCODE = '22023'; END IF;
  IF _quantity IS NULL OR _quantity < 0 OR (_type <> 'adjustment' AND _quantity = 0) THEN
    RAISE EXCEPTION 'Enter a quantity' USING ERRCODE = '22023';
  END IF;
  IF _type <> 'in' AND _why IS NULL THEN RAISE EXCEPTION 'Say why the stock is changing' USING ERRCODE = '22023'; END IF;

  SELECT quantity INTO _qty FROM public.inventory_items WHERE id = _item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock item not found' USING ERRCODE = 'P0002'; END IF;
  _next := CASE _type WHEN 'in' THEN _qty + _quantity WHEN 'out' THEN GREATEST(0, _qty - _quantity) ELSE _quantity END;

  UPDATE public.inventory_items SET quantity = _next WHERE id = _item_id;
  INSERT INTO public.inventory_transactions (item_id, user_id, type, quantity, notes)
  VALUES (_item_id, _uid, _type, _quantity, left(_why, 200));
  RETURN _next;
END;
$$;
REVOKE ALL ON FUNCTION public.adjust_stock(uuid, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_stock(uuid, text, numeric, text) TO authenticated;

-- Returned parts come off the project at the cost they went on at.
CREATE OR REPLACE FUNCTION public.return_parts(_job_id uuid, _item_id uuid, _quantity numeric, _note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _out numeric;
  _cost numeric;
  _ref text;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.is_storekeeper(auth.uid()) THEN RAISE EXCEPTION 'Only stores can take parts back' USING ERRCODE = '42501'; END IF;
  IF _quantity IS NULL OR _quantity <= 0 THEN RAISE EXCEPTION 'Enter how many came back' USING ERRCODE = '22023'; END IF;
  SELECT COALESCE(sum(CASE WHEN type = 'out' THEN quantity WHEN type = 'in' THEN -quantity ELSE 0 END), 0),
         sum(quantity * unit_cost) FILTER (WHERE type = 'out') / NULLIF(sum(quantity) FILTER (WHERE type = 'out'), 0)
    INTO _out, _cost
    FROM public.inventory_transactions WHERE job_id = _job_id AND item_id = _item_id;
  IF _quantity > _out THEN RAISE EXCEPTION 'Only % were issued to this project', trim(to_char(_out, 'FM999999990.###')) USING ERRCODE = '22023'; END IF;
  SELECT ref INTO _ref FROM public.jobs WHERE id = _job_id;
  UPDATE public.inventory_items SET quantity = quantity + _quantity WHERE id = _item_id;
  INSERT INTO public.inventory_transactions (item_id, job_id, user_id, type, quantity, unit_cost, notes)
  VALUES (_item_id, _job_id, auth.uid(), 'in', _quantity, round(_cost, 4), COALESCE(NULLIF(trim(COALESCE(_note, '')), ''), 'Returned from ' || _ref));
END;
$$;
REVOKE ALL ON FUNCTION public.return_parts(uuid, uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_parts(uuid, uuid, numeric, text) TO authenticated;

-- ─── SF6: one live order per request line ───────────────────────────────────

-- Internal: a request line that's no longer on any live order goes back to
-- waiting for stores. _except_line is a PO line about to be deleted.
CREATE OR REPLACE FUNCTION public._reopen_request_item(_request_item_id uuid, _except_line uuid DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.stock_request_items SET status = 'open'
  WHERE id = _request_item_id AND status = 'ordering'
    AND NOT EXISTS (
      SELECT 1 FROM public.purchase_order_items l JOIN public.purchase_orders p ON p.id = l.po_id
      WHERE l.request_item_id = _request_item_id AND l.id IS DISTINCT FROM _except_line AND p.status IN ('draft', 'pending_approval', 'approved', 'ordered')
    );
$$;
REVOKE ALL ON FUNCTION public._reopen_request_item(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.purchase_order_items_request_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _po text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.request_item_id IS NOT NULL
     AND (TG_OP = 'DELETE' OR NEW.request_item_id IS DISTINCT FROM OLD.request_item_id) THEN
    PERFORM public._reopen_request_item(OLD.request_item_id, OLD.id);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

  IF NEW.request_item_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.request_item_id IS DISTINCT FROM OLD.request_item_id) THEN
    -- Lock the request line so two people ordering it at once queue up here.
    PERFORM 1 FROM public.stock_request_items WHERE id = NEW.request_item_id FOR UPDATE;
    SELECT p.po_number INTO _po
      FROM public.purchase_order_items l JOIN public.purchase_orders p ON p.id = l.po_id
      WHERE l.request_item_id = NEW.request_item_id AND l.id <> NEW.id
        AND p.status IN ('draft', 'pending_approval', 'approved', 'ordered')
      LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'This part is already on %', _po USING ERRCODE = '23505';
    END IF;
    UPDATE public.stock_request_items SET status = 'ordering' WHERE id = NEW.request_item_id AND status = 'open';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.purchase_order_items_request_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS purchase_order_items_request_guard ON public.purchase_order_items;
CREATE TRIGGER purchase_order_items_request_guard BEFORE INSERT OR UPDATE OF request_item_id OR DELETE ON public.purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION public.purchase_order_items_request_guard();

-- Whoever asked for a part can cancel it while it's still waiting. Stores can
-- cancel any line that isn't issued yet.
CREATE OR REPLACE FUNCTION public.cancel_request_line(_line_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _line public.stock_request_items%ROWTYPE;
  _req public.stock_requests%ROWTYPE;
BEGIN
  PERFORM public.assert_verified_session();
  SELECT * INTO _line FROM public.stock_request_items WHERE id = _line_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request line not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO _req FROM public.stock_requests WHERE id = _line.request_id FOR UPDATE;
  IF NOT (public.is_storekeeper(_uid) OR (_req.requested_by = _uid AND _line.status = 'open')) THEN
    RAISE EXCEPTION 'Only stores can cancel this part now' USING ERRCODE = '42501';
  END IF;
  IF _line.status IN ('issued', 'cancelled') THEN RAISE EXCEPTION 'This line is already closed' USING ERRCODE = '22023'; END IF;

  UPDATE public.stock_request_items SET status = 'cancelled' WHERE id = _line_id;
  IF NOT EXISTS (SELECT 1 FROM public.stock_request_items WHERE request_id = _req.id AND status <> 'cancelled') THEN
    UPDATE public.stock_requests SET status = 'cancelled' WHERE id = _req.id;
  ELSE
    PERFORM public.refresh_stock_request(_req.id);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_request_line(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_request_line(uuid) TO authenticated;

-- ─── SF7: cancelling, over-receipt and self-approval ────────────────────────

ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS cancel_note text CHECK (cancel_note IS NULL OR length(cancel_note) <= 500),
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
CREATE INDEX IF NOT EXISTS purchase_orders_cancelled_by_idx ON public.purchase_orders (cancelled_by);

-- Approving: as before, except only an admin can approve an order they started.
CREATE OR REPLACE FUNCTION public.decide_purchase_order(_po_id uuid, _approve boolean, _note text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _po public.purchase_orders%ROWTYPE;
  _r uuid;
BEGIN
  PERFORM public.assert_verified_session();
  SELECT * INTO _po FROM public.purchase_orders WHERE id = _po_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found' USING ERRCODE = 'P0002'; END IF;
  IF _po.status <> 'pending_approval' THEN RAISE EXCEPTION 'This order isn''t waiting for approval' USING ERRCODE = '22023'; END IF;
  IF NOT public.can_approve_purchase(_uid, _po.subtotal) THEN
    RAISE EXCEPTION 'This order is over your approval limit. An admin needs to approve it.' USING ERRCODE = '42501';
  END IF;
  IF _approve AND _po.created_by = _uid AND NOT public.has_role(_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'You started this order, so someone else needs to approve it.' USING ERRCODE = '42501';
  END IF;
  IF NOT _approve AND (_note IS NULL OR length(trim(_note)) = 0) THEN RAISE EXCEPTION 'Say why it''s rejected' USING ERRCODE = '22023'; END IF;
  UPDATE public.purchase_orders
    SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
        approved_by = _uid, approved_at = now(), decision_note = NULLIF(trim(COALESCE(_note, '')), '')
    WHERE id = _po_id;
  IF NOT _approve THEN
    FOR _r IN SELECT request_item_id FROM public.purchase_order_items WHERE po_id = _po_id AND request_item_id IS NOT NULL LOOP
      PERFORM public._reopen_request_item(_r);
    END LOOP;
  END IF;
  PERFORM public.notify_users(ARRAY[_po.created_by],
    CASE WHEN _approve THEN 'Approved: ' ELSE 'Rejected: ' END || _po.po_number,
    COALESCE(NULLIF(trim(COALESCE(_note, '')), ''), CASE WHEN _approve THEN 'You can place the order.' ELSE '' END), '/inventory/purchases');
  RETURN CASE WHEN _approve THEN 'approved' ELSE 'rejected' END;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_purchase_order(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_purchase_order(uuid, boolean, text) TO authenticated;

-- Stores cancels an order the supplier can't fill. Anything already received
-- stays in stock; parts still waiting go back to the parts requests list.
CREATE OR REPLACE FUNCTION public.cancel_purchase_order(_po_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _po public.purchase_orders%ROWTYPE;
  _r uuid;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.is_storekeeper(_uid) THEN RAISE EXCEPTION 'Only stores can cancel purchase orders' USING ERRCODE = '42501'; END IF;
  IF _reason IS NULL OR length(trim(_reason)) = 0 THEN RAISE EXCEPTION 'Say why it''s cancelled' USING ERRCODE = '22023'; END IF;
  SELECT * INTO _po FROM public.purchase_orders WHERE id = _po_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found' USING ERRCODE = 'P0002'; END IF;
  IF _po.status NOT IN ('pending_approval', 'approved', 'ordered') THEN
    RAISE EXCEPTION 'Only an order waiting for approval, approved or on order can be cancelled' USING ERRCODE = '22023';
  END IF;
  UPDATE public.purchase_orders
    SET status = 'cancelled', cancel_note = left(trim(_reason), 500), cancelled_by = _uid, cancelled_at = now()
    WHERE id = _po_id;
  FOR _r IN SELECT request_item_id FROM public.purchase_order_items WHERE po_id = _po_id AND request_item_id IS NOT NULL LOOP
    PERFORM public._reopen_request_item(_r);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_purchase_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_purchase_order(uuid, text) TO authenticated;

-- ─── SF7 + SF8: receiving ───────────────────────────────────────────────────

-- Goods in: stock goes up at a weighted average cost. Lines with no stock item
-- become new stock items. More than is still outstanding on a line is refused
-- unless _allow_over says the extra really arrived. With _issue, parts ordered
-- for a project are issued to it straight away, so nobody else takes them.
DROP FUNCTION IF EXISTS public.receive_purchase_order(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.receive_purchase_order(_po_id uuid, _lines jsonb, _allow_over boolean DEFAULT false, _issue boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _po public.purchase_orders%ROWTYPE;
  _l jsonb;
  _line public.purchase_order_items%ROWTYPE;
  _qty numeric;
  _item uuid;
  _stock public.inventory_items%ROWTYPE;
  _req_line public.stock_request_items%ROWTYPE;
  _req public.stock_requests%ROWTYPE;
  _give numeric;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.is_storekeeper(_uid) THEN RAISE EXCEPTION 'Only stores can receive goods' USING ERRCODE = '42501'; END IF;
  SELECT * INTO _po FROM public.purchase_orders WHERE id = _po_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found' USING ERRCODE = 'P0002'; END IF;
  IF _po.status NOT IN ('approved', 'ordered') THEN RAISE EXCEPTION 'Only an approved or ordered purchase can be received' USING ERRCODE = '22023'; END IF;

  FOR _l IN SELECT * FROM jsonb_array_elements(COALESCE(_lines, '[]'::jsonb)) LOOP
    _qty := COALESCE((_l->>'quantity')::numeric, 0);
    CONTINUE WHEN _qty <= 0;
    SELECT * INTO _line FROM public.purchase_order_items WHERE id = (_l->>'line_id')::uuid AND po_id = _po_id FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    IF NOT _allow_over AND _qty > _line.quantity - _line.quantity_received THEN
      RAISE EXCEPTION '%: only % still to come. If more really arrived, tick "More arrived than ordered".',
        _line.description, trim(to_char(GREATEST(_line.quantity - _line.quantity_received, 0), 'FM999999990.###')) USING ERRCODE = '22023';
    END IF;
    _item := _line.item_id;
    IF _item IS NULL THEN
      INSERT INTO public.inventory_items (name, unit, unit_cost, quantity, min_stock, supplier_id)
      VALUES (left(_line.description, 200), 'pcs', _line.unit_cost, 0, 0, _po.supplier_id)
      RETURNING id INTO _item;
      UPDATE public.purchase_order_items SET item_id = _item WHERE id = _line.id;
      IF _line.request_item_id IS NOT NULL THEN
        UPDATE public.stock_request_items SET item_id = _item WHERE id = _line.request_item_id AND item_id IS NULL;
      END IF;
    END IF;
    SELECT * INTO _stock FROM public.inventory_items WHERE id = _item FOR UPDATE;
    UPDATE public.inventory_items
      SET unit_cost = CASE WHEN _stock.quantity + _qty > 0
                           THEN round((GREATEST(_stock.quantity, 0) * _stock.unit_cost + _qty * _line.unit_cost) / (GREATEST(_stock.quantity, 0) + _qty), 4)
                           ELSE _line.unit_cost END,
          quantity = quantity + _qty
      WHERE id = _item;
    INSERT INTO public.inventory_transactions (item_id, user_id, type, quantity, unit_cost, notes)
    VALUES (_item, _uid, 'in', _qty, _line.unit_cost, 'Received on ' || _po.po_number);
    UPDATE public.purchase_order_items SET quantity_received = quantity_received + _qty WHERE id = _line.id;

    IF _line.request_item_id IS NOT NULL THEN
      UPDATE public.stock_request_items SET status = 'open' WHERE id = _line.request_item_id AND status = 'ordering';
      SELECT * INTO _req_line FROM public.stock_request_items WHERE id = _line.request_item_id;
      SELECT * INTO _req FROM public.stock_requests WHERE id = _req_line.request_id;
      _give := LEAST(_qty, _req_line.quantity - _req_line.quantity_issued);
      IF _issue AND _req_line.status = 'open' AND _req_line.item_id = _item AND _give > 0 THEN
        -- issue_parts tells the requester their parts are ready.
        PERFORM public.issue_parts(_req_line.id, _give, _item);
      ELSIF _req_line.status = 'open' AND _req.requested_by IS NOT NULL THEN
        PERFORM public.notify_users(ARRAY[_req.requested_by], 'Ordered parts have arrived',
          _po.po_number || ': ' || left(_line.description, 80) || '. Stores will issue them to your project.', '/projects/' || _req.job_id);
      END IF;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.purchase_order_items WHERE po_id = _po_id AND quantity_received < quantity) THEN
    UPDATE public.purchase_orders SET status = 'received', received_at = now() WHERE id = _po_id;
  ELSE
    UPDATE public.purchase_orders SET status = 'ordered', ordered_at = COALESCE(ordered_at, now()) WHERE id = _po_id;
  END IF;
  RETURN (SELECT status FROM public.purchase_orders WHERE id = _po_id);
END;
$$;
REVOKE ALL ON FUNCTION public.receive_purchase_order(uuid, jsonb, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(uuid, jsonb, boolean, boolean) TO authenticated;
