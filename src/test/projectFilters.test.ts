import { describe, expect, it } from "vitest";
import { applyProjectFilter, isProjectChip, localToday, PROJECT_CHIPS, projectChipFilter } from "@/lib/projectFilters";

const ctx = { today: "2026-12-05", userId: "user-1" };

/** Records the filters a chip applies, standing in for a Supabase query. */
function recorder() {
  const calls: [string, string, unknown][] = [];
  const q = {
    in: (col: string, v: string[]) => (calls.push(["in", col, v]), q),
    lt: (col: string, v: string) => (calls.push(["lt", col, v]), q),
    eq: (col: string, v: string) => (calls.push(["eq", col, v]), q),
  };
  return { q, calls };
}

describe("Projects list chips", () => {
  it("offers the reception chips in order", () => {
    expect(PROJECT_CHIPS.map((c) => c.label)).toEqual(["Needs a quote", "In the workshop", "Ready", "Late", "Mine", "All"]);
  });

  it("groups stages under each chip", () => {
    expect(projectChipFilter("needs_quote", ctx).statuses).toEqual(["received", "evaluation"]);
    expect(projectChipFilter("workshop", ctx).statuses).toEqual(["pending", "in_progress", "review"]);
    expect(projectChipFilter("ready", ctx).statuses).toEqual(["completed"]);
  });

  it("Late is open work past its wanted-by date, not finished or shipped projects", () => {
    const { q, calls } = recorder();
    applyProjectFilter(q, projectChipFilter("late", ctx));
    expect(calls).toContainEqual(["lt", "due_date", "2026-12-05"]);
    const statuses = calls.find((c) => c[0] === "in")?.[2] as string[];
    expect(statuses).toContain("in_progress");
    expect(statuses).not.toContain("completed");
    expect(statuses).not.toContain("shipped");
    expect(statuses).not.toContain("cancelled");
  });

  it("Mine filters on the signed-in lead, and matches nobody when signed out", () => {
    const { q, calls } = recorder();
    applyProjectFilter(q, projectChipFilter("mine", ctx));
    expect(calls).toContainEqual(["eq", "assigned_staff_id", "user-1"]);
    expect(projectChipFilter("mine", { ...ctx, userId: null }).leadId).not.toBe("");
  });

  it("All adds no filter, so its count is every project", () => {
    const { q, calls } = recorder();
    applyProjectFilter(q, projectChipFilter("all", ctx));
    expect(calls).toEqual([]);
  });

  it("keeps older ?status= links separate from chips", () => {
    expect(isProjectChip("late")).toBe(true);
    expect(isProjectChip("quote")).toBe(false);
  });

  it("uses the local date for Late", () => {
    expect(localToday(new Date(2026, 0, 9, 23, 30))).toBe("2026-01-09");
  });
});
