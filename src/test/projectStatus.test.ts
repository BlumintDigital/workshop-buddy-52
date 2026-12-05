import { describe, expect, it } from "vitest";
import { CLIENT_STAGES, PROJECT_STATUSES, PROJECT_STATUS_LABEL, clientStageIndex, clientStatusLabel, manualStatusOptions } from "@/lib/projects";
import { WORKFLOW_STAGES } from "@/lib/pageHelp";

describe("manualStatusOptions", () => {
  it("offers only earlier stages and cancelling", () => {
    expect(manualStatusOptions("in_progress")).toEqual(["received", "evaluation", "quote", "pending", "in_progress", "cancelled"]);
  });
  it("never offers a forward jump", () => {
    const fromApproved = manualStatusOptions("pending");
    for (const ahead of ["in_progress", "review", "completed", "shipped"]) expect(fromApproved).not.toContain(ahead);
  });
  it("keeps shipped final and lets a cancelled project reopen at Received", () => {
    expect(manualStatusOptions("shipped")).toEqual(["shipped"]);
    expect(manualStatusOptions("cancelled")).toEqual(["cancelled", "received"]);
  });
});

describe("stage labels", () => {
  it("names every stored status for staff, with the page help strip in the same words and order", () => {
    expect(PROJECT_STATUSES.map((s) => PROJECT_STATUS_LABEL[s])).toEqual([
      "Received", "Checking", "Quote sent", "Approved", "In progress", "Quality check", "Ready to ship", "Shipped", "Closed",
    ]);
    expect([...WORKFLOW_STAGES]).toEqual(PROJECT_STATUSES.filter((s) => s !== "cancelled").map((s) => PROJECT_STATUS_LABEL[s]));
  });

  it("gives clients one shorter list that covers every open status once", () => {
    expect(CLIENT_STAGES.map((s) => s.label)).toEqual(["Received", "Checking", "Quote sent", "Being worked on", "Ready", "Collected or delivered"]);
    const covered = CLIENT_STAGES.flatMap((s) => s.statuses);
    expect([...covered].sort()).toEqual(PROJECT_STATUSES.filter((s) => s !== "cancelled").sort());
  });

  it("hides internal steps from clients", () => {
    expect(clientStatusLabel("evaluation")).toBe("Checking");
    expect(clientStatusLabel("pending")).toBe("Being worked on");
    expect(clientStatusLabel("review")).toBe("Being worked on");
    expect(clientStatusLabel("completed")).toBe("Ready");
    expect(clientStatusLabel("shipped")).toBe("Collected or delivered");
    expect(clientStatusLabel("cancelled")).toBe("Closed");
  });

  it("ends a callout at signed off", () => {
    expect(clientStatusLabel("completed", true)).toBe("Signed off");
    expect(clientStatusLabel("shipped", true)).toBe("Signed off");
    expect(clientStageIndex("completed", true)).toBe(4);
    expect(clientStageIndex("cancelled")).toBe(-1);
  });
});
