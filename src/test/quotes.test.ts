import { describe, expect, it } from "vitest";
import { declinedQuote, quoteExpired, quoteTotals } from "@/lib/quotes";

describe("quoteTotals", () => {
  it("adds tax at the quote's rate", () => {
    expect(quoteTotals(1000, 20)).toMatchObject({ subtotal: 1000, taxAmount: 200, total: 1200 });
  });
  it("treats a missing rate as no tax", () => {
    expect(quoteTotals(99.99, null)).toMatchObject({ taxAmount: 0, total: 99.99 });
  });
});

describe("quoteExpired", () => {
  it("is valid on the last day and expired the day after", () => {
    expect(quoteExpired("2026-11-01", "2026-11-01")).toBe(false);
    expect(quoteExpired("2026-11-01", "2026-11-02")).toBe(true);
  });
  it("never expires without a date", () => {
    expect(quoteExpired(null, "2026-11-02")).toBe(false);
  });
});

describe("declinedQuote", () => {
  const q = (number: number, status: string, kind = "quote") => ({ kind, number, status });
  it("returns the latest quote when it was declined", () => {
    expect(declinedQuote([q(1, "declined")])?.number).toBe(1);
    expect(declinedQuote([q(1, "withdrawn"), q(2, "declined")])?.number).toBe(2);
    expect(declinedQuote([q(1, "declined"), q(2, "declined")])?.number).toBe(2);
  });
  it("is null when a newer quote is waiting or one was accepted", () => {
    expect(declinedQuote([q(1, "declined"), q(2, "sent")])).toBeNull();
    expect(declinedQuote([q(1, "declined"), q(2, "accepted")])).toBeNull();
    expect(declinedQuote([])).toBeNull();
  });
  it("ignores drafts and change requests", () => {
    expect(declinedQuote([q(1, "declined"), q(2, "draft")])?.number).toBe(1);
    expect(declinedQuote([q(1, "declined", "change")])).toBeNull();
  });
});
