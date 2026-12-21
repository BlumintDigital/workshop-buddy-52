import { useState } from "react";
import { useIndustry } from "@/lib/industry";
import { ChevronDown, ChevronRight, LogOut, Monitor, Moon, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import { usePermissions } from "@/hooks/usePermissions";
import { NavLink } from "@/components/NavLink";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { useNavCounts, type NavCounts } from "@/hooks/useNavCounts";
import { useWorkshopSettings } from "@/hooks/useWorkshopSettings";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { resolveLogoUrl, useDefaultLogoOnError } from "@/lib/branding";
import { isItemActive, navKey, visibleNav, type NavGroup, type NavItem } from "@/lib/navigation";
import { initials as getInitials } from "@/lib/profileNames";
import { cn } from "@/lib/utils";

const COLLAPSE_KEY = "nav-collapsed-groups";

function readCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || "{}");
  } catch {
    return {};
  }
}

function NavItems({
  items,
  pathname,
  collapsed,
  counts,
  onNavigate,
}: {
  items: NavItem[];
  pathname: string;
  collapsed: boolean;
  counts: NavCounts;
  onNavigate: () => void;
}) {
  const industry = useIndustry();
  return (
    <SidebarMenu>
      {items.map((item) => {
        const count = item.count ? counts[item.count] ?? 0 : 0;
        const title = item.industryLabel ? industry.asset.navLabel : item.title;
        return (
          <SidebarMenuItem key={item.url}>
            <SidebarMenuButton asChild isActive={isItemActive(item, pathname)} tooltip={title}>
              <NavLink
                to={item.url}
                end={item.exact}
                className="min-h-[44px] rounded-[14px] px-3 text-sidebar-foreground transition-colors duration-150 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                onClick={onNavigate}
              >
                <item.icon className="h-5 w-5" />
                {!collapsed && <span>{title}</span>}
              </NavLink>
            </SidebarMenuButton>
            {count > 0 && !collapsed && (
              <SidebarMenuBadge
                className="right-2 rounded-full bg-glow px-2 font-semibold text-glow-foreground peer-hover/menu-button:text-glow-foreground peer-data-[active=true]/menu-button:text-glow-foreground peer-data-[size=default]/menu-button:top-3"
                aria-label={`${count} need attention`}
              >
                {count}
              </SidebarMenuBadge>
            )}
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

export function AppSidebar() {
  const { state, setOpenMobile } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const navigate = useNavigate();
  const { role, profile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const { has, isFieldWorker } = usePermissions();
  const { flags } = useFeatureFlags();
  const counts = useNavCounts();
  const { data: settings } = useWorkshopSettings();
  const workshopName = settings?.workshop_name || "Shoplane";
  const logoUrl = settings?.logo_url ?? null;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(readCollapsed);
  const roleName = isFieldWorker ? "Field worker" : role;

  const groups: NavGroup[] = visibleNav(navKey(role || "client", isFieldWorker), flags, has);

  const toggleGroup = (label: string, open: boolean) => {
    const next = { ...collapsedGroups, [label]: !open };
    setCollapsedGroups(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable: keep the choice for this session only.
    }
  };

  const initials = getInitials(profile?.full_name || "U");

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth");
  };

  const handleNavClick = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon" variant="floating">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="cursor-default hover:bg-transparent">
              <img src={resolveLogoUrl(logoUrl)} alt={workshopName} className="h-8 w-8 shrink-0 rounded-lg object-contain" onError={useDefaultLogoOnError} />
              {!collapsed && (
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-semibold text-sidebar-accent-foreground">{workshopName}</span>
                  <span className="text-xs capitalize text-sidebar-foreground">{roleName || "user"}</span>
                </div>
              )}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="[&::-webkit-scrollbar]:hidden [scrollbar-width:none] [-ms-overflow-style:none]">
        <nav aria-label="Main menu" className="flex flex-col gap-2">
        {groups.map((group, index) => {
          const key = group.label ?? `group-${index}`;
          const items = (
            <NavItems items={group.items} pathname={location.pathname} collapsed={collapsed} counts={counts} onNavigate={handleNavClick} />
          );

          if (group.collapsible && group.label && !collapsed) {
            const containsActive = group.items.some((item) => isItemActive(item, location.pathname));
            const open = containsActive || collapsedGroups[group.label] === false;
            return (
              <Collapsible key={key} open={open} onOpenChange={(o) => toggleGroup(group.label!, o)} asChild>
                <SidebarGroup>
                  <SidebarGroupLabel asChild className="text-xs font-medium text-sidebar-foreground">
                    <CollapsibleTrigger className="flex w-full items-center gap-1 hover:text-sidebar-accent-foreground">
                      {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      {group.label}
                    </CollapsibleTrigger>
                  </SidebarGroupLabel>
                  <CollapsibleContent>
                    <SidebarGroupContent>{items}</SidebarGroupContent>
                  </CollapsibleContent>
                </SidebarGroup>
              </Collapsible>
            );
          }

          return (
            <SidebarGroup key={key}>
              {group.label && (
                <SidebarGroupLabel className="text-xs font-medium text-sidebar-foreground">{group.label}</SidebarGroupLabel>
              )}
              <SidebarGroupContent>{items}</SidebarGroupContent>
            </SidebarGroup>
          );
        })}
        </nav>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className={cn("min-h-[44px] rounded-2xl transition-colors duration-150 hover:bg-sidebar-accent/60", !collapsed && "bg-card")}>
                  <Avatar className="h-8 w-8">
                    {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={profile.full_name || "Avatar"} />}
                    <AvatarFallback className="bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">{initials}</AvatarFallback>
                  </Avatar>
                  {!collapsed && (
                    <div className="flex flex-1 flex-col gap-0.5 leading-none">
                      <span className="text-sm font-medium text-sidebar-accent-foreground">{profile?.full_name || "User"}</span>
                      <span className="text-xs capitalize text-sidebar-foreground">{roleName}</span>
                    </div>
                  )}
                  {!collapsed && <ChevronDown className="ml-auto h-4 w-4 text-sidebar-foreground" />}
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-56">
                <DropdownMenuItem onClick={() => { navigate("/profile"); setOpenMobile(false); }} className="min-h-[44px]">
                  <User className="mr-2 h-4 w-4" />
                  Profile
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Appearance</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                  <DropdownMenuRadioItem value="light" className="min-h-[40px]">
                    <Sun className="mr-2 h-4 w-4" />
                    Light
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark" className="min-h-[40px]">
                    <Moon className="mr-2 h-4 w-4" />
                    Dark
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system" className="min-h-[40px]">
                    <Monitor className="mr-2 h-4 w-4" />
                    Match device
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleSignOut} className="min-h-[44px]">
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
