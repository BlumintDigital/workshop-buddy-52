import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PermissionChecklist } from "@/components/people/PermissionChecklist";
import type { Permission } from "@/lib/permissions";

/**
 * "What they can do", ticked on the person (simplicity audit S9). A person can do their own
 * ticks plus whatever their teams can; team ticks show greyed out with the team's name.
 * Only admins can change them (set_person_permissions checks again, with 2FA).
 */
export function PersonAccessCard({ userId, name, canEdit, fieldWorker }: { userId: string; name: string; canEdit: boolean; fieldWorker: boolean }) {
  const [saved, setSaved] = useState<Permission[]>([]);
  const [ticks, setTicks] = useState<Permission[]>([]);
  const [fromTeams, setFromTeams] = useState<Map<Permission, string[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [own, teams] = await Promise.all([
      supabase.from("user_permissions").select("permission").eq("user_id", userId),
      supabase.from("department_members").select("department_id, departments(name, department_permissions(permission))").eq("user_id", userId),
    ]);
    const mine = (own.data ?? []).map((r) => r.permission as Permission).filter((p) => p !== "field_work");
    const from = new Map<Permission, string[]>();
    // A field worker gets nothing from teams (has_permission ignores team grants for them).
    if (!fieldWorker) {
      for (const m of (teams.data ?? []) as unknown as { departments: { name: string; department_permissions: { permission: Permission }[] } | null }[]) {
        for (const { permission } of m.departments?.department_permissions ?? []) from.set(permission, [...(from.get(permission) ?? []), m.departments!.name]);
      }
    }
    setSaved(mine);
    setTicks(mine);
    setFromTeams(from);
    setLoading(false);
  }, [userId, fieldWorker]);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = ticks.length !== saved.length || ticks.some((p) => !saved.includes(p));

  const save = async () => {
    setSaving(true);
    const { data, error } = await supabase.rpc("set_person_permissions", { _user_id: userId, _permissions: ticks });
    setSaving(false);
    if (error) return toast.error(error.message);
    const now = (data ?? []) as Permission[];
    setSaved(now);
    setTicks(now);
    toast.success(`Saved what ${name} can do`);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <ShieldCheck className="h-5 w-5" aria-hidden />
          What they can do
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {fieldWorker
            ? "A field worker sees only the callouts they're sent on. You can also let them take payment on site."
            : "Everyone can work on the tasks given to them. Tick anything else this person does."}
          {!canEdit && " Only an admin can change this."}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <PermissionChecklist
              value={ticks}
              onChange={setTicks}
              locked={fromTeams}
              only={fieldWorker ? ["take_payment"] : undefined}
              disabled={!canEdit || saving}
              idPrefix="person-perm"
              legend={`What ${name} can do`}
            />
            {canEdit && (
              <div className="flex justify-end gap-2">
                {changed && (
                  <Button variant="outline" onClick={() => setTicks(saved)} disabled={saving}>
                    Undo changes
                  </Button>
                )}
                <Button onClick={() => void save()} disabled={!changed || saving}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
