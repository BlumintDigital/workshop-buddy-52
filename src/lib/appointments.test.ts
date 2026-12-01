import { describe, expect, it } from "vitest";
import { appointmentStatusLabel, localISODate, projectTitleFromBooking, TIME_SLOTS } from "./appointments";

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

describe("TIME_SLOTS", () => {
  it("matches the grid book_appointment accepts: every half hour, 09:00 to 17:00", () => {
    expect(TIME_SLOTS[0]).toBe("09:00");
    expect(TIME_SLOTS[1]).toBe("09:30");
    expect(TIME_SLOTS[TIME_SLOTS.length - 1]).toBe("17:00");
    expect(TIME_SLOTS).toHaveLength(17);
  });
});
