import { describe, expect, it } from "vitest";
import { calloutFormError, calloutPayload, canSignOff, fieldWorkerMayOpen, groupByVisit, mapsUrl, telHref, visitLabel, type CalloutForm } from "./callouts";

const form = (over: Partial<CalloutForm> = {}): CalloutForm => ({
  title: "Boiler service",
  clientId: "",
  contactName: "Sam Lee",
  contactPhone: "07700 900123",
  siteAddress: "1 High Street\nLeeds LS1 1AA",
  visitDate: "2026-12-03",
  visitFrom: "09:00",
  visitTo: "11:00",
  crew: ["u1"],
  pricing: "on_site",
  fixedPrice: "",
  ...over,
});

describe("mapsUrl", () => {
  it("encodes the address on one line", () => {
    expect(mapsUrl("1 High Street\nLeeds LS1 1AA")).toBe("https://www.google.com/maps/search/?api=1&query=1%20High%20Street%20Leeds%20LS1%201AA");
  });
  it("escapes characters that would break the query", () => {
    expect(mapsUrl("Unit 3 & 4, Mill #2")).toContain("query=Unit%203%20%26%204%2C%20Mill%20%232");
  });
});

describe("telHref", () => {
  it("keeps a leading plus and only digits", () => {
    expect(telHref("+44 (0)7700 900-123")).toBe("tel:+4407700900123");
    expect(telHref("020 7946 0018")).toBe("tel:02079460018");
  });
  it("returns null for nothing to call", () => {
    expect(telHref(null)).toBeNull();
    expect(telHref("  ")).toBeNull();
    expect(telHref("n/a")).toBeNull();
  });
});

describe("visitLabel", () => {
  it("shows the day and window", () => {
    expect(visitLabel("2026-12-03", "09:00:00", "11:30:00")).toBe("Thu 3 Dec, 09:00–11:30");
  });
  it("copes with a missing start, end or date", () => {
    expect(visitLabel("2026-12-03", "09:00:00", null)).toBe("Thu 3 Dec, from 09:00");
    expect(visitLabel("2026-12-03", null, "17:00:00")).toBe("Thu 3 Dec, by 17:00");
    expect(visitLabel("2026-12-03")).toBe("Thu 3 Dec");
    expect(visitLabel(null)).toBe("No date");
  });
});

describe("fieldWorkerMayOpen", () => {
  it("allows My callouts, a project page and help", () => {
    for (const p of ["/staff/callouts", "/projects/abc-123", "/help", "/profile"]) expect(fieldWorkerMayOpen(p)).toBe(true);
  });
  it("keeps them out of lists, stock, reports and settings", () => {
    for (const p of ["/staff/dashboard", "/staff/projects", "/inventory", "/reports", "/admin/settings", "/shipping", "/projects/abc/edit"]) {
      expect(fieldWorkerMayOpen(p)).toBe(false);
    }
  });
});

describe("canSignOff", () => {
  it("allows approved, under-way and signed-but-unpaid callouts only", () => {
    expect(canSignOff("pending")).toBe(true);
    expect(canSignOff("in_progress")).toBe(true);
    expect(canSignOff("review")).toBe(true);
    expect(canSignOff("completed")).toBe(true);
    for (const s of ["received", "evaluation", "quote", "shipped", "cancelled"]) expect(canSignOff(s)).toBe(false);
  });
});

describe("groupByVisit", () => {
  it("splits by day and sorts each group", () => {
    const g = groupByVisit(
      [{ id: "c", visit_date: "2026-12-05" }, { id: "a", visit_date: "2026-12-01" }, { id: "t", visit_date: "2026-12-02" }, { id: "b", visit_date: "2026-12-04" }],
      "2026-12-02",
    );
    expect(g.earlier.map((c) => c.id)).toEqual(["a"]);
    expect(g.today.map((c) => c.id)).toEqual(["t"]);
    expect(g.upcoming.map((c) => c.id)).toEqual(["b", "c"]);
  });
});

describe("calloutFormError", () => {
  it("accepts a complete form", () => {
    expect(calloutFormError(form())).toBeNull();
  });
  it("names the first missing thing", () => {
    expect(calloutFormError(form({ title: " " }))).toBe("Say what the job is.");
    expect(calloutFormError(form({ contactName: "", contactPhone: "" }))).toMatch(/client or add/);
    expect(calloutFormError(form({ siteAddress: "" }))).toBe("Add the site address.");
    expect(calloutFormError(form({ visitDate: "" }))).toBe("Choose the visit date.");
    expect(calloutFormError(form({ visitFrom: "12:00", visitTo: "11:00" }))).toBe("The visit must end after it starts.");
    expect(calloutFormError(form({ crew: [] }))).toBe("Choose who's going.");
  });
  it("needs a price of 0 or more for a fixed-price callout", () => {
    expect(calloutFormError(form({ pricing: "fixed", fixedPrice: "" }))).toBe("Enter the fixed price.");
    expect(calloutFormError(form({ pricing: "fixed", fixedPrice: "-5" }))).toBe("Enter the fixed price.");
    expect(calloutFormError(form({ pricing: "fixed", fixedPrice: "120" }))).toBeNull();
  });
});

describe("calloutPayload", () => {
  it("sends a fixed price only for fixed pricing, and the quote choice", () => {
    expect(calloutPayload(form({ pricing: "fixed", fixedPrice: "120.5" }))).toMatchObject({ fixed_price: 120.5, needs_quote: false });
    expect(calloutPayload(form({ pricing: "quote", fixedPrice: "99" }))).toMatchObject({ fixed_price: null, needs_quote: true });
  });
  it("drops walk-in contact details when a client is chosen", () => {
    const p = calloutPayload(form({ clientId: "c1" }), { contactEmail: "x@example.com" });
    expect(p).toMatchObject({ client_id: "c1", contact_name: null, contact_email: null, visit_from: "09:00" });
  });
});
