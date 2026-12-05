// Currency and VAT a new workshop most likely uses, offered in the setup checklist.
// The workshop's database doesn't record where it is (the region lives in Shoplane Control), so the
// owner's time zone stands in for it. Anywhere else gets no guess and the owner fills both in.

export type BillingRegion = "GB" | "IE";

export const BILLING_DEFAULTS: Record<BillingRegion, { currency: string; taxRate: number }> = {
  GB: { currency: "GBP", taxRate: 20 },
  IE: { currency: "EUR", taxRate: 23 },
};

const TIME_ZONE_REGION: Record<string, BillingRegion> = {
  "Europe/London": "GB",
  "Europe/Belfast": "GB",
  GB: "GB",
  "Europe/Dublin": "IE",
  Eire: "IE",
};

export function regionFromTimeZone(timeZone: string | null | undefined): BillingRegion | null {
  return (timeZone && TIME_ZONE_REGION[timeZone]) || null;
}

/** Defaults for the owner's time zone, or null to leave the fields blank. */
export function billingDefaultsFor(timeZone: string | null | undefined): { currency: string; taxRate: number } | null {
  const region = regionFromTimeZone(timeZone);
  return region ? BILLING_DEFAULTS[region] : null;
}

export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether the workshop has set its currency and tax. The table starts every workshop at USD and 0%,
 * so either one changed counts. A shop that really is USD at 0% saves the step and it is put away.
 */
export function hasBillingDefaults(s: { currency?: string | null; default_tax_rate?: number | null } | null | undefined): boolean {
  if (!s) return false;
  return (!!s.currency && s.currency !== "USD") || Number(s.default_tax_rate ?? 0) > 0;
}
