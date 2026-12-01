import { describe, expect, it } from "vitest";
import { isUnpaying, nextInvoiceStatuses } from "@/lib/invoiceStatus";
import { invoiceSentEmail } from "../../supabase/functions/_shared/clientEmails.ts";
import { paymentReceiptEmail } from "../../supabase/functions/_shared/receipt.ts";

describe("nextInvoiceStatuses", () => {
  it("never offers a way back to draft", () => {
    for (const s of ["sent", "overdue", "paid", "cancelled"]) {
      expect(nextInvoiceStatuses(s)).not.toContain("draft");
    }
  });

  it("treats cancelled as final", () => {
    expect(nextInvoiceStatuses("cancelled")).toEqual([]);
  });

  it("lets a paid invoice go back to unpaid, but not be cancelled", () => {
    expect(nextInvoiceStatuses("paid")).toEqual(["sent", "overdue"]);
  });

  it("offers nothing for an unknown status", () => {
    expect(nextInvoiceStatuses("weird")).toEqual([]);
  });
});

describe("isUnpaying", () => {
  it("is true only when leaving paid", () => {
    expect(isUnpaying("paid", "sent")).toBe(true);
    expect(isUnpaying("sent", "paid")).toBe(false);
    expect(isUnpaying("paid", "paid")).toBe(false);
  });
});

describe("payment emails", () => {
  it("the receipt says it's paid, not that there's a new invoice", () => {
    const { subject, html } = paymentReceiptEmail({ number: "INV-1", total: 120, currency: "GBP", paidOn: "1 Dec 2026", link: "https://x/invoices/1" });
    expect(subject).toBe("Payment received: INV-1");
    expect(html).toContain("GBP 120.00");
    expect(html).toContain("payment received");
    expect(html).toContain("nothing more to pay");
    expect(html).not.toContain("new invoice");
    expect(invoiceSentEmail({ invoice_number: "INV-1", total: 120, currency: "GBP" }, "https://x").html).toContain("new invoice");
  });
});
