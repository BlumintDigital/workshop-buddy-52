-- Invoice correctness (back-office audit BO7, BO9, BO11, BO12, BO13).
--
-- 1. Payment terms: a workshop setting, and a due date filled in when an
--    invoice is sent without one (BO7).
-- 2. Workshop-wide how-to-pay text and VAT number. New invoices copy the
--    how-to-pay text; signed-in users can read the VAT number and default tax
--    rate so the invoice form and PDF can use them (BO11).
-- 3. Status changes follow a fixed path and leave a trail in invoice_events.
--    Un-paying needs a reason and takes the payment back out of the connected
--    accounting system. Sent invoices can't be deleted or edited directly;
--    they change only through the functions below (BO9).
-- 4. A receipt email goes to the client whenever an invoice becomes paid (BO12).
-- 5. save_invoice: replaces a draft's lines and recomputes its totals in one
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

-- Sample invoices (Settings → demo data) are marked when they're made, so
-- clearing them can never reach a real invoice.
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
UPDATE public.invoices SET is_demo = true WHERE invoice_number LIKE 'DEMO-%' AND NOT is_demo;

-- New invoices get the workshop's how-to-pay text. An invoice sent with no due
-- date gets one from the payment terms, counted from the day it's sent.
-- is_demo is set when an invoice is made and never changes.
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
  IF TG_OP = 'UPDATE' THEN NEW.is_demo := OLD.is_demo; END IF;
  -- Only an admin (Settings → demo data) or the server (no signed-in user:
  -- service role, migrations) can make a sample invoice.
  IF TG_OP = 'INSERT' AND NEW.is_demo AND auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    NEW.is_demo := false;
  END IF;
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
CREATE TRIGGER invoice_fill_defaults BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_fill_defaults();

-- Sent invoices that never got a due date: due from when they were made, plus
-- the terms. Not echoed to the accounting system, which keeps its own date.
DO $$
DECLARE _p text := public.accounting_active_provider();
BEGIN
  IF _p IS NOT NULL THEN PERFORM set_config('app.accounting_source', _p, true); END IF;
  UPDATE public.invoices i
    SET due_date = (i.created_at AT TIME ZONE 'Europe/London')::date
                   + COALESCE((SELECT payment_terms_days FROM public.workshop_settings WHERE id = 1), 30)
    WHERE i.status IN ('sent', 'overdue') AND i.due_date IS NULL;
  PERFORM set_config('app.accounting_source', '', true);
END $$;

-- ─── 3. Status changes and their trail ──────────────────────────────────────

-- kind 'status': a status change. kind 'receipt': what happened to the receipt email.
-- source: the accounting system, when the change came from there.
-- actor_id has no foreign key, like project_events, so a backup restores even
-- when the person who acted has since left.
CREATE TABLE IF NOT EXISTS public.invoice_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'status' CHECK (kind IN ('status', 'receipt')),
  from_status text,
  to_status text,
  reason text,
  source text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_events_invoice_idx ON public.invoice_events (invoice_id, created_at);

-- Billing reads the trail. Only the triggers and the receipt function write it.
ALTER TABLE public.invoice_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_events FROM anon, authenticated;
GRANT SELECT ON public.invoice_events TO authenticated;

DROP POLICY IF EXISTS "Billing reads invoice history" ON public.invoice_events;
CREATE POLICY "Billing reads invoice history" ON public.invoice_events
  FOR SELECT TO authenticated USING ((SELECT public.can_bill(auth.uid())));

DROP POLICY IF EXISTS "Session must have passed 2FA" ON public.invoice_events;
CREATE POLICY "Session must have passed 2FA" ON public.invoice_events AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.session_verified())) WITH CHECK ((SELECT public.session_verified()));

-- Reset, backup and restore cover the history. Same list as before, with
-- invoice_events after invoices (parents before children).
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
    'invoices', 'invoice_events', 'invoice_items', 'invoice_pdf_versions', 'inventory_transactions',
    'appointments', 'notifications', 'bug_reports',
    'accounting_links', 'accounting_queue'
  ]::text[]
