import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import StageTracker from "@/components/project/StageTracker";

describe("StageTracker", () => {
  it("shows the client's stages, with the quality check as being worked on", () => {
    render(<StageTracker status="review" />);
    expect(screen.queryByText("Quality check")).toBeNull();
    expect(screen.getByText("Being worked on").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("Collected or delivered")).toBeTruthy();
  });

  it("ends a callout at signed off, with no ready step", () => {
    render(<StageTracker status="review" callout />);
    expect(screen.getByText("Being worked on").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.queryByText("Ready")).toBeNull();
    expect(screen.getByText("Signed off")).toBeTruthy();
  });

  it("shows a completed callout as signed off", () => {
    render(<StageTracker status="completed" callout />);
    expect(screen.getByText("Signed off").closest("li")?.textContent).toContain("(done)");
  });
});
