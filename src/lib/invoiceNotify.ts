import { supabase } from "@/integrations/supabase/client";
import { emailOutcome, emailOutcomeNote, invoiceSentEmailHtml, sendEmail, type EmailOutcome } from "@/lib/email";

/** send-email's invoice_sent mode: the server checks who may send it and writes the email from the invoice. */
async function sendInvoiceSentEmail(invoiceId: string): Promise<EmailOutcome> {
  try {
    const { data, error } = await supabase.functions.invoke("send-email", { body: { mode: "invoice_sent", invoice_id: invoiceId } });
    return emailOutcome(data, error);
  } catch {
    return "failed";
  }
}

export type InvoiceToNotify = { id: string; client_id: string; invoice_number: string; total: number; currency: string | null };

/**
 * Tells a client about an invoice: in-app, then email (send-email, which respects the email
 * setting), then push (best-effort, 12s timeout so the caller never hangs). skipEmail when the
 * connected accounting system emails the invoice itself. Used by "Send to client" and
 * "Remind client" on the invoice page, and by callout sign-off. serverEmail: send-email writes
 * the invoice email itself (mode invoice_sent), for people who may only send that one email
 * (the crew at sign-off).
 */
export async function notifyClientOfInvoice(invoice: InvoiceToNotify, title: string, body: string, skipEmail = false, serverEmail = false) {
  const link = `/invoices/${invoice.id}`;

  let inAppOk = false;
  try {
    const { error } = await supabase.from("notifications").insert({ user_id: invoice.client_id, title, message: body, link, read: false });
    inAppOk = !error;
  } catch {
    /* ignore */
  }

  const email: EmailOutcome | null = skipEmail
    ? null
    : serverEmail
      ? await sendInvoiceSentEmail(invoice.id)
      : await sendEmail({
        to_user_id: invoice.client_id,
        subject: title,
        html: invoiceSentEmailHtml(invoice.invoice_number, Number(invoice.total) || 0, invoice.currency || "USD", `${window.location.origin}${link}`),
      });

  let pushSent = 0;
  try {
    const pushPromise = supabase.functions.invoke("send-push", { body: { user_ids: [invoice.client_id], title, body, url: link } });
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 12000));
    const res = (await Promise.race([pushPromise, timeout])) as { error?: unknown; data?: { sent?: number } } | undefined;
    if (!res?.error) pushSent = res?.data?.sent ?? 0;
  } catch {
    /* timeout or function error */
  }

  const channels: string[] = [];
  if (inAppOk) channels.push("in-app");
  if (email === "sent") channels.push("email");
  if (pushSent > 0) channels.push(`push (${pushSent})`);
  return { channels, emailNote: email ? emailOutcomeNote(email) : "" };
}

/** The toast after notifying: what went, and why email didn't if it didn't. `later` is added on success. */
export function notifyOutcomeMessage(r: { channels: string[]; emailNote: string }, later = ""): { tone: "error" | "warning" | "success"; text: string } {
  if (r.channels.length === 0) return { tone: "error", text: `Couldn't notify the client. ${r.emailNote || "Please try again."}` };
  if (r.emailNote) return { tone: "warning", text: `Client notified via ${r.channels.join(", ")}. ${r.emailNote}` };
  return { tone: "success", text: `Client notified via ${r.channels.join(", ")}.${later}` };
}
