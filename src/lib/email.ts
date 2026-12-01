import { projectStatusLabel } from "@/lib/projects";
import { supabase } from "@/integrations/supabase/client";
import { escapeHtml, wrapEmail } from "../../supabase/functions/_shared/emailLayout";

export type EmailOutcome = "sent" | "skipped" | "failed";

/**
 * Send an email via the send-email Edge Function (Resend).
 * The function checks email_notifications_enabled server-side, so callers don't need to.
 * Never throws: it returns what happened, so callers can tell the user the truth.
 * "skipped" means email is turned off in Settings.
 *
 * Pass either `to` (direct address) or `to_user_id` (looked up server-side from auth.users).
 */
export async function sendEmail(opts: {
  to?: string;
  to_user_id?: string;
  subject: string;
  html: string;
}): Promise<EmailOutcome> {
  try {
    const { data, error } = await supabase.functions.invoke("send-email", { body: opts });
    return emailOutcome(data, error);
  } catch {
    return "failed";
  }
}

/**
 * Tells a callout's customer someone is on the way. The server checks the sender is going,
 * picks the recipient and writes the email. "no_email" when the customer has no email address.
 */
export async function sendOnMyWayEmail(jobId: string): Promise<EmailOutcome | "no_email"> {
  try {
    const { data, error } = await supabase.functions.invoke("send-email", { body: { mode: "on_my_way", job_id: jobId } });
    if (!error && (data as { skipped?: string } | null)?.skipped === "no_recipient") return "no_email";
    return emailOutcome(data, error);
  } catch {
    return "failed";
  }
}

/** Reads the send-email reply. An error, or a 200 with ok:false, means it didn't send. */
export function emailOutcome(data: unknown, error: unknown): EmailOutcome {
  if (error) return "failed";
  const d = (data ?? {}) as { ok?: boolean; skipped?: string };
  if (d.skipped) return "skipped";
  return d.ok ? "sent" : "failed";
}

/** A sentence for a toast when an email didn't go, or "" when it did. */
export function emailOutcomeNote(outcome: EmailOutcome): string {
  if (outcome === "skipped") return "No email went because email is off. An admin can turn it on in Settings, under Email.";
  if (outcome === "failed") return "The email didn't send.";
  return "";
}

// ── Email templates ──────────────────────────────────────────────

export function jobStatusEmailHtml(jobTitle: string, status: string, jobLink: string): string {
  const label = projectStatusLabel(status);
  return wrapEmail({
    preheader: `Your project "${jobTitle}" is now ${label}.`,
    eyebrow: "Project update",
    headline: "Your project status has been updated",
    bodyHtml: `Your project <strong>${escapeHtml(jobTitle)}</strong> is now marked as <strong style="color:#3f6b52">${escapeHtml(label)}</strong>. Open the portal to see the latest details and any attached files.`,
    ctaLabel: "View project in portal",
    ctaUrl: jobLink,
  });
}

export function quoteReadyEmailHtml(jobTitle: string, jobLink: string): string {
  return wrapEmail({
    preheader: `A quote is ready for "${jobTitle}".`,
    eyebrow: "Quote ready",
    headline: "Your quote is ready to review",
    bodyHtml: `We've prepared a quote for <strong>${escapeHtml(jobTitle)}</strong>. Review the line items in your portal and approve or request changes when you're ready.`,
    ctaLabel: "Review quote",
    ctaUrl: jobLink,
    footnoteHtml: `You can <strong>download a PDF copy</strong> from the quote page in the portal at any time.`,
  });
}

export function readyToShipEmailHtml(projectLabel: string, link: string, message?: string): string {
  return wrapEmail({
    preheader: `${projectLabel} is ready.`,
    eyebrow: "Ready for you",
    headline: "Your item is ready",
    bodyHtml: `<strong>${escapeHtml(projectLabel)}</strong> has passed its final checks. Tell us whether you'll collect it or want it delivered.${message ? `<br><br>${escapeHtml(message)}` : ""}`,
    ctaLabel: "Choose collection or delivery",
    ctaUrl: link,
  });
}

/** Sent when shipping records the hand-over: collected, or sent by courier. */
export function shippedEmailHtml(projectLabel: string, link: string, method: "pickup" | "courier", detail: string): string {
  const pickup = method === "pickup";
  return wrapEmail({
    preheader: `${projectLabel} ${pickup ? "has been collected" : "is on its way"}.`,
    eyebrow: pickup ? "Collected" : "On its way",
    headline: pickup ? "Your item has been collected" : "Your item is on its way",
    bodyHtml: `<strong>${escapeHtml(projectLabel)}</strong> ${pickup ? "has been collected from the workshop" : "has been sent by courier"}.<br><br>${escapeHtml(detail)}`,
    ctaLabel: "View project in portal",
    ctaUrl: link,
  });
}

