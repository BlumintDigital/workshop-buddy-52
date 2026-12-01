import { describe, expect, it } from "vitest";
import { notifyOutcomeMessage } from "./invoiceNotify";

describe("notifyOutcomeMessage", () => {
  it("says which channels went, adding the later note only on full success", () => {
    expect(notifyOutcomeMessage({ channels: ["in-app", "email"], emailNote: "" }, " Later.")).toEqual({ tone: "success", text: "Client notified via in-app, email. Later." });
  });
  it("warns when the email didn't go", () => {
    expect(notifyOutcomeMessage({ channels: ["in-app"], emailNote: "The email didn't send." })).toEqual({ tone: "warning", text: "Client notified via in-app. The email didn't send." });
  });
  it("is an error when nothing went", () => {
    expect(notifyOutcomeMessage({ channels: [], emailNote: "" })).toEqual({ tone: "error", text: "Couldn't notify the client. Please try again." });
  });
});