$$;
REVOKE ALL ON FUNCTION public.workshop_data_tables() FROM PUBLIC, anon, authenticated;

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

-- The accounting queue learns one more job: take back a payment.
ALTER TABLE public.accounting_queue DROP CONSTRAINT IF EXISTS accounting_queue_action_check;
ALTER TABLE public.accounting_queue ADD CONSTRAINT accounting_queue_action_check
  CHECK (action IN ('upsert', 'void', 'payment', 'pull', 'unpay'));

-- Every status change: check the move, keep paid_at honest, write the trail.
-- Un-paying needs a reason (set by set_invoice_status). It drops a payment not
-- yet sent to the accounting system, and queues removal of one already there.
CREATE OR REPLACE FUNCTION public.invoice_status_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _reason text := NULLIF(trim(COALESCE(current_setting('app.invoice_status_reason', true), '')), '');
  _source text := NULLIF(current_setting('app.accounting_source', true), '');
  _p text;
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
    _p := public.accounting_active_provider();
    IF _p IS NOT NULL THEN
      DELETE FROM public.accounting_queue
        WHERE provider = _p AND entity_type = 'invoice' AND local_id = NEW.id AND action = 'payment' AND status = 'queued';
      IF EXISTS (SELECT 1 FROM public.accounting_links WHERE provider = _p AND entity_type = 'payment' AND local_id = NEW.id) THEN
        PERFORM public.accounting_enqueue(_p, 'invoice', NEW.id, NULL, 'unpay');
      END IF;
    END IF;
  END IF;
  IF NEW.status = 'paid' AND NEW.paid_at IS NULL THEN NEW.paid_at := now(); END IF;

  INSERT INTO public.invoice_events (invoice_id, kind, from_status, to_status, reason, source, actor_id)
  VALUES (NEW.id, 'status', OLD.status, NEW.status, left(_reason, 1000), _source, auth.uid());
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoice_status_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS invoice_status_guard ON public.invoices;
CREATE TRIGGER invoice_status_guard BEFORE UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_status_guard();

-- A payment seen in the accounting system doesn't re-pay an invoice while
-- Shoplane is still taking its own payment back out of there (the job is
-- waiting, running or gave up, and the payment is still linked).
CREATE OR REPLACE FUNCTION public.accounting_mark_paid(_provider text, _invoice_id uuid, _paid_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  PERFORM set_config('app.accounting_source', _provider, true);
  UPDATE public.invoices SET status = 'paid', paid_at = COALESCE(_paid_at, now()), updated_at = now()
    WHERE id = _invoice_id AND status <> 'paid' AND status <> 'cancelled';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.accounting_mark_paid(text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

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

-- Once an invoice leaves draft, it and its lines change only through the
-- functions here (which run as the owner). Through the API, only drafts can be
-- edited or deleted, and only drafts can have their lines changed.
DROP POLICY IF EXISTS "Only draft invoices can be deleted" ON public.invoices;
CREATE POLICY "Only draft invoices can be deleted" ON public.invoices AS RESTRICTIVE FOR DELETE TO authenticated
  USING (status = 'draft');
DROP POLICY IF EXISTS "Only draft invoices can be edited" ON public.invoices;
CREATE POLICY "Only draft invoices can be edited" ON public.invoices AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (status = 'draft') WITH CHECK (status = 'draft');

DROP POLICY IF EXISTS "Lines are added to drafts only" ON public.invoice_items;
CREATE POLICY "Lines are added to drafts only" ON public.invoice_items AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_id AND (i.status = 'draft' OR i.is_demo)));
DROP POLICY IF EXISTS "Lines change on drafts only" ON public.invoice_items;
CREATE POLICY "Lines change on drafts only" ON public.invoice_items AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_id AND i.status = 'draft'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_id AND i.status = 'draft'));
DROP POLICY IF EXISTS "Lines are removed from drafts only" ON public.invoice_items;
CREATE POLICY "Lines are removed from drafts only" ON public.invoice_items AS RESTRICTIVE FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_id AND i.status = 'draft'));

