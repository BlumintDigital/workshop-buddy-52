import { useEffect, useRef } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AlertTriangle, LogOut, User } from "lucide-react";
import { toast } from "sonner";
import { useAuth, getRoleDashboardPath } from "@/hooks/useAuth";
import type { FeatureKey } from "@/hooks/useFeatureFlags";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

const LABELS: Record<FeatureKey, string> = {
  appointments: "Appointments",
  client_portal: "Client portal",
  goals: "Goals",
  reports: "Reports",
  job_chat: "Client messages",
  inventory: "Inventory",
  shipping: "Shipping",
  accounting_sync: "Accounting sync",
  backup_restore: "Backup & Restore",
  assistant: "Assistant",
  assets: "Asset register",
  generate_sample_data: "Sample data generation",
  setup_demo_users: "Demo user setup",
};

export function DisabledFeatureRedirect({ feature }: { feature: FeatureKey }) {
  const { role } = useAuth();
  const notified = useRef(false);

  useEffect(() => {
    if (notified.current) return;
    notified.current = true;
    toast.info(`${LABELS[feature]} is currently disabled`);
  }, [feature]);

  return <Navigate to={getRoleDashboardPath(role)} replace />;
}

export function ClientPortalUnavailable() {
  const { signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth", { replace: true });
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md p-2 sm:p-4">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-warning-soft text-warning">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="font-wide text-[28px] leading-tight">Portal temporarily unavailable</h1>
          <CardDescription>
            Your workshop has temporarily disabled client portal access. Your records are safe and will return when access is restored.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Button variant="outline" size="lg" onClick={() => navigate("/profile")}>
            <User className="mr-2 h-4 w-4" />
            View profile
          </Button>
          <Button variant="ghost" onClick={handleSignOut}>
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
