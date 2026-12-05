// The modules an admin can grant to a person or a team. Checked in the database
// (has_permission) as well as here, so hiding a menu is never the only guard.

export const PERMISSIONS = [
  { key: "reception", label: "Can do reception", description: "Log work as it arrives, handle client requests and draft quotes." },
  { key: "planning", label: "Can plan work", description: "Split projects into tasks, assign people, request parts and draft quotes. Opens the workshop board." },
  { key: "quality", label: "Can check quality", description: "Check finished work and release it to shipping." },
  { key: "inventory", label: "Can manage stock", description: "Stock, parts requests, suppliers and purchase orders." },
  { key: "inventory_approve", label: "Can approve purchases", description: "Approve purchase orders. Managers can approve up to the limit set in Settings." },
  { key: "shipping", label: "Can ship", description: "Tell clients work is ready, record collections and courier shipments." },
  { key: "reports", label: "Can see reports and costs", description: "Reports, project profit and loss, and hourly costs." },
  { key: "billing", label: "Can invoice", description: "Create and send invoices." },
  { key: "take_payment", label: "Can take payment", description: "Take payment at the counter when handing over. Needs Can ship too." },
] as const;

/**
 * Ticked for a new staff member while the workshop has nobody in a team yet, so a small shop
 * works on day one. Money and private figures (invoicing, payments, purchase approval, reports
 * and hourly costs) are never ticked by default.
 */
export const DEFAULT_STAFF_PERMISSIONS: Permission[] = ["reception", "planning", "quality", "inventory", "shipping"];

// field_work isn't in the list above: it makes a staff member a "Field worker", which is set
// as a role from the People screens, never per team.
export type Permission = (typeof PERMISSIONS)[number]["key"] | "field_work";

export const PERMISSION_LABEL: Record<Permission, string> = {
  ...(Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.label])) as Record<(typeof PERMISSIONS)[number]["key"], string>),
  field_work: "Field worker",
};
