// Card registry for the customisable admin/manager "Today" dashboard.
// Card rendering lives in components/dashboard/TodayDashboard.tsx; this file only
// knows ids, labels and role defaults so the layout logic stays testable.

import type { AppRole } from "@/hooks/useAuth";

// Ids are stored in people's saved layouts, so they never change even when a card does:
// "figures" is now the stage strip, "revenue" the money card, "efficiency" the merged labour card.
export type CardId = "attention" | "figures" | "onboarding" | "jobs" | "schedule" | "efficiency" | "revenue" | "activity";

export type CardMeta = {
  id: CardId;
  title: string;
  description: string;
  /** Required cards cannot be hidden (they can still be reordered). */
  required?: boolean;
  /** Roles that can use the card, with its default visibility for each. */
  defaults: Partial<Record<AppRole, boolean>>;
  /** Feature flag the card depends on, if any. */
  feature?: "appointments";
};

export const CARDS: CardMeta[] = [
  { id: "attention", title: "Waiting on you", description: "Overdue invoices, sign-offs, approvals and more, with exact counts", required: true, defaults: { admin: true, manager: true } },
  // Shown only to people with Billing, whatever this says.
  { id: "revenue", title: "Money", description: "Paid this month, the last six months, awaiting payment and overdue. Needs Billing access", defaults: { admin: true, manager: true } },
  { id: "onboarding", title: "Setup checklist", description: "Steps left to finish setting up the workshop", defaults: { admin: true } },
  { id: "figures", title: "Where the work is", description: "Projects at each stage, from Received to Ready to ship, and quote conversion", defaults: { admin: true, manager: true } },
  { id: "jobs", title: "Due soonest", description: "Open projects by due date or priority, or just yours", defaults: { admin: true, manager: true } },
  { id: "efficiency", title: "Labour this week", description: "Hours logged against hours available, and each person's load", defaults: { admin: true, manager: true } },
  { id: "schedule", title: "Today's appointments", description: "Bookings for today", feature: "appointments", defaults: { admin: true, manager: true } },
  { id: "activity", title: "Recent activity", description: "Recent changes across the workshop", defaults: { admin: false } },
];

/**
 * Brings layouts saved before the redesign up to date. "team" (Team load) merged into "efficiency":
 * the merged card takes the first of the two positions and shows if either was shown.
 * "conversion" became a line on the stage strip, so it is dropped.
 */
export function migratePrefs(prefs: DashboardPrefs): DashboardPrefs {
  const seen = (id: string) => prefs.order.includes(id) || prefs.hidden.includes(id);
  const shown = (id: string) => seen(id) && !prefs.hidden.includes(id);
  const hidden = prefs.hidden.filter((id) => id !== "team" && id !== "efficiency" && id !== "conversion");
  if ((seen("efficiency") || seen("team")) && !shown("efficiency") && !shown("team")) hidden.push("efficiency");
  const order = prefs.order.filter((id) => id !== "conversion").map((id) => (id === "team" ? "efficiency" : id));
  return { order: [...new Set(order)], hidden };
}

export type DashboardPrefs = { order: string[]; hidden: string[] };

export type LayoutEntry = { meta: CardMeta; visible: boolean };

export function cardsForRole(role: AppRole, features: { appointments: boolean }): CardMeta[] {
  return CARDS.filter((c) => role in c.defaults && (!c.feature || features[c.feature]));
}

/**
 * Merges saved prefs with the registry: saved order first (unknown ids dropped),
 * then any cards added since the prefs were saved, in registry order.
 * Cards the user has never seen take their role default visibility.
 */
export function resolveLayout(
  role: AppRole,
  prefs: DashboardPrefs | null,
  features: { appointments: boolean },
): LayoutEntry[] {
  const available = cardsForRole(role, features);
  if (prefs) prefs = migratePrefs(prefs);
  const byId = new Map(available.map((c) => [c.id as string, c]));
  const seen = new Set(prefs?.order ?? []);

  const ordered: CardMeta[] = [];
  for (const id of prefs?.order ?? []) {
    const meta = byId.get(id);
    if (meta && !ordered.includes(meta)) ordered.push(meta);
  }
  for (const meta of available) {
    if (!ordered.includes(meta)) ordered.push(meta);
  }

  return ordered.map((meta) => {
    if (meta.required) return { meta, visible: true };
    if (prefs && (seen.has(meta.id) || prefs.hidden.includes(meta.id))) {
      return { meta, visible: !prefs.hidden.includes(meta.id) };
    }
    return { meta, visible: meta.defaults[role] ?? false };
  });
}

/** Serialises a layout back into prefs. */
export function layoutToPrefs(layout: LayoutEntry[]): DashboardPrefs {
  return {
    order: layout.map((e) => e.meta.id),
    hidden: layout.filter((e) => !e.visible).map((e) => e.meta.id),
  };
}

export function moveCard(layout: LayoutEntry[], id: CardId, direction: -1 | 1): LayoutEntry[] {
  const index = layout.findIndex((e) => e.meta.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= layout.length) return layout;
  const next = [...layout];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function setCardVisible(layout: LayoutEntry[], id: CardId, visible: boolean): LayoutEntry[] {
  return layout.map((e) => (e.meta.id === id && !e.meta.required ? { ...e, visible } : e));
}
