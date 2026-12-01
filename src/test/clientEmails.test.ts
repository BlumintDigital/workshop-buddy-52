import { describe, expect, it } from "vitest";
import {
  appointmentEmail,
  projectStatusEmail,
  quoteRecipient,
  readyToShipEmail,
  shippedEmail,
} from "../../supabase/functions/_shared/clientEmails.ts";

describe("quoteRecipient (Send to client and quote reminders)", () => {
  it("a registered client gets their own email, never the walk-in address", () => {
    expect(quoteRecipient({ clientId: "c1", clientEmail: "client@x.com", walkInEmail: "old@x.com" })).toBe("client@x.com");
    expect(quoteRecipient({ clientId: "c1", clientEmail: null, walkInEmail: "old@x.com" })).toBe("");
  });
  it("the walk-in address only when there is no registered client", () => {
    expect(quoteRecipient({ clientId: null, clientEmail: null, walkInEmail: " walk@x.com " })).toBe("walk@x.com");
    expect(quoteRecipient({ clientId: null })).toBe("");
  });
});

describe("client emails written from database rows", () => {
  const evil = `<img src=x onerror=alert(1)>`;
  it("escape every database value", () => {
    const p = { ref: "P-1", title: evil, status: "in_progress" };
    for (const { html } of [
      projectStatusEmail(p, "https://x/projects/1"),
      readyToShipEmail(p, "https://x", evil),
      shippedEmail(p, { method: "courier", carrier: evil, tracking_number: evil }, "https://x"),
      appointmentEmail({ title: evil, appointment_date: "2026-12-02", appointment_time: "09:30:00", status: "confirmed" })!,
    ]) {
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;img");
    }
  });
  it("quote stage sends the quote email; other stages the status update", () => {
    expect(projectStatusEmail({ ref: "P-1", title: "Gearbox", status: "quote" }, "l").subject).toBe("Quote ready: P-1 · Gearbox");
    expect(projectStatusEmail({ ref: "P-1", title: "Gearbox", status: "review" }, "l").html).toContain("Quality check");
  });
  it("only confirmed and cancelled bookings email", () => {
    const a = { title: "MOT", appointment_date: "2026-12-02", appointment_time: "09:30:00" };
    expect(appointmentEmail({ ...a, status: "pending" })).toBeNull();
    expect(appointmentEmail({ ...a, status: "cancelled" })!.subject).toBe("Booking cancelled: MOT");
    expect(appointmentEmail({ ...a, status: "confirmed" })!.html).toContain("2 Dec 2026");
  });
  it("hand-over detail comes from the shipment", () => {
    expect(shippedEmail({ title: "Pump" }, { method: "pickup", collector_name: "Ann" }, "l").html).toContain("Collected by Ann");
    expect(shippedEmail({ title: "Pump" }, { method: "courier", carrier: "DPD", tracking_number: "T1" }, "l").subject).toBe("On its way: Pump");
  });
});
