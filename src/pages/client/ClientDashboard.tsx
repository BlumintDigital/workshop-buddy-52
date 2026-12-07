import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Clock, ExternalLink, FileText, Plus } from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/layout/DashboardLayout";
import NotificationsPanel from "@/components/client/NotificationsPanel";
import { GoLink, Panel } from "@/components/dashboard/Panel";
import { StepTracker } from "@/components/dashboard/StepTracker";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useCurrency } from "@/hooks/useCurrency";
import { useFeature } from "@/hooks/useFeatureFlags";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { todayIso } from "@/lib/dashboardQueries";
import { clientStageIndex, clientStages } from "@/lib/projects";
import { quoteExpired, quoteTotals } from "@/lib/quotes";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AcceptQuoteDialog } from "@/components/project/ClientQuotes";

type Quote = {
  id: string;
  job_id: string;
  kind: "quote" | "change";
  number: number;
  title: string;
  subtotal: number;
  tax_rate: number | null;
  currency: string | null;
  valid_until: string | null;
  sent_at: string | null;
  jobs: { ref: string; title: string } | null;
  project_quote_items: { description: string; quantity: number; unit_price: number; position: number }[];
};
type Order = { id: string; ref: string; title: string; status: string; due_date: string | null; updated_at: string; is_callout: boolean };
type Invoice = {
  id: string;
  invoice_number: string | null;
  total: number;
  base_total: number | null;
  currency: string | null;
  status: string;
  due_date: string | null;
  stripe_payment_url: string | null;
};
type Appointment = { id: string; title: string | null; appointment_date: string; appointment_time: string };

/** The loud card: near-black, muted text and focus rings re-pointed so they stay readable on it. */
const INK = "bg-ink text-ink-foreground [--muted-foreground:var(--ink-muted)] [--border:144_7%_22%] [--ring:var(--glow)]";
const GLOW_BUTTON = "bg-glow text-glow-foreground hover:bg-glow/90";


function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

