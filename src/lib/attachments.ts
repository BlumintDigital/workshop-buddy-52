import { supabase } from "@/integrations/supabase/client";
import type { AttachmentKind } from "@/components/project/ProjectFiles";

export const ATTACHMENTS_BUCKET = "job-attachments";

/**
 * Stores one file on a project the way the Files panel lists it, linked to a task when given
 * (it then shows on the task too). Returns an error message, or null.
 */
export async function uploadProjectFile(jobId: string, kind: AttachmentKind, file: File, userId: string, taskId: string | null = null): Promise<string | null> {
  const r = await storeProjectFile(jobId, kind, file, userId, taskId);
  return "error" in r ? r.error : null;
}

/** As uploadProjectFile, but returns where the file was stored. */
export async function storeProjectFile(jobId: string, kind: AttachmentKind, file: File, userId: string, taskId: string | null = null): Promise<{ path: string } | { error: string }> {
  const ext = file.name.includes(".") ? file.name.split(".").pop() : "bin";
  const path = `${jobId}/${kind}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error: upErr } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, file);
  if (upErr) return { error: upErr.message };
  const { error } = await supabase.from("job_attachments").insert({
    job_id: jobId,
    task_id: taskId,
    uploaded_by: userId,
    file_name: file.name,
    file_path: path,
    file_type: file.type || "application/octet-stream",
    file_size: file.size,
    kind,
  });
  if (error) {
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove([path]);
    return { error: error.message };
  }
  return { path };
}
