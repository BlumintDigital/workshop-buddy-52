// Recording payments: the methods, and checking an amount before it goes to the
// database (record_invoice_payment and record_handover_payment check it again).

export const PAYMENT_METHODS = [
  { value: "card", label: "Card" },
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

export const PAYMENT_METHOD_LABEL: Record<string, string> = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label]));

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** What's still to pay on an invoice. Never below zero. */
export function amountLeft(total: number, paid: number): number {
  return Math.max(0, round2(Number(total || 0) - Number(paid || 0)));
}

/** The amount typed in, or why it can't be taken. */
export function checkPaymentAmount(input: string, owed: number): { amount: number } | { error: string } {
  const amount = round2(Number(input.trim()));
  if (!input.trim() || !Number.isFinite(amount) || amount <= 0) return { error: "Enter an amount above zero" };
  if (amount > round2(owed)) return { error: "That's more than is owed" };
  return { amount };
}

/** The workshop's date today (Europe/London), as YYYY-MM-DD. */
export function todayInWorkshop(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);
}
