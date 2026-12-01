import { supabase } from "@/integrations/supabase/client";

/**
 * "Field worker" is shown as a role but stored as a staff member with the field_work
 * permission (see the field_callouts migration for why). Only admins can change it.
 */
export const FIELD_WORKER = "field_worker";

/** Everyone who is a field worker (their staff role is checked where it matters, in the database). */
export async function fetchFieldWorkerIds(): Promise<Set<string>> {
  const { data } = await supabase.from("user_permissions").select("user_id").eq("permission", "field_work");
  return new Set((data ?? []).map((r) => r.user_id));
}

/** Makes someone a field worker or not. Returns an error message, or null. */
export async function setFieldWorker(userId: string, on: boolean, grantedBy?: string): Promise<string | null> {
  const { error } = on
    ? await supabase.from("user_permissions").upsert({ user_id: userId, permission: "field_work", granted_by: grantedBy ?? null }, { onConflict: "user_id,permission", ignoreDuplicates: true })
    : await supabase.from("user_permissions").delete().eq("user_id", userId).eq("permission", "field_work");
  return error ? error.message : null;
}

/** The role as people see it: "Field worker" for a staff member who works on callouts. */
export function roleLabel(role: string | null, fieldWorker: boolean): string {
  if (!role) return "No role";
  if (role === "staff" && fieldWorker) return "Field worker";
  return role[0].toUpperCase() + role.slice(1);
}
