-- Invoice correctness (back-office audit BO7, BO9, BO11, BO13).
--
-- 1. Payment terms: a workshop setting, and a due date filled in when an
--    invoice is sent without one (BO7).
-- 2. Workshop-wide how-to-pay text and VAT number. New invoices copy the
--    how-to-pay text; signed-in users can read the VAT number and default tax
--    rate so the invoice form and PDF can use them (BO11).
-- 3. Status changes follow a fixed path and leave a trail in invoice_events.
--    Un-paying needs a reason. Only drafts can be deleted; sent invoices are
--    cancelled instead, which voids them in the accounting system (BO9).
-- 4. save_invoice: replaces an invoice's lines and recomputes its totals in one
--    transaction, so a failed save can't leave an invoice with no lines (BO13).

-- ─── 1 and 2. Workshop settings ─────────────────────────────────────────────

ALTER TABLE public.workshop_settings
  ADD COLUMN IF NOT EXISTS payment_terms_days integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS vat_number text,
  ADD COLUMN IF NOT EXISTS default_payment_instructions text;
ALTER TABLE public.workshop_settings DROP CONSTRAINT IF EXISTS workshop_settings_payment_terms_days_check;
ALTER TABLE public.workshop_settings ADD CONSTRAINT workshop_settings_payment_terms_days_check
  CHECK (payment_terms_days BETWEEN 0 AND 365);

-- Same columns as before, plus the default tax rate and VAT number for anyone
-- signed in (billing staff raise invoices; clients download the PDF).
DROP VIEW IF EXISTS public.workshop_settings_public;
DROP FUNCTION IF EXISTS public.get_public_workshop_settings();
CREATE FUNCTION public.get_public_workshop_settings()
RETURNS TABLE (
  id integer, workshop_name text, logo_url text, login_image_url text, currency text, vapid_public_key text,
  brand_primary_hsl text, brand_accent_hsl text, enabled_currencies text[], address text, phone text,
  contact_email text, industry text, default_tax_rate numeric, vat_number text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ws.id, ws.workshop_name, ws.logo_url, ws.login_image_url, ws.currency,
    (SELECT wac.vapid_public_key FROM public.workshop_admin_contacts wac WHERE wac.id = 1),
    ws.brand_primary_hsl, ws.brand_accent_hsl, ws.enabled_currencies,
    CASE WHEN auth.uid() IS NOT NULL THEN ws.address END,
    CASE WHEN auth.uid() IS NOT NULL THEN ws.phone END,
    CASE WHEN auth.uid() IS NOT NULL THEN ws.contact_email END,
    ws.industry,
    CASE WHEN auth.uid() IS NOT NULL THEN ws.default_tax_rate END,
    CASE WHEN auth.uid() IS NOT NULL THEN ws.vat_number END
  FROM public.workshop_settings ws
  WHERE ws.id = 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_workshop_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_workshop_settings() TO anon, authenticated;
CREATE VIEW public.workshop_settings_public WITH (security_invoker = true) AS
  SELECT * FROM public.get_public_workshop_settings();
GRANT SELECT ON public.workshop_settings_public TO anon, authenticated;

-- New invoices get the workshop's how-to-pay text. An invoice sent with no due
-- date gets one from the payment terms, counted from the day it's sent.
CREATE OR REPLACE FUNCTION public.invoice_fill_defaults()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _terms integer;
  _how_to_pay text;
BEGIN
  SELECT payment_terms_days, NULLIF(trim(default_payment_instructions), '')
    INTO _terms, _how_to_pay
    FROM public.workshop_settings WHERE id = 1;
  IF TG_OP = 'INSERT' AND NULLIF(trim(NEW.payment_instructions), '') IS NULL THEN
    NEW.payment_instructions := _how_to_pay;
  END IF;
  IF NEW.due_date IS NULL AND NEW.status = 'sent' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN
    NEW.due_date := (now() AT TIME ZONE 'Europe/London')::date + COALESCE(_terms, 30);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoice_fill_defaults() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS invoice_fill_defaults ON public.invoices;
CREATE TRIGGER invoice_fill_defaults BEFORE INSERT OR UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_fill_defaults();

-- ─── 3. Status changes and their trail ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.invoice_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  reason text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_events_invoice_idx ON public.invoice_events (invoice_id, created_at);

-- Billing reads the trail. Only the status trigger writes it.
ALTER TABLE public.invoice_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_events FROM anon, authenticated;
GRANT SELECT ON public.invoice_events TO authenticated;

DROP POLICY IF EXISTS "Billing reads invoice history" ON public.invoice_events;
CREATE POLICY "Billing reads invoice history" ON public.invoice_events
  FOR SELECT TO authenticated USING ((SELECT public.can_bill(auth.uid())));

DROP POLICY IF EXISTS "Session must have passed 2FA" ON public.invoice_events;
CREATE POLICY "Session must have passed 2FA" ON public.invoice_events AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.session_verified())) WITH CHECK ((SELECT public.session_verified()));