export function appointmentConfirmedEmailHtml(title: string, date: string, time: string): string {
  return wrapEmail({
    preheader: `Confirmed: ${title} on ${date} at ${time}.`,
    eyebrow: "Appointment confirmed",
    headline: "Your appointment is confirmed",
    bodyHtml: `<strong>${escapeHtml(title)}</strong> is locked in.<br/><br/>
      <table role="presentation" cellpadding="0" cellspacing="0" style="background:#f4f6f4;border-radius:10px;padding:14px 18px;margin-top:6px">
        <tr><td style="color:#3f6b52;font-size:13px;font-weight:600">📅 Date</td><td style="padding-left:18px;color:#0f172a;font-weight:500">${escapeHtml(date)}</td></tr>
        <tr><td style="color:#3f6b52;font-size:13px;font-weight:600;padding-top:6px">🕐 Time</td><td style="padding-left:18px;color:#0f172a;font-weight:500;padding-top:6px">${escapeHtml(time)}</td></tr>
      </table>`,
    footnoteHtml: `Need to reschedule? Please contact us at least 24 hours in advance.`,
  });
}

export function appointmentCancelledEmailHtml(title: string, date: string, time: string): string {
  return wrapEmail({
    preheader: `Cancelled: ${title} on ${date} at ${time}.`,
    eyebrow: "Booking cancelled",
    headline: "Your booking has been cancelled",
    bodyHtml: `<strong>${escapeHtml(title)}</strong> on ${escapeHtml(date)} at ${escapeHtml(time)} has been cancelled by the workshop. If you still need it, book another time in the portal or call us.`,
  });
}

/** Emails the client when the workshop confirms or cancels their booking. Other changes send nothing. */
export function emailAppointmentStatus(a: { client_id: string; title: string; appointment_date: string; appointment_time: string }, status: string) {
  if (status !== "confirmed" && status !== "cancelled") return;
  const time = a.appointment_time.slice(0, 5);
  void sendEmail({
    to_user_id: a.client_id,
    subject: status === "confirmed" ? `Booking confirmed: ${a.title}` : `Booking cancelled: ${a.title}`,
    html: status === "confirmed" ? appointmentConfirmedEmailHtml(a.title, a.appointment_date, time) : appointmentCancelledEmailHtml(a.title, a.appointment_date, time),
  });
}

export function invoiceSentEmailHtml(invoiceNumber: string, total: number, currency: string, invoiceLink: string): string {
  const amount = `${escapeHtml(currency)} ${total.toFixed(2)}`;
  return wrapEmail({
    preheader: `Invoice ${invoiceNumber} for ${amount} is ready.`,
    eyebrow: `Invoice ${invoiceNumber}`,
    headline: "You have a new invoice",
    bodyHtml: `An invoice for <strong style="color:#0f172a;font-size:18px">${amount}</strong> has been issued for you. Open it in the portal to review the breakdown, settle payment, and download the PDF.`,
    ctaLabel: "View invoice in portal",
    ctaUrl: invoiceLink,
    footnoteHtml: `Inside the portal you can <strong>download a PDF copy</strong> of this invoice for your records.`,
  });
}

/** Sent when reception accepts a portal request and books the drop-off. */
export function requestApprovedEmailHtml(requestTitle: string, date: string, time: string, link: string): string {
  return wrapEmail({
    preheader: `Accepted: "${requestTitle}". Bring it in on ${date} at ${time}.`,
    eyebrow: "Request accepted",
    headline: "We can take it. Please bring it in",
    bodyHtml: `We've accepted your request <strong>${escapeHtml(requestTitle)}</strong>.<br/><br/>Please bring it to the workshop on <strong>${escapeHtml(date)}</strong> at <strong>${escapeHtml(time)}</strong>. If that doesn't suit you, call us and we'll find another time.`,
    ctaLabel: "View the booking",
    ctaUrl: link,
  });
}


// ── Auth email templates (for Supabase Dashboard → Auth → Email Templates) ──
// These are static HTML strings with Supabase template variables preserved as
// literal text (e.g. {{ .ConfirmationURL }}). Supabase substitutes them at send time.

