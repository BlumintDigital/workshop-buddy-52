import { useCallback, useEffect, useState } from "react";
import { Download, FileText, MessageSquare, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

type Note = { id: string; note: string; user_id: string; author_name: string; created_at: string };
type Attachment = { id: string; file_name: string; file_path: string; file_type: string };

/** Quick notes & files viewer/adder for a task right on My day (saves opening the full project page). */
export function TaskNotesDialog({ task, onClose }: { task: { id: string; title: string; description: string | null }; onClose: () => void }) {
  const { user } = useAuth();
  const [notes, setNotes] = useState<Note[]>([]);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: noteRows, error: nErr }, { data: fileRows, error: fErr }] = await Promise.all([
      (supabase.from as any)("job_task_notes").select("*").eq("task_id", task.id).order("created_at"),
      (supabase.from as any)("job_attachments").select("id, file_name, file_path, file_type").eq("task_id", task.id).order("created_at", { ascending: false }),
    ]);
    if (nErr || fErr) toast.error("Couldn't load task notes or files.");
    const list = (noteRows ?? []) as any[];
    const authorIds = [...new Set(list.map((n) => n.user_id))] as string[];
    const nameMap: Record<string, string> = {};
    if (authorIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", authorIds);
      (profiles ?? []).forEach((p) => { nameMap[p.id] = p.full_name || "Unknown"; });
    }
    setNotes(list.map((n) => ({ ...n, author_name: nameMap[n.user_id] || "Unknown" })));
    const attachments = (fileRows ?? []) as Attachment[];
    setFiles(attachments);
    if (attachments.length > 0) {
      const next: Record<string, string> = {};
      await Promise.all(
        attachments.map(async (a) => {
          const { data } = await supabase.storage.from("job-attachments").createSignedUrl(a.file_path, 3600);
          if (data?.signedUrl) next[a.file_path] = data.signedUrl;
        }),
      );
      setUrls(next);
    }
    setLoading(false);
  }, [task.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const addNote = async () => {
    if (!draft.trim() || !user) return;
    setSaving(true);
    const { error } = await (supabase.from as any)("job_task_notes").insert({
      task_id: task.id,
      user_id: user.id,
      note: draft.trim(),
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setDraft("");
    void load();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task.title}</DialogTitle>
        </DialogHeader>
        {task.description && <p className="-mt-2 text-sm text-muted-foreground">{task.description}</p>}
        {loading ? (
          <p className="py-4 text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-5">
            <div>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <MessageSquare className="h-4 w-4" aria-hidden />
                Notes
              </h3>
              {notes.length === 0 ? (
                <p className="mb-3 text-sm text-muted-foreground">No notes yet.</p>
              ) : (
                <div className="mb-3 space-y-2.5">
                  {notes.map((n) => (
                    <div key={n.id} className="border-l-2 border-border pl-3">
                      <p className="text-sm">{n.note}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {n.author_name} · {new Date(n.created_at).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                <Textarea aria-label="Task note" placeholder="Add a quick note…" value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} />
                <Button size="sm" disabled={saving || !draft.trim()} onClick={() => void addNote()}>
                  {saving ? "Saving…" : "Add note"}
                </Button>
              </div>
            </div>

            <div>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Paperclip className="h-4 w-4" aria-hidden />
                Files
              </h3>
              {files.length === 0 ? (
                <p className="text-sm text-muted-foreground">No files attached.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {files.map((a) => (
                    <div key={a.id} className="relative overflow-hidden rounded-lg border">
                      {a.file_type.startsWith("image/") && urls[a.file_path] ? (
                        <img src={urls[a.file_path]} alt={a.file_name} className="h-24 w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-24 w-full items-center justify-center bg-muted">
                          <FileText className="h-7 w-7 text-muted-foreground" aria-hidden />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 p-2">
                        <span className="truncate text-xs">{a.file_name}</span>
                        {urls[a.file_path] && (
                          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" asChild>
                            <a href={urls[a.file_path]} target="_blank" rel="noreferrer" aria-label={`Download ${a.file_name}`}>
                              <Download className="h-4 w-4" aria-hidden />
                            </a>
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
