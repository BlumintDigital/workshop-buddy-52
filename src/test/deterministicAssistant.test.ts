import { describe, expect, it } from "vitest";
import { classifyIntent, extractProjectRef, searchGuideSections } from "@/lib/deterministicAssistant";

describe("deterministicAssistant", () => {
  it("extracts project references accurately", () => {
    expect(extractProjectRef("Where is edl-012 up to?")).toBe("EDL-012");
    expect(extractProjectRef("status of JOB-42 please")).toBe("JOB-42");
    expect(extractProjectRef("which projects are overdue?")).toBeNull();
  });

  it("classifies role-specific questions deterministically", () => {
    expect(classifyIntent("Which projects are overdue?", "admin")).toEqual({ kind: "projects_overdue" });
    expect(classifyIntent("What's waiting for quality check?", "manager")).toEqual({ kind: "projects_review" });
    expect(classifyIntent("How many projects are in progress?", "admin")).toEqual({ kind: "projects_in_progress" });
    expect(classifyIntent("Where is EDL-012?", "client")).toEqual({ kind: "project_lookup", query: "EDL-012" });
    expect(classifyIntent("Which invoices are overdue?", "admin")).toEqual({ kind: "invoices_overdue" });
    expect(classifyIntent("Do I have any unpaid invoices?", "client")).toEqual({ kind: "invoices_unpaid" });
    expect(classifyIntent("Paid this month", "admin")).toEqual({ kind: "invoices_paid_month" });
    expect(classifyIntent("When is my next appointment?", "client")).toEqual({ kind: "appointments_upcoming" });
    expect(classifyIntent("Which stock is running low?", "staff")).toEqual({ kind: "stock_low" });
    expect(classifyIntent("What am I working on this week?", "staff")).toEqual({ kind: "my_tasks" });
    expect(classifyIntent("How do I hand a task over?", "staff")).toEqual({
      kind: "how_to",
      query: "How do I hand a task over?",
    });
    expect(classifyIntent("Message the workshop", "client")).toEqual({
      kind: "client_message",
      query: undefined,
    });
  });

  it("finds matching sections from markdown user guide", () => {
    const md = `
## 6. Staff Guide
Overview of staff work.

### 6.2 Handing a task over
Open My day and press Done to hand a task over to the next team with a note.

### 6.5 Logging time
Use the running timer or add a manual time entry.
`;
    const hits = searchGuideSections(md, "How do I hand a task over?");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].heading).toContain("Handing a task over");
    expect(hits[0].slug).toBe("6-2-handing-a-task-over");
  });
});
