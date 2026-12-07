import { useState } from "react";
import { useAuth, getRoleDashboardPath } from "@/hooks/useAuth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Loader2, ShieldCheck, Briefcase, Wrench, User } from "lucide-react";

export const ROLES = [
  {
    role: "admin",
    email: "demo.admin@workshop.demo",
    password: "Admin1234",
    label: "Admin",
    icon: ShieldCheck,
    color: "bg-primary-soft text-primary border-primary/40",
    description: "Full access to all features — users, settings, reports, invoices, and more.",
    capabilities: ["Manage all users & roles", "View reports & analytics", "Delete invoices", "Configure settings", "Access activity logs"],
  },
  {
    role: "manager",
    email: "demo.manager@workshop.demo",
    password: "Manager1234",
    label: "Manager",
    icon: Briefcase,
    color: "bg-info-soft text-info border-info/40",
    description: "Operational access — manage projects, appointments, inventory and invoices.",
    capabilities: ["Create and manage projects", "Schedule appointments", "Manage inventory", "Create & send invoices", "View staff"],
  },
  {
    role: "staff",
    email: "demo.staff@workshop.demo",
    password: "Staff1234",
    label: "Staff",
    icon: Wrench,
    color: "bg-warning-soft text-warning border-warning/40",
    description: "View and update assigned projects. See the schedule and inventory levels.",
    capabilities: ["View assigned projects", "Update project status (board)", "View schedule", "Check inventory"],
  },
  {
    role: "client",
    email: "demo.client@workshop.demo",
    password: "Client1234",
    label: "Client",
    icon: User,
    color: "bg-success-soft text-success border-success/40",
    description: "Client portal — track project progress, view appointments, and pay invoices.",
    capabilities: ["Track project progress", "View appointments", "View & download invoices", "Manage profile"],
  },
];

export default function Demo() {
  const { signIn } = useAuth();
  const [loadingRole, setLoadingRole] = useState<string | null>(null);

  const loginAs = async (email: string, password: string) => {
    setLoadingRole(email);
    try {
      const result = await signIn(email, password);
      window.location.href = getRoleDashboardPath(result.role);
    } catch (err: any) {
      toast.error(
        err?.message?.includes("Invalid login")
          ? "Demo users not set up yet. Ask an admin to run Setup Demo Users in Settings → Data."
          : err?.message || "Failed to sign in"
      );
      setLoadingRole(null);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-5xl space-y-8">
        <div className="text-center space-y-2">
          <h1 className="font-wide text-[32px] leading-none sm:text-[40px] lg:text-[44px]">Shoplane Demo</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Choose a role to explore the app. Each role has a different level of access.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {ROLES.map(({ role, email, password, label, icon: Icon, color, description, capabilities }) => (
            <Card key={role} className="flex flex-col">
              <CardHeader className="pb-3">
                <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-full ${color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <CardTitle>{label}</CardTitle>
                <CardDescription className="text-sm">{description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col flex-1 gap-4">
                <ul className="space-y-1 flex-1">
                  {capabilities.map((c) => (
                    <li key={c} className="text-xs text-muted-foreground flex items-start gap-1.5">
                      <span className="mt-0.5 shrink-0 text-foreground/40">•</span>
                      {c}
                    </li>
                  ))}
                </ul>
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground font-mono truncate" title={email}>{email}</p>
                  <Button
                    className="w-full"
                    onClick={() => loginAs(email, password)}
                    disabled={loadingRole !== null}
                  >
                    {loadingRole === email
                      ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Signing in...</>
                      : `Login as ${label}`}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Demo accounts must be set up by an admin via Settings → Data → Setup Demo Users.
        </p>
      </div>
    </div>
  );
}
