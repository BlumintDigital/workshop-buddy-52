/**
 * Turning an accepted quote into work (audit SF13). Quote lines are free text, so each line
 * gets a best guess (a task, or a part to request) that the planner checks before anything is
 * made. The server (public.plan_work_from_quote) checks it all again.
 */

export type QuoteLine = { id: string; description: string; quantity: number };

export type LineKind = "task" | "part" | "skip";

export type LineChoice = {
  kind: LineKind;
  /** Task title, or the part's description. */
  text: string;
  /** Estimated hours, for a task. Empty for none. */
  hours: string;
  /** Team, for a task. Empty for none. */
  teamId: string;
  /** Quantity, for a part. */
  quantity: string;
};

const LABOUR = /\b(labou?r|hours?|hrs?|time)\b/i;
const WORK =
  /\b(labou?r|hours?|hrs?|fit|fitting|refit|strip|assess|diagnos\w*|inspect\w*|repair\w*|rebuild\w*|overhaul\w*|service|servicing|install\w*|remov\w*|replac\w*|machin\w*|weld\w*|test\w*|clean\w*|paint\w*|align\w*|calibrat\w*|setup|set up|commission\w*|callout|call-out|travel|work)\b/i;

/** A guess only: lines that read like work become tasks, everything else a part. */
export const guessLineKind = (description: string): Exclude<LineKind, "skip"> => (WORK.test(description) ? "task" : "part");

export function defaultChoice(line: QuoteLine): LineChoice {
  const kind = guessLineKind(line.description);
  return {
    kind,
    text: line.description.trim().slice(0, kind === "task" ? 200 : 300),
    // "Labour × 4" on a quote is 4 hours of work.
    hours: kind === "task" && LABOUR.test(line.description) ? String(line.quantity) : "",
    teamId: "",
    quantity: String(line.quantity),
  };
}

export type PlanPayload = {
  tasks: { quote_item_id: string; title: string; estimated_hours: number | null; department_id: string | null }[];
  parts: { quote_item_id: string; description: string; quantity: number }[];
};

/** The RPC's arguments, or a message saying what to fix first. */
export function buildPlanPayload(lines: QuoteLine[], choices: Record<string, LineChoice>): PlanPayload | { error: string } {
  const payload: PlanPayload = { tasks: [], parts: [] };
  for (const line of lines) {
    const c = choices[line.id];
    if (!c || c.kind === "skip") continue;
    const text = c.text.trim();
    if (c.kind === "task") {
      if (!text) return { error: "Each task needs a title" };
      const hours = c.hours.trim() === "" ? null : Number(c.hours);
      if (hours !== null && !(Number.isFinite(hours) && hours >= 0 && hours <= 1000)) return { error: "Estimated hours must be between 0 and 1000" };
      payload.tasks.push({ quote_item_id: line.id, title: text.slice(0, 200), estimated_hours: hours, department_id: c.teamId || null });
    } else {
      if (!text) return { error: "Each part needs a description" };
      const quantity = Number(c.quantity);
      if (!(Number.isFinite(quantity) && quantity > 0)) return { error: "Each part needs a quantity above 0" };
      payload.parts.push({ quote_item_id: line.id, description: text.slice(0, 300), quantity });
    }
  }
  if (payload.tasks.length + payload.parts.length === 0) return { error: "Pick at least one line to turn into a task or a part" };
  return payload;
}
