import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, MoreHorizontal, Phone, RotateCcw, Undo2, XCircle } from "lucide-react";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { notifyJobStatusChange } from "@/lib/jobNotifications";
import { useAuth } from "@/hooks/useAuth";
import { didWorkOn, openWorkTasks, unticked } from "@/lib/qualityCheck";
import { declinedQuote } from "@/lib/quotes";
import { manualStatusOptions, projectStatusLabel } from "@/lib/projects";
import { nextStep, type NextStepKey } from "@/lib/projectNextStep";

type Task = { id: string; title: string; status: string; completed_by?: string | null; assigned_to?: string | null };

interface Props {
  project: {
    id: string;
    ref: string;
    title: string;
    status: string;
    client_id: string | null;
    assigned_staff_id: string | null;
    contact_phone?: string | null;
    is_callout?: boolean | null;
  };
  tasks: Task[];
  /** edit: admins and managers, who can also move a project back or cancel it at any stage. */
  can: { quote: boolean; plan: boolean; quality: boolean; ship: boolean; invoice: boolean; sign: boolean; edit: boolean };
  /** Create invoice is already in the page header, so it isn't repeated here. */
  invoiceInHeader?: boolean;
  /** Main actions that live in another box on the page (write a quote, plan, tell the client, sign off). */
  onStep: (key: NextStepKey) => void;
  onChanged: () => void;
}

/**
 * The stage banner: one main button for what comes next, for whoever is allowed to do it,
 * and everything else for this stage (approve without a quote, move back, close, invoice) in "…".
 */
