/** Stock maths shared by the project parts card, usage report and receiving. */

/** A quantity for display: up to 3 decimals, no trailing zeros, no float noise (0.1 + 0.2 shows as 0.3). */
export const formatQty = (n: number) => String(Number(Number(n).toFixed(3)));

type Movement = { type: string; quantity: number | string; unit_cost?: number | string | null };

/** Parts on a project: issued ("out") counts up, returned ("in") counts down. */
export const projectQty = (m: Movement) => (m.type === "out" ? 1 : -1) * Number(m.quantity);

/**
 * What a movement costs the project, at the cost it moved at. Movements from
 * before costs were kept fall back to the item's cost today.
 */
export const projectCost = (m: Movement, currentUnitCost: number | string | null | undefined) =>
  projectQty(m) * Number(m.unit_cost ?? currentUnitCost ?? 0);

/** Purchase order lines where more is entered than is still to come. */
export function overReceived<L extends { id?: string; quantity: number; quantity_received: number }>(lines: L[], entered: Record<string, string>): L[] {
  // Compared at 3 decimals, so 0.3 still to come after receiving 0.1 + 0.2 isn't "over".
  return lines.filter((l) => Number(formatQty(Number(entered[l.id!] ?? 0))) > Number(formatQty(Math.max(l.quantity - l.quantity_received, 0))));
}
