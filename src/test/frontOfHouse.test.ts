import { describe, expect, it } from "vitest";
import { matchContacts, type RecentContact } from "@/components/project/IntakeForm";
import { goAheadSummary } from "@/components/project/IntakeDetails";

const contacts: RecentContact[] = [
  { name: "Jo Smith", phone: "07700 900123", email: null },
  { name: "Sam Patel", phone: null, email: "sam@example.com" },
  { name: null, phone: "+44 7700 900456", email: null },
];

describe("matchContacts", () => {
  it("finds a returning one-off customer by name, email or phone digits", () => {
    expect(matchContacts(contacts, "jo")).toEqual([contacts[0]]);
    expect(matchContacts(contacts, "SAM@EX")).toEqual([contacts[1]]);
    expect(matchContacts(contacts, "900 456")).toEqual([contacts[2]]);
  });
  it("needs at least two characters and caps the list", () => {
    expect(matchContacts(contacts, "j")).toEqual([]);
    expect(matchContacts(contacts, "07700", 1)).toHaveLength(1);
  });
});

describe("goAheadSummary", () => {
  const fmt = (n: number) => `£${n.toFixed(2)}`;
  it("says nothing when no one agreed", () => {
    expect(goAheadSummary({ authorised_by: null }, fmt)).toBeNull();
  });
  it("says who, how and the limit", () => {
    expect(goAheadSummary({ authorised_by: "Jo Smith", authorised_via: "phone", authorised_limit: 300 }, fmt)).toBe("Agreed by Jo Smith by phone, up to £300.00");
    expect(goAheadSummary({ authorised_by: "Jo", authorised_via: "in_person", authorised_limit: null }, fmt)).toBe("Agreed by Jo in person, no spend limit");
  });
});
