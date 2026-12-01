import { useCallback, useEffect, useMemo, useState } from "react";
import { ListChecks } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useFeature } from "@/hooks/useFeatureFlags";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { loadQuotes, quoteLabel, type Quote } from "@/components/project/ProjectQuotes";
import { plural } from "@/lib/format";
import { buildPlanPayload, defaultChoice, type LineChoice, type LineKind, type QuoteLine } from "@/lib/quoteWork";

const DISMISSED = "shoplane-quote-work-dismissed:";
const NO_TEAM = "none";

function isDismissed(quoteId: string): boolean {
  try {
    return localStorage.getItem(DISMISSED + quoteId) === "1";
  } catch {
    return false;
  }
}

interface Props {
  project: { id: string; ref: string; status: string };
  canPlan: boolean;
  /** Called after tasks and parts were made, so the parts list can reload. */
  onPlanned?: () => void;
}

/**
 * When the client accepts a quote or change request, offer the planner to turn its lines into
 * tasks and a parts request (audit SF13). Nothing is made until the planner checks the lines
 * and confirms. Shown once per accepted quote, until it's planned or put off with Not now.
 */
export default function QuoteWorkPrompt({ project, canPlan, onPlanned }: Props) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [planned, setPlanned] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Quote | null>(null);
  const active = canPlan && ["pending", "in_progress"].includes(project.status);

  const load = useCallback(async () => {
    const [q, t, p] = await Promise.all([
      loadQuotes(project.id),
      supabase.from("job_tasks").select("quote_item_id").eq("job_id", project.id).not("quote_item_id", "is", null),
      supabase
        .from("stock_request_items")
        .select("quote_item_id, stock_requests!inner(job_id)")
        .eq("stock_requests.job_id", project.id)
        .not("quote_item_id", "is", null),
    ]);
    setQuotes(q);
    setPlanned(new Set([...(t.data ?? []), ...(p.data ?? [])].map((r) => r.quote_item_id as string)));
  }, [project.id]);

  useEffect(() => {
    if (!active) return;
    void load();
    // A quote accepted by the client, by link or by a colleague shows up without a reload.
    const channel = supabase
      .channel(`quote-work-${project.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "project_quotes", filter: `job_id=eq.${project.id}` }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [active, load, project.id]);

  const waiting = useMemo(
    () =>
      quotes.filter(
        (q) => q.status === "accepted" && q.items.length > 0 && !q.items.some((i) => i.id && planned.has(i.id)) && !hidden.has(q.id) && !isDismissed(q.id),
      ),
    [quotes, planned, hidden],
  );

  if (!active || waiting.length === 0) return null;
  const quote = waiting[0];
  const label = quoteLabel(project.ref, quote);

  const notNow = () => {
    try {
      localStorage.setItem(DISMISSED + quote.id, "1");
    } catch {
      /* storage unavailable: hide for this visit only */
    }
    setHidden((h) => new Set(h).add(quote.id));
  };

  return (
    <section className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-5" aria-labelledby="quote-work-title">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden>
          <ListChecks className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="quote-work-title" className="text-base font-semibold">
            {label} was accepted. Plan the work from it?
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Turn its {plural(quote.items.length, "line")} into tasks and a parts request, so nobody has to type them again. You check each line first.
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Button className="min-h-[44px] flex-1 sm:min-h-9 sm:flex-none" onClick={() => setOpen(quote)}>
            Plan the work
          </Button>
          <Button variant="ghost" className="min-h-[44px] flex-1 sm:min-h-9 sm:flex-none" onClick={notNow}>
            Not now
          </Button>
        </div>
      </div>
      {open && (
        <PlanDialog
          label={label}
          quote={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            void load();
            onPlanned?.();
          }}
        />
      )}
    </section>
  );
}

function PlanDialog({ label, quote, onClose, onDone }: { label: string; quote: Quote; onClose: () => void; onDone: () => void }) {
  const inventoryOn = useFeature("inventory");
  const lines: QuoteLine[] = useMemo(
    () => quote.items.filter((i): i is typeof i & { id: string } => !!i.id).map((i) => ({ id: i.id, description: i.description, quantity: i.quantity })),
    [quote.items],
  );
  const [choices, setChoices] = useState<Record<string, LineChoice>>(() =>
    Object.fromEntries(
      lines.map((l) => {
        const c = defaultChoice(l);
        // Without inventory there are no parts requests to make.
        return [l.id, !inventoryOn && c.kind === "part" ? { ...c, kind: "skip" as const } : c];
      }),
    ),
  );
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void supabase
      .from("departments")
      .select("id, name")
      .order("name")
      .then(({ data }) => setTeams(data ?? []));
  }, []);

  const set = (id: string, patch: Partial<LineChoice>) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const taskCount = Object.values(choices).filter((c) => c.kind === "task").length;
  const partCount = Object.values(choices).filter((c) => c.kind === "part").length;

  const confirm = async () => {
    const payload = buildPlanPayload(lines, choices);
    if ("error" in payload) return toast.error(payload.error);
    setSaving(true);
    const { error } = await supabase.rpc("plan_work_from_quote", { _quote_id: quote.id, _tasks: payload.tasks, _parts: payload.parts });
    setSaving(false);
    if (error) return toast.error(error.message);
    const made = [payload.tasks.length ? `added ${plural(payload.tasks.length, "task")}` : "", payload.parts.length ? `asked stores for ${plural(payload.parts.length, "part")}` : ""]
      .filter(Boolean)
      .join(" and ");
    toast.success(`${made.charAt(0).toUpperCase()}${made.slice(1)}.`);
    onDone();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Plan the work from {label}</DialogTitle>
          <DialogDescription>
            Choose what each line becomes. Work becomes a task for a team.{inventoryOn ? " Parts go to stores as one parts request." : ""} Assign people on each task afterwards.
          </DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {lines.map((line, n) => {
            const c = choices[line.id];
            const kindId = `qw-kind-${line.id}`;
            return (
              <li key={line.id} className="space-y-3 rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-sm">
                    <span className="text-muted-foreground">Line {n + 1}: </span>
                    <span className="font-medium">{line.description}</span>
                    {line.quantity !== 1 && <span className="text-muted-foreground"> × {line.quantity}</span>}
                  </p>
                  <div className="w-full sm:w-36">
                    <Label htmlFor={kindId} className="sr-only">
                      What line {n + 1} becomes
                    </Label>
                    <Select value={c.kind} onValueChange={(v) => set(line.id, { kind: v as LineKind })}>
                      <SelectTrigger id={kindId} className="min-h-[44px] sm:min-h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="task">A task</SelectItem>
                        {inventoryOn && <SelectItem value="part">A part</SelectItem>}
                        <SelectItem value="skip">Leave out</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {c.kind === "task" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_10rem]">
                    <div>
                      <Label htmlFor={`qw-title-${line.id}`}>Task</Label>
                      <Input id={`qw-title-${line.id}`} value={c.text} maxLength={200} onChange={(e) => set(line.id, { text: e.target.value })} />
                    </div>
                    <div>
                      <Label htmlFor={`qw-hours-${line.id}`}>Hours</Label>
                      <Input id={`qw-hours-${line.id}`} type="number" min={0} step={0.5} value={c.hours} onChange={(e) => set(line.id, { hours: e.target.value })} />
                    </div>
                    <div>
                      <Label htmlFor={`qw-team-${line.id}`}>Team</Label>
                      <Select value={c.teamId || NO_TEAM} onValueChange={(v) => set(line.id, { teamId: v === NO_TEAM ? "" : v })}>
                        <SelectTrigger id={`qw-team-${line.id}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_TEAM}>No team</SelectItem>
                          {teams.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
                {c.kind === "part" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
                    <div>
                      <Label htmlFor={`qw-part-${line.id}`}>Part</Label>
                      <Input id={`qw-part-${line.id}`} value={c.text} maxLength={300} onChange={(e) => set(line.id, { text: e.target.value })} />
                    </div>
                    <div>
                      <Label htmlFor={`qw-qty-${line.id}`}>Quantity</Label>
                      <Input id={`qw-qty-${line.id}`} type="number" min={0.01} step="any" value={c.quantity} onChange={(e) => set(line.id, { quantity: e.target.value })} />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void confirm()} disabled={saving || taskCount + partCount === 0}>
            {saving ? "Planning…" : `Add ${plural(taskCount, "task")}${inventoryOn ? ` and ${plural(partCount, "part")}` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