/** Client home screen: decisions waiting on them first, then progress on their orders, then money owed. */
export default function ClientDashboard() {
  const appointmentsEnabled = useFeature("appointments");
  const { user, profile, refreshProfile } = useAuth();
  const { format } = useCurrency();

  const [deciding, setDeciding] = useState<string | null>(null);
  const [declineFor, setDeclineFor] = useState<Quote | null>(null);
  const [acceptFor, setAcceptFor] = useState<Quote | null>(null);
  const [declineReason, setDeclineReason] = useState("");

  // Evaluate the "finish your profile" prompt only on a fresh profile read, so
  // returning from /profile after saving never flashes a stale reminder.
  const [profileChecked, setProfileChecked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      await refreshProfile();
      if (!cancelled) setProfileChecked(true);
    };
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshProfile]);

  const missingDetails = useMemo(() => {
    if (!profileChecked || !profile) return [] as string[];
    const missing: string[] = [];
    if (!profile.company_name?.trim()) missing.push("company name");
    if (!profile.phone?.trim()) missing.push("phone number");
    if (!profile.address?.trim()) missing.push("address");
    return missing;
  }, [profile, profileChecked]);

  const queryClient = useQueryClient();
  const load = () => void queryClient.invalidateQueries({ queryKey: ["client-home", user?.id] });
  const { data, isLoading } = useQuery({
    queryKey: ["client-home", user?.id, appointmentsEnabled],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (!user) throw new Error("Signed out");
      const recent = new Date(Date.now() - 14 * 86_400_000).toISOString();
      const [quotesRes, ordersRes, invoicesRes, apptsRes] = await Promise.all([
        supabase
          .from("project_quotes")
          .select("id, job_id, kind, number, title, subtotal, tax_rate, currency, valid_until, sent_at, jobs(ref, title), project_quote_items(description, quantity, unit_price, position)")
          .eq("status", "sent")
          .order("sent_at", { ascending: true }),
        supabase
          .from("jobs")
          .select("id, ref, title, status, due_date, updated_at, is_callout")
          .eq("client_id", user.id)
          .or(`status.in.(received,evaluation,quote,pending,in_progress,review,completed),and(status.eq.shipped,updated_at.gte.${recent})`)
          .order("due_date", { ascending: true, nullsFirst: false }),
        supabase
          .from("invoices")
          .select("id, invoice_number, total, base_total, currency, status, due_date, stripe_payment_url")
          .eq("client_id", user.id)
          .in("status", ["sent", "overdue"])
          .order("due_date", { ascending: true }),
        appointmentsEnabled
          ? supabase
              .from("appointments")
              .select("id, title, appointment_date, appointment_time")
              .eq("client_id", user.id)
              .gte("appointment_date", todayIso())
              .order("appointment_date", { ascending: true })
              .order("appointment_time", { ascending: true })
              .limit(3)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      if (quotesRes.error || ordersRes.error || invoicesRes.error) {
        toast.error("Some of your information didn't load. Reload the page to try again.");
      }
      return {
        quotes: (quotesRes.data || []) as Quote[],
        orders: (ordersRes.data || []) as Order[],
        invoices: (invoicesRes.data || []) as Invoice[],
        appointments: (apptsRes.data || []) as Appointment[],
      };
    },
  });
  const { quotes = [], orders = [], invoices = [], appointments = [] } = data ?? {};

  // Live: a quote sent, a project moving on or an invoice raised shows up without a reload.
  useRealtimeRefresh(
    user ? `client-home-${user.id}` : null,
    [
      { table: "jobs", filter: `client_id=eq.${user?.id}` },
      { table: "invoices", filter: `client_id=eq.${user?.id}` },
      { table: "project_quotes" },
    ],
    ["client-home", user?.id],
  );

  const decide = async (quote: Quote, approve: boolean, reason?: string) => {
    if (deciding) return;
    setDeciding(quote.id);
    const { error } = await supabase.rpc("decide_project_quote", {
      _quote_id: quote.id,
      _accept: approve,
      _note: reason,
    });
    setDeciding(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(approve ? (quote.kind === "quote" ? "Quote accepted. The workshop will plan the work." : "Change accepted.") : "Declined. The workshop has been told.");
    setDeclineFor(null);
    setDeclineReason("");
    load();
  };

  // Sum in the workshop base currency so invoices in different currencies add up correctly.
  const owed = invoices.reduce((sum, i) => sum + (Number(i.base_total ?? i.total) || 0), 0);
  const today = todayIso();
  const hasAnything = quotes.length + orders.length + invoices.length + appointments.length > 0;
  const company = profile?.company_name?.trim();
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  const stageOf = (o: Order) => Math.max(clientStageIndex(o.status, o.is_callout), 0);
  const ready = orders.filter((o) => !o.is_callout && o.status === "completed");
  const isOverdue = (inv: Invoice) => inv.status === "overdue" || (!!inv.due_date && inv.due_date < today);
  // Only an overdue bill takes the loud card; otherwise the You owe card carries paying.
  const firstInvoice = invoices.find(isOverdue);
  // Furthest along among unfinished projects; a recently delivered one only when nothing else is open.
  const finished = (o: Order) => stageOf(o) === clientStages(o.is_callout).length - 1;
  const furthest = [...orders].sort((a, b) => Number(finished(a)) - Number(finished(b)) || stageOf(b) - stageOf(a))[0];
  const summary = [
    orders.length > 0 && `${plural(orders.length, "project")} with us`,
    quotes.length > 0 && `${quotes.length} to decide`,
    ready.length > 0 && `${ready.length} ready to collect`,
    invoices.length > 0 && `${plural(invoices.length, "invoice")} to pay`,
  ].filter(Boolean).join(" · ");

  // Pay online through the invoice's existing payment link; without one, the invoice page says how to pay.
  const payButton = (inv: Invoice, className?: string) =>
    inv.stripe_payment_url ? (
      <Button asChild className={cn("h-11 rounded-full px-5", className)}>
        <a href={inv.stripe_payment_url} target="_blank" rel="noopener noreferrer">
          Pay <ExternalLink aria-hidden />
          <span className="sr-only"> invoice {inv.invoice_number} (opens in a new tab)</span>
        </a>
      </Button>
    ) : (
      <Button asChild variant="outline" className={cn("h-11 rounded-full border-foreground/25 bg-transparent px-5 hover:bg-foreground/5", className)}>
        <Link to={`/invoices/${inv.id}`}>
          How to pay<span className="sr-only"> invoice {inv.invoice_number}</span>
        </Link>
      </Button>
    );

  const quoteCard = (q: Quote, hero: boolean) => {
    const expired = quoteExpired(q.valid_until, today);
    const label = `${q.jobs?.ref ?? ""}-${q.kind === "quote" ? "Q" : "CR"}${q.number}`;
    return (
      <section
        key={q.id}
        aria-label={`${q.kind === "quote" ? "Quote" : "Change"}: ${q.jobs?.title ?? q.title}`}
        className={cn("space-y-4 rounded-3xl p-5 sm:p-6", hero ? INK : "bg-card")}
      >
        <p className="text-sm text-muted-foreground">{q.kind === "quote" ? "Quote ready: your decision" : "Change to approve"}</p>
        <div>
          <h2 className="font-wide text-2xl leading-tight sm:text-3xl">{q.title || q.jobs?.title}</h2>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q.jobs?.title}
            {q.sent_at && ` · sent ${shortDate(q.sent_at)}`}
            {q.valid_until && ` · ${expired ? "expired" : "valid until"} ${shortDate(q.valid_until)}`}
          </p>
        </div>
        <p className="font-wide text-4xl leading-none sm:text-5xl">
          {format(quoteTotals(Number(q.subtotal), q.tax_rate).total, q.currency || undefined)}{" "}
          <span className="font-sans text-sm font-normal tracking-normal text-muted-foreground">{Number(q.tax_rate) > 0 ? "including tax" : "total"}</span>
        </p>
        {expired && <p className={cn("text-sm font-medium", hero ? "text-[hsl(0_85%_75%)]" : "text-destructive")}>This quote has expired. Ask the workshop for an updated quote.</p>}
        <div className={expired ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2"}>
          <Button
            variant="outline"
            className={cn("h-12 rounded-full", hero && "border-ink-muted/40 bg-transparent text-ink-foreground hover:bg-white/10 hover:text-ink-foreground")}
            disabled={!!deciding}
            onClick={() => setDeclineFor(q)}
          >
            Decline
          </Button>
          {!expired && (
            <Button className={cn("h-12 rounded-full", hero && GLOW_BUTTON)} disabled={!!deciding} onClick={() => setAcceptFor(q)}>
              {deciding === q.id ? "Accepting…" : q.kind === "quote" ? "Accept quote" : "Accept change"}
            </Button>
          )}
        </div>
        <Link to={`/projects/${q.job_id}`} className="inline-flex min-h-[44px] items-center rounded-md text-sm font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          See the lines and details
        </Link>
      </section>
    );
  };

  // The one loud card: what needs the client first (a quote, an overdue bill, a pick-up), else the furthest project.
  const hero = quotes.length > 0 ? (
    quoteCard(quotes[0], true)
  ) : firstInvoice ? (
    <section aria-label="Invoice to pay" className={cn("flex flex-col gap-4 rounded-3xl p-5 sm:p-6", INK)}>
      <p className="text-sm text-muted-foreground">Overdue: please pay</p>
      <div>
        <p className="font-wide text-5xl leading-none sm:text-6xl">{format(Number(firstInvoice.total), firstInvoice.currency || undefined)}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {firstInvoice.invoice_number || "Invoice"} · {firstInvoice.due_date ? `due ${shortDate(firstInvoice.due_date)}` : "no due date"}
        </p>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-3">
        {payButton(firstInvoice, firstInvoice.stripe_payment_url ? cn("h-12", GLOW_BUTTON) : "h-12 border-ink-muted/40 text-ink-foreground hover:bg-white/10 hover:text-ink-foreground")}
        <GoLink to={`/invoices/${firstInvoice.id}`} label={`Open invoice ${firstInvoice.invoice_number ?? ""}`.trim()} className="border-ink-muted/40" />
      </div>
    </section>
  ) : ready[0] || furthest ? (
    (() => {
      const o = ready[0] ?? furthest;
      const steps = clientStages(o.is_callout);
      const isReady = o === ready[0];
      return (
        <section aria-label={isReady ? "Ready to collect" : "Furthest along"} className={cn("flex flex-col gap-4 rounded-3xl p-5 sm:p-6", INK)}>
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-muted-foreground">{isReady ? "Ready to collect" : "Furthest along"}</p>
            <GoLink to={`/projects/${o.id}`} label={`Open ${o.title}`} className="border-ink-muted/40" />
          </div>
          <div>
            <h2 className="font-wide text-2xl leading-tight sm:text-3xl">{o.title}</h2>
            <p className="mt-1 font-mono text-xs text-muted-foreground">{o.ref}</p>
          </div>
          <p className="font-wide text-4xl leading-none text-glow sm:text-5xl">{steps[stageOf(o)]?.label}</p>
          <p className="text-sm text-muted-foreground">
            {isReady
              ? "It's finished. Open the project for collection or delivery details."
              : `Step ${stageOf(o) + 1} of ${steps.length}${o.due_date && !finished(o) ? ` · expected by ${shortDate(o.due_date)}` : ""}`}
          </p>
        </section>
      );
    })()
  ) : null;

  return (
    <DashboardLayout>
      <div className="mx-auto min-w-0 max-w-5xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3 pt-1">
          <div className="min-w-0">
            <h1 className="font-wide text-4xl leading-tight sm:text-5xl">{firstName ? `Hello, ${firstName}` : company || "Your projects"}</h1>
            <p className="mt-1 text-sm text-muted-foreground sm:text-base">
              {isLoading ? "Loading…" : [firstName && company, summary || "Nothing in progress"].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Button asChild className="h-11 rounded-full px-5">
            <Link to="/client/projects?new=request">
              <Plus />
              New request
            </Link>
          </Button>
        </header>

        {missingDetails.length > 0 && (
          <section className="flex flex-col gap-3 rounded-2xl bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <span className="font-semibold">Finish setting up your profile.</span> Add your {missingDetails.join(", ")} so the workshop can reach you.
            </p>
            <Button asChild variant="outline" className="h-11 shrink-0 rounded-full">
              <Link to="/profile">Update profile</Link>
            </Button>
          </section>
        )}

        {isLoading ? (
          <>
            <Skeleton className="h-64 w-full rounded-3xl" />
            <Skeleton className="h-40 w-full rounded-3xl" />
          </>
        ) : !hasAnything ? (
          <section className="rounded-3xl bg-card p-6 text-center">
            <FileText className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
            <h2 className="mt-2 font-sans text-lg font-semibold">Nothing in progress</h2>
            <p className="mt-1 text-sm text-muted-foreground">Send the workshop a request and you'll see the quote, progress and invoices here.</p>
            <Button asChild className="mt-4 h-11 rounded-full px-5">
              <Link to="/client/projects?new=request">Request a quote or repair</Link>
            </Button>
          </section>
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-5">
              {hero && <div className="flex flex-col lg:col-span-3 [&>section]:flex-1">{hero}</div>}

              <Panel
                tone="glow"
                divided={false}
                title="You owe"
                link={{ label: "All invoices", to: "/client/invoices" }}
                linkStyle="icon"
                className={cn("flex flex-col", hero ? "lg:col-span-2" : "lg:col-span-5")}
              >
                <div className="flex flex-1 flex-col px-5 pb-5">
                  <p className="font-wide text-5xl leading-none">{format(owed)}</p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {invoices.length ? `${plural(invoices.length, "invoice")} to pay` : "All paid up. Thank you."}
                  </p>
                  {invoices.length > 0 && (
                    <ul className="mt-4 space-y-2">
                      {invoices.map((inv) => (
                        <li key={inv.id} className="flex items-center justify-between gap-3 rounded-2xl bg-card/60 p-3 dark:bg-card/40">
                          <Link to={`/invoices/${inv.id}`} className="min-w-0 rounded-md hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <span className="block text-sm font-semibold tabular-nums">{format(Number(inv.total), inv.currency || undefined)}</span>
                            <span className="block truncate text-xs">
                              {inv.invoice_number || "Invoice"} · {isOverdue(inv) ? <strong className="font-semibold text-destructive">overdue</strong> : inv.due_date ? `due ${shortDate(inv.due_date)}` : "no due date"}
                            </span>
                          </Link>
                          {payButton(inv, inv.stripe_payment_url ? "bg-ink text-ink-foreground hover:bg-ink/90" : undefined)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Panel>
            </div>

            {quotes.slice(1).map((q) => quoteCard(q, false))}

            {orders.length > 0 && (
              <section aria-labelledby="client-projects" className="space-y-3">
                <div className="flex items-center justify-between gap-3 px-1">
                  <h2 id="client-projects" className="font-sans text-lg font-semibold">Your projects</h2>
                  <GoLink to="/client/projects" label="All projects" />
                </div>
                <ul className="grid gap-3 md:grid-cols-2">
                  {orders.map((o) => (
                    <li key={o.id} className="space-y-4 rounded-3xl bg-card p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold leading-snug">{o.title}</p>
                          <p className="font-mono text-xs text-muted-foreground">{o.ref}</p>
                        </div>
                        <GoLink to={`/projects/${o.id}`} label={`Open ${o.title}`} />
                      </div>
                      <StepTracker steps={clientStages(o.is_callout).map((s) => s.label)} current={stageOf(o)} />
                      {!["completed", "shipped"].includes(o.status) && o.due_date && (
                        <p className="text-xs text-muted-foreground">Expected by {shortDate(o.due_date)}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {appointments.length > 0 && (
              <Panel title="Coming up" link={{ label: "All bookings", to: "/client/appointments" }} linkStyle="icon">
                <ul className="divide-y">
                  {appointments.map((a) => (
                    <li key={a.id}>
                      <Link to={`/appointments/${a.id}`} className="flex min-h-[52px] items-center gap-3 px-5 py-2.5 hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="text-sm tabular-nums">
                          {shortDate(a.appointment_date)} · {(a.appointment_time || "").slice(0, 5)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{a.title || "Appointment"}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )}

        {!isLoading && <NotificationsPanel />}
      </div>

      {acceptFor && (
        <AcceptQuoteDialog
          label={`${acceptFor.jobs?.ref ?? ""}-${acceptFor.kind === "quote" ? "Q" : "CR"}${acceptFor.number}`}
          quote={{
            kind: acceptFor.kind,
            subtotal: Number(acceptFor.subtotal),
            tax_rate: acceptFor.tax_rate,
            items: [...(acceptFor.project_quote_items ?? [])]
              .sort((a, b) => a.position - b.position)
              .map((i) => ({ description: i.description, quantity: Number(i.quantity), unit_price: Number(i.unit_price) })),
          }}
          format={(n) => format(n, acceptFor.currency || undefined)}
          busy={!!deciding}
          onClose={() => setAcceptFor(null)}
          onConfirm={() => {
            const q = acceptFor;
            setAcceptFor(null);
            void decide(q, true);
          }}
        />
      )}

      <AlertDialog open={!!declineFor} onOpenChange={(open) => !open && setDeclineFor(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Decline this quote?</AlertDialogTitle>
            <AlertDialogDescription>
              The workshop will be told you've declined "{declineFor?.title || declineFor?.jobs?.title}". Adding a reason helps them send a better option.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            id="decline-reason"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder="Reason (optional), e.g. price or timing"
            aria-label="Reason for declining"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Keep quote</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!!deciding}
              onClick={() => declineFor && decide(declineFor, false, declineReason.trim() || undefined)}
            >
              {deciding ? "Declining…" : "Decline quote"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
