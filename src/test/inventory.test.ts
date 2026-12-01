import { describe, expect, it } from "vitest";
import { formatQty, overReceived, projectCost, projectQty } from "@/lib/inventory";

describe("formatQty", () => {
  it("shows decimals without float noise or trailing zeros", () => {
    expect(formatQty(0.1 + 0.2)).toBe("0.3");
    expect(formatQty(2.5)).toBe("2.5");
    expect(formatQty(3)).toBe("3");
    expect(formatQty(1.23456)).toBe("1.235");
  });
});

describe("project parts cost", () => {
  it("counts issues up and returns down", () => {
    expect(projectQty({ type: "out", quantity: "2.5" })).toBe(2.5);
    expect(projectQty({ type: "in", quantity: 1 })).toBe(-1);
  });

  it("uses the cost the part moved at, not today's", () => {
    expect(projectCost({ type: "out", quantity: 4, unit_cost: 10 }, 16)).toBe(40);
    expect(projectCost({ type: "in", quantity: 1, unit_cost: "10" }, 16)).toBe(-10);
  });

  it("falls back to today's cost for movements with no cost kept", () => {
    expect(projectCost({ type: "out", quantity: 2, unit_cost: null }, 16)).toBe(32);
    expect(projectCost({ type: "out", quantity: 2 }, undefined)).toBe(0);
  });
});

describe("overReceived", () => {
  const lines = [
    { id: "a", quantity: 2, quantity_received: 0 },
    { id: "b", quantity: 5, quantity_received: 4 },
    { id: "c", quantity: 1, quantity_received: 1 },
  ];

  it("flags lines where more is entered than is still to come", () => {
    expect(overReceived(lines, { a: "2", b: "1", c: "" }).map((l) => l.id)).toEqual([]);
    expect(overReceived(lines, { a: "20", b: "2", c: "0.5" }).map((l) => l.id)).toEqual(["a", "b", "c"]);
  });

  it("ignores float noise in what is still to come", () => {
    // 1 - 0.7 is 0.30000000000000004 in floating point; 0.3 typed is not over.
    expect(overReceived([{ id: "d", quantity: 1, quantity_received: 0.7 }], { d: "0.3" })).toEqual([]);
    expect(overReceived([{ id: "e", quantity: 0.3, quantity_received: 0.1 + 0.2 - 0.3 }], { e: "0.3" })).toEqual([]);
  });
});
