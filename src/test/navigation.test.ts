import { describe, expect, it } from "vitest";
import { NAV_GROUPS, isItemActive, tabBarItems, visibleNav, type NavKey } from "@/lib/navigation";
import type { Permission } from "@/lib/permissions";

const allOn = { appointments: true, client_portal: true, reports: true, goals: true, assets: true, inventory: true, shipping: true };
const none = () => false;
const only = (...ps: Permission[]) => (p: Permission) => ps.includes(p);
const titles = (key: NavKey, flags: Record<string, boolean>, can?: (p: Permission) => boolean, label?: string) =>
  visibleNav(key, flags, can)
    .filter((g) => g.label === label)
    .flatMap((g) => g.items.map((i) => i.title));

describe("navigation", () => {
  it("gives every role at most four tab-bar destinations that exist in its menu", () => {
    for (const role of ["admin", "manager", "staff", "client", "field"] as const) {
      const tabs = tabBarItems(role, allOn);
      expect(tabs.length).toBeGreaterThan(0);
      expect(tabs.length).toBeLessThanOrEqual(4);
      const menuUrls = NAV_GROUPS[role].flatMap((g) => g.items.map((i) => i.url));
      tabs.forEach((t) => expect(menuUrls).toContain(t.url));
    }
  });

  it("drops tabs whose feature is switched off", () => {
    const tabs = tabBarItems("client", { ...allOn, appointments: false });
    expect(tabs.map((t) => t.url)).not.toContain("/client/appointments");
  });

  it("highlights a section on its detail pages but keeps home screens exact", () => {
    const people = NAV_GROUPS.admin.flatMap((g) => g.items).find((i) => i.url === "/people")!;
    const today = NAV_GROUPS.admin[0].items[0];
    expect(isItemActive(people, "/people/123")).toBe(true);
    expect(isItemActive(people, "/peoplesettings")).toBe(false);
    expect(isItemActive(today, "/admin/dashboard")).toBe(true);
    expect(isItemActive(today, "/admin/dashboard/extra")).toBe(false);
  });

  it("gives the owner daily work first, then Business, then Admin", () => {
    expect(titles("admin", allOn)).toEqual(["Today", "Projects", "Workshop board", "Reception", "Bookings", "Invoices", "Inventory", "Shipping"]);
    expect(titles("admin", allOn, undefined, "Business")).toEqual(["Assets", "Clients", "Reports", "Goals"]);
    expect(titles("admin", allOn, undefined, "Admin")[0]).toBe("People");
  });

  it("shows Stock, Shipping and Bookings only when that feature is in use", () => {
    const main = titles("admin", { ...allOn, inventory: false, shipping: false, appointments: false });
    expect(main).toEqual(["Today", "Projects", "Workshop board", "Reception", "Invoices"]);
  });

  it("gives managers the owner's menu without the admin pages", () => {
    expect(titles("manager", allOn)).toEqual(["Today", "Projects", "Workshop board", "Reception", "Bookings", "Invoices", "Inventory", "Shipping"]);
    expect(titles("manager", allOn, undefined, "Business")).toEqual(["Assets", "Reports", "Goals"]);
    expect(titles("manager", allOn, undefined, "Admin")).toEqual(["People", "Signup Codes", "Import and export"]);
  });

  it("gives a technician with no permissions just My day, My projects and their schedule", () => {
    expect(titles("staff", allOn, none)).toEqual(["My day", "My projects", "Schedule"]);
    expect(titles("staff", { ...allOn, appointments: false }, none)).toEqual(["My day", "My projects"]);
  });

  it("adds a technician's extra pages only for what they can do", () => {
    expect(titles("staff", allOn, only("planning", "inventory"))).toEqual(["My day", "My projects", "Schedule", "Workshop board", "Inventory"]);
    expect(titles("staff", allOn, only("shipping", "billing", "reports"))).toEqual(["My day", "My projects", "Schedule", "Shipping", "Invoices", "Reports"]);
    // Goals is a workshop-wide floor screen: never in a technician's menu.
    expect(visibleNav("staff", allOn).flatMap((g) => g.items.map((i) => i.title))).not.toContain("Goals");
  });

  it("never gives Stock a main tab-bar slot for a technician", () => {
    expect(tabBarItems("staff", allOn).map((t) => t.url)).not.toContain("/inventory");
  });

  it("gives a client one Your orders item that also covers the full list", () => {
    const main = titles("client", allOn);
    expect(main).toEqual(["Your orders", "Assets", "Bookings", "Invoices"]);
    const orders = NAV_GROUPS.client[0].items[0];
    expect(isItemActive(orders, "/client/projects")).toBe(true);
    expect(isItemActive(orders, "/client/dashboard/x")).toBe(false);
  });

  it("keeps a field worker to their callouts", () => {
    expect(titles("field", allOn)).toEqual(["My callouts"]);
  });
});
