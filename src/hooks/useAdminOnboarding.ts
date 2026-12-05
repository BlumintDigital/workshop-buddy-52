import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useFeature } from "@/hooks/useFeatureFlags";
import { useWorkshopSettings } from "@/hooks/useWorkshopSettings";
import { DASHBOARD_KEY, DASHBOARD_STALE_MS } from "@/hooks/useDashboardQueries";
import { hasBillingDefaults } from "@/lib/billingDefaults";

export type AdminOnboardingStepId =
  | "workshop_settings"
  | "billing"
  | "email"
  | "team_invites"
  | "client"
  | "job"
  | "inventory";

export type AdminOnboardingMetrics = {
  hasWorkshopDetails: boolean;
  /** Currency or tax rate set (see hasBillingDefaults). Optional so older callers default to not set. */
  hasBillingDefaults?: boolean;
  /** Email notifications are on (Settings, Email). Optional so older callers default to off. */
  emailEnabled?: boolean;
  teamCount: number;
  inviteCodeCount: number;
  clientCount: number;
  jobCount: number;
  inventoryCount: number;
};

export type AdminOnboardingStep = {
  id: AdminOnboardingStepId;
  title: string;
  description: string;
  href: string;
  cta: string;
  completed: boolean;
  skipped: boolean;
  skippable: boolean;
};

type OnboardingProgress = {
  user_id: string;
  skipped_steps: string[];
  dismissed_at: string | null;
};

const DEFAULT_METRICS: AdminOnboardingMetrics = {
  hasWorkshopDetails: false,
  teamCount: 0,
  inviteCodeCount: 0,
  clientCount: 0,
  jobCount: 0,
  inventoryCount: 0,
};

export const ADMIN_ONBOARDING_STEP_DEFINITIONS: Array<Omit<AdminOnboardingStep, "completed" | "skipped">> = [
  {
    id: "workshop_settings",
    title: "Add workshop details",
    description: "Set your workshop name, contact details, branding, and notification preferences.",
    href: "/admin/settings",
    cta: "Open settings",
    skippable: true,
  },
  {
    id: "billing",
    title: "Set your currency and VAT",
    description: "New invoices and quotes start with these. You can change them later in Settings.",
    href: "/admin/settings?tab=billing",
    cta: "Open settings",
    skippable: true,
  },
  {
    id: "email",
    title: "Turn on email",
    description: "Email is off until you turn it on. Until then, clients don't get invoices, quotes or reminders by email.",
    href: "/admin/settings?tab=email",
    cta: "Open email settings",
    skippable: true,
  },
  {
    id: "team_invites",
    title: "Invite your team",
    description: "Create an invite code or add another staff member so projects can be assigned when you are ready.",
    href: "/admin/signup-codes",
    cta: "Create invite",
    skippable: true,
  },
  {
    id: "client",
    title: "Add your first client",
    description: "Create a client company or contact. Projects can still be created first and linked to a client later.",
    href: "/admin/clients",
    cta: "Add client",
    skippable: true,
  },
  {
    id: "job",
    title: "Create your first project",
    description: "Add a real project or quote. You can leave staff and client unassigned until those records exist.",
    href: "/admin/projects",
    cta: "Create project",
    skippable: true,
  },
  {
    id: "inventory",
    title: "Add inventory items",
    description: "Track stock, reorder points, and low-stock alerts for materials or parts.",
    href: "/inventory/stock",
    cta: "Add inventory",
    skippable: true,
  },
];

export function buildAdminOnboardingSteps(
  metrics: AdminOnboardingMetrics,
  skippedSteps: string[] = [],
  /** Steps for switched-off features are left out. */
  features: { inventory?: boolean } = {},
): AdminOnboardingStep[] {
  const skipped = new Set(skippedSteps);
  const completedByStep: Record<AdminOnboardingStepId, boolean> = {
    workshop_settings: metrics.hasWorkshopDetails,
    billing: !!metrics.hasBillingDefaults,
    email: !!metrics.emailEnabled,
    team_invites: metrics.teamCount > 1 || metrics.inviteCodeCount > 0,
    client: metrics.clientCount > 0,
    job: metrics.jobCount > 0,
    inventory: metrics.inventoryCount > 0,
  };

  return ADMIN_ONBOARDING_STEP_DEFINITIONS.filter((step) => step.id !== "inventory" || features.inventory !== false).map((step) => ({
    ...step,
    completed: completedByStep[step.id],
    skipped: skipped.has(step.id),
  }));
}

const ONBOARDING_KEY = "admin-onboarding";

