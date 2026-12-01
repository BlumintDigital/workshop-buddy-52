import { describe, expect, it } from "vitest";
import { amountLeft, checkPaymentAmount, todayInWorkshop } from "@/lib/payments";

describe("amountLeft", () => {
  it("is the total less what's been paid", () => {
    expect(amountLeft(216, 100)).toBe(116);
  });
  it("is zero once the payments cover the total", () => {
    expect(amountLeft(216, 216)).toBe(0);
    expect(amountLeft(216, 300)).toBe(0);
  });
  it("rounds to pennies", () => {
    expect(amountLeft(0.3, 0.1)).toBe(0.2);
  });
});

describe("checkPaymentAmount", () => {
  it("takes a part payment", () => {
    expect(checkPaymentAmount("100", 216)).toEqual({ amount: 100 });
  });
  it("takes exactly what's owed", () => {
    expect(checkPaymentAmount("216.00", 216)).toEqual({ amount: 216 });
  });
  it("refuses more than is owed", () => {
    expect(checkPaymentAmount("216.01", 216)).toEqual({ error: "That's more than is owed" });
  });
  it("refuses nothing, zero, negatives and text", () => {
    for (const v of ["", " ", "0", "-5", "abc"]) expect(checkPaymentAmount(v, 216)).toHaveProperty("error");
  });
});

describe("todayInWorkshop", () => {
  it("uses the UK date, not UTC", () => {
    // 23:30 UTC on 30 June is 00:30 on 1 July in London (summer time).
    expect(todayInWorkshop(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
  });
});
