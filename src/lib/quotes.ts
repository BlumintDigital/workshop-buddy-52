// Quote helpers shared by the team's and the client's quote screens.
import { invoiceTotals } from "@/lib/invoiceTotals";

type QuoteLike = { kind: string; number: number; status: string };

/** Subtotal, tax and the total the client will be invoiced, at the rate stored on the quote. */
export const quoteTotals = (subtotal: number, taxRate: number | null | undefined) => invoiceTotals(subtotal, Number(taxRate ?? 0));

/** A quote is out of date the day after its "valid until" date. */
export const quoteExpired = (validUntil: string | null | undefined, today: string) => !!validUntil && validUntil < today;

/**
 * The client's latest quote, when they declined it and nothing newer is waiting
 * for them or agreed. That's when the workshop needs a next step: a new quote,
 * a call, or closing the project and returning the item.
 */
export function declinedQuote<Q extends QuoteLike>(quotes: Q[]): Q | null {
  const own = quotes.filter((q) => q.kind === "quote" && q.status !== "withdrawn" && q.status !== "draft");
  if (own.some((q) => q.status !== "declined")) return null;
  const latest = own.reduce<Q | null>((a, q) => (!a || q.number > a.number ? q : a), null);
  return latest;
}
