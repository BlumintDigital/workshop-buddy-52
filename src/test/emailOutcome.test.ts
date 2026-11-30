import { describe, expect, it, vi } from "vitest";
import { emailOutcome, emailOutcomeNote } from "@/lib/email";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("emailOutcome", () => {
  it("reads the send-email reply truthfully", () => {
    expect(emailOutcome({ ok: true }, null)).toBe("sent");
    // Email switched off in Settings: a 200 that sent nothing.
    expect(emailOutcome({ ok: true, skipped: "email_notifications_disabled" }, null)).toBe("skipped");
    expect(emailOutcome({ ok: false, error: "bad key" }, null)).toBe("failed");
    expect(emailOutcome(null, new Error("503"))).toBe("failed");
    expect(emailOutcome(null, null)).toBe("failed");
  });

  it("only adds a note when the email didn't go", () => {
    expect(emailOutcomeNote("sent")).toBe("");
    expect(emailOutcomeNote("skipped")).toMatch(/email is off/);
    expect(emailOutcomeNote("failed")).toMatch(/didn't send/);
  });
});
