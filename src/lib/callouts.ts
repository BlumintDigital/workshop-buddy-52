// Callouts: projects done at the customer's site. Pure helpers shared by the New callout
// form, My callouts and the project page.

/** Google Maps search for a site address, which opens the Maps app on phones. */
export function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.replace(/\s+/g, " ").trim())}`;
}

/** A tel: link for a phone number as typed ("+44 7700 900123", "(020) 7946-0018"), or null. */
export function telHref(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 3) return null;
  return `tel:${raw.startsWith("+") ? "+" : ""}${digits}`;
}

/** "09:00" from a Postgres time ("09:00:00"). */
export function shortTime(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : "";
}

/** "Tue 2 Dec, 09:00–11:00", or just the date when there's no window. */
export function visitLabel(date: string | null, from?: string | null, to?: string | null): string {
  if (!date) return "No date";
  const d = new Date(`${date}T00:00:00`);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const start = shortTime(from);
  const end = shortTime(to);
  if (start && end) return `${day}, ${start}–${end}`;
  if (start) return `${day}, from ${start}`;
  if (end) return `${day}, by ${end}`;
  return day;
}

/** Pages a field worker can open. Anything else sends them to My callouts (the data is guarded in the database too). */
export function fieldWorkerMayOpen(pathname: string): boolean {
  return ["/staff/callouts", "/help", "/report-issue", "/profile"].includes(pathname) || /^\/projects\/[^/]+$/.test(pathname);
}

/**
 * Stages a callout can be signed off from: approved, under way, or (older data) in quality check.
 * "completed" means the customer has signed but payment was due, so it's finished from there.
 */
export const SIGN_OFF_STAGES = ["pending", "in_progress", "review", "completed"] as const;

export function canSignOff(status: string): boolean {
  return (SIGN_OFF_STAGES as readonly string[]).includes(status);
}

/** Open callouts split by visit day: earlier ones not yet signed off, today's, and upcoming. */
export function groupByVisit<T extends { visit_date: string | null }>(callouts: T[], today: string) {
  const byDate = (a: T, b: T) => (a.visit_date ?? "").localeCompare(b.visit_date ?? "");
  const sorted = [...callouts].sort(byDate);
  return {
    earlier: sorted.filter((c) => (c.visit_date ?? "") < today),
    today: sorted.filter((c) => c.visit_date === today),
    upcoming: sorted.filter((c) => (c.visit_date ?? "") > today),
  };
}

export type CalloutForm = {
  title: string;
  clientId: string;
  contactName: string;
  contactPhone: string;
  siteAddress: string;
  visitDate: string;
  visitFrom: string;
  visitTo: string;
  crew: string[];
  /** "quote": assess and quote first; "fixed": a set price; "on_site": price worked out on the day. */
  pricing: "quote" | "fixed" | "on_site";
  fixedPrice: string;
};

/** The first problem with a New callout form, in the words shown to the person, or null. */
export function calloutFormError(f: CalloutForm): string | null {
  if (!f.title.trim()) return "Say what the job is.";
  if (!f.clientId && !f.contactName.trim() && !f.contactPhone.trim()) return "Choose a client or add the customer's name or phone number.";
  if (!f.siteAddress.trim()) return "Add the site address.";
  if (!f.visitDate) return "Choose the visit date.";
  if (f.visitFrom && f.visitTo && f.visitTo <= f.visitFrom) return "The visit must end after it starts.";
  if (f.crew.length === 0) return "Choose who's going.";
  if (f.pricing === "fixed") {
    const n = Number(f.fixedPrice);
    if (f.fixedPrice.trim() === "" || !Number.isFinite(n) || n < 0) return "Enter the fixed price.";
  }
  return null;
}

/** The create_callout payload for a valid form. */
export function calloutPayload(f: CalloutForm, extra: { description?: string; contactEmail?: string } = {}) {
  return {
    title: f.title.trim(),
    description: extra.description?.trim() || null,
    client_id: f.clientId || null,
    contact_name: f.clientId ? null : f.contactName.trim() || null,
    contact_phone: f.contactPhone.trim() || null,
    contact_email: f.clientId ? null : extra.contactEmail?.trim() || null,
    site_address: f.siteAddress.trim(),
    visit_date: f.visitDate,
    visit_from: f.visitFrom || null,
    visit_to: f.visitTo || null,
    crew: f.crew,
    needs_quote: f.pricing === "quote",
    fixed_price: f.pricing === "fixed" ? Number(f.fixedPrice) : null,
  };
}