export default function ProjectStageActions({ project, tasks, can, invoiceInHeader, onStep, onChanged }: Props) {
  const { user } = useAuth();
  const [closing, setClosing] = useState(false);
  const [statusMove, setStatusMove] = useState<string | null>(null);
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
  // Moving back, or cancelling past the early stages, needs a reason, kept as a team note.
  const moveBack = async (to: string, reason: string) => {
    const { error } =
      to === "cancelled"
        ? await supabase.rpc("close_project", { _job_id: project.id, _reason: reason })
        : await supabase.rpc("move_project_back", { _job_id: project.id, _to: to, _reason: reason });
    if (error) return toast.error(error.message);
    setStatusMove(null);
    toast.success(to === "cancelled" ? "Project cancelled" : `Moved back to ${projectStatusLabel(to)}`);
    notifyJobStatusChange(project, to, user?.id);
    onChanged();
  };

  const stage = project.status;
  const early = stage === "received" || stage === "evaluation" || stage === "quote";
  const decides = early && (can.quote || can.plan);
  const open = tasks.filter((t) => t.status !== "completed");
  const primary = nextStep({ status: stage, isCallout: !!project.is_callout, declined: !!declined, tasksTotal: tasks.length, tasksOpen: open.length, can });

  let message: string | null = null;
  if (primary?.key === "sign_off") message = "When the work is done, get the customer to sign on site.";
  else if (decides)
    message = declined
      ? `The client declined ${project.ref}-Q${declined.number}${declined.decision_note ? `: "${declined.decision_note}"` : ""}. Write a new quote, call the client, or close the project and arrange to return the item.`
      : stage === "quote"
        ? "Waiting for the client to decide on the quote."
        : "Assess the machine, then write a quote.";
  else if (stage === "pending" && can.plan) message = "Approved. Split the work into team tasks below. The project starts when someone starts a task.";
  else if (primary?.key === "start_qc") message = "Every task is done.";
  else if (stage === "review")
    message = can.quality ? "Check the finished work. Passing it tells shipping it's ready; sending it back creates rework tasks." : "Waiting for the quality check.";
  else if (stage === "completed" && !project.is_callout) message = "Passed the quality check. The shipping team tells the client and arranges collection or delivery.";
  else if (primary?.key === "create_invoice") message = "Handed over. Bill the client if you haven't already.";

  const backTo = can.edit ? manualStatusOptions(stage).filter((s) => s !== stage && s !== "cancelled") : [];
  const canClose = stage !== "cancelled" && (decides || (can.edit && manualStatusOptions(stage).includes("cancelled")));
  const invoiceInMenu = can.invoice && !invoiceInHeader && primary?.key !== "create_invoice";
  const hasMenu = (decides && !!declined && !!project.contact_phone) || decides || backTo.length > 0 || canClose || invoiceInMenu;

  if (!message && !primary && !hasMenu) return null;

  // The card's one big line: the stage's next action, in a few words.
  const tasksLeft = open.length === 1 ? "1 task left" : `${open.length} tasks left`;
  const headline =
    primary?.key === "sign_off"
      ? primary.label
      : ({
          received: can.quote ? "Write the quote" : "Being assessed",
          evaluation: can.quote ? "Write the quote" : "Being assessed",
          quote: declined ? "Quote declined" : "Quote with the client",
          pending: "Plan the work",
          in_progress: open.length > 0 ? tasksLeft : tasks.length > 0 ? "Ready for quality check" : "No tasks yet",
          review: "Quality check",
          completed: "Book the hand-over",
          shipped: "Handed over",
        }[stage] ?? projectStatusLabel(stage));

  const onPrimary = () => {
    if (!primary) return;
    if (primary.key === "start_qc") void startQc();
    else if (primary.key === "pass_qc") setPassing(true);
    else onStep(primary.key);
  };

  return (
    // The page's one ink card. It is dark in both themes, so it takes the dark theme's tokens.
    <section
      aria-label="Next step"
      className="dark rounded-3xl bg-ink p-5 text-ink-foreground [--border:144_7%_22%] [--muted-foreground:var(--ink-muted)] sm:p-6"
    >
      <p className="text-sm text-muted-foreground">What happens next</p>
      <p className="mt-2 font-wide text-[28px] leading-tight sm:text-4xl">{headline}</p>
      {message && <p className="mt-3 max-w-prose text-sm text-muted-foreground">{message}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {primary &&
          (primary.key === "create_invoice" ? (
            <Button size="lg" asChild>
              <Link to={`/invoices/new?jobId=${project.id}`}>{primary.label}</Link>
            </Button>
          ) : (
            <Button size="lg" disabled={busy} onClick={onPrimary}>
              {primary.key === "pass_qc" && <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden />}
              {primary.label}
            </Button>
          ))}
        {/* Pass and send back are the two answers to a quality check, so both stay in view. */}
        {primary?.key === "pass_qc" && (
          <Button size="lg" variant="outline" disabled={busy} onClick={() => setSendingBack(true)}>
            <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden />
            Send back for rework
          </Button>
        )}
        {hasMenu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="outline" className="h-11 w-11" aria-label="More project actions" disabled={busy}>
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {decides && declined && project.contact_phone && (
                <DropdownMenuItem asChild>
                  <a href={`tel:${project.contact_phone}`}>
                    <Phone className="mr-2 h-4 w-4" aria-hidden />
                    Call client
                  </a>
                </DropdownMenuItem>
              )}
              {decides && (
                <DropdownMenuItem onSelect={() => void approve()}>
                  <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden />
                  Approve without a quote
                </DropdownMenuItem>
              )}
              {invoiceInMenu && (
                <DropdownMenuItem asChild>
                  <Link to={`/invoices/new?jobId=${project.id}`}>Create invoice</Link>
                </DropdownMenuItem>
              )}
              {backTo.map((s) => (
                <DropdownMenuItem key={s} onSelect={() => setStatusMove(s)}>
                  <Undo2 className="mr-2 h-4 w-4" aria-hidden />
                  Back to {projectStatusLabel(s)}
                </DropdownMenuItem>
              ))}
              {canClose && (
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => (decides ? setClosing(true) : setStatusMove("cancelled"))}>
                  <XCircle className="mr-2 h-4 w-4" aria-hidden />
                  Close project
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {closing && (
        <CloseDialog
          onClose={() => setClosing(false)}
          onConfirm={(reason) => {
            setClosing(false);
            void close(reason);
          }}
        />
      )}
      {statusMove && <MoveDialog to={statusMove} onClose={() => setStatusMove(null)} onConfirm={(reason) => moveBack(statusMove, reason)} />}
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

/** Move back a stage, or cancel past the early stages. The reason is kept as a team note. */
function MoveDialog({ to, onClose, onConfirm }: { to: string; onClose: () => void; onConfirm: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const cancel = to === "cancelled";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{cancel ? "Cancel this project?" : `Move back to ${projectStatusLabel(to)}?`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="f-status-reason">Reason</Label>
          <Textarea id="f-status-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={cancel ? "e.g. The client withdrew the machine" : "e.g. Quote needs revising after stripping the gearbox"} autoFocus />
          <p className="text-xs text-muted-foreground">Saved as a team note on the project.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep as is
          </Button>
          <Button
            variant={cancel ? "destructive" : "default"}
            disabled={!reason.trim() || saving}
            onClick={async () => {
              setSaving(true);
              await onConfirm(reason.trim());
              setSaving(false);
            }}
          >
            {saving ? "Saving…" : cancel ? "Cancel project" : "Move back"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