async function fetchOnboardingCounts() {
  const [teamRes, inviteRes, clientRes, jobRes, inventoryRes, emailRes] = await Promise.all([
    supabase.from("user_roles").select("*", { count: "exact", head: true }).in("role", ["admin", "manager", "staff"]),
    supabase.from("signup_codes").select("*", { count: "exact", head: true }),
    supabase.from("user_roles").select("*", { count: "exact", head: true }).eq("role", "client"),
    supabase.from("jobs").select("*", { count: "exact", head: true }),
    supabase.from("inventory_items").select("*", { count: "exact", head: true }),
    supabase.from("workshop_settings").select("email_notifications_enabled").eq("id", 1).maybeSingle(),
  ]);
  return {
    teamCount: teamRes.count ?? 0,
    inviteCodeCount: inviteRes.count ?? 0,
    clientCount: clientRes.count ?? 0,
    jobCount: jobRes.count ?? 0,
    inventoryCount: inventoryRes.count ?? 0,
    emailEnabled: !!emailRes.data?.email_notifications_enabled,
  };
}

export function useAdminOnboarding() {
  const { user, role } = useAuth();
  const inventoryEnabled = useFeature("inventory");
  const queryClient = useQueryClient();
  const { data: settings } = useWorkshopSettings();
  const [updating, setUpdating] = useState(false);
  const isAdmin = !!user && role === "admin";
  const uid = user?.id ?? "signed-out";
  const progressKey = [DASHBOARD_KEY, uid, ONBOARDING_KEY, "progress"];
  const countsKey = [DASHBOARD_KEY, uid, ONBOARDING_KEY, "counts"];

  const progressQuery = useQuery({
    queryKey: progressKey,
    queryFn: async () => {
      const { data } = await supabase
        .from("admin_onboarding_progress")
        .select("user_id, skipped_steps, dismissed_at")
        .eq("user_id", user!.id)
        .maybeSingle();
      return (data ?? null) as OnboardingProgress | null;
    },
    enabled: isAdmin,
    staleTime: DASHBOARD_STALE_MS,
  });
  const progress = isAdmin ? progressQuery.data ?? null : null;

  // Once the checklist is dismissed nobody sees these counts, so don't fetch them.
  const countsQuery = useQuery({
    queryKey: countsKey,
    queryFn: fetchOnboardingCounts,
    enabled: isAdmin && progressQuery.isSuccess && !progress?.dismissed_at,
    staleTime: DASHBOARD_STALE_MS,
  });

  const metrics: AdminOnboardingMetrics = useMemo(() => {
    if (!isAdmin) return DEFAULT_METRICS;
    return {
      ...DEFAULT_METRICS,
      ...countsQuery.data,
      hasWorkshopDetails: !!(
        settings?.workshop_name?.trim() ||
        settings?.contact_email?.trim() ||
        settings?.phone?.trim() ||
        settings?.address?.trim()
      ),
      hasBillingDefaults: hasBillingDefaults(settings),
    };
  }, [isAdmin, countsQuery.data, settings]);

  const loading = isAdmin && (progressQuery.isLoading || countsQuery.isLoading);

  const load = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: [DASHBOARD_KEY, uid, ONBOARDING_KEY] });
  }, [queryClient, uid]);

  const steps = useMemo(
    () => buildAdminOnboardingSteps(metrics, progress?.skipped_steps ?? [], { inventory: inventoryEnabled }),
    [metrics, progress?.skipped_steps, inventoryEnabled],
  );
  const activeSteps = steps.filter((step) => !step.skipped);
  const completedCount = steps.filter((step) => step.completed).length;
  const activeCompletedCount = activeSteps.filter((step) => step.completed).length;
  const dismissed = !!progress?.dismissed_at;

  const saveProgress = useCallback(async (next: Pick<OnboardingProgress, "skipped_steps" | "dismissed_at">) => {
    if (!user || role !== "admin") return;
    setUpdating(true);
    const payload: OnboardingProgress = {
      user_id: user.id,
      skipped_steps: next.skipped_steps,
      dismissed_at: next.dismissed_at,
    };
    const { data, error } = await supabase
      .from("admin_onboarding_progress")
      .upsert(payload, { onConflict: "user_id" })
      .select("user_id, skipped_steps, dismissed_at")
      .single();

    if (!error && data) {
      queryClient.setQueryData(progressKey, data);
    }
    setUpdating(false);
    // progressKey is rebuilt each render from uid, which is already a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, user, queryClient, uid]);

  const skipStep = useCallback(async (stepId: AdminOnboardingStepId) => {
    const nextSkipped = Array.from(new Set([...(progress?.skipped_steps ?? []), stepId]));
    await saveProgress({
      skipped_steps: nextSkipped,
      dismissed_at: progress?.dismissed_at ?? null,
    });
  }, [progress?.dismissed_at, progress?.skipped_steps, saveProgress]);

  const dismissOnboarding = useCallback(async () => {
    await saveProgress({
      skipped_steps: progress?.skipped_steps ?? [],
      dismissed_at: new Date().toISOString(),
    });
  }, [progress?.skipped_steps, saveProgress]);

  const resetOnboarding = useCallback(async () => {
    await saveProgress({
      skipped_steps: [],
      dismissed_at: null,
    });
  }, [saveProgress]);

  return {
    steps,
    activeSteps,
    completedCount,
    activeCompletedCount,
    dismissed,
    loading,
    updating,
    skipStep,
    dismissOnboarding,
    resetOnboarding,
    refreshOnboarding: load,
  };
}
