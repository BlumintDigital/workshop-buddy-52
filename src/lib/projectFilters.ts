// The Projects list's filter chips: a few groups reception actually asks for, each with a count.
// Older single-stage filters (?status=quote and so on) still work from links; they show as a chip only while active.

import { OPEN_PROJECT_STATUSES } from "@/lib/projects";

export type ProjectChip = "needs_quote" | "workshop" | "ready" | "late" | "mine" | "all";

export const PROJECT_CHIPS: { value: ProjectChip; label: string }[] = [
  { value: "needs_quote", label: "Needs a quote" },
  { value: "workshop", label: "In the workshop" },
  { value: "ready", label: "Ready" },
  { value: "late", label: "Late" },
  { value: "mine", label: "Mine" },
  { value: "all", label: "All" },
];

export const isProjectChip = (v: string): v is ProjectChip => PROJECT_CHIPS.some((c) => c.value === v);

/** What a chip selects: statuses, and for Late a due date before today, for Mine the signed-in lead. */
export type ProjectFilterSpec = { statuses?: string[]; dueBefore?: string; leadId?: string };

const NOT_FINISHED = [...OPEN_PROJECT_STATUSES, "completed"];

export function projectChipFilter(chip: ProjectChip, ctx: { today: string; userId: string | null }): ProjectFilterSpec {
  switch (chip) {
    case "needs_quote":
      return { statuses: ["received", "evaluation"] };
    case "workshop":
      return { statuses: ["pending", "in_progress", "review"] };
    case "ready":
      return { statuses: ["completed"] };
    case "late":
      // Past its wanted-by date with work still ahead.
      return { statuses: [...OPEN_PROJECT_STATUSES], dueBefore: ctx.today };
    case "mine":
      // No signed-in user matches nothing rather than everything.
      return { statuses: NOT_FINISHED, leadId: ctx.userId ?? "00000000-0000-0000-0000-000000000000" };
    case "all":
      return {};
  }
}

type Filterable<Q> = { in(col: string, v: string[]): Q; lt(col: string, v: string): Q; eq(col: string, v: string): Q };

/** Applies a chip's spec to a Supabase query on jobs. */
export function applyProjectFilter<Q extends Filterable<Q>>(query: Q, spec: ProjectFilterSpec): Q {
  let q = query;
  if (spec.statuses) q = q.in("status", spec.statuses);
  if (spec.dueBefore) q = q.lt("due_date", spec.dueBefore);
  if (spec.leadId) q = q.eq("assigned_staff_id", spec.leadId);
  return q;
}

/** Today's date (YYYY-MM-DD) in the browser's time zone, matching how due dates are picked. */
export const localToday = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
