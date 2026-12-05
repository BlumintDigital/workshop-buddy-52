// Emails to a client, written by send-email from database rows (the caller sends only an id).
// Pure and import-free beyond the layout, so Vitest can test them (src/test/clientEmails.test.ts).
import { escapeHtml, wrapEmail } from "./emailLayout.ts";
import { formatDay } from "./reminders.ts";

export interface ClientEmail { subject: string; html: string }

/** Project stage names as staff see them, keyed by stored status. src/lib/projects.ts re-exports this. */
export const PROJECT_STATUS_LABEL: Record<string, string> = {
  received: "Received",
  evaluation: "Checking",
  quote: "Quote sent",
  pending: "Approved",
  in_progress: "In progress",
  review: "Quality check",
  completed: "Ready to ship",
  shipped: "Shipped",
  cancelled: "Closed",
};

/**
 * The stages a client sees, in order, with the stored statuses in each. One list for the status
 * pill, the home progress bar, the project tracker and the emails. Approved and the quality check
 * are internal steps, so a client sees them as "Being worked on".
 */
export const CLIENT_STAGES: { key: string; label: string; statuses: string[] }[] = [
  { key: "received", label: "Received", statuses: ["received"] },
  { key: "checking", label: "Checking", statuses: ["evaluation"] },
  { key: "quote", label: "Quote sent", statuses: ["quote"] },
  { key: "in_progress", label: "Being worked on", statuses: ["pending", "in_progress", "review"] },
  { key: "ready", label: "Ready", statuses: ["completed"] },
  { key: "shipped", label: "Collected or delivered", statuses: ["shipped"] },
];

/** A callout has no "Ready" step: it ends when the customer signs off. */
export function clientStages(callout = false): typeof CLIENT_STAGES {
  if (!callout) return CLIENT_STAGES;
  return CLIENT_STAGES.filter((s) => s.key !== "ready").map((s) =>
    s.key === "shipped" ? { ...s, label: "Signed off", statuses: ["completed", "shipped"] } : s,
  );
}

/** A stored status in the client's words, e.g. "review" → "Being worked on". */
export function clientStatusLabel(status: string, callout = false): string {
  if (status === "cancelled") return "Closed";
  return clientStages(callout).find((s) => s.statuses.includes(status))?.label ?? status.replace(/_/g, " ");
}

const label = (p: { ref?: string | null; title: string }) => (p.ref ? `${p.ref} · ${p.title}` : p.title);

/** A project moved stage. The quote stage gets the "quote ready" email. */
export function projectStatusEmail(p: { ref?: string | null; title: string; status: string; is_callout?: boolean | null }, link: string): ClientEmail {
  const name = label(p);
  if (p.status === "quote") {
    return {
      subject: `Quote ready: ${name}`,
      html: wrapEmail({
        preheader: `A quote is ready for "${name}".`,
        eyebrow: "Quote ready",
        headline: "Your quote is ready to review",
        bodyHtml: `We've prepared a quote for <strong>${escapeHtml(name)}</strong>. Review the line items in your portal and approve or request changes when you're ready.`,
        ctaLabel: "Review quote",
        ctaUrl: link,
        footnoteHtml: `You can <strong>download a PDF copy</strong> from the quote page in the portal at any time.`,
      }),
    };
  }
  const status = clientStatusLabel(p.status, !!p.is_callout);
  return {
    subject: `Project update: ${name}`,
    html: wrapEmail({
      preheader: `Your project "${name}" is now ${status}.`,
      eyebrow: "Project update",
      headline: "Your project status has been updated",
      bodyHtml: `Your project <strong>${escapeHtml(name)}</strong> is now marked as <strong style="color:#3f6b52">${escapeHtml(status)}</strong>. Open the portal to see the latest details and any attached files.`,
      ctaLabel: "View project in portal",
      ctaUrl: link,
    }),
  };
}

/** Shipping told the client it's ready; `message` is the one saved with that notice. */
export function readyToShipEmail(p: { ref?: string | null; title: string }, link: string, message?: string | null): ClientEmail {
  const name = label(p);
  const note = message?.trim();
  return {
    subject: `Ready: ${name}`,
    html: wrapEmail({
      preheader: `${name} is ready.`,
      eyebrow: "Ready for you",
      headline: "Your item is ready",
      bodyHtml: `<strong>${escapeHtml(name)}</strong> has passed its final checks. Tell us whether you'll collect it or want it delivered.${note ? `<br><br>${escapeHtml(note)}` : ""}`,
      ctaLabel: "Choose collection or delivery",
      ctaUrl: link,
    }),
  };
}

