import { useState } from "react";
import { MoreHorizontal, Plus, Star, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { StatusPill } from "@/components/dashboard/StatusPill";
import { EmptyState } from "@/components/list/EmptyState";
import { PermissionChecklist } from "@/components/people/PermissionChecklist";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PERMISSION_LABEL, type Permission } from "@/lib/permissions";
import { plural } from "@/lib/format";

export type Team = { id: string; name: string; description: string | null };
export type Member = { department_id: string; user_id: string; is_lead: boolean };

/**
 * Teams are optional: a way to group people and give a whole group the same ticks.
 * Admins only (the People page shows this section to them alone).
 */
export function TeamsSection({
  teams,
  members,
  permsOfTeam,
  people,
  onChanged,
}: {
  teams: Team[];
  members: Member[];
  permsOfTeam: (teamId: string) => Permission[];
  /** Staff and managers who can be added to a team. */
  people: { id: string; name: string }[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Team | "new" | null>(null);
  const [deleting, setDeleting] = useState<Team | null>(null);
  const personName = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const teamName = Object.fromEntries(teams.map((t) => [t.id, t.name]));

  const addMember = async (teamId: string, userId: string) => {
    const { error } = await supabase.from("department_members").insert({ department_id: teamId, user_id: userId });
    if (error) return toast.error(error.message);
    toast.success(`${personName[userId]} added to ${teamName[teamId]}`);
    onChanged();
  };
  const removeMember = async (m: Member) => {
    const { error } = await supabase.from("department_members").delete().eq("department_id", m.department_id).eq("user_id", m.user_id);
    if (error) return toast.error(error.message);
    toast.success(`${personName[m.user_id]} removed from ${teamName[m.department_id]}`);
    onChanged();
  };
  const toggleLead = async (m: Member) => {
    const { error } = await supabase.from("department_members").update({ is_lead: !m.is_lead }).eq("department_id", m.department_id).eq("user_id", m.user_id);
    if (error) return toast.error(error.message);
    toast.success(m.is_lead ? `${personName[m.user_id]} is no longer a team lead` : `${personName[m.user_id]} now leads ${teamName[m.department_id]}`);
    onChanged();
  };
  const deleteTeam = async (t: Team) => {
    const { error } = await supabase.from("departments").delete().eq("id", t.id);
    setDeleting(null);
    if (error) return toast.error(error.message);
    toast.success(`${t.name} deleted`);
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-muted-foreground">
          Optional. Group people who work together and tick what the whole team can do. Each person can do their own ticks plus their teams'.
        </p>
        <Button onClick={() => setEditing("new")}>
          <Plus aria-hidden />
          New team
        </Button>
      </div>

      {teams.length === 0 ? (
        <div className="rounded-lg border bg-card px-4 py-10 text-center">
          <EmptyState
            title="No teams yet"
            description="You don't need teams: tick what each person can do on their own page. Create teams such as Fabrication or Machining if you want to group people."
            action={<Button onClick={() => setEditing("new")}><Plus />New team</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {teams.map((t) => {
            const perms = permsOfTeam(t.id);
            const teamMembers = members
              .filter((m) => m.department_id === t.id)
              .sort((a, b) => Number(b.is_lead) - Number(a.is_lead) || (personName[a.user_id] ?? "").localeCompare(personName[b.user_id] ?? ""));
            const addable = people.filter((p) => !teamMembers.some((m) => m.user_id === p.id));
            return (
              <Card key={t.id}>
                <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
                  <div className="min-w-0">
                    <CardTitle className="text-base">{t.name}</CardTitle>
                    {t.description && <p className="mt-0.5 text-sm text-muted-foreground">{t.description}</p>}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`Actions for ${t.name}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setEditing(t)}>Edit team</DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive" onClick={() => setDeleting(t)}>
                        Delete team
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">Everyone in the team</p>
                    {perms.length ? (
                      <div className="flex flex-wrap gap-1">
                        {perms.map((p) => (
                          <StatusPill key={p} tone="info">
                            {PERMISSION_LABEL[p]}
                          </StatusPill>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">Does the workshop tasks given to the team</p>
                    )}
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">{plural(teamMembers.length, "person", "people")}</p>
                    {teamMembers.length > 0 && (
                      <ul className="divide-y rounded-md border">
                        {teamMembers.map((m) => (
                          <li key={m.user_id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                            <span className="truncate text-sm">{personName[m.user_id] ?? "Former user"}</span>
                            <span className="flex shrink-0 items-center gap-0.5">
                              {/* S10: the star says what it is. */}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="min-h-9 gap-1.5 px-2 text-xs"
                                aria-pressed={m.is_lead}
                                aria-label={m.is_lead ? `${personName[m.user_id]} is team lead. Remove as lead` : `Make ${personName[m.user_id]} team lead`}
                                onClick={() => void toggleLead(m)}
                              >
                                <Star className={m.is_lead ? "h-4 w-4 fill-current text-warning" : "h-4 w-4 text-muted-foreground"} aria-hidden />
                                <span className={m.is_lead ? "font-medium" : "text-muted-foreground"}>Team lead</span>
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 text-destructive hover:text-destructive"
                                aria-label={`Remove ${personName[m.user_id]} from ${t.name}`}
                                onClick={() => void removeMember(m)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {addable.length > 0 && (
                      <Select value="" onValueChange={(v) => void addMember(t.id, v)}>
                        <SelectTrigger className="mt-2 h-10" aria-label={`Add a person to ${t.name}`}>
                          <span className="flex items-center gap-2 text-muted-foreground">
                            <UserPlus className="h-4 w-4" aria-hidden />
                            Add a person
                          </span>
                        </SelectTrigger>
                        <SelectContent>
                          {addable.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <TeamDialog
          team={editing === "new" ? null : editing}
          permissions={editing === "new" ? [] : permsOfTeam(editing.id)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its members lose what the team could do (their own ticks stay), and tasks assigned to the team become unassigned. People and tasks are not deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep team</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleting && void deleteTeam(deleting)}>
              Delete team
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function TeamDialog({ team, permissions, onClose, onSaved }: { team: Team | null; permissions: Permission[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(team?.name ?? "");
  const [description, setDescription] = useState(team?.description ?? "");
  const [perms, setPerms] = useState<Permission[]>(permissions);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (name.trim().length < 2) return toast.error("Give the team a name");
    setSaving(true);
    let id = team?.id;
    if (team) {
      const { error } = await supabase.from("departments").update({ name: name.trim(), description: description.trim() || null }).eq("id", team.id);
      if (error) {
        setSaving(false);
        return toast.error(error.code === "23505" ? "A team with that name already exists" : error.message);
      }
    } else {
      const { data, error } = await supabase.from("departments").insert({ name: name.trim(), description: description.trim() || null }).select("id").single();
      if (error || !data) {
        setSaving(false);
        return toast.error(error?.code === "23505" ? "A team with that name already exists" : error?.message ?? "Couldn't create the team");
      }
      id = data.id;
    }
    const toAdd = perms.filter((p) => !permissions.includes(p));
    const toRemove = permissions.filter((p) => !perms.includes(p));
    if (toAdd.length) await supabase.from("department_permissions").insert(toAdd.map((permission) => ({ department_id: id!, permission })));
    if (toRemove.length) await supabase.from("department_permissions").delete().eq("department_id", id!).in("permission", toRemove);
    setSaving(false);
    toast.success(team ? `${name.trim()} saved` : `${name.trim()} created`);
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{team ? `Edit ${team.name}` : "New team"}</DialogTitle>
          <DialogDescription>Everyone in the team can do what you tick here, on top of their own ticks. Leave it all unticked for a team that only does the tasks given to it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="f-team-name">Name</Label>
            <Input id="f-team-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fabrication" maxLength={60} />
          </div>
          <div>
            <Label htmlFor="f-team-description">Description (optional)</Label>
            <Textarea id="f-team-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={300} />
          </div>
          <PermissionChecklist value={perms} onChange={setPerms} idPrefix="team-perm" legend="Everyone in the team" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : team ? "Save team" : "Create team"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
