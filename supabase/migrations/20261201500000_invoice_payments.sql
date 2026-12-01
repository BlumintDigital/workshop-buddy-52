-- Payments, walk-in invoices and the P&L "Charged" figure (audit BO3, BO4, BO8, BO10, SF12).
--
-- 1. Walk-ins can be invoiced: an invoice has a portal client or a bill-to
--    name (and email), copied from the project's contact. The automatic draft
--    at quality check now covers walk-ins too.
-- 2. Payments are recorded one by one: amount, date, method and reference, in
--    an append-only invoice_payments table. An invoice becomes paid when its
--    payments cover the total. Part payments keep it open.
--    Every route that marks an invoice paid (the status menu, the accounting
--    sync) records the rest as one payment, so paid always means covered.
--    A wrong or bounced payment is voided with a reason (kept, not deleted);
--    the invoice goes back to sent. Un-paying from the status menu only voids
--    automatic "Marked as paid" payments. An invoice with payments can't be
--    deleted. Un-paying takes Shoplane's payment back out of the accounting
--    system (20261201400000_invoice_correctness.sql); a payment made there
--    stays, and the sync won't mark the invoice paid again from it.
--    Paid back to sent is recorded in the invoice History with the void reason,
--    and the receipt email goes once, when the payments cover the total.
-- 3. Shipping staff with the Take payment permission can take payment at the
--    counter during hand-over (record_handover_payment).
-- 4. P&L "Charged" is the invoices' value before tax, after discount, in the
--    base currency, once a project is invoiced. Before that, accepted quotes.
--    Parts are costed at what they cost when issued, where that's recorded.
-- 5. Restore fills columns an older backup doesn't have with their defaults.
-- This runs after 20261201300000_shipping_handover_fixes.sql and
-- 20261201400000_invoice_correctness.sql and replaces some of their functions;
-- each replacement keeps what they added.

-- ─── 1. Walk-in invoices ────────────────────────────────────────────────────

ALTER TABLE public.invoices ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS bill_to_name text,
  ADD COLUMN IF NOT EXISTS bill_to_email text,
  ADD COLUMN IF NOT EXISTS amount_paid numeric NOT NULL DEFAULT 0;
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_bill_to_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_bill_to_check
  CHECK (client_id IS NOT NULL OR length(trim(COALESCE(bill_to_name, ''))) > 0);

-- The automatic draft at quality check, now for walk-ins as well. Otherwise as
-- in 20261201300000_shipping_handover_fixes.sql: the agreed price from
-- project_agreed_subtotal() and the draft marked auto_drafted.
CREATE OR REPLACE FUNCTION public.create_invoice_on_job_completed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _invoice uuid;
  _subtotal numeric;
  _tax_rate numeric;
  _currency text;
  _label text := COALESCE(NEW.ref || ' · ', '') || NEW.title;
  -- Admins and managers bill as well as anyone given the Billing permission.
  _billing uuid[] := ARRAY(
    SELECT public.permission_holders('billing')
    UNION SELECT r.user_id FROM public.user_roles r WHERE r.role IN ('admin', 'manager')
  );
BEGIN
  IF NEW.status = 'completed' AND (OLD.status IS DISTINCT FROM 'completed')
     AND NOT EXISTS (SELECT 1 FROM public.invoices WHERE job_id = NEW.id AND status <> 'cancelled') THEN
    SELECT COALESCE(default_tax_rate, 0), COALESCE(currency, 'USD') INTO _tax_rate, _currency FROM public.workshop_settings WHERE id = 1;
    SELECT COALESCE((SELECT q.currency FROM public.project_quotes q WHERE q.job_id = NEW.id AND q.status = 'accepted' AND q.currency IS NOT NULL LIMIT 1), _currency) INTO _currency;
    _subtotal := public.project_agreed_subtotal(NEW.id);

    INSERT INTO public.invoices (invoice_number, client_id, bill_to_name, bill_to_email, job_id, status, subtotal, tax_rate, tax_amount, total, currency, auto_drafted)
    VALUES (
      'INV-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(gen_random_uuid()::text, 1, 4)),
      NEW.client_id,
      -- A walk-in is billed to the project's contact.
      CASE WHEN NEW.client_id IS NULL THEN COALESCE(NULLIF(trim(NEW.contact_name), ''), 'Walk-in customer') END,
      CASE WHEN NEW.client_id IS NULL THEN NULLIF(trim(NEW.contact_email), '') END,
      NEW.id, 'draft',
      _subtotal, COALESCE(_tax_rate, 0), round(_subtotal * COALESCE(_tax_rate, 0) / 100, 2), round(_subtotal * (1 + COALESCE(_tax_rate, 0) / 100), 2),
      COALESCE(_currency, 'USD'), true
    ) RETURNING id INTO _invoice;

    INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, total)
    SELECT _invoice,
           CASE WHEN q.kind = 'change' THEN 'Change CR' || q.number || ': ' ELSE '' END || i.description,
           i.quantity, i.unit_price, round(i.quantity * i.unit_price, 2)
    FROM public.project_quote_items i JOIN public.project_quotes q ON q.id = i.quote_id
    WHERE q.job_id = NEW.id AND q.status = 'accepted'
    ORDER BY q.kind DESC, q.number, i.position;

    PERFORM public.notify_users(_billing,
      'Draft invoice ready to send',
      _label || CASE WHEN _subtotal > 0 THEN ': drafted from the accepted quote. Check it and send it.' ELSE ': no accepted quote, so add the lines before sending.' END,
      '/invoices/' || _invoice);
  END IF;
  RETURN NEW;
END;
$$;

-- ─── 2. Payments ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  paid_on date NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'card', 'bank_transfer', 'cheque', 'other')),
  reference text CHECK (reference IS NULL OR length(reference) <= 200),
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- A payment recorded by mistake (or one that bounced) is voided, never deleted,
-- so the trail stays. Voided payments don't count towards amount_paid.
ALTER TABLE public.invoice_payments
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason text CHECK (void_reason IS NULL OR length(void_reason) <= 500),
  -- Written by Shoplane, not taken from anyone: "Marked as paid" and the backfill.
  ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS invoice_payments_invoice_idx ON public.invoice_payments (invoice_id);

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_amount_paid_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_amount_paid_check CHECK (amount_paid >= 0);

-- Billing reads payments. Every write goes through the functions below.
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_payments FROM anon, authenticated;
GRANT SELECT ON public.invoice_payments TO authenticated;

