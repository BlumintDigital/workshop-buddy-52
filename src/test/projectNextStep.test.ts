import { describe, expect, it } from "vitest";
import { nextStep, type NextStepInput } from "@/lib/projectNextStep";

const all = { quote: true, plan: true, quality: true, ship: true, invoice: true, sign: true };
const none = { quote: false, plan: false, quality: false, ship: false, invoice: false, sign: false };
const step = (status: string, extra: Partial<NextStepInput> = {}) => nextStep({ status, tasksTotal: 0, tasksOpen: 0, can: all, ...extra })?.label ?? null;

describe("nextStep", () => {
  it("gives each stage its main action", () => {
    expect(step("received")).toBe("Write quote");
    expect(step("evaluation")).toBe("Write quote");
    expect(step("pending")).toBe("Plan the work");
    expect(step("in_progress", { tasksTotal: 2, tasksOpen: 0 })).toBe("Start quality check");
    expect(step("review")).toBe("Pass quality check");
    expect(step("completed")).toBe("Tell the client");
    expect(step("shipped")).toBe("Create invoice");
    expect(step("cancelled")).toBeNull();
  });

  it("waits on the client after a quote is sent, unless they declined it", () => {
    expect(step("quote")).toBeNull();
    expect(step("quote", { declined: true })).toBe("Write quote");
  });

  it("only offers the quality check once every task is handed off", () => {
    expect(step("in_progress", { tasksTotal: 2, tasksOpen: 1 })).toBeNull();
    expect(step("in_progress")).toBeNull();
  });

  it("shows nothing to people without the permission", () => {
    for (const s of ["received", "pending", "review", "completed", "shipped"]) expect(step(s, { can: none })).toBeNull();
    expect(step("in_progress", { tasksTotal: 1, can: none })).toBeNull();
  });

  it("puts sign-off first on a callout, for the crew", () => {
    expect(step("in_progress", { isCallout: true })).toBe("Sign off on site");
    expect(step("completed", { isCallout: true })).toBe("Finish sign-off");
    expect(step("completed", { isCallout: true, can: { ...all, sign: false } })).toBeNull();
    expect(step("shipped", { isCallout: true })).toBe("Create invoice");
  });
});
