import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { friendlyErrorMessage } from "@/lib/friendlyError";
import { Check, MoreHorizontal, Plus } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageBar } from "@/components/dashboard/PageBar";
import { StatusPill } from "@/components/dashboard/StatusPill";
import { ListControls, type FilterOption } from "@/components/list/ListControls";
import { DataList, type Column } from "@/components/list/DataList";
import { EmptyState } from "@/components/list/EmptyState";
import { PermissionChecklist } from "@/components/people/PermissionChecklist";
import { useAuth } from "@/hooks/useAuth";
import { useCurrency } from "@/hooks/useCurrency";
import { useFeature } from "@/hooks/useFeatureFlags";
import { FIELD_WORKER, roleLabel, setFieldWorker } from "@/lib/fieldWorkers";
import { DEFAULT_STAFF_PERMISSIONS, PERMISSION_LABEL, type Permission } from "@/lib/permissions";
import { TeamsSection, type Member, type Team } from "./TeamsSection";

type PersonRow = {
  user_id: string;
  full_name: string;
  role: string | null;
  created_at: string;
  is_active: boolean;
  invited_at: string | null;
  invite_accepted_at: string | null;
  last_sign_in_at: string | null;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Everyone who works here, in one place (simplicity audit S2): their role, what they can do,
 * their teams and hourly cost. Open a person to change what they can do. Teams are a filter
 * here and an optional section for admins. Managers see the list and can switch someone
 * between technician and manager, as on their old Staff page. Clients have their own page.
 */
export default function PeoplePage() {
  const { role: callerRole, user: currentUser } = useAuth();
  const isAdmin = callerRole === "admin";
  const portalOn = useFeature("client_portal");
  const { format: fmt, currency } = useCurrency();
  const [params, setParams] = useSearchParams();
  const tab = isAdmin && params.get("tab") === "teams" ? "teams" : "people";

  const [rows, setRows] = useState<PersonRow[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [teamPerms, setTeamPerms] = useState<{ department_id: string; permission: Permission }[]>([]);
  const [grants, setGrants] = useState<{ user_id: string; permission: Permission }[]>([]);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [isLoading, setIsLoading] = useState(true);
  // Team memberships read without an error: only then do we know nobody is in a team.
  const [membersKnown, setMembersKnown] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [deleting, setDeleting] = useState<PersonRow | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    const [{ data: roles }, { data: profiles }, t, m, tp, g, r] = await Promise.all([
      supabase.from("user_roles").select("user_id, role").limit(1000),
      supabase.from("profiles").select("id, full_name, created_at, is_super_admin, is_active, invited_at, invite_accepted_at, last_sign_in_at").limit(1000),
      supabase.from("departments").select("id, name, description").order("name"),
      supabase.from("department_members").select("department_id, user_id, is_lead"),
      supabase.from("department_permissions").select("department_id, permission"),
      supabase.from("user_permissions").select("user_id, permission"),
      // Only admins and people with Reports and costs can read these; others get nothing back.
      supabase.from("labour_rates").select("user_id, hourly_cost"),
    ]);
    const roleOf = new Map((roles ?? []).map((x) => [x.user_id, x.role as string]));
    setRows(
      (profiles ?? [])
        .filter((p) => !p.is_super_admin)
        .map((p) => ({
          user_id: p.id,
          full_name: p.full_name || "Unknown",
          role: roleOf.get(p.id) ?? null,
          created_at: p.created_at || "",
          is_active: p.is_active !== false,
          invited_at: p.invited_at ?? null,
          invite_accepted_at: p.invite_accepted_at ?? null,
          last_sign_in_at: p.last_sign_in_at ?? null,
        }))
        // Clients are on the Clients page; without the portal that page is off, so they stay here.
        .filter((p) => p.role !== "client" || !portalOn)
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    );
    setTeams(t.data ?? []);
    setMembers(m.data ?? []);
    setMembersKnown(!m.error && !!m.data);
    setTeamPerms((tp.data ?? []) as typeof teamPerms);
    setGrants((g.data ?? []) as typeof grants);
    setRates(Object.fromEntries((r.data ?? []).map((x) => [x.user_id, Number(x.hourly_cost)])));
    setIsLoading(false);
  }, [portalOn]);

  useEffect(() => {
    void load();
  }, [load]);

  const fieldWorkers = useMemo(() => new Set(grants.filter((g) => g.permission === "field_work").map((g) => g.user_id)), [grants]);
  const teamName = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t.name])), [teams]);
  const roleOf = useCallback((u: PersonRow) => (u.role === "staff" && fieldWorkers.has(u.user_id) ? FIELD_WORKER : u.role), [fieldWorkers]);
  const teamsOf = (userId: string) => members.filter((m) => m.user_id === userId);
  const permsOfTeam = (teamId: string) => teamPerms.filter((p) => p.department_id === teamId).map((p) => p.permission);
  /** Their own ticks plus their teams', as has_permission() works it out. */
  const canDo = (u: PersonRow): Permission[] => {
    if (fieldWorkers.has(u.user_id)) return grants.some((g) => g.user_id === u.user_id && g.permission === "take_payment") ? ["take_payment"] : [];
    const own = grants.filter((g) => g.user_id === u.user_id && g.permission !== "field_work").map((g) => g.permission);
    const fromTeams = teamsOf(u.user_id).flatMap((m) => permsOfTeam(m.department_id));
    return [...new Set([...own, ...fromTeams])];
  };

  const filtered = rows.filter((u) => {
    const q = search.trim().toLowerCase();
    return (
      (!q || u.full_name.toLowerCase().includes(q)) &&
      (roleFilter === "all" || (roleFilter === "none" ? u.role === null : roleOf(u) === roleFilter)) &&
      (teamFilter === "all" || members.some((m) => m.user_id === u.user_id && m.department_id === teamFilter))
    );
  });

  const roleCounts = rows.reduce<Record<string, number>>((acc, u) => {
    const key = roleOf(u) ?? "none";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const filters: FilterOption[] = [
    { value: "all", label: "Everyone", count: rows.length },
    ...(roleCounts.admin ? [{ value: "admin", label: "Admins", count: roleCounts.admin }] : []),
    { value: "manager", label: "Managers", count: roleCounts.manager },
    { value: "staff", label: "Technicians", count: roleCounts.staff },
    ...(roleCounts[FIELD_WORKER] ? [{ value: FIELD_WORKER, label: "Field workers", count: roleCounts[FIELD_WORKER] }] : []),
    ...(roleCounts.client ? [{ value: "client", label: "Clients", count: roleCounts.client }] : []),
    ...(roleCounts.none ? [{ value: "none", label: "No role", count: roleCounts.none }] : []),
  ];

  // ---------------------------------------------------------------- Actions (admin)
  const handleDelete = async (u: PersonRow) => {
    const { data, error } = await supabase.functions.invoke("admin-delete-user", { body: { user_id: u.user_id } });
    if (error || data?.error) {
      // The function's explanation (e.g. existing records block deletion) lives in the error body.
      toast.error(data?.error || (await friendlyErrorMessage(error, "Failed to delete user")));
      return;
    }
    setRows((prev) => prev.filter((x) => x.user_id !== u.user_id));
    toast.success(`${u.full_name} deleted`);
  };

  // A field worker is a staff member with the field_work permission.
  const changeRoleAsAdmin = async (u: PersonRow, choice: string) => {
    const newRole = choice === FIELD_WORKER ? "staff" : choice;
    if (u.role !== newRole) {
      const { data, error } = await supabase.functions.invoke("admin-set-user-role", { body: { user_id: u.user_id, role: newRole } });
      if (error || data?.error) {
        toast.error(data?.error || error?.message || "Failed to update role");
        return;
      }
    }
    const field = choice === FIELD_WORKER;
    if (field !== fieldWorkers.has(u.user_id)) {
      const problem = await setFieldWorker(u.user_id, field, currentUser?.id);
      if (problem) {
        toast.error(`Couldn't change field worker: ${problem}`);
        void load();
        return;
      }
    }
    toast.success("Role updated");
    void load();
  };

  // Managers switch people between technician and manager, as on their old Staff page.
  const changeRoleAsManager = async (u: PersonRow, newRole: string) => {
    const { error } = await supabase.from("user_roles").update({ role: newRole as "staff" | "manager" }).eq("user_id", u.user_id);
    if (error) return toast.error(error.message);
    setRows((prev) => prev.map((x) => (x.user_id === u.user_id ? { ...x, role: newRole } : x)));
    toast.success("Role updated");
  };

  const [resending, setResending] = useState<Record<string, boolean>>({});
  const handleResend = async (u: PersonRow) => {
    setResending((p) => ({ ...p, [u.user_id]: true }));
    const { data, error } = await supabase.functions.invoke("admin-resend-invite", { body: { user_id: u.user_id } });
    setResending((p) => ({ ...p, [u.user_id]: false }));
    if (error || data?.error) {
      toast.error(data?.error || error?.message || "Failed to resend invite");
      return;
    }
    toast.success(`Invite resent to ${u.full_name}`);
    setRows((prev) => prev.map((x) => (x.user_id === u.user_id ? { ...x, invited_at: new Date().toISOString() } : x)));
  };

  const saveRate = async (u: PersonRow, value: string) => {
    const n = value.trim() === "" ? null : Number(value);
    if (n !== null && (!Number.isFinite(n) || n < 0)) return toast.error("Enter an hourly cost of 0 or more");
    if ((rates[u.user_id] ?? null) === n) return;
    const { error } =
      n === null
        ? await supabase.from("labour_rates").delete().eq("user_id", u.user_id)
        : await supabase.from("labour_rates").upsert({ user_id: u.user_id, hourly_cost: n, updated_by: currentUser?.id, updated_at: new Date().toISOString() });
    if (error) return toast.error(error.message);
    setRates((prev) => {
      const next = { ...prev };
      if (n === null) delete next[u.user_id];
      else next[u.user_id] = n;
      return next;
    });
    toast.success(n === null ? `Hourly cost cleared for ${u.full_name}` : `Hourly cost for ${u.full_name} set to ${fmt(n)}`);
  };

  // ---------------------------------------------------------------- Cells
  const inviteStatus = (u: PersonRow): "accepted" | "invited" | "unknown" => {
    // A recorded sign-in is proof of acceptance even if invite_accepted_at was missed.
    if (u.invite_accepted_at || u.last_sign_in_at) return "accepted";
    if (u.invited_at) return "invited";
    return "unknown";
  };
  const accountPill = (u: PersonRow) => {
    if (!u.is_active) return <StatusPill tone="danger">Deactivated</StatusPill>;
    const status = inviteStatus(u);
    if (status === "invited") return <StatusPill tone="warning">Invite sent</StatusPill>;
    if (status === "accepted") return <StatusPill tone="success">Active</StatusPill>;
    return <StatusPill tone="neutral">Not invited</StatusPill>;
  };
  const personRole = (u: PersonRow) => (u.role === "staff" && !fieldWorkers.has(u.user_id) ? "Technician" : roleLabel(u.role, fieldWorkers.has(u.user_id)));
  const canDoCell = (u: PersonRow) => {
    if (u.role === "admin" || u.role === "manager") return <span className="text-sm text-muted-foreground">Everything</span>;
    if (u.role !== "staff") return <span className="text-sm text-muted-foreground">—</span>;
    const perms = canDo(u);
    const prefix = fieldWorkers.has(u.user_id) ? "Their callouts" : null;
    if (!perms.length) return <span className="text-sm text-muted-foreground">{prefix ?? "Their own tasks only"}</span>;
    return (
      <span className="flex flex-wrap gap-1">
        {prefix && <span className="text-sm text-muted-foreground">{prefix} ·</span>}
        {perms.map((p) => (
          <StatusPill key={p} tone="neutral">
            {PERMISSION_LABEL[p]}
          </StatusPill>
        ))}
      </span>
    );
  };
  const teamsCell = (u: PersonRow) => {
    const ts = teamsOf(u.user_id);
    return ts.length ? (
      <span className="flex flex-wrap gap-1">
        {ts.map((m) => (
          <StatusPill key={m.department_id} tone="neutral">
            {teamName[m.department_id]}
            {m.is_lead && " · Team lead"}
          </StatusPill>
        ))}
      </span>
    ) : (
      <span className="text-sm text-muted-foreground">No team</span>
    );
  };
  const staffish = (u: PersonRow) => u.role === "staff" || u.role === "manager" || u.role === "admin";

  const columns: Column<PersonRow>[] = [
    {
      key: "name",
      header: "Person",
      cell: (u) => (
        <span>
          <span className="block font-medium">{u.full_name}</span>
          <span className="text-xs text-muted-foreground">{personRole(u)}</span>
        </span>
      ),
    },
    { key: "can", header: "Can do", cell: canDoCell },
    { key: "teams", header: "Teams", cell: teamsCell, hideBelow: "md" },
    {
      key: "rate",
      header: `Hourly cost (${currency})`,
      align: "right",
      hideBelow: "lg",
      cell: (u) =>
        !staffish(u) ? null : isAdmin ? (
          <RateInput key={`${u.user_id}-${rates[u.user_id] ?? ""}`} value={rates[u.user_id]} name={u.full_name} onSave={(v) => void saveRate(u, v)} />
        ) : rates[u.user_id] != null ? (
          <span className="tabular-nums">{fmt(rates[u.user_id])}</span>
        ) : (
          <span className="text-muted-foreground">Not set</span>
        ),
    },
    ...(isAdmin ? [{ key: "status", header: "Account", cell: accountPill, hideBelow: "md" as const }] : []),
  ];

  const adminActions = (u: PersonRow) => {
    const isSelf = u.user_id === currentUser?.id;
    const status = inviteStatus(u);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Actions for ${u.full_name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{isSelf ? "You can't change your own role" : "Role"}</DropdownMenuLabel>
          {!isSelf &&
            ROLES.filter((r) => r.value !== "client" || u.role === "client").map((r) => (
              <DropdownMenuItem key={r.value} className="min-h-[40px]" disabled={roleOf(u) === r.value} onClick={() => void changeRoleAsAdmin(u, r.value)}>
                {roleOf(u) === r.value ? <Check className="mr-2 h-4 w-4" /> : <span className="mr-2 w-4" />}
                {r.label}
              </DropdownMenuItem>
            ))}
          {status !== "accepted" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-[40px]" disabled={!!resending[u.user_id]} onClick={() => void handleResend(u)}>
                Resend invite
              </DropdownMenuItem>
            </>
          )}
          {!isSelf && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-[40px] text-destructive focus:text-destructive" onClick={() => setDeleting(u)}>
                Delete person
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const managerActions = (u: PersonRow) =>
    (u.role === "staff" || u.role === "manager") && u.user_id !== currentUser?.id ? (
      <Select value={u.role} onValueChange={(v) => void changeRoleAsManager(u, v)}>
        <SelectTrigger className="h-10 w-[150px]" aria-label={`Role for ${u.full_name}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="manager">Manager</SelectItem>
          <SelectItem value="staff">{fieldWorkers.has(u.user_id) ? "Field worker" : "Technician"}</SelectItem>
        </SelectContent>
      </Select>
    ) : null;

  const list = (
    <div className="space-y-4">
      <ListControls filters={filters} filter={roleFilter} onFilterChange={setRoleFilter} search={search} onSearchChange={setSearch} searchPlaceholder="Search by name">
        {teams.length > 0 && (
          <Select value={teamFilter} onValueChange={setTeamFilter}>
            <SelectTrigger className="h-10 w-full lg:w-48" aria-label="Filter by team">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams</SelectItem>
              {teams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </ListControls>
      <DataList
        rows={filtered}
        columns={columns}
        isLoading={isLoading}
        getRowKey={(u) => u.user_id}
        getRowHref={(u) => `/people/${u.user_id}`}
        actions={isAdmin ? adminActions : managerActions}
        mobile={{
          title: (u) => u.full_name,
          trailing: isAdmin ? accountPill : undefined,
          meta: (u) => [personRole(u), teamsOf(u.user_id).map((m) => teamName[m.department_id]).join(", ")].filter(Boolean).join(" · "),
        }}
        empty={
          search || roleFilter !== "all" || teamFilter !== "all" ? (
            <EmptyState title="Nobody matches" description="Try another filter or clear the search." />
          ) : (
            <EmptyState title="Nobody here yet" description="Add the people who work here so they can sign in." action={isAdmin ? <Button onClick={() => setCreateOpen(true)}><Plus />Add a person</Button> : undefined} />
          )
        }
      />
      {isAdmin && <p className="text-xs text-muted-foreground">Open a person to tick what they can do. Hourly costs are private: only admins and people who can see reports and costs see them.</p>}
    </div>
  );

  return (
    <DashboardLayout>
      <div className="mx-auto min-w-0 max-w-6xl space-y-4">
        <PageBar
          title="People"
          subtitle={isLoading ? "Loading…" : `${rows.length} ${rows.length === 1 ? "person" : "people"} work here`}
          actions={isAdmin ? <Button onClick={() => setCreateOpen(true)}><Plus />Add a person</Button> : undefined}
        />

        {isAdmin ? (
          <Tabs value={tab} onValueChange={(v) => setParams(v === "teams" ? { tab: "teams" } : {}, { replace: true })}>
            <TabsList>
              <TabsTrigger value="people">People</TabsTrigger>
              <TabsTrigger value="teams">Teams {teams.length > 0 && <span className="ml-1.5 tabular-nums text-muted-foreground">{teams.length}</span>}</TabsTrigger>
            </TabsList>
            <TabsContent value="people" className="mt-4">{list}</TabsContent>
            <TabsContent value="teams" className="mt-4">
              <TeamsSection
                teams={teams}
                members={members}
                permsOfTeam={permsOfTeam}
                people={rows.filter((u) => u.role === "staff" || u.role === "manager").map((u) => ({ id: u.user_id, name: u.full_name }))}
                onChanged={() => void load()}
              />
            </TabsContent>
          </Tabs>
        ) : (
          list
        )}
      </div>

      {createOpen && (
        <AddPersonDialog
          // While nobody is in a team, a new technician starts able to do the everyday workshop jobs.
          defaultPermissions={!isLoading && membersKnown && members.length === 0 ? DEFAULT_STAFF_PERMISSIONS : []}
          onClose={() => setCreateOpen(false)}
          onAdded={() => {
            setCreateOpen(false);
            void load();
          }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.full_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Their account is removed permanently. If they have projects or other records, deleting will fail. Deactivate them from their page instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep person</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) void handleDelete(deleting);
                setDeleting(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete person
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}

function AddPersonDialog({ defaultPermissions, onClose, onAdded }: { defaultPermissions: Permission[]; onClose: () => void; onAdded: () => void }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ full_name: "", email: "", role: "staff", phone: "" });
  const [perms, setPerms] = useState<Permission[]>(defaultPermissions);
  const [creating, setCreating] = useState(false);

  const create = async () => {
    const full_name = form.full_name.trim();
    const email = form.email.trim().toLowerCase();
    if (!full_name) return toast.error("Enter their name");
    if (!EMAIL_RE.test(email)) return toast.error("Enter a valid email");
    setCreating(true);
    const field = form.role === FIELD_WORKER;
    const { data, error } = await supabase.functions.invoke("admin-create-user", {
      body: { full_name, email, role: field ? "staff" : form.role, phone: form.phone.trim() || undefined },
    });
    if (error || data?.error) {
      setCreating(false);
      return toast.error(data?.error || error?.message || "Couldn't add them");
    }
    const userId: string | undefined = data?.user_id;
    if (userId && field) {
      const problem = await setFieldWorker(userId, true, user?.id);
      if (problem) toast.error(`${full_name} was added as a technician, but not as a field worker: ${problem}`);
    } else if (userId && form.role === "staff" && perms.length) {
      const { error: permError } = await supabase.rpc("set_person_permissions", { _user_id: userId, _permissions: perms });
      if (permError) toast.error(`${full_name} was added, but what they can do wasn't saved: ${permError.message}. Tick it on their page.`);
    }
    setCreating(false);
    toast.success(`${full_name} added. They'll get an email to set their password.`);
    onAdded();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a person</DialogTitle>
          <DialogDescription>They'll get an email to set their password. Add clients on the Clients page.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="f-full-name">Name</Label>
            <Input id="f-full-name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Jane Doe" maxLength={100} />
          </div>
          <div>
            <Label htmlFor="f-email">Email</Label>
            <Input id="f-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="jane@example.com" maxLength={255} />
          </div>
          <div>
            <Label htmlFor="f-role">Role</Label>
            <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
              <SelectTrigger id="f-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.filter((r) => r.value !== "client").map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">{ROLES.find((r) => r.value === form.role)?.hint}</p>
          </div>
          <div>
            <Label htmlFor="f-phone">Phone (optional)</Label>
            <Input id="f-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+44 7700 900123" maxLength={32} />
          </div>
          {form.role === "staff" && <PermissionChecklist value={perms} onChange={setPerms} idPrefix="new-perm" legend="What they can do" />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={creating}>
            Cancel
          </Button>
          <Button onClick={() => void create()} disabled={creating || !form.full_name || !form.email}>
            {creating ? "Adding…" : "Add person"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RateInput({ value, name, onSave }: { value?: number; name: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value != null ? String(value) : "");
  return (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      step={0.5}
      value={text}
      placeholder="Not set"
      aria-label={`Hourly cost for ${name}`}
      className="ml-auto h-10 w-28 text-right tabular-nums"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onSave(text)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

const ROLES = [
  { value: "admin", label: "Admin", hint: "Can do everything, including People and Settings." },
  { value: "manager", label: "Manager", hint: "Can do everything except Settings and changing what people can do." },
  { value: "staff", label: "Technician", hint: "Their own tasks, plus what you tick below." },
  { value: FIELD_WORKER, label: "Field worker", hint: "Only the callouts they're sent on." },
  { value: "client", label: "Client", hint: "" },
] as const;