/** Shipping recorded the hand-over, from the shipment row. */
export function shippedEmail(
  p: { ref?: string | null; title: string },
  s: { method: string | null; collector_name?: string | null; carrier?: string | null; tracking_number?: string | null },
  link: string,
): ClientEmail {
  const name = label(p);
  const pickup = s.method !== "courier";
  const detail = pickup
    ? (s.collector_name?.trim() ? `Collected by ${s.collector_name.trim()}` : "")
    : [s.carrier?.trim(), s.tracking_number?.trim() && `Tracking number ${s.tracking_number.trim()}`].filter(Boolean).join(" · ");
  return {
    subject: `${pickup ? "Collected" : "On its way"}: ${name}`,
    html: wrapEmail({
      preheader: `${name} ${pickup ? "has been collected" : "is on its way"}.`,
      eyebrow: pickup ? "Collected" : "On its way",
      headline: pickup ? "Your item has been collected" : "Your item is on its way",
      bodyHtml: `<strong>${escapeHtml(name)}</strong> ${pickup ? "has been collected from the workshop" : "has been sent by courier"}.${detail ? `<br><br>${escapeHtml(detail)}` : ""}`,
      ctaLabel: "View project in portal",
      ctaUrl: link,
    }),
  };
}

type Appointment = { title: string; appointment_date: string; appointment_time: string };

/** The workshop confirmed or cancelled a booking. Other statuses send nothing (null). */
export function appointmentEmail(a: Appointment & { status: string }): ClientEmail | null {
  const date = formatDay(a.appointment_date);
  const time = String(a.appointment_time).slice(0, 5);
  if (a.status === "confirmed") {
    return {
      subject: `Booking confirmed: ${a.title}`,
      html: wrapEmail({
        preheader: `Confirmed: ${a.title} on ${date} at ${time}.`,
        eyebrow: "Appointment confirmed",
        headline: "Your appointment is confirmed",
        bodyHtml: `<strong>${escapeHtml(a.title)}</strong> is locked in.<br/><br/>
      <table role="presentation" cellpadding="0" cellspacing="0" style="background:#f4f6f4;border-radius:10px;padding:14px 18px;margin-top:6px">
        <tr><td style="color:#3f6b52;font-size:13px;font-weight:600">📅 Date</td><td style="padding-left:18px;color:#0f172a;font-weight:500">${escapeHtml(date)}</td></tr>
        <tr><td style="color:#3f6b52;font-size:13px;font-weight:600;padding-top:6px">🕐 Time</td><td style="padding-left:18px;color:#0f172a;font-weight:500;padding-top:6px">${escapeHtml(time)}</td></tr>
      </table>`,
        footnoteHtml: `Need to reschedule? Please contact us at least 24 hours in advance.`,
      }),
    };
  }
  if (a.status === "cancelled") {
    return {
      subject: `Booking cancelled: ${a.title}`,
      html: wrapEmail({
        preheader: `Cancelled: ${a.title} on ${date} at ${time}.`,
        eyebrow: "Booking cancelled",
        headline: "Your booking has been cancelled",
        bodyHtml: `<strong>${escapeHtml(a.title)}</strong> on ${escapeHtml(date)} at ${escapeHtml(time)} has been cancelled by the workshop. If you still need it, book another time in the portal or call us.`,
      }),
    };
  }
  return null;
}

/** Reception accepted a portal request and booked the drop-off (the appointment it made). */
export function requestApprovedEmail(a: Appointment, link: string): ClientEmail {
  const date = formatDay(a.appointment_date);
  const time = String(a.appointment_time).slice(0, 5);
  return {
    subject: `Request accepted: ${a.title}`,
    html: wrapEmail({
      preheader: `Accepted: "${a.title}". Bring it in on ${date} at ${time}.`,
      eyebrow: "Request accepted",
      headline: "We can take it. Please bring it in",
      bodyHtml: `We've accepted your request <strong>${escapeHtml(a.title)}</strong>.<br/><br/>Please bring it to the workshop on <strong>${escapeHtml(date)}</strong> at <strong>${escapeHtml(time)}</strong>. If that doesn't suit you, call us and we'll find another time.`,
      ctaLabel: "View the booking",
      ctaUrl: link,
    }),
  };
}

/** A sent invoice; `reminder` only changes the subject. */
export function invoiceSentEmail(i: { invoice_number: string; total: number; currency: string | null }, link: string, reminder = false): ClientEmail {
  const amount = `${i.currency || "USD"} ${Number(i.total || 0).toFixed(2)}`;
  return {
    subject: `Invoice ${i.invoice_number}${reminder ? " reminder" : ""}`,
    html: wrapEmail({
      preheader: `Invoice ${i.invoice_number} for ${amount} is ready.`,
      eyebrow: `Invoice ${i.invoice_number}`,
      headline: "You have a new invoice",
      bodyHtml: `An invoice for <strong style="color:#0f172a;font-size:18px">${escapeHtml(amount)}</strong> has been issued for you. Open it in the portal to review the breakdown, settle payment, and download the PDF.`,
      ctaLabel: "View invoice in portal",
      ctaUrl: link,
      footnoteHtml: `Inside the portal you can <strong>download a PDF copy</strong> of this invoice for your records.`,
    }),
  };
}

/**
 * Who gets a quote email (Send to client, and automatic quote reminders): a registered client's
 * own account email; the walk-in address only when the project has no registered client.
 */
export function quoteRecipient(o: { clientId?: string | null; clientEmail?: string | null; walkInEmail?: string | null }): string {
  return ((o.clientId ? o.clientEmail : o.walkInEmail) ?? "").trim();
}