function authEmailWrapper(
  workshopName: string,
  logoUrl: string | null,
  headline: string,
  body: string,
  ctaLabel: string,
  ctaUrl: string,
  footerNote: string,
): string {
  const logoBlock = logoUrl
    ? `<img src="${logoUrl}" alt="${workshopName}" style="height:64px;width:64px;border-radius:12px;object-fit:contain;display:block;margin:0 auto 12px" />`
    : `<div style="height:64px;width:64px;border-radius:12px;background:#0f172a;display:flex;align-items:center;justify-content:center;margin:0 auto 12px;font-size:28px;line-height:64px;text-align:center">🔧</div>`;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9">
<div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:40px auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08)">
  <div style="background:#0f172a;padding:28px 32px;text-align:center">
    ${logoBlock}
    <h1 style="color:#fff;font-size:20px;font-weight:700;margin:0;letter-spacing:-.01em">${workshopName}</h1>
  </div>
  <div style="padding:36px 32px">
    <h2 style="font-size:22px;font-weight:700;color:#0f172a;margin:0 0 12px">${headline}</h2>
    <p style="color:#555;font-size:15px;line-height:1.6;margin:0 0 28px">${body}</p>
    <a href="${ctaUrl}" style="display:inline-block;background:#0f172a;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px">${ctaLabel}</a>
    <p style="color:#999;font-size:12px;margin:28px 0 0;line-height:1.5">${footerNote}</p>
  </div>
  <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 32px;text-align:center">
    <p style="color:#94a3b8;font-size:12px;margin:0">&copy; ${new Date().getFullYear()} ${workshopName}. All rights reserved.</p>
  </div>
</div>
</body></html>`;
}

export function authConfirmSignupEmailHtml(workshopName: string, logoUrl: string | null): string {
  return authEmailWrapper(
    workshopName, logoUrl,
    "Verify your email address",
    "Thanks for signing up! Click the button below to confirm your email address and activate your account.",
    "Confirm Email →",
    "{{ .ConfirmationURL }}",
    "If you didn't create an account with " + workshopName + ", you can safely ignore this email.",
  );
}

export function authResetPasswordEmailHtml(workshopName: string, logoUrl: string | null): string {
  return authEmailWrapper(
    workshopName, logoUrl,
    "Reset your password",
    "We received a request to reset the password for your account. Click the button below to choose a new password. This link expires in 1 hour.",
    "Reset Password →",
    "{{ .ConfirmationURL }}",
    "If you didn't request a password reset, you can safely ignore this email. Your password will not be changed.",
  );
}

export function authMagicLinkEmailHtml(workshopName: string, logoUrl: string | null): string {
  return authEmailWrapper(
    workshopName, logoUrl,
    "Your sign-in link",
    "Click the button below to sign in to your account. This link is valid for 1 hour and can only be used once.",
    "Sign In →",
    "{{ .ConfirmationURL }}",
    "If you didn't request this link, you can safely ignore this email.",
  );
}

export function authChangeEmailEmailHtml(workshopName: string, logoUrl: string | null): string {
  return authEmailWrapper(
    workshopName, logoUrl,
    "Confirm your new email address",
    "We received a request to change the email address on your account. Click the button below to confirm your new email address.",
    "Confirm New Email →",
    "{{ .ConfirmationURL }}",
    "If you didn't request an email change, please contact support immediately.",
  );
}

export function authInviteUserEmailHtml(workshopName: string, logoUrl: string | null): string {
  return authEmailWrapper(
    workshopName, logoUrl,
    "You've been invited",
    `You've been invited to join <strong>${workshopName}</strong>. Click the button below to set up your account and get started.`,
    "Accept Invitation →",
    "{{ .InvitationURL }}",
    "If you weren't expecting an invitation, you can safely ignore this email.",
  );
}

export function bugReportEmailHtml(
  submitterName: string,
  severity: string,
  title: string,
  description: string,
  pageUrl: string,
  feedbackLink: string,
): string {
  const severityColor = severity === "high" ? "#dc2626" : severity === "medium" ? "#d97706" : "#16a34a";
  const severityBg = severity === "high" ? "#fef2f2" : severity === "medium" ? "#fffbeb" : "#f0fdf4";
  return `<div style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;padding:32px 24px;background:#fff">
  <h2 style="font-size:20px;font-weight:700;margin:0 0 4px">New Issue Report</h2>
  <p style="color:#888;font-size:13px;margin:0 0 20px">Submitted by <strong style="color:#333">${submitterName}</strong></p>
  <span style="display:inline-block;background:${severityBg};color:${severityColor};border:1px solid ${severityColor}40;padding:3px 10px;border-radius:4px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;margin-bottom:16px">${severity} severity</span>
  <h3 style="font-size:16px;font-weight:600;margin:0 0 8px;color:#111">${title}</h3>
  <p style="color:#555;margin:0 0 20px;white-space:pre-wrap;line-height:1.6">${description}</p>
  ${pageUrl ? `<p style="color:#999;font-size:13px;margin:0 0 24px">📍 Reported on: <span style="color:#555">${pageUrl}</span></p>` : ""}
  <a href="${feedbackLink}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 22px;border-radius:6px;text-decoration:none;font-weight:500;font-size:14px">View report →</a>
</div>`;
}
