import { describe, expect, it } from "vitest";
import { appointmentStatusLabel, localISODate, projectTitleFromBooking } from "./appointments";

describe("appointmentStatusLabel", () => {
  it("doesn't call an unconfirmed booking booked", () => {
    expect(appointmentStatusLabel("pending")).toBe("Booking received");
    expect(appointmentStatusLabel("confirmed")).toBe("Confirmed");
    expect(appointmentStatusLabel("cancelled")).toBe("Cancelled");
  });
  it("falls back to readable words", () => {
    expect(appointmentStatusLabel("some_new_state")).toBe("some new state");
  });
});

describe("projectTitleFromBooking", () => {
  it("drops the Drop-off prefix", () => {
    expect(projectTitleFromBooking("Drop-off: Gearbox noise")).toBe("Gearbox noise");
    expect(projectTitleFromBooking("Oil change")).toBe("Oil change");
  });
});

describe("localISODate", () => {
  it("uses the local calendar day", () => {
    expect(localISODate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
