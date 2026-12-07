import { Link, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { usePermissions } from "@/hooks/usePermissions";
import { useNavCounts } from "@/hooks/useNavCounts";
import { isItemActive, navKey, tabBarItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/**
 * Bottom navigation on phones (below 768px): the role's four main destinations
 * plus "More", which opens the full menu. Hidden on larger screens, where the
 * sidebar is always visible.
 */
export function MobileTabBar() {
  const { role } = useAuth();
  const { flags } = useFeatureFlags();
  const { has, isFieldWorker } = usePermissions();
  const counts = useNavCounts();
  const { setOpenMobile, openMobile } = useSidebar();
  const { pathname } = useLocation();

  if (!role) return null;
  const items = tabBarItems(navKey(role, isFieldWorker), flags, has);
  const anyActive = items.some((item) => isItemActive(item, pathname));

  const tabClass = (active: boolean) =>
    cn(
      "relative flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-glow",
      active ? "bg-glow text-glow-foreground" : "text-ink-muted hover:text-ink-foreground",
    );

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-40 flex gap-1 rounded-full bg-ink p-1.5 shadow-elevation md:hidden"
    >
      {items.map((item) => {
        const active = isItemActive(item, pathname);
        const count = item.count ? counts[item.count] ?? 0 : 0;
        return (
          <Link key={item.url} to={item.url} className={tabClass(active)} aria-current={active ? "page" : undefined}>
            <span className="relative">
              <item.icon className="h-5 w-5" aria-hidden />
              {count > 0 && (
                <span className="absolute -right-2.5 -top-1.5 min-w-[18px] rounded-full bg-destructive px-1 text-center text-xs font-semibold leading-[18px] text-destructive-foreground">
                  {count > 99 ? "99+" : count}
                  <span className="sr-only"> need attention</span>
                </span>
              )}
            </span>
            {item.short ?? item.title}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={() => setOpenMobile(true)}
        className={tabClass(openMobile || !anyActive)}
        aria-label="More pages"
      >
        <Menu className="h-5 w-5" aria-hidden />
        More
      </button>
    </nav>
  );
}
