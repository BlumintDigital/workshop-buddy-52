import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import StageTracker from "@/components/project/StageTracker";

describe("StageTracker", () => {
  it("shows the quality check for a workshop project", () => {
    render(<StageTracker status="review" />);
    expect(screen.getByText("Quality check")).toBeTruthy();
  });

  it("hides the quality check for a callout and shows an older review as in progress", () => {
    render(<StageTracker status="review" callout />);
    expect(screen.queryByText("Quality check")).toBeNull();
    expect(screen.getByText("In progress").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.queryByText("Ready")).toBeNull();
    expect(screen.getByText("Signed off")).toBeTruthy();
  });

  it("shows a completed callout as signed off", () => {
    render(<StageTracker status="completed" callout />);
    expect(screen.getByText("Signed off").closest("li")?.textContent).toContain("(done)");
  });
});
