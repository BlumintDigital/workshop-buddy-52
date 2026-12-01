import { useEffect, useState } from "react";
import { CheckCircle2, Phone, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { notifyJobStatusChange } from "@/lib/jobNotifications";
import { useAuth } from "@/hooks/useAuth";
import { didWorkOn, openWorkTasks, unticked } from "@/lib/qualityCheck";
import { declinedQuote } from "@/lib/quotes";

type Task = { id: string; title: string; status: string; completed_by?: string | null; assigned_to?: string | null };

interface Props {
  project: { id: string; ref: string; title: string; status: string; client_id: string | null; assigned_staff_id: string | null; contact_phone?: string | null };
  tasks: Task[];
  can: { quote: boolean; plan: boolean; quality: boolean };
  onChanged: () => void;
}

/**
 * The one thing to do next at each stage, for whoever is allowed to do it:
 * approve or close an evaluation, and pass or send back at the quality check.
 */
export default function ProjectStageActions({ project, tasks, can, onChanged }: Props) {
  const [closing, setClosing] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [passing, setPassing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState<{ number: number; decision_note: string | null } | null>(null);

  // A declined quote leaves the project at "quote". Work out the next step from the quotes themselves.
  useEffect(() => {
    if (project.status !== "quote") return setDeclined(null);
    let live = true;
    void supabase
      .from("project_quotes")
      .select("kind, number, status, decision_note")
      .eq("job_id", project.id)
      .then(({ data }) => live && setDeclined(declinedQuote(data ?? [])));
    return () => {
      live = false;
    };
  }, [project]);

  // Every stage move goes through a server function that checks the current stage first.
  const move = async (call: PromiseLike<{ error: { message: string } | null }>, status: string, success: string) => {
    setBusy(true);
    const { error } = await call;
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(success);
    notifyJobStatusChange(project, status);
    onChanged();
  };
  const approve = () => move(supabase.rpc("approve_project_without_quote", { _job_id: project.id }), "pending", "Approved. It's ready to plan.");
  const startQc = () => move(supabase.rpc("start_quality_check", { _job_id: project.id }), "review", "Moved to the quality check");
  const pass = (closeOpen: boolean, checklist: string[]) =>
    move(
      supabase.rpc("quality_check", { _job_id: project.id, _pass: true, _close_open_tasks: closeOpen, _checklist: checklist }),
      "completed",
      "Passed. Shipping has been told it's ready.",
    );
  const close = (reason: string) => move(supabase.rpc("close_project", { _job_id: project.id, _reason: reason || undefined }), "cancelled", "Project closed");

  const stage = project.status;
  const early = stage === "received" || stage === "evaluation" || stage === "quote";
  const open = tasks.filter((t) => t.status !== "completed");

  let content: React.ReactNode = null;
  if (early && (can.quote || can.plan)) {
    content = (
      <>
        <p className="text-sm">
          {declined
            ? `The client declined ${project.ref}-Q${declined.number}${declined.decision_note ? `: "${declined.decision_note}"` : ""}. Send a new quote below, call the client, or close the project and arrange to return the item.`
            : stage === "quote"
              ? "Waiting for the client to decide on the quote."
              : "Assess the machine, then send a quote, or approve it straight away if the client has agreed."}
        </p>
        <div className="flex flex-wrap gap-2">
          {declined && project.contact_phone && (
            <Button size="sm" variant="outline" asChild>
              <a href={`tel:${project.contact_phone}`}>
                <Phone className="mr-1.5 h-4 w-4" aria-hidden />
                Call client
              </a>
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void approve()}>
            <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden />
            Approve without a quote
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setClosing(true)}>
            <XCircle className="mr-1.5 h-4 w-4" aria-hidden />
            Close project
          </Button>
        </div>
      </>
    );
  } else if (stage === "pending" && can.plan) {
    content = <p className="text-sm">Approved. Split the work into team tasks below. The project starts when someone starts a task.</p>;
  } else if (stage === "in_progress" && open.length === 0 && tasks.length > 0 && can.quality) {
    content = (
      <>
        <p className="text-sm">Every task is handed off.</p>
        <Button size="sm" disabled={busy} onClick={() => void startQc()}>
          Start quality check
        </Button>
      </>
    );
  } else if (stage === "completed") {
    content = <p className="text-sm">Passed the quality check. The shipping team tells the client and arranges collection or delivery.</p>;
  } else if (stage === "review") {
    content = can.quality ? (
      <>
        <p className="text-sm">Check the finished work. Passing it tells shipping it's ready; sending it back creates rework tasks.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => setPassing(true)}>
            <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden />
            Pass quality check
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setSendingBack(true)}>
            <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden />
            Send back for rework
          </Button>
        </div>
      </>
    ) : (
      <p className="text-sm">Waiting for the quality check.</p>
    );
  }

  if (!content) return null;
  return (
    <section aria-label="Next step" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary-soft px-4 py-3">
      {content}
      {closing && (
        <CloseDialog
          onClose={() => setClosing(false)}
          onConfirm={(reason) => {
            setClosing(false);
            void close(reason);
          }}
        />
      )}
      {passing && (
        <PassDialog
          projectId={project.id}
          tasks={tasks}
          onClose={() => setPassing(false)}
          onSendBack={() => {
            setPassing(false);
            setSendingBack(true);
          }}
          onConfirm={(closeOpen, checklist) => {
            setPassing(false);
            void pass(closeOpen, checklist);
          }}
        />
      )}
      {sendingBack && (
        <SendBackDialog
          tasks={tasks}
          onClose={() => setSendingBack(false)}
          onConfirm={async (ids, note) => {
            const { error } = await supabase.rpc("quality_check", { _job_id: project.id, _pass: false, _note: note, _rework_task_ids: ids });
            if (error) return toast.error(error.message);
            setSendingBack(false);
            toast.success(ids.length === 0 ? "Sent back. The open tasks go back to the team." : `Sent back. ${ids.length === 1 ? "A rework task was" : `${ids.length} rework tasks were`} added.`);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

function CloseDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Close this project?</DialogTitle>
          <DialogDescription>Use this when the client doesn't go ahead. The project keeps its ID and history.</DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="f-close-reason">Reason (kept as a team note)</Label>
          <Textarea id="f-close-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Client declined the quote and collected the machine" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep open
          </Button>
          <Button variant="destructive" onClick={() => onConfirm(reason.trim())}>
            Close project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SendBackDialog({ tasks, onClose, onConfirm }: { tasks: Task[]; onClose: () => void; onConfirm: (ids: string[], note: string) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const done = tasks.filter((t) => t.status === "completed");
  // Open tasks are work in themselves, so ticking a rework task is optional then.
  const open = openWorkTasks(tasks);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send back for rework</DialogTitle>
          <DialogDescription>
            Each task you tick gets a rework task for the same team and person.
            {open.length > 0 && ` ${open.length === 1 ? "The open task goes" : "The open tasks go"} back to the team too.`}
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Tasks that need rework</legend>
          {done.map((t) => (
            <label key={t.id} htmlFor={`rw-${t.id}`} className="flex cursor-pointer items-center gap-3 rounded-md border p-3">
              <Checkbox id={`rw-${t.id}`} checked={ids.includes(t.id)} onCheckedChange={(c) => setIds((v) => (c ? [...v, t.id] : v.filter((x) => x !== t.id)))} />
              <span className="text-sm">{t.title}</span>
            </label>
          ))}
        </fieldset>
        <div>
          <Label htmlFor="f-rework-note">What needs fixing</Label>
          <Textarea id="f-rework-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="e.g. Runout 0.08 mm at the chuck, needs to be under 0.02" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm(ids, note.trim())} disabled={(ids.length === 0 && open.length === 0) || !note.trim()}>
            Send back
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pass, with the workshop's checklist to tick, any task still open listed (closing it
 * needs a tick of its own), and a warning or a stop if you did some of the work yourself.
 */
function PassDialog({
  projectId,
  tasks,
  onClose,
  onSendBack,
  onConfirm,
}: {
  projectId: string;
  tasks: Task[];
  onClose: () => void;
  onSendBack: () => void;
  onConfirm: (closeOpen: boolean, checklist: string[]) => void;
}) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<{ checklist: string[]; blockSelfPass: boolean } | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [closeOpen, setCloseOpen] = useState(false);
  const [loggedTime, setLoggedTime] = useState(false);
  useEffect(() => {
    void supabase.rpc("quality_check_settings").then(({ data, error }) => {
      if (error) toast.error("Couldn't load the checklist. You can still pass; the server checks it.");
      const row = data?.[0];
      setSettings({ checklist: row?.checklist ?? [], blockSelfPass: !!row?.block_self_pass });
    });
    // Time you logged on the project counts as working on it.
    if (user)
      void supabase
        .from("time_entries")
        .select("id", { count: "exact", head: true })
        .eq("job_id", projectId)
        .eq("user_id", user.id)
        .then(({ count }) => setLoggedTime((count ?? 0) > 0));
  }, [projectId, user]);

  const open = openWorkTasks(tasks);
  const mine = didWorkOn(user?.id, tasks, loggedTime);
  const blocked = mine && !!settings?.blockSelfPass;
  const ready = !!settings && !blocked && unticked(settings.checklist, ticked).length === 0 && (open.length === 0 || closeOpen);

  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Pass the quality check?</AlertDialogTitle>
          <AlertDialogDescription>Shipping is told it's ready to go.</AlertDialogDescription>
        </AlertDialogHeader>
        {!settings ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            {blocked ? (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                You worked on this project, so someone else must pass it.
              </p>
            ) : (
              mine && (
                <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
                  You worked on this project. If you can, ask someone else to check it.
                </p>
              )
            )}
            {settings.checklist.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium">Checklist</legend>
                {settings.checklist.map((item, i) => (
                  <label key={item} htmlFor={`qc-item-${i}`} className="flex cursor-pointer items-center gap-3 rounded-md border p-3">
                    <Checkbox
                      id={`qc-item-${i}`}
                      checked={ticked.includes(item)}
                      onCheckedChange={(c) => setTicked((v) => (c ? [...v, item] : v.filter((x) => x !== item)))}
                    />
                    <span className="text-sm">{item}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {open.length > 0 && (
              <div className="space-y-2 rounded-md border border-warning/40 p-3">
                <p className="text-sm font-medium">{open.length === 1 ? "1 task is still open" : `${open.length} tasks are still open`}</p>
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                  {open.map((t) => (
                    <li key={t.id}>{t.title}</li>
                  ))}
                </ul>
                <p className="text-sm text-muted-foreground">Usually you send the project back so the work gets done.</p>
                <label htmlFor="qc-close-open" className="flex cursor-pointer items-center gap-3">
                  <Checkbox id="qc-close-open" checked={closeOpen} onCheckedChange={(c) => setCloseOpen(!!c)} />
                  <span className="text-sm">{open.length === 1 ? "Close it without doing it" : "Close them without doing them"}</span>
                </label>
              </div>
            )}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Not yet</AlertDialogCancel>
          {open.length > 0 && (
            <Button variant="outline" onClick={onSendBack}>
              Send back instead
            </Button>
          )}
          <AlertDialogAction disabled={!ready} onClick={() => onConfirm(closeOpen, ticked)}>
            Pass quality check
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
