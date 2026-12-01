import { describe, expect, it } from "vitest";
import { hoursByTask, loggedLabel, timeSource } from "@/lib/timer";
import { isAssessmentStage, isWorkStage } from "@/lib/workStages";
import { didWorkOn, openWorkTasks, parseChecklist, unticked } from "@/lib/qualityCheck";

describe("work stages (My day and the nav badge)", () => {
  it("shows tasks on projects being assessed, approved, in progress or at QC", () => {
    for (const s of ["received", "evaluation", "quote", "pending", "in_progress", "review"]) expect(isWorkStage(s)).toBe(true);
  });
  it("leaves out closed, ready-to-ship and shipped projects", () => {
    for (const s of ["cancelled", "completed", "shipped", null, undefined]) expect(isWorkStage(s)).toBe(false);
  });
  it("tags only pre-approval stages as assessment", () => {
    expect(isAssessmentStage("evaluation")).toBe(true);
    expect(isAssessmentStage("pending")).toBe(false);
  });
});

describe("time entries", () => {
  it("reads where an entry came from", () => {
    expect(timeSource("Timer")).toBe("timer");
    expect(timeSource("Timer (paused at closing time)")).toBe("timer");
    expect(timeSource("Logged at handoff")).toBe("handoff");
    expect(timeSource("Fixed the pump")).toBe("typed");
    expect(timeSource(null)).toBe("typed");
  });
  it("adds hours per task without float noise, skipping task-less entries", () => {
    expect(hoursByTask([
      { task_id: "a", hours: 0.1 },
      { task_id: "a", hours: "0.2" },
      { task_id: null, hours: 5 },
      { task_id: "b", hours: 1 },
    ])).toEqual({ a: 0.3, b: 1 });
  });
  it("labels logged against estimated hours", () => {
    expect(loggedLabel(2.5, 4, true)).toBe("2.5 h logged of 4 h estimated");
    expect(loggedLabel(2.5, null, true)).toBe("2.5 h logged");
    expect(loggedLabel(2.5, 4, false)).toBe("You've logged 2.5 h · 4 h estimated");
    expect(loggedLabel(undefined, 4, true)).toBe("4 h estimated");
    expect(loggedLabel(undefined, null, true)).toBe("");
  });
});

describe("quality check", () => {
  it("lists open tasks Pass would close, ignoring stage-named leftovers", () => {
    const tasks = [
      { id: "1", title: "Fit grease nipple", status: "pending" },
      { id: "2", title: "Quality check", status: "pending" },
      { id: "3", title: "Machine sleeve", status: "completed" },
    ];
    expect(openWorkTasks(tasks).map((t) => t.id)).toEqual(["1"]);
  });
  it("finds unticked checklist items", () => {
    expect(unticked(["Test run", "Guards on"], ["Guards on"])).toEqual(["Test run"]);
    expect(unticked([], [])).toEqual([]);
  });
  it("spots someone who worked on the project", () => {
    expect(didWorkOn("u1", [{ completed_by: "u2" }, { completed_by: "u1" }])).toBe(true);
    // Given a task, even one still open or handed off by a planner for them.
    expect(didWorkOn("u1", [{ completed_by: "u2", assigned_to: "u1" }])).toBe(true);
    // Logged time only.
    expect(didWorkOn("u1", [{ completed_by: null }], true)).toBe(true);
    expect(didWorkOn("u1", [{ completed_by: null, assigned_to: "u2" }])).toBe(false);
    expect(didWorkOn(undefined, [{ completed_by: null }], true)).toBe(false);
  });
  it("parses a checklist one item per line", () => {
    expect(parseChecklist(" Test run \n\nGuards on\nTest run\n")).toEqual(["Test run", "Guards on"]);
    expect(parseChecklist(Array.from({ length: 40 }, (_, i) => `Item ${i}`).join("\n"))).toHaveLength(30);
  });
});
