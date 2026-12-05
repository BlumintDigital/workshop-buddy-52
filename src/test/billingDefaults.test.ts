import { describe, expect, it } from "vitest";
import { billingDefaultsFor, hasBillingDefaults, regionFromTimeZone } from "@/lib/billingDefaults";

describe("billing defaults from the region", () => {
  it("fills in pounds and 20% VAT for the UK", () => {
    expect(billingDefaultsFor("Europe/London")).toEqual({ currency: "GBP", taxRate: 20 });
  });

  it("fills in euros and 23% VAT for Ireland", () => {
    expect(billingDefaultsFor("Europe/Dublin")).toEqual({ currency: "EUR", taxRate: 23 });
  });

  it("leaves both blank anywhere else, or when the time zone is unknown", () => {
    expect(billingDefaultsFor("America/New_York")).toBeNull();
    expect(billingDefaultsFor("Europe/Paris")).toBeNull();
    expect(billingDefaultsFor(null)).toBeNull();
    expect(regionFromTimeZone("")).toBeNull();
  });
});

describe("hasBillingDefaults", () => {
  it("treats the table's starting USD at 0% as not set", () => {
    expect(hasBillingDefaults({ currency: "USD", default_tax_rate: 0 })).toBe(false);
    expect(hasBillingDefaults({ currency: "USD", default_tax_rate: null })).toBe(false);
    expect(hasBillingDefaults(null)).toBe(false);
  });

  it("counts a chosen currency or a tax rate as set", () => {
    expect(hasBillingDefaults({ currency: "GBP", default_tax_rate: 0 })).toBe(true);
    expect(hasBillingDefaults({ currency: "USD", default_tax_rate: 8.25 })).toBe(true);
  });
});