-- The moves an invoice can make. Keep in step with nextInvoiceStatuses in
-- src/lib/invoiceStatus.ts. Nothing goes back to draft, and cancelled is final.
CREATE OR REPLACE FUNCTION public.invoice_status_move_allowed(_from text, _to text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE _from
    WHEN 'draft'   THEN _to IN ('sent', 'paid', 'cancelled')
    WHEN 'sent'    THEN _to IN ('overdue', 'paid', 'cancelled')
    WHEN 'overdue' THEN _to IN ('sent', 'paid', 'cancelled')
    WHEN 'paid'    THEN _to IN ('sent', 'overdue')
    ELSE false
  END
$$;
REVOKE EXECUTE ON FUNCTION public.invoice_status_move_allowed(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invoice_status_move_allowed(text, text) TO authenticated;

-- Every status change: check the move, keep paid_at honest, write the trail.
-- Un-paying needs a reason (set by set_invoice_status) and forgets the payment
-- recorded in the accounting system, so a later payment is sent again.
CREATE OR REPLACE FUNCTION public.invoice_status_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _reason text := NULLIF(trim(COALESCE(current_setting('app.invoice_status_reason', true), '')), '');
  _source text := NULLIF(current_setting('app.accounting_source', true), '');
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NOT public.invoice_status_move_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'An invoice can''t go from % to %', OLD.status, NEW.status USING ERRCODE = '22023';
  END IF;
  IF OLD.status = 'paid' THEN
    IF _reason IS NULL THEN
      RAISE EXCEPTION 'Say why this invoice is no longer paid' USING ERRCODE = '22023';
    END IF;
    NEW.paid_at := NULL;
    DELETE FROM public.accounting_links WHERE entity_type = 'payment' AND local_id = NEW.id;
  END IF;
  IF NEW.status = 'paid' AND NEW.paid_at IS NULL THEN NEW.paid_at := now(); END IF;

  INSERT INTO public.invoice_events (invoice_id, from_status, to_status, reason, actor_id)
  VALUES (NEW.id, OLD.status, NEW.status,
          left(COALESCE(_reason, CASE WHEN _source IS NOT NULL THEN 'Recorded in ' || _source END), 1000),
          auth.uid());
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoice_status_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS invoice_status_guard ON public.invoices;
CREATE TRIGGER invoice_status_guard BEFORE UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_status_guard();

-- Change an invoice's status, with a reason when one is needed.
CREATE OR REPLACE FUNCTION public.set_invoice_status(_invoice_id uuid, _status text, _reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.can_bill(auth.uid()) THEN
    RAISE EXCEPTION 'You can''t change invoices' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.invoice_status_reason', COALESCE(_reason, ''), true);
  UPDATE public.invoices SET status = _status, updated_at = now() WHERE id = _invoice_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM set_config('app.invoice_status_reason', '', true);
END;
$$;
REVOKE ALL ON FUNCTION public.set_invoice_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_invoice_status(uuid, text, text) TO authenticated;

-- Only drafts can be deleted (and the sample data, which Settings clears).
-- A sent invoice may be in the client's hands or the accounting system: cancel it.
DROP POLICY IF EXISTS "Only draft invoices can be deleted" ON public.invoices;
CREATE POLICY "Only draft invoices can be deleted" ON public.invoices AS RESTRICTIVE FOR DELETE TO authenticated
  USING (status = 'draft' OR invoice_number LIKE 'DEMO-%');

-- ─── 4. Saving an invoice in one go ─────────────────────────────────────────

-- _header: due_date, tax_rate, notes, discount_type, discount_value,
-- discount_reason, stripe_payment_url, payment_instructions.
-- _items: [{description, quantity, unit_price}].
-- A draft gets everything, with its lines replaced and totals worked out here.
-- A sent invoice only takes the payment link and how-to-pay text.
CREATE OR REPLACE FUNCTION public.save_invoice(_invoice_id uuid, _header jsonb, _items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _status text;
  _rate numeric := COALESCE(NULLIF(_header->>'tax_rate', '')::numeric, 0);
  _dtype text := NULLIF(_header->>'discount_type', '');
  _dvalue numeric := COALESCE(NULLIF(_header->>'discount_value', '')::numeric, 0);
  _subtotal numeric;
  _discount numeric := 0;
  _tax numeric;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.can_bill(auth.uid()) THEN
    RAISE EXCEPTION 'You can''t change invoices' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO _status FROM public.invoices WHERE id = _invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002'; END IF;

  UPDATE public.invoices SET
    stripe_payment_url = NULLIF(trim(_header->>'stripe_payment_url'), ''),
    payment_instructions = NULLIF(trim(_header->>'payment_instructions'), ''),
    updated_at = now()
  WHERE id = _invoice_id;
  IF _status <> 'draft' THEN RETURN; END IF;

  IF jsonb_typeof(_items) IS DISTINCT FROM 'array' OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(_items) e WHERE trim(COALESCE(e->>'description', '')) <> ''
  ) THEN
    RAISE EXCEPTION 'Add at least one line item' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(_items) e
    WHERE trim(COALESCE(e->>'description', '')) <> ''
      AND (COALESCE((e->>'quantity')::numeric, 0) <= 0 OR COALESCE((e->>'unit_price')::numeric, 0) < 0)
  ) THEN
    RAISE EXCEPTION 'Each line needs a quantity above 0 and a price of 0 or more' USING ERRCODE = '22023';
  END IF;
  IF _rate < 0 OR _rate > 100 THEN RAISE EXCEPTION 'Tax must be between 0 and 100%%' USING ERRCODE = '22023'; END IF;
  IF _dtype IS NOT NULL AND _dtype NOT IN ('percent', 'amount') THEN
    RAISE EXCEPTION 'Unknown discount type' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.invoice_items WHERE invoice_id = _invoice_id;
  INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, total)
  SELECT _invoice_id, trim(e->>'description'), (e->>'quantity')::numeric, (e->>'unit_price')::numeric,
         round((e->>'quantity')::numeric * (e->>'unit_price')::numeric, 2)
  FROM jsonb_array_elements(_items) WITH ORDINALITY AS t(e, n)
  WHERE trim(COALESCE(e->>'description', '')) <> ''
  ORDER BY n;

  -- Same arithmetic as src/lib/invoiceTotals.ts: discount off the subtotal, then tax.
  SELECT round(COALESCE(sum(quantity * unit_price), 0), 2) INTO _subtotal
    FROM public.invoice_items WHERE invoice_id = _invoice_id;
  IF _dtype IS NOT NULL AND _dvalue > 0 AND _subtotal > 0 THEN
    _discount := CASE _dtype
      WHEN 'percent' THEN round(_subtotal * LEAST(_dvalue, 100) / 100, 2)
      ELSE round(LEAST(_dvalue, _subtotal), 2)
    END;
  END IF;
  _tax := round((_subtotal - _discount) * _rate / 100, 2);

  UPDATE public.invoices SET
    subtotal = _subtotal,
    tax_rate = _rate,
    tax_amount = _tax,
    total = _subtotal - _discount + _tax,
    discount_type = CASE WHEN _discount > 0 THEN _dtype END,
    discount_value = CASE WHEN _discount > 0 THEN _dvalue ELSE 0 END,
    discount_amount = _discount,
    discount_reason = CASE WHEN _discount > 0 THEN NULLIF(trim(_header->>'discount_reason'), '') END,
    due_date = NULLIF(_header->>'due_date', '')::date,
    notes = NULLIF(trim(_header->>'notes'), '')
  WHERE id = _invoice_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_invoice(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_invoice(uuid, jsonb, jsonb) TO authenticated;