-- Settings → demo data: clears the sample invoices, whatever their status.
CREATE OR REPLACE FUNCTION public.clear_demo_invoices()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _n integer;
BEGIN
  PERFORM public.assert_verified_session();
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an admin can clear the sample data' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.invoices WHERE is_demo;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END;
$$;
REVOKE ALL ON FUNCTION public.clear_demo_invoices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_demo_invoices() TO authenticated;

-- ─── 4. Receipt email ───────────────────────────────────────────────────────

-- When an invoice becomes paid, however that happened, ask the payment-receipt
-- function to email the client. It uses the same Vault config as automatic
-- reminders; without it, the history says the receipt wasn't sent.
CREATE OR REPLACE FUNCTION public.invoice_paid_receipt()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _url text;
  _secret text;
BEGIN
  IF to_regclass('vault.decrypted_secrets') IS NOT NULL AND to_regnamespace('net') IS NOT NULL THEN
    -- Dynamic SQL so this still compiles and runs where Vault or pg_net are absent.
    EXECUTE $q$SELECT max(decrypted_secret) FILTER (WHERE name = 'shoplane_project_url'),
                      max(decrypted_secret) FILTER (WHERE name = 'shoplane_automation_secret')
               FROM vault.decrypted_secrets
               WHERE name IN ('shoplane_project_url', 'shoplane_automation_secret')$q$
      INTO _url, _secret;
  END IF;
  IF COALESCE(_url, '') = '' OR COALESCE(_secret, '') = '' THEN
    INSERT INTO public.invoice_events (invoice_id, kind, reason)
    VALUES (NEW.id, 'receipt', 'Receipt not sent: automatic emails aren''t set up.');
    RETURN NULL;
  END IF;
  EXECUTE 'SELECT net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 30000)'
    USING rtrim(_url, '/') || '/functions/v1/payment-receipt',
          jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || _secret),
          jsonb_build_object('invoice_id', NEW.id);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A receipt must never stop a payment being recorded.
  INSERT INTO public.invoice_events (invoice_id, kind, reason)
  VALUES (NEW.id, 'receipt', left('Receipt not sent: ' || SQLERRM, 1000));
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invoice_paid_receipt() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS invoice_paid_receipt ON public.invoices;
CREATE TRIGGER invoice_paid_receipt AFTER UPDATE OF status ON public.invoices
  FOR EACH ROW WHEN (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NEW.client_id IS NOT NULL AND NOT NEW.is_demo)
  EXECUTE FUNCTION public.invoice_paid_receipt();

-- ─── 5. Saving an invoice in one go ─────────────────────────────────────────

-- A draft: _header holds due_date, tax_rate, notes, discount_type,
-- discount_value, discount_reason, stripe_payment_url, payment_instructions,
-- and _items its lines [{description, quantity, unit_price}]. The lines are
-- replaced and the totals worked out here.
-- Once sent: only stripe_payment_url and payment_instructions can change, and
-- _items must be null. Anything else is refused rather than dropped.
DROP FUNCTION IF EXISTS public.save_invoice(uuid, jsonb, jsonb);
CREATE FUNCTION public.save_invoice(_invoice_id uuid, _header jsonb, _items jsonb DEFAULT NULL)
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

  IF _status <> 'draft' AND (_items IS NOT NULL OR EXISTS (
    SELECT 1 FROM jsonb_object_keys(COALESCE(_header, '{}'::jsonb)) k
    WHERE k NOT IN ('stripe_payment_url', 'payment_instructions')
  )) THEN
    RAISE EXCEPTION 'This invoice has been sent, so only its payment link and how-to-pay text can change'
      USING ERRCODE = '22023';
  END IF;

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