DROP POLICY IF EXISTS "Billing reads payments" ON public.invoice_payments;
CREATE POLICY "Billing reads payments" ON public.invoice_payments
  FOR SELECT TO authenticated USING (public.has_permission((SELECT auth.uid()), 'billing'));

DROP POLICY IF EXISTS "Session must have passed 2FA" ON public.invoice_payments;
CREATE POLICY "Session must have passed 2FA" ON public.invoice_payments AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.session_verified())) WITH CHECK ((SELECT public.session_verified()));

-- A voided payment leaves a 'payment_void' marker in accounting_links (see _accounting_payment_voided).
ALTER TABLE public.accounting_links DROP CONSTRAINT IF EXISTS accounting_links_entity_type_check;
ALTER TABLE public.accounting_links ADD CONSTRAINT accounting_links_entity_type_check
  CHECK (entity_type IN ('customer', 'invoice', 'payment', 'payment_void'));

-- Records one payment against one invoice and marks it paid once covered.
-- Internal: callers check who may take payment.
CREATE OR REPLACE FUNCTION public._add_invoice_payment(_invoice_id uuid, _amount numeric, _paid_on date, _method text, _reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _inv public.invoices%ROWTYPE;
  _amt numeric := round(_amount, 2);
  _today date := (now() AT TIME ZONE 'Europe/London')::date;
  _on date := COALESCE(_paid_on, (now() AT TIME ZONE 'Europe/London')::date);
  _ref text := NULLIF(trim(COALESCE(_reference, '')), '');
  _owed numeric;
BEGIN
  SELECT * INTO _inv FROM public.invoices WHERE id = _invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002'; END IF;
  IF _inv.status = 'cancelled' THEN RAISE EXCEPTION 'This invoice is cancelled' USING ERRCODE = '22023'; END IF;
  IF _inv.status = 'paid' THEN RAISE EXCEPTION 'This invoice is already paid' USING ERRCODE = '22023'; END IF;
  -- A portal client's draft isn't billed yet. A walk-in's can't be sent, so it can be paid as a draft.
  IF _inv.status = 'draft' AND _inv.client_id IS NOT NULL THEN
    RAISE EXCEPTION 'Send this invoice before recording a payment' USING ERRCODE = '22023';
  END IF;
  IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION 'Enter an amount above zero' USING ERRCODE = '22023'; END IF;
  _owed := round(_inv.total - _inv.amount_paid, 2);
  IF _amt > _owed THEN
    RAISE EXCEPTION 'That''s more than is owed. % % is left to pay.', _inv.currency, to_char(_owed, 'FM999999990.00') USING ERRCODE = '22023';
  END IF;
  IF _method IS NULL OR _method NOT IN ('cash', 'card', 'bank_transfer', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Choose how they paid' USING ERRCODE = '22023';
  END IF;
  IF _on > _today THEN RAISE EXCEPTION 'The payment date can''t be in the future' USING ERRCODE = '22023'; END IF;
  IF length(_ref) > 200 THEN RAISE EXCEPTION 'Keep the reference under 200 characters' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.invoice_payments (invoice_id, amount, paid_on, method, reference, recorded_by)
  VALUES (_invoice_id, _amt, _on, _method, _ref, auth.uid());

  PERFORM set_config('shoplane.payment_rpc', 'on', true);
  UPDATE public.invoices SET
    amount_paid = amount_paid + _amt,
    status = CASE WHEN amount_paid + _amt >= round(total, 2) THEN 'paid' ELSE status END,
    -- Midday on the day it was paid, so revenue lands in the right month.
    paid_at = CASE WHEN amount_paid + _amt >= round(total, 2)
      THEN CASE WHEN _on = _today THEN now() ELSE (_on + time '12:00') AT TIME ZONE 'Europe/London' END
      ELSE paid_at END
  WHERE id = _invoice_id
  RETURNING * INTO _inv;
  PERFORM set_config('shoplane.payment_rpc', 'off', true);

  IF _inv.job_id IS NOT NULL THEN
    PERFORM public.add_project_event(_inv.job_id, 'payment', jsonb_build_object(
      'invoice', _inv.invoice_number, 'amount', _amt, 'currency', _inv.currency, 'method', _method, 'paid', _inv.status = 'paid'));
  END IF;
  RETURN jsonb_build_object('status', _inv.status, 'amount_paid', _inv.amount_paid, 'paid_at', _inv.paid_at);
END;
$$;
REVOKE ALL ON FUNCTION public._add_invoice_payment(uuid, numeric, date, text, text) FROM PUBLIC, anon, authenticated;

-- Billing records a payment on an invoice.
CREATE OR REPLACE FUNCTION public.record_invoice_payment(_invoice_id uuid, _amount numeric, _paid_on date, _method text, _reference text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(auth.uid(), 'billing') THEN
    RAISE EXCEPTION 'Only billing can record payments' USING ERRCODE = '42501';
  END IF;
  RETURN public._add_invoice_payment(_invoice_id, _amount, _paid_on, _method, _reference);
END;
$$;
REVOKE ALL ON FUNCTION public.record_invoice_payment(uuid, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_invoice_payment(uuid, numeric, date, text, text) TO authenticated;

-- Marking an invoice paid any other way (the status menu, the accounting sync)
-- records whatever was still owed as one payment.
CREATE OR REPLACE FUNCTION public.invoices_cover_when_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.paid_at := COALESCE(NEW.paid_at, now());
  IF round(NEW.total - NEW.amount_paid, 2) > 0 THEN
    INSERT INTO public.invoice_payments (invoice_id, amount, paid_on, method, reference, recorded_by, auto)
    VALUES (NEW.id, round(NEW.total - NEW.amount_paid, 2), (NEW.paid_at AT TIME ZONE 'Europe/London')::date, 'other', 'Marked as paid', auth.uid(), true);
    NEW.amount_paid := round(NEW.total, 2);
  END IF;
  -- Paid again: the accounting system may mark it paid from now on.
  DELETE FROM public.accounting_links WHERE entity_type = 'payment_void' AND local_id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoices_cover_when_paid() FROM PUBLIC, anon, authenticated;

-- Existing paid invoices stay paid: one payment for the full total, on the day they were marked paid.
ALTER TABLE public.invoices DISABLE TRIGGER trg_activity_log_invoices;
SELECT set_config('shoplane.payment_rpc', 'on', true);
INSERT INTO public.invoice_payments (invoice_id, amount, paid_on, method, reference, auto)
SELECT i.id, round(i.total - i.amount_paid, 2), (COALESCE(i.paid_at, i.updated_at) AT TIME ZONE 'Europe/London')::date, 'other', 'Recorded before payments were tracked', true
FROM public.invoices i
WHERE i.status = 'paid' AND round(i.total - i.amount_paid, 2) > 0
  AND NOT EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id = i.id);
UPDATE public.invoices SET amount_paid = total WHERE status = 'paid' AND amount_paid < total;
SELECT set_config('shoplane.payment_rpc', 'off', true);
ALTER TABLE public.invoices ENABLE TRIGGER trg_activity_log_invoices;

-- amount_paid only moves with a payment: billing can't type it in directly.
CREATE OR REPLACE FUNCTION public.invoices_guard_amount_paid()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('shoplane.payment_rpc', true), '') <> 'on'
     AND NEW.amount_paid IS DISTINCT FROM (CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.amount_paid END) THEN
    RAISE EXCEPTION 'Record payments with Record payment' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoices_guard_amount_paid() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS invoices_guard_amount_paid ON public.invoices;
CREATE TRIGGER invoices_guard_amount_paid BEFORE INSERT OR UPDATE OF amount_paid ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_guard_amount_paid();

-- An invoice created already paid (the sample data) gets its payment too.
CREATE OR REPLACE FUNCTION public.invoices_settle_paid_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _on date := (COALESCE(NEW.paid_at, now()) AT TIME ZONE 'Europe/London')::date;
BEGIN
  INSERT INTO public.invoice_payments (invoice_id, amount, paid_on, method, reference, recorded_by, auto)
  VALUES (NEW.id, round(NEW.total - NEW.amount_paid, 2), _on, 'other', 'Marked as paid', auth.uid(), true);
  PERFORM set_config('shoplane.payment_rpc', 'on', true);
  UPDATE public.invoices SET amount_paid = total, paid_at = COALESCE(paid_at, now()) WHERE id = NEW.id;
  PERFORM set_config('shoplane.payment_rpc', 'off', true);
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoices_settle_paid_insert() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS invoices_settle_paid_insert ON public.invoices;
CREATE TRIGGER invoices_settle_paid_insert AFTER INSERT ON public.invoices
  FOR EACH ROW WHEN (NEW.status = 'paid' AND round(NEW.total - NEW.amount_paid, 2) > 0)
  EXECUTE FUNCTION public.invoices_settle_paid_insert();

-- Triggers fire in name order: the amount_paid guard (g) sees what the caller
-- sent before settle (se) fills it in, then the status check (st) runs last.
DROP TRIGGER IF EXISTS invoices_cover_when_paid ON public.invoices;
DROP TRIGGER IF EXISTS invoices_settle_when_paid ON public.invoices;
CREATE TRIGGER invoices_settle_when_paid BEFORE UPDATE OF status ON public.invoices
  FOR EACH ROW WHEN (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid')
  EXECUTE FUNCTION public.invoices_cover_when_paid();

-- Un-paying an invoice the accounting system knows about (a void, or Not paid
-- from the status menu):
--  * a payment Shoplane recorded there is taken back by the 'unpay' job that
--    invoice_status_guard (20261201400000_invoice_correctness.sql) queues. That
--    job needs the payment link, so it stays until the job has run;
--  * a payment made there (no Shoplane payment link) stays there. A marker
--    stops reconcile and webhooks marking it paid again from that payment.
--    accounting_mark_paid clears it once the other system reports a different
--    payment date, and paying it here clears it too.
CREATE OR REPLACE FUNCTION public._accounting_payment_voided(_invoice_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.accounting_links (provider, entity_type, local_id, external_id)
  SELECT l.provider, 'payment_void', _invoice_id, 'void:' || _invoice_id
  FROM public.accounting_links l
  WHERE l.entity_type = 'invoice' AND l.local_id = _invoice_id
    AND NOT EXISTS (SELECT 1 FROM public.accounting_links p
                    WHERE p.provider = l.provider AND p.entity_type = 'payment' AND p.local_id = _invoice_id)
  ON CONFLICT (provider, entity_type, local_id) DO UPDATE SET external_id = EXCLUDED.external_id, synced_at = now();
$$;
REVOKE ALL ON FUNCTION public._accounting_payment_voided(uuid) FROM PUBLIC, anon, authenticated;

-- As in 20261201400000_invoice_correctness.sql (no re-paying while Shoplane is
-- taking its own payment back out of there), plus the void marker above.
CREATE OR REPLACE FUNCTION public.accounting_mark_paid(_provider text, _invoice_id uuid, _paid_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _void public.accounting_links%ROWTYPE;
  _seen text := 'void:' || _invoice_id || ':' || COALESCE(_paid_at::text, '');
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.accounting_queue
    WHERE provider = _provider AND entity_type = 'invoice' AND local_id = _invoice_id
      AND action = 'unpay' AND status IN ('queued', 'running', 'failed')
  ) AND EXISTS (
    SELECT 1 FROM public.accounting_links
    WHERE provider = _provider AND entity_type = 'payment' AND local_id = _invoice_id
  ) THEN
    RETURN false;
  END IF;
  SELECT * INTO _void FROM public.accounting_links
    WHERE provider = _provider AND entity_type = 'payment_void' AND local_id = _invoice_id;
  IF FOUND THEN
    IF _void.external_id = 'void:' || _invoice_id THEN
      -- First look since the void: remember what the other system says, and skip.
      UPDATE public.accounting_links SET external_id = _seen, synced_at = now() WHERE id = _void.id;
      RETURN false;
    ELSIF _void.external_id = _seen THEN
      RETURN false;
    END IF;
    -- A different payment there: it counts.
    DELETE FROM public.accounting_links WHERE id = _void.id;
  END IF;
  PERFORM set_config('app.accounting_source', _provider, true);
  UPDATE public.invoices SET status = 'paid', paid_at = COALESCE(_paid_at, now()), updated_at = now()
    WHERE id = _invoice_id AND status <> 'paid' AND status <> 'cancelled';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.accounting_mark_paid(text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- The status follows the payments:
--  * moving a paid invoice back to unpaid (the status menu) voids its automatic
--    "Marked as paid" payments; with real payments on it, void those one by one;
--  * an invoice with money on it can't be cancelled; void the payments first;
--  * the total can't drop below what's been paid, or change once it's paid;
--  * the currency and exchange rate are fixed once money is on it.
CREATE OR REPLACE FUNCTION public.invoices_status_follows_payments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _reason text := NULLIF(trim(COALESCE(current_setting('app.invoice_status_reason', true), '')), '');
BEGIN
  IF COALESCE(current_setting('shoplane.payment_rpc', true), '') = 'on' THEN RETURN NEW; END IF;

  IF OLD.status = 'paid' AND NEW.status NOT IN ('paid', 'cancelled') AND NEW.amount_paid > 0 THEN
    IF EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = NEW.id AND voided_at IS NULL AND NOT auto) THEN
      RAISE EXCEPTION 'This invoice has payments recorded. Void the wrong ones in its Payments list instead.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.invoice_payments
      SET voided_at = now(), voided_by = auth.uid(), void_reason = left(COALESCE(_reason, 'Invoice marked as not paid'), 500)
      WHERE invoice_id = NEW.id AND voided_at IS NULL;
    NEW.amount_paid := 0;
    NEW.paid_at := NULL;
    PERFORM public._accounting_payment_voided(NEW.id);
    IF NEW.job_id IS NOT NULL THEN
      PERFORM public.add_project_event(NEW.job_id, 'payment_voided', jsonb_build_object(
        'invoice', NEW.invoice_number, 'amount', OLD.amount_paid, 'currency', NEW.currency, 'reason', COALESCE(_reason, 'Invoice marked as not paid')));
    END IF;
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' AND NEW.amount_paid > 0 THEN
    RAISE EXCEPTION 'Payments are recorded on this invoice. Void them before cancelling it.' USING ERRCODE = '22023';
  END IF;
  IF round(NEW.total, 2) < round(NEW.amount_paid, 2) THEN
    RAISE EXCEPTION '% has been paid on this invoice, so its total can''t go below that.', to_char(NEW.amount_paid, 'FM999999990.00') USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'paid' AND OLD.status = 'paid' AND round(NEW.total, 2) <> round(NEW.amount_paid, 2) THEN
    RAISE EXCEPTION 'This invoice is paid, so its total can''t change.' USING ERRCODE = '22023';
  END IF;
  IF OLD.amount_paid > 0 AND (NEW.currency, NEW.fx_rate) IS DISTINCT FROM (OLD.currency, OLD.fx_rate) THEN
    RAISE EXCEPTION 'Payments are recorded on this invoice, so its currency and exchange rate can''t change.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoices_status_follows_payments() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS invoices_status_follows_payments ON public.invoices;
CREATE TRIGGER invoices_status_follows_payments BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_status_follows_payments();

-- Payments stay with their invoice: an invoice with money on it can't be deleted
-- (void the payments and cancel it instead). The sample data (is_demo) is exempt.
-- Reset (TRUNCATE) and restore (triggers paused) don't fire this.
CREATE OR REPLACE FUNCTION public.invoices_keep_payments()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT OLD.is_demo
     AND (OLD.amount_paid > 0 OR EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = OLD.id)) THEN
    RAISE EXCEPTION 'This invoice has payments recorded, so it can''t be deleted.' USING ERRCODE = '22023';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoices_keep_payments() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS invoices_keep_payments ON public.invoices;
CREATE TRIGGER invoices_keep_payments BEFORE DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_keep_payments();

-- Billing voids a payment recorded by mistake, or one that bounced. The row
-- stays, marked void with the reason. A paid invoice no longer covered goes back to sent.
CREATE OR REPLACE FUNCTION public.void_invoice_payment(_payment_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _pay public.invoice_payments%ROWTYPE;
  _inv public.invoices%ROWTYPE;
  _why text := NULLIF(trim(COALESCE(_reason, '')), '');
  _was_paid boolean;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_permission(auth.uid(), 'billing') THEN
    RAISE EXCEPTION 'Only billing can void payments' USING ERRCODE = '42501';
  END IF;
  IF _why IS NULL THEN RAISE EXCEPTION 'Say why this payment is void' USING ERRCODE = '22023'; END IF;
  IF length(_why) > 500 THEN RAISE EXCEPTION 'Keep the reason under 500 characters' USING ERRCODE = '22023'; END IF;

  SELECT * INTO _pay FROM public.invoice_payments WHERE id = _payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO _inv FROM public.invoices WHERE id = _pay.invoice_id FOR UPDATE;
  _was_paid := _inv.status = 'paid';
  -- Re-read under the invoice lock so two voids can't both count.
  SELECT * INTO _pay FROM public.invoice_payments WHERE id = _payment_id;
  IF _pay.voided_at IS NOT NULL THEN RAISE EXCEPTION 'This payment is already void' USING ERRCODE = '22023'; END IF;
  IF _inv.status = 'cancelled' THEN RAISE EXCEPTION 'This invoice is cancelled' USING ERRCODE = '22023'; END IF;

  UPDATE public.invoice_payments SET voided_at = now(), voided_by = auth.uid(), void_reason = _why WHERE id = _payment_id;

  PERFORM set_config('shoplane.payment_rpc', 'on', true);
  -- Paid back to sent is a status change: invoice_status_guard needs a reason
  -- and writes it to the invoice History (invoice_events).
  PERFORM set_config('app.invoice_status_reason', 'Payment void: ' || _why, true);
  UPDATE public.invoices SET
    amount_paid = GREATEST(round(amount_paid - _pay.amount, 2), 0),
    status = CASE WHEN status = 'paid' THEN 'sent' ELSE status END,
    paid_at = CASE WHEN status = 'paid' THEN NULL ELSE paid_at END,
    updated_at = now()
  WHERE id = _inv.id
  RETURNING * INTO _inv;
  PERFORM set_config('app.invoice_status_reason', '', true);
  PERFORM set_config('shoplane.payment_rpc', 'off', true);
  -- No longer paid: see _accounting_payment_voided for what happens in the accounting system.
  IF _was_paid THEN PERFORM public._accounting_payment_voided(_inv.id); END IF;

  IF _inv.job_id IS NOT NULL THEN
    PERFORM public.add_project_event(_inv.job_id, 'payment_voided', jsonb_build_object(
      'invoice', _inv.invoice_number, 'amount', _pay.amount, 'currency', _inv.currency, 'reason', _why));
  END IF;
  RETURN jsonb_build_object('status', _inv.status, 'amount_paid', _inv.amount_paid, 'paid_at', _inv.paid_at);
END;
$$;
REVOKE ALL ON FUNCTION public.void_invoice_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_invoice_payment(uuid, text) TO authenticated;

-- Reset, backup and restore cover payments too. Without this, Reset's TRUNCATE
-- of invoices would fail on the foreign key, and a backup would lose payments.
-- Same list as 20261201400000_invoice_correctness.sql, plus invoice_payments.
CREATE OR REPLACE FUNCTION public.workshop_data_tables()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT ARRAY[
    'suppliers', 'inventory_items',
    'client_requests', 'request_quote_items',
    'jobs', 'project_ref_counters',
    'job_tasks', 'job_task_notes', 'job_comments', 'job_attachments', 'job_ratings',
    'project_events', 'project_quotes', 'project_quote_items',
    'task_handoffs', 'time_entries', 'shipments',
    'stock_requests', 'stock_request_items', 'purchase_orders', 'purchase_order_items',
    'invoices', 'invoice_events', 'invoice_items', 'invoice_payments', 'invoice_pdf_versions', 'inventory_transactions',
    'appointments', 'notifications', 'bug_reports',
    'accounting_links', 'accounting_queue'
  ]::text[]
$$;
REVOKE ALL ON FUNCTION public.workshop_data_tables() FROM PUBLIC, anon, authenticated;

-- ─── 3. Payment at the counter ──────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.permission_keys()
RETURNS text[]
LANGUAGE sql IMMUTABLE
AS $$
  SELECT ARRAY['reception', 'planning', 'quality', 'inventory', 'inventory_approve', 'shipping', 'reports', 'billing', 'take_payment']::text[];
$$;

CREATE OR REPLACE FUNCTION public.can_take_counter_payment(_uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_permission(_uid, 'billing')
    OR (public.has_permission(_uid, 'shipping') AND public.has_permission(_uid, 'take_payment'))
$$;
REVOKE ALL ON FUNCTION public.can_take_counter_payment(uuid) FROM PUBLIC, anon, authenticated;

-- What's still owed on a project waiting to be handed over, for the hand-over dialog.
CREATE OR REPLACE FUNCTION public.handover_balance(_job_id uuid)
RETURNS TABLE (owed numeric, currency text, invoices integer, can_take boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_permission(auth.uid(), 'shipping') OR public.has_permission(auth.uid(), 'billing')) THEN RETURN; END IF;
  RETURN QUERY
    SELECT COALESCE(round(sum(i.total - i.amount_paid), 2), 0), min(i.currency), count(*)::integer, public.can_take_counter_payment(auth.uid())
    FROM public.invoices i
    WHERE i.job_id = _job_id AND i.status NOT IN ('paid', 'cancelled')
      -- A portal client's draft isn't billed yet; a walk-in's is.
      AND (i.status <> 'draft' OR i.client_id IS NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.handover_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handover_balance(uuid) TO authenticated;

-- Take payment at the counter for a project waiting to be handed over. Pays its
-- open invoices oldest first (a deposit before the final bill). Returns what's still owed.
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
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.can_take_counter_payment(auth.uid()) THEN
    RAISE EXCEPTION 'You can''t take payments. Ask an admin for the Take payment permission.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shipments WHERE job_id = _job_id AND status <> 'shipped') THEN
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

-- ─── 3b. Payments in the shipping and hand-over checks ──────────────────────
-- As in 20261201300000_shipping_handover_fixes.sql, with payments taken into account.

-- outstanding subtracts what's been paid, and counts a walk-in's draft as handover_balance does.
CREATE OR REPLACE FUNCTION public.project_billing_status(_job_ids uuid[])
RETURNS TABLE (
  job_id uuid, invoice_id uuid, invoice_number text, status text, total numeric, currency text,
  client_marked_paid boolean, invoice_count integer, open_count integer, outstanding numeric
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT (public.has_permission(auth.uid(), 'shipping') OR public.has_permission(auth.uid(), 'billing')) THEN RETURN; END IF;
  -- status is 'paid' only when every invoice is paid and together they cover the agreed price.
  -- Every invoice paid but short of the agreed price: 'part_invoiced'. Otherwise the most pressing
  -- unpaid invoice's status. client_marked_paid: the client says they paid every unpaid one.
  -- outstanding: what's left to pay on sent or overdue invoices, and on a walk-in's draft (a portal
  -- client's draft isn't owed yet), in the shown invoice's currency. Part payments count.
  RETURN QUERY
  SELECT j, h.id, h.invoice_number,
         CASE WHEN h.status = 'paid' AND COALESCE(a.billed, 0) < public.project_agreed_subtotal(j) - 0.005 THEN 'part_invoiced' ELSE h.status END,
         h.total, h.currency,
         COALESCE(a.client_says_paid, false), COALESCE(a.n_all, 0)::integer, COALESCE(a.n_open, 0)::integer, COALESCE(a.owed, 0)::numeric
  FROM unnest(_job_ids) AS j
  LEFT JOIN LATERAL (
    SELECT v.id, v.invoice_number, v.status, v.total, v.currency
    FROM public.invoices v
    WHERE v.job_id = j AND v.status <> 'cancelled'
    ORDER BY (v.status <> 'paid') DESC, (v.status = 'overdue') DESC, (v.status = 'sent') DESC, v.created_at DESC
    LIMIT 1
  ) h ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS n_all,
           count(*) FILTER (WHERE v.status <> 'paid') AS n_open,
           sum(v.subtotal) AS billed,
           sum(v.total - v.amount_paid) FILTER (WHERE (v.status IN ('sent', 'overdue') OR (v.status = 'draft' AND v.client_id IS NULL)) AND v.currency = h.currency) AS owed,
           bool_and(v.client_marked_paid_at IS NOT NULL) FILTER (WHERE v.status <> 'paid') AS client_says_paid
    FROM public.invoices v
    WHERE v.job_id = j AND v.status <> 'cancelled'
  ) a ON true;
END;
$$;
REVOKE ALL ON FUNCTION public.project_billing_status(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_billing_status(uuid[]) TO authenticated;

-- Closing a project cancels its untouched automatic draft, but not one with a
-- payment on it (that would fail: void the payments first).
CREATE OR REPLACE FUNCTION public.jobs_withdraw_shipment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _told timestamptz;
  _drafts text;
  _kept text;
  _label text := COALESCE(NEW.ref || ' · ', '') || NEW.title;
  _billing uuid[];
BEGIN
  IF OLD.status = 'completed' AND NEW.status NOT IN ('completed', 'shipped') THEN
    -- Told it was ready, or had booked collection or delivery.
    DELETE FROM public.shipments WHERE job_id = NEW.id AND status <> 'shipped'
      RETURNING COALESCE(notified_at, choice_made_at) INTO _told;
    IF FOUND THEN
      UPDATE public.appointments SET status = 'cancelled', updated_at = now()
        WHERE job_id = NEW.id AND type IN ('pickup', 'delivery') AND status NOT IN ('cancelled', 'completed');
      PERFORM public.notify_users(ARRAY(SELECT public.permission_holders('shipping')),
        'Off the shipping queue: ' || NEW.ref,
        NEW.title || CASE WHEN NEW.status = 'cancelled' THEN '. The project was closed.' ELSE '. It went back for more work.' END,
        '/projects/' || NEW.id);
      IF _told IS NOT NULL AND NEW.client_id IS NOT NULL THEN
        IF NEW.status = 'cancelled' THEN
          PERFORM public.notify_users(ARRAY[NEW.client_id], 'Project closed: ' || NEW.ref,
            NEW.title || ' has been closed, so any collection or delivery is cancelled. Contact us if you have questions.', '/projects/' || NEW.id);
        ELSE
          PERFORM public.notify_users(ARRAY[NEW.client_id], 'Not ready yet: ' || NEW.ref,
            'We need to do a bit more work on ' || NEW.title || ', so any collection or delivery is cancelled. We''ll tell you when it''s ready.', '/projects/' || NEW.id);
        END IF;
      END IF;
    END IF;
  END IF;

  -- A closed project shouldn't leave its automatic draft waiting to be sent. A draft someone
  -- made or edited, or one with money on it (a walk-in's), is left for billing to decide on.
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    _billing := ARRAY(SELECT public.permission_holders('billing') UNION SELECT r.user_id FROM public.user_roles r WHERE r.role IN ('admin', 'manager'));
    WITH c AS (
      UPDATE public.invoices SET status = 'cancelled' WHERE job_id = NEW.id AND status = 'draft' AND auto_drafted AND amount_paid = 0 RETURNING invoice_number
    ) SELECT string_agg(invoice_number, ', ') INTO _drafts FROM c;
    SELECT string_agg(invoice_number, ', ') INTO _kept FROM public.invoices WHERE job_id = NEW.id AND status = 'draft';
    IF _drafts IS NOT NULL THEN
      PERFORM public.notify_users(_billing, 'Draft invoice cancelled',
        _label || ' was closed, so its automatic draft ' || _drafts || ' was cancelled.', '/projects/' || NEW.id);
    END IF;
    IF _kept IS NOT NULL THEN
      PERFORM public.notify_users(_billing, 'Closed project has a draft invoice',
        _label || ' was closed. Draft ' || _kept || ' is still open. Cancel it if it isn''t needed.', '/projects/' || NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.jobs_withdraw_shipment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS jobs_withdraw_shipment ON public.jobs;
CREATE TRIGGER jobs_withdraw_shipment AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_withdraw_shipment();

-- ─── 4. P&L: Charged from the invoices, parts at the cost when issued ──────
-- Parts cost (audit SF12): each stock movement keeps the unit cost it moved at,
-- so a finished job's parts cost doesn't change when new stock re-averages the
-- item's cost. The stores fix (20261201600000_stores_purchasing_fixes.sql) adds
-- the same column and fills it on every new movement; adding it here too lets
-- this migration run first. Until then, movements without a cost use today's.
ALTER TABLE public.inventory_transactions ADD COLUMN IF NOT EXISTS unit_cost numeric CHECK (unit_cost IS NULL OR unit_cost >= 0);
UPDATE public.inventory_transactions t SET unit_cost = i.unit_cost
  FROM public.inventory_items i WHERE i.id = t.item_id AND t.unit_cost IS NULL;

-- charged   once invoiced: the invoices (not cancelled) before tax, after
--           discount, in the base currency. Before that: accepted quotes.
-- paid      payments received so far, part payments included, in the base currency.
-- materials parts at the cost they were issued at (SF12).
-- Everything else is unchanged from 20261001100000_projects_phase_g.sql.

CREATE OR REPLACE FUNCTION public.project_financials(_from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS TABLE (
  id uuid, ref text, title text, status text, intake_type text, client_name text,
  received_at timestamptz, finished_at timestamptz, due_date date,
  charged numeric, quoted_pending numeric, invoiced numeric, paid numeric,
  materials_needed_qty numeric, materials_needed_value numeric, materials_used_cost numeric,
  labour_hours numeric, estimated_hours numeric, labour_cost numeric, shipping_cost numeric,
  overhead numeric, total_cost numeric, profit numeric, margin_pct numeric,
  forecast_cost numeric, forecast_profit numeric, outcome text, assignees text[]
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH settings AS (
    SELECT COALESCE((SELECT overhead_percent FROM public.workshop_settings WHERE id = 1), 0) AS overhead_pct
  ),
  avg_rate AS (
    SELECT COALESCE(avg(hourly_cost), 0) AS rate FROM public.labour_rates
  ),
  scope AS (
    SELECT j.* FROM public.jobs j
    WHERE public.has_permission(auth.uid(), 'reports')
      AND j.status <> 'cancelled'
      AND (_from IS NULL OR COALESCE(j.received_at, j.created_at)::date >= _from)
      AND (_to IS NULL OR COALESCE(j.received_at, j.created_at)::date <= _to)
  ),
  quotes AS (
    SELECT q.job_id,
           sum(q.subtotal) FILTER (WHERE q.status = 'accepted') AS charged,
           sum(q.subtotal) FILTER (WHERE q.status IN ('sent', 'pending_approval')) AS pending
    FROM public.project_quotes q WHERE q.job_id IN (SELECT id FROM scope) GROUP BY q.job_id
  ),
  invoices AS (
    SELECT i.job_id,
           count(*) FILTER (WHERE i.status <> 'cancelled') AS n,
           -- Billed: sent, overdue or paid, and walk-in drafts with money on them.
           round(sum((i.subtotal - i.discount_amount) * i.fx_rate)
             FILTER (WHERE i.status NOT IN ('cancelled', 'draft') OR (i.status = 'draft' AND i.amount_paid > 0)), 2) AS billed,
           round(sum((i.subtotal - i.discount_amount) * i.fx_rate)
             FILTER (WHERE i.status = 'draft' AND i.amount_paid = 0 AND NOT i.auto_drafted), 2) AS drafts,
           round(sum((i.subtotal - i.discount_amount) * i.fx_rate)
             FILTER (WHERE i.status = 'draft' AND i.amount_paid = 0 AND i.auto_drafted), 2) AS auto_drafts,
           sum(COALESCE(i.base_total, i.total)) FILTER (WHERE i.status <> 'cancelled') AS invoiced,
           round(sum(i.amount_paid * i.fx_rate) FILTER (WHERE i.status <> 'cancelled'), 2) AS paid
    FROM public.invoices i WHERE i.job_id IN (SELECT id FROM scope) GROUP BY i.job_id
  ),
  needed AS (
    SELECT r.job_id, sum(l.quantity) AS qty, sum(l.quantity * COALESCE(it.unit_cost, 0)) AS value
    FROM public.stock_requests r
    JOIN public.stock_request_items l ON l.request_id = r.id AND l.status <> 'cancelled'
    LEFT JOIN public.inventory_items it ON it.id = l.item_id
    WHERE r.job_id IN (SELECT id FROM scope) AND r.status <> 'cancelled'
    GROUP BY r.job_id
  ),
  used AS (
    SELECT t.job_id,
           sum(CASE WHEN t.type = 'out' THEN t.quantity WHEN t.type = 'in' THEN -t.quantity ELSE 0 END * COALESCE(t.unit_cost, it.unit_cost, 0)) AS cost
    FROM public.inventory_transactions t
    JOIN public.inventory_items it ON it.id = t.item_id
    WHERE t.job_id IN (SELECT id FROM scope) AND t.type IN ('in', 'out')
    GROUP BY t.job_id
  ),
  labour AS (
    SELECT e.job_id, sum(e.hours) AS hours, sum(e.hours * COALESCE(r.hourly_cost, 0)) AS cost
    FROM public.time_entries e LEFT JOIN public.labour_rates r ON r.user_id = e.user_id
    WHERE e.job_id IN (SELECT id FROM scope)
    GROUP BY e.job_id
  ),
  task_hours AS (
    SELECT t.job_id, sum(t.estimated_hours) AS est FROM public.job_tasks t WHERE t.job_id IN (SELECT id FROM scope) GROUP BY t.job_id
  ),
  finished AS (
    SELECT e.job_id, min(e.created_at) AS at FROM public.project_events e
    WHERE e.kind = 'status' AND e.data->>'to' IN ('completed', 'shipped') AND e.job_id IN (SELECT id FROM scope)
    GROUP BY e.job_id
  ),
  people AS (
    SELECT x.job_id, array_agg(DISTINCT p.full_name ORDER BY p.full_name) FILTER (WHERE p.full_name IS NOT NULL) AS names
    FROM (
      SELECT job_id, assigned_to AS uid FROM public.job_tasks WHERE job_id IN (SELECT id FROM scope) AND assigned_to IS NOT NULL
      UNION SELECT id, assigned_staff_id FROM scope WHERE assigned_staff_id IS NOT NULL
      UNION SELECT job_id, user_id FROM public.time_entries WHERE job_id IN (SELECT id FROM scope)
    ) x JOIN public.profiles p ON p.id = x.uid
    GROUP BY x.job_id
  ),
  base AS (
    SELECT s.*,
      CASE
        WHEN COALESCE(inv.n, 0) = 0 THEN COALESCE(q.charged, 0)
        -- Still open: the agreed price, or more if more has been billed (a deposit alone doesn't shrink it).
        WHEN s.status NOT IN ('completed', 'shipped') THEN GREATEST(COALESCE(inv.billed, 0), COALESCE(q.charged, 0))
        -- Finished: the invoices, drafts someone made or edited included. The untouched automatic
        -- draft is left out once the other invoices cover the quote, so a forgotten automatic
        -- draft next to a manual invoice isn't counted twice.
        WHEN COALESCE(inv.billed, 0) + COALESCE(inv.drafts, 0) > 0
             AND COALESCE(inv.billed, 0) + COALESCE(inv.drafts, 0) >= COALESCE(q.charged, 0)
          THEN COALESCE(inv.billed, 0) + COALESCE(inv.drafts, 0)
        ELSE COALESCE(inv.billed, 0) + COALESCE(inv.drafts, 0) + COALESCE(inv.auto_drafts, 0)
      END AS charged_v,
      COALESCE(q.pending, 0) AS pending_v,
      COALESCE(inv.invoiced, 0) AS invoiced_v,
      COALESCE(inv.paid, 0) AS paid_v,
      COALESCE(n.qty, 0) AS need_qty,
      round(COALESCE(n.value, 0), 2) AS need_value,
      round(COALESCE(u.cost, 0), 2) AS used_cost,
      COALESCE(l.hours, 0) AS hours_v,
      COALESCE(s.estimated_hours, th.est, 0) AS est_v,
      round(COALESCE(l.cost, 0), 2) AS labour_v,
      COALESCE(sh.shipping_cost, 0) AS ship_v,
      f.at AS finished_v,
      pe.names AS names_v,
      CASE WHEN COALESCE(l.hours, 0) > 0 AND COALESCE(l.cost, 0) > 0 THEN l.cost / l.hours ELSE (SELECT rate FROM avg_rate) END AS eff_rate
    FROM scope s
    LEFT JOIN quotes q ON q.job_id = s.id
    LEFT JOIN invoices inv ON inv.job_id = s.id
    LEFT JOIN needed n ON n.job_id = s.id
    LEFT JOIN used u ON u.job_id = s.id
    LEFT JOIN labour l ON l.job_id = s.id
    LEFT JOIN task_hours th ON th.job_id = s.id
    LEFT JOIN public.shipments sh ON sh.job_id = s.id
    LEFT JOIN finished f ON f.job_id = s.id
    LEFT JOIN people pe ON pe.job_id = s.id
  ),
  costed AS (
    SELECT b.*,
      round((b.used_cost + b.labour_v + b.ship_v) * (SELECT overhead_pct FROM settings) / 100, 2) AS overhead_v,
      round((GREATEST(b.used_cost, b.need_value) + GREATEST(b.hours_v, b.est_v) * b.eff_rate + b.ship_v)
            * (1 + (SELECT overhead_pct FROM settings) / 100), 2) AS forecast_v
    FROM base b
  )
  SELECT
    c.id, c.ref, c.title, c.status, c.intake_type,
    COALESCE(NULLIF(cp.company_name, ''), cp.full_name, c.contact_name) AS client_name,
    COALESCE(c.received_at, c.created_at), c.finished_v, c.due_date,
    c.charged_v, c.pending_v, c.invoiced_v, c.paid_v,
    c.need_qty, c.need_value, c.used_cost,
    c.hours_v, c.est_v, c.labour_v, c.ship_v,
    c.overhead_v,
    round(c.used_cost + c.labour_v + c.ship_v + c.overhead_v, 2),
    round(c.charged_v - (c.used_cost + c.labour_v + c.ship_v + c.overhead_v), 2),
    CASE WHEN c.charged_v > 0 THEN round((c.charged_v - (c.used_cost + c.labour_v + c.ship_v + c.overhead_v)) / c.charged_v * 100, 1) END,
    c.forecast_v,
    round(c.charged_v - c.forecast_v, 2),
    CASE
      WHEN c.charged_v = 0 THEN 'not_priced'
      WHEN c.status IN ('completed', 'shipped') THEN
        CASE WHEN c.charged_v - (c.used_cost + c.labour_v + c.ship_v + c.overhead_v) >= 0 THEN 'profit' ELSE 'loss' END
      ELSE CASE WHEN c.charged_v - c.forecast_v >= 0 THEN 'on_track' ELSE 'at_risk' END
    END,
    COALESCE(c.names_v, '{}')
  FROM costed c
  LEFT JOIN public.profiles cp ON cp.id = c.client_id
  ORDER BY COALESCE(c.received_at, c.created_at) DESC;
$$;
REVOKE ALL ON FUNCTION public.project_financials(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_financials(date, date) TO authenticated;

-- ─── 5. Restoring older backups ─────────────────────────────────────────────
-- Restore inserts only the columns a backup actually has, so columns added
-- since (amount_paid here) get their defaults instead of NULL. A paid invoice
-- from an older backup comes back paid, with no payment rows.
CREATE OR REPLACE FUNCTION public._backup_columns(_table text, _rows jsonb)
RETURNS text LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum)
  FROM pg_attribute a
  WHERE a.attrelid = ('public.' || quote_ident(_table))::regclass
    AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    AND (jsonb_typeof(_rows -> 0) IS DISTINCT FROM 'object' OR (_rows -> 0) ? a.attname)
$$;
REVOKE ALL ON FUNCTION public._backup_columns(text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.restore_workshop_data(_data jsonb, _caller uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _t text;
  _cols text;
  _set text;
  _replace text[] := '{}';
  _counts jsonb := '{}';
  _n bigint;
BEGIN
  -- A SET statement (not set_config) is what Supabase lets the postgres role run.
  SET LOCAL session_replication_role = replica;

  -- Everything operational, plus whatever setup the backup carries.
  FOREACH _t IN ARRAY public.workshop_setup_tables() LOOP
    IF _data ? _t THEN _replace := _replace || _t; END IF;
  END LOOP;
  _replace := _replace || public.workshop_data_tables();

  -- Cascades are triggers too, so clear dependants by hand.
  IF 'broadcasts' = ANY (_replace) THEN DELETE FROM public.dismissed_broadcasts WHERE true; END IF;
  IF 'system_notices' = ANY (_replace) THEN DELETE FROM public.dismissed_notices WHERE true; END IF;
  FOREACH _t IN ARRAY _replace LOOP
    -- "WHERE true": API connections refuse a DELETE with no WHERE clause.
    EXECUTE format('DELETE FROM public.%I WHERE true', _t);
  END LOOP;

  FOREACH _t IN ARRAY _replace LOOP
    _cols := public._backup_columns(_t, _data -> _t);
    EXECUTE format(
      'INSERT INTO public.%1$I (%2$s) OVERRIDING SYSTEM VALUE SELECT %2$s FROM jsonb_populate_recordset(NULL::public.%1$I, $1)',
      _t, _cols
    ) USING COALESCE(_data -> _t, '[]'::jsonb);
    GET DIAGNOSTICS _n = ROW_COUNT;
    _counts := _counts || jsonb_build_object(_t, _n);
    PERFORM public._sync_identity(_t);
  END LOOP;

  -- People: only those who still have an account.
  _cols := public._backup_columns('profiles', _data -> 'profiles');
  SELECT string_agg(format('%1$s = EXCLUDED.%1$s', c), ', ') INTO _set
  FROM unnest(string_to_array(_cols, ', ')) c WHERE c <> 'id';
  EXECUTE format(
    'INSERT INTO public.profiles (%1$s) SELECT %1$s FROM jsonb_populate_recordset(NULL::public.profiles, $1) r
     WHERE r.id IN (SELECT id FROM auth.users) ON CONFLICT (id) DO UPDATE SET %2$s',
    _cols, _set
  ) USING COALESCE(_data -> 'profiles', '[]'::jsonb);
  GET DIAGNOSTICS _n = ROW_COUNT;
  _counts := _counts || jsonb_build_object('profiles', _n);

  -- Roles: take the backup's roles for those people, but never change the
  -- caller's, so the admin running the restore can't lock themselves out.
  IF _data ? 'user_roles' THEN
    CREATE TEMP TABLE _restore_roles ON COMMIT DROP AS
      SELECT * FROM jsonb_populate_recordset(NULL::public.user_roles, _data -> 'user_roles') r
      WHERE r.user_id IN (SELECT id FROM auth.users) AND r.user_id IS DISTINCT FROM _caller;
    DELETE FROM public.user_roles WHERE user_id IN (SELECT user_id FROM _restore_roles);
    _cols := public._backup_columns('user_roles', _data -> 'user_roles');
    EXECUTE format('INSERT INTO public.user_roles (%1$s) SELECT %1$s FROM _restore_roles ON CONFLICT DO NOTHING', _cols);
    GET DIAGNOSTICS _n = ROW_COUNT;
    _counts := _counts || jsonb_build_object('user_roles', _n);
  END IF;

  PERFORM public._assert_references_intact();
  RETURN _counts;
END;
$$;
REVOKE ALL ON FUNCTION public.restore_workshop_data(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_workshop_data(jsonb, uuid) TO service_role;
