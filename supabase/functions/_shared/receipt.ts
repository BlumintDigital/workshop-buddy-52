// The receipt a client gets when an invoice is marked paid. Pure, so Vitest can
// test it (src/test/invoiceStatus.test.ts) and the payment-receipt function can send it.
import { escapeHtml, wrapEmail } from "./emailLayout.ts";

export function paymentReceiptEmail(o: { number: string; total: number; currency: string; paidOn: string; link: string }): { subject: string; html: string } {
  const amount = `${o.currency} ${o.total.toFixed(2)}`;
  return {
    subject: `Payment received: ${o.number}`,
    html: wrapEmail({
      preheader: `We've received your payment of ${amount} for invoice ${o.number}.`,
      eyebrow: `Invoice ${o.number}`,
      headline: "Thank you, payment received",
      bodyHtml: `We received your payment of <strong style="color:#0f172a;font-size:18px">${escapeHtml(amount)}</strong> on ${escapeHtml(o.paidOn)}. This invoice is now paid. There's nothing more to pay.`,
      ctaLabel: "View invoice in portal",
      ctaUrl: o.link,
      footnoteHtml: `You can <strong>download a PDF copy</strong> of the paid invoice from the portal.`,
    }),
  };
}
