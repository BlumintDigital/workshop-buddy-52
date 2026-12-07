import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ has: () => true, loading: false }) }));
vi.mock("@/components/layout/DashboardLayout", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

import ShopBoardPage from "@/pages/board/ShopBoardPage";

const base = { status: "pending", estimated_hours: 2, job_status: "in_progress", job_stage_since: new Date().toISOString(), last_activity_at: new Date().toISOString(), timer_started_at: null, parts_waiting: 0 };
const board = {
  teams: [{ id: "motor", name: "Motor shop" }],
  people: [
    { id: "jess", name: "Jess Soto", teams: ["motor"] },
    { id: "priya", name: "Priya Nair", teams: ["motor"] },
  ],
  projects: [{ id: "j1", ref: "EDL-202612-101", title: "JCB 3CX", status: "review", client: "Harlow Plant Hire", due_date: "2020-01-01", stage_since: null, tasks_done: 1, tasks_total: 3 }],
  tasks: [
    { ...base, id: "t1", title: "Strip and inspect", assigned_to: "jess", department_id: "motor", due_date: "2020-01-01", job_id: "j1", job_ref: "EDL-202612-101", job_title: "JCB 3CX" },
    { ...base, id: "t2", title: "Order parts", assigned_to: null, department_id: "motor", due_date: null, job_id: "j1", job_ref: "EDL-202612-101", job_title: "JCB 3CX" },
  ],
  timers: [],
};

let location = "";
function Where() {
  location = useLocation().search;
  return null;
}

function renderPage(path = "/board") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ShopBoardPage />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Workshop board page", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockImplementation((name: string) => Promise.resolve(name === "shop_board" ? { data: board, error: null } : { data: null, error: null }));
  });

  it("shows the counts, filters through the address, and lists people by team", async () => {
    renderPage();
    const late = await screen.findByRole("button", { name: /Late/ });
    expect(late.textContent).toContain("1");
    expect(screen.getByRole("group", { name: "Show only what needs attention" }).textContent).toContain("Nobody on it1");
    expect(screen.getByRole("region", { name: "Motor shop" })).toBeTruthy();
    expect(screen.getByText("Free")).toBeTruthy();
    fireEvent.click(late);
    expect(location).toContain("show=late");
    expect(screen.getByText(/Showing 1 person/)).toBeTruthy();
  });

  it("reassigns a task from a person's panel", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Jess Soto:/ }));
    const panel = await screen.findByRole("dialog");
    fireEvent.click(within(panel).getByRole("button", { name: "Reassign…" }));
    fireEvent.click(within(panel).getByRole("button", { name: /Priya Nair/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("reassign_task", { _task_id: "t1", _to: "priya" }));
  });

  it("shows projects with progress and a Check it link at quality check", async () => {
    renderPage("/board?view=projects");
    expect(await screen.findByText("1 of 3 done")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Check it" })).toBeTruthy();
  });
});
