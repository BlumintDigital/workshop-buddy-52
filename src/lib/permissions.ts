// The modules an admin can grant to a person or a team. Checked in the database
// (has_permission) as well as here, so hiding a menu is never the only guard.

export const PERMISSIONS = [
  { key: "reception", label: "Reception", description: "Log machines as they arrive and handle client requests." },
  { key: "planning", label: "Project planning", description: "Split projects into team tasks, assign people and request parts." },
  { key: "quality", label: "Quality check", description: "Check finished work and release it to shipping." },
  { key: "inventory", label: "Inventory", description: "Stock, parts requests, suppliers and purchase orders." },
  { key: "inventory_approve", label: "Approve purchases", description: "Approve purchase orders. Managers can approve up to the limit set in Settings." },
  { key: "shipping", label: "Shipping", description: "Tell clients items are ready, record collections and courier shipments." },
  { key: "reports", label: "Reports and costs", description: "Reports, project profit and loss, and labour rates." },
  { key: "billing", label: "Billing", description: "Create and send invoices." },
  { key: "take_payment", label: "Take payment", description: "Take payment at the counter when handing over. Needs Shipping too." },
] as const;

// field_work isn't in the list above: it makes a staff member a "Field worker", which is set
// as a role from the People screens, never per team.
export type Permission = (typeof PERMISSIONS)[number]["key"] | "field_work";

export const PERMISSION_LABEL: Record<Permission, string> = {
  ...(Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.label])) as Record<(typeof PERMISSIONS)[number]["key"], string>),
  field_work: "Field worker",
};
