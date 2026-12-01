// Emails the client a receipt when an invoice becomes paid, however that happened
// (the invoice page, the list, or the accounting sync). Called by the database
// (public.invoice_paid_receipt, through pg_net) with the automation secret.
// The outcome is written to the invoice's history so billing can see it.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isServiceCall, safeEqual } from "../_shared/session.ts";
import { paymentReceiptEmail } from "../_shared/receipt.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const AUTOMATION_SECRET = Deno.env.get("AUTOMATION_SECRET") ?? "";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

serve(async (req) => {
  const auth = req.headers.get("Authorization");
  const fromDb = !!AUTOMATION_SECRET && !!auth && safeEqual(auth, `Bearer ${AUTOMATION_SECRET}`);
  if (!fromDb && !isServiceCall(auth)) return json({ error: "Unauthorized" }, 401);

  const { invoice_id } = await req.json().catch(() => ({}));
  if (typeof invoice_id !== "string") return json({ error: "invoice_id is required" }, 400);

  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const note = (reason: string) =>
    db.from("invoice_events").insert({ invoice_id, kind: "receipt", reason: reason.slice(0, 1000) });

  const { data: inv } = await db.from("invoices")
    .select("id, invoice_number, total, currency, paid_at, status, client_id").eq("id", invoice_id).maybeSingle();
  if (!inv || inv.status !== "paid" || !inv.client_id) return json({ ok: true, skipped: "not a paid client invoice" });

  const site = (Deno.env.get("PUBLIC_SITE_URL") || "").replace(/\/$/, "");
  if (!site) {
    await note("Receipt not sent: the site address isn't set up.");
    return json({ ok: true, skipped: "PUBLIC_SITE_URL not set" });
  }

  const paidOn = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Europe/London" })
    .format(new Date(inv.paid_at ?? Date.now()));
  const { subject, html } = paymentReceiptEmail({
    number: inv.invoice_number, total: Number(inv.total), currency: inv.currency, paidOn, link: `${site}/invoices/${inv.id}`,
  });

  let outcome: string;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/send-email`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ to_user_id: inv.client_id, subject, html }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body?.skipped === "email_notifications_disabled") outcome = "Receipt not sent: email is off in Settings.";
    else if (res.ok && body?.skipped) outcome = `Receipt not sent: ${body.skipped}.`;
    else if (res.ok) outcome = "Receipt emailed to the client.";
    else outcome = `Receipt failed: ${body?.error ?? `HTTP ${res.status}`}`;
  } catch (e) {
    outcome = `Receipt failed: ${(e as Error)?.message ?? e}`;
  }
  await note(outcome);
  return json({ ok: true, outcome });
});
