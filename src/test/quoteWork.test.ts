import { describe, expect, it } from "vitest";
import { buildPlanPayload, defaultChoice, guessLineKind, type LineChoice } from "@/lib/quoteWork";

describe("quote to work", () => {
  it("guesses work lines as tasks and the rest as parts", () => {
    expect(guessLineKind("Labour")).toBe("task");
    expect(guessLineKind("Strip and assess gearbox")).toBe("task");
    expect(guessLineKind("Replace seals")).toBe("task");
    expect(guessLineKind("Bearing 6204-2RS")).toBe("part");
    expect(guessLineKind("Hydraulic oil 20 L")).toBe("part");
  });

  it("reads labour quantity as estimated hours", () => {
    expect(defaultChoice({ id: "a", description: "Labour (hours)", quantity: 4 })).toMatchObject({ kind: "task", hours: "4" });
    expect(defaultChoice({ id: "b", description: "Rebuild spindle", quantity: 1 })).toMatchObject({ kind: "task", hours: "" });
    expect(defaultChoice({ id: "c", description: "Bearing", quantity: 2 })).toMatchObject({ kind: "part", quantity: "2" });
  });

  const lines = [
    { id: "a", description: "Labour", quantity: 4 },
    { id: "b", description: "Bearing", quantity: 2 },
    { id: "c", description: "Delivery", quantity: 1 },
  ];
  const choices: Record<string, LineChoice> = {
    a: { kind: "task", text: " Rebuild ", hours: "4", teamId: "mach", quantity: "4" },
    b: { kind: "part", text: "Bearing", hours: "", teamId: "", quantity: "2" },
    c: { kind: "skip", text: "Delivery", hours: "", teamId: "", quantity: "1" },
  };

  it("builds tasks and parts, leaving out skipped lines", () => {
    expect(buildPlanPayload(lines, choices)).toEqual({
      tasks: [{ quote_item_id: "a", title: "Rebuild", estimated_hours: 4, department_id: "mach" }],
      parts: [{ quote_item_id: "b", description: "Bearing", quantity: 2 }],
    });
  });

  it("says what to fix before anything is made", () => {
    expect(buildPlanPayload(lines, { ...choices, a: { ...choices.a, text: " " } })).toEqual({ error: "Each task needs a title" });
    expect(buildPlanPayload(lines, { ...choices, a: { ...choices.a, hours: "-1" } })).toEqual({ error: "Estimated hours must be between 0 and 1000" });
    expect(buildPlanPayload(lines, { ...choices, b: { ...choices.b, quantity: "0" } })).toEqual({ error: "Each part needs a quantity above 0" });
    expect(buildPlanPayload(lines, { a: { ...choices.a, kind: "skip" } })).toEqual({ error: "Pick at least one line to turn into a task or a part" });
  });

  it("treats empty hours as no estimate", () => {
    const out = buildPlanPayload(lines, { a: { ...choices.a, hours: "" } });
    expect("tasks" in out && out.tasks[0].estimated_hours).toBeNull();
  });
});
