// Shared vocabulary for projects (stored as `jobs` in the database): links,
// status labels and the stages a client sees.

import type { StatusTone } from "@/components/dashboard/StatusPill";
import type { AppRole } from "@/hooks/useAuth";

/** The project page. Old /jobs/:id links redirect here. */
export const projectPath = (id: string) => `/projects/${id}`;

/** The role's project list. */
export const projectsListPath = (role: AppRole | null | undefined) => (role ? `/${role}/projects` : "/");

/** Every status a project can be in, in lifecycle order. */
export const PROJECT_STATUSES = [
  "received",
  "evaluation",
  "quote",
  "pending",
  "in_progress",
  "review",
  "completed",
  "shipped",
  "cancelled",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

// Shared with send-email, which writes the status email.
import { CLIENT_STAGES, PROJECT_STATUS_LABEL, clientStages, clientStatusLabel } from "../../supabase/functions/_shared/clientEmails.ts";
// The stages a client sees (pill, home bar, tracker and emails): clientStages(callout).
export { CLIENT_STAGES, PROJECT_STATUS_LABEL, clientStages, clientStatusLabel };

export const PROJECT_STATUS_TONE: Record<string, StatusTone> = {
  received: "neutral",
  evaluation: "info",
  quote: "warning",
  pending: "info",
  in_progress: "info",
  review: "warning",
  completed: "success",
  shipped: "success",
  cancelled: "neutral",
};

export function projectStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return PROJECT_STATUS_LABEL[status] ?? status.replace(/_/g, " ");
}

/** Statuses where work is still ahead of the workshop (used by dashboards and counts). */
export const OPEN_PROJECT_STATUSES = ["received", "evaluation", "quote", "pending", "in_progress", "review"] as const;

/**
 * Where the Status menu may move a project by hand: back to an earlier stage or
 * to Cancelled, never forward. Forward moves go through the stage buttons, so a
 * project can't reach Approved without a decision, Ready to ship without a
 * quality check, or Shipped without a handover record. Shipped is final;
 * a cancelled project can be reopened at Received.
 */
export function manualStatusOptions(current: string): string[] {
  if (current === "shipped") return ["shipped"];
  if (current === "cancelled") return ["cancelled", "received"];
  const order: string[] = PROJECT_STATUSES.filter((s) => s !== "cancelled" && s !== "shipped");
  const at = order.indexOf(current);
  return [...(at < 0 ? [current] : order.slice(0, at + 1)), "cancelled"];
}

/** "EDL-202609-001 · Lathe spindle rebuild" */
export function projectLabel(p: { ref?: string | null; title: string }): string {
  return p.ref ? `${p.ref} · ${p.title}` : p.title;
}

/** Index of the client stage a status falls in, or -1 for cancelled. */
export function clientStageIndex(status: string, callout = false): number {
  return clientStages(callout).findIndex((s) => s.statuses.includes(status));
}

/**
 * PostgREST `or` filter matching a project's ID or title. Characters with a
 * meaning in filter syntax are dropped so typed text can't change the query.
 */
export function projectSearchFilter(query: string): string | null {
  const q = query.replace(/[,()*%\\"]/g, " ").trim();
  if (!q) return null;
  return `title.ilike.%${q}%,ref.ilike.%${q}%`;
}
