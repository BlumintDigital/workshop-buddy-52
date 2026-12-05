// Navigation structure shared by the sidebar (desktop) and the bottom tab bar (phones).

import {
  Activity,
  AlertCircle,
  BarChart3,
  BookOpen,
  Briefcase,
  Calendar,
  Cog,
  FileText,
  Home,
  Inbox,
  KeyRound,
  MapPin,
  MessageSquare,
  Package,
  Settings,
  SquareKanban,
  ShieldCheck,
  Target,
  Truck,
  Upload,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { AppRole } from "@/hooks/useAuth";
import type { FeatureKey } from "@/hooks/useFeatureFlags";
import type { NavCountKey } from "@/hooks/useNavCounts";
import type { Permission } from "@/lib/permissions";

export type NavItem = {
  title: string;
  /** Shorter label for the tab bar. */
  short?: string;
  url: string;
  icon: LucideIcon;
  features?: FeatureKey[];
  /** Live count shown as a badge. */
  count?: NavCountKey;
  /** Match only the exact path (for home screens), not child routes. */
  exact?: boolean;
  /** Shown only to people who hold this permission (admins hold every one). */
  permission?: Permission;
  /** Other pages that belong to this item (highlighted with it). */
  also?: string[];
  /** Title comes from the workshop's industry profile (Machines, Vehicles, Fleet, Equipment). */
  industryLabel?: boolean;
};

export type NavGroup = {
  /** Omitted for the primary list, which needs no heading. */
  label?: string;
  /** Collapsed by default unless the current page is inside it. */
  collapsible?: boolean;
  items: NavItem[];
};

const HELP: NavGroup = {
  label: "Help",
  items: [
    { title: "User Guide", url: "/help", icon: BookOpen },
    { title: "Report Issue", url: "/report-issue", icon: AlertCircle },
  ],
};

const TODAY_ADMIN: NavItem = { title: "Today", url: "/admin/dashboard", icon: Home, exact: true };
const TODAY_MANAGER: NavItem = { title: "Today", url: "/manager/dashboard", icon: Home, exact: true };
const BOARD: NavItem = { title: "Workshop board", short: "Board", url: "/board", icon: SquareKanban, permission: "planning" };
const RECEPTION: NavItem = { title: "Reception", url: "/reception", icon: Inbox, count: "requests", permission: "reception" };
const BOOKINGS: NavItem = { title: "Bookings", url: "/bookings", icon: Calendar, features: ["appointments"] };
const STOCK: NavItem = { title: "Inventory", short: "Stock", url: "/inventory", icon: Package, features: ["inventory"], count: "lowStock", permission: "inventory" };
const SHIPPING: NavItem = { title: "Shipping", url: "/shipping", icon: Truck, features: ["shipping"], count: "toShip", permission: "shipping" };
const REPORTS: NavItem = { title: "Reports", url: "/reports", icon: BarChart3, features: ["reports"], permission: "reports" };
const PEOPLE: NavItem = { title: "People", url: "/people", icon: Users };

/** Machines, clients and the rarely-used extras, under their own heading (owner and manager). */
const business = (extra: NavItem[] = []): NavGroup => ({
  label: "Business",
  items: [
    { title: "Assets", url: "/assets", icon: Cog, features: ["assets"], count: "assetsDue", industryLabel: true },
    ...extra,
    REPORTS,
    { title: "Goals", url: "/goals", icon: Target, features: ["goals"] },
  ],
});

/** A role, or "field": a staff member who works as a field worker (see is_field_worker). */
export type NavKey = AppRole | "field";

export function navKey(role: AppRole, fieldWorker: boolean): NavKey {
  return role === "staff" && fieldWorker ? "field" : role;
}

// Daily work first; everything else under Business or Admin (simplicity audit S1, S12).
// Managers hold every permission, so the permission gates only thin out the technician's menu.
export const NAV_GROUPS: Record<NavKey, NavGroup[]> = {
  admin: [
    {
      items: [
        TODAY_ADMIN,
        { title: "Projects", url: "/admin/projects", icon: Briefcase, count: "reviewJobs" },
        BOARD,
        RECEPTION,
        BOOKINGS,
        { title: "Invoices", url: "/admin/invoices", icon: FileText, count: "overdueInvoices" },
        STOCK,
        SHIPPING,
      ],
    },
    business([{ title: "Clients", url: "/admin/clients", icon: UserCheck, features: ["client_portal"] }]),
    {
      label: "Admin",
      collapsible: true,
      items: [
        PEOPLE,
        { title: "Settings", url: "/admin/settings", icon: Settings },
        { title: "Activity Logs", url: "/admin/activity-logs", icon: Activity },
        { title: "Access Review", url: "/admin/access-review", icon: ShieldCheck },
        { title: "Signup Codes", url: "/admin/signup-codes", icon: KeyRound },
        { title: "Import and export", url: "/admin/import", icon: Upload },
        { title: "Issue Reports", url: "/admin/feedback", icon: MessageSquare },
      ],
    },
    HELP,
  ],
  manager: [
    {
      items: [
        TODAY_MANAGER,
        { title: "Projects", url: "/manager/projects", icon: Briefcase, count: "reviewJobs" },
        BOARD,
        RECEPTION,
        BOOKINGS,
        { title: "Invoices", url: "/manager/invoices", icon: FileText, count: "overdueInvoices" },
        STOCK,
        SHIPPING,
      ],
    },
    business(),
    {
      label: "Admin",
      collapsible: true,
      items: [PEOPLE, { title: "Signup Codes", url: "/admin/signup-codes", icon: KeyRound }, { title: "Import and export", url: "/admin/import", icon: Upload }],
    },
    HELP,
  ],
  // My day and My projects; the rest only with the permission for it. Goals is a workshop-wide
  // floor screen (no goals are set per person), so it isn't in a technician's menu.
  staff: [
    {
      items: [
        { title: "My day", url: "/staff/dashboard", icon: Home, exact: true },
        { title: "My projects", short: "Projects", url: "/staff/projects", icon: Briefcase, count: "myOpenJobs" },
        { title: "Schedule", url: "/staff/schedule", icon: Calendar, features: ["appointments"] },
        BOARD,
        RECEPTION,
        STOCK,
        SHIPPING,
        { title: "Invoices", url: "/invoices", icon: FileText, permission: "billing" },
        REPORTS,
      ],
    },
    HELP,
  ],
  // Field workers see their callouts and nothing else of the business.
  field: [
    { items: [{ title: "My callouts", short: "Callouts", url: "/staff/callouts", icon: MapPin, exact: true }] },
    HELP,
  ],
  client: [
    {
      items: [
        // The full list (/client/projects, with a Finished filter) sits behind "Your orders" too.
        { title: "Your orders", short: "Orders", url: "/client/dashboard", icon: Home, exact: true, also: ["/client/projects"], count: "quotesToDecide", features: ["client_portal"] },
        { title: "Assets", url: "/client/assets", icon: Cog, features: ["client_portal", "assets"], industryLabel: true },
        { title: "Bookings", url: "/client/appointments", icon: Calendar, features: ["client_portal", "appointments"] },
        { title: "Invoices", url: "/client/invoices", icon: FileText, features: ["client_portal"] },
      ],
    },
    HELP,
  ],
};

/** Up to four destinations for the phone tab bar; "More" (the full menu) is always added after them. */
export const TAB_BAR_URLS: Record<NavKey, string[]> = {
  field: ["/staff/callouts"],
  admin: ["/admin/dashboard", "/admin/projects", "/reception", "/admin/invoices"],
  manager: ["/manager/dashboard", "/manager/projects", "/reception", "/manager/invoices"],
  staff: ["/staff/dashboard", "/staff/projects", "/staff/schedule"],
  client: ["/client/dashboard", "/client/invoices", "/client/appointments"],
};

/** The menu for one person: groups with only the items their features and permissions allow. */
export function visibleNav(key: NavKey, flags: Partial<Record<FeatureKey, boolean>>, can: (p: Permission) => boolean = () => true): NavGroup[] {
  return NAV_GROUPS[key]
    .map((g) => ({ ...g, items: g.items.filter((item) => isItemEnabled(item, flags, can)) }))
    .filter((g) => g.items.length > 0);
}

export function isItemEnabled(item: NavItem, flags: Partial<Record<FeatureKey, boolean>>, can: (p: Permission) => boolean = () => true): boolean {
  return (!item.features || item.features.every((f) => flags[f])) && (!item.permission || can(item.permission));
}

export function isItemActive(item: NavItem, pathname: string): boolean {
  return [item.url, ...(item.also ?? [])].some((url, i) =>
    pathname === url || ((i > 0 || !item.exact) && pathname.startsWith(`${url}/`)),
  );
}

export function tabBarItems(role: NavKey, flags: Partial<Record<FeatureKey, boolean>>, can?: (p: Permission) => boolean): NavItem[] {
  const all = NAV_GROUPS[role].flatMap((g) => g.items);
  return TAB_BAR_URLS[role]
    .map((url) => all.find((i) => i.url === url))
    .filter((i): i is NavItem => !!i && isItemEnabled(i, flags, can));
}
