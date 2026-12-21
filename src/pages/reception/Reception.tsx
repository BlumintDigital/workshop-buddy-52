import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Inbox, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeature } from "@/hooks/useFeatureFlags";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { PageBar } from "@/components/dashboard/PageBar";
import { JobStatusPill, StatusPill } from "@/components/dashboard/StatusPill";
import { EmptyState } from "@/components/list/EmptyState";
import { useIndustry } from "@/lib/industry";
import IntakeForm, { clientLabel, type IntakePrefill, type ReceptionClient } from "@/components/project/IntakeForm";
import { NewCalloutDialog } from "@/components/callouts/NewCalloutDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/lib/format";
import { projectPath } from "@/lib/projects";
import { localISODate, projectTitleFromBooking, slotTaken } from "@/lib/appointments";
import { sendClientEmail } from "@/lib/email";
import { Input } from "@/components/ui/input";
import { DatePickerInput } from "@/components/ui/date-picker-input";

type Request = {
  id: string;
  client_id: string;
  request_type: "quote" | "job";
  title: string;
  description: string | null;
  priority: string;
  preferred_date: string | null;
  asset_id?: string | null;
  created_at: string;
  /** "pending" until reception acts; "approved" once a drop-off is booked. */
  status: string;
};
type Booking = {
  id: string;
  client_id: string;
  title: string;
  description: string | null;
  appointment_date: string;
  appointment_time: string;
  asset_id: string | null;
  request_id: string | null;
};
type Recent = { id: string; ref: string; title: string; status: string; intake_type: string; received_at: string | null; contact_name: string | null; client_id: string | null };

/** The intake form, filled in from a booking (and from the request it was booked for, if any). */
function bookingPrefill(b: Pick<Booking, "id" | "client_id" | "title" | "description" | "asset_id" | "request_id">): IntakePrefill {
  return {
    appointmentId: b.id,
    requestId: b.request_id ?? undefined,
    clientId: b.client_id,
    title: projectTitleFromBooking(b.title),
    description: b.description,
    intakeType: b.request_id ? "quote" : "evaluation",
    assetId: b.asset_id,
  };
}

/**
 * The front desk: log a machine as it arrives (it gets its permanent project
 * ID here), and turn requests clients sent from the portal into projects.
 */
export default function Reception() {
  const { has, loading: permLoading } = usePermissions();
  const appointmentsOn = useFeature("appointments");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "requests" ? "requests" : "log";
  const [clients, setClients] = useState<ReceptionClient[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<IntakePrefill | undefined>();
  const [formKey, setFormKey] = useState(0);
  const [declining, setDeclining] = useState<Request | null>(null);
  const [accepting, setAccepting] = useState<Request | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const today = localISODate();

  const load = useCallback(async () => {
    setLoadError(null);
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    const [c, r, j, b] = await Promise.all([
      supabase.rpc("reception_clients"),
      supabase.from("client_requests").select("id, client_id, request_type, title, description, priority, preferred_date, created_at, asset_id, status").in("status", ["pending", "approved"]).order("created_at"),
      supabase.from("jobs").select("id, ref, title, status, intake_type, received_at, contact_name, client_id").gte("received_at", since).order("received_at", { ascending: false }).limit(10),
      // Bookings not yet logged as projects: from today on, plus any request's drop-off whatever
      // its date, so a late arrival still links to its booking.
      supabase.from("appointments").select("id, client_id, title, description, appointment_date, appointment_time, asset_id, request_id")
        .or(`appointment_date.gte.${localISODate()},request_id.not.is.null`).is("job_id", null).neq("status", "cancelled")
        .order("appointment_date").order("appointment_time").limit(200),
    ]);
    if (c.error || r.error || j.error || b.error) {
      setLoadError("Couldn't load the front desk data. Check your connection and try again.");
    }
    setClients((c.data ?? []) as ReceptionClient[]);
    setRequests((r.data ?? []) as Request[]);
    setRecent((j.data ?? []) as Recent[]);
    setBookings((b.data ?? []) as Booking[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Arriving from the calendar (?due=) or an appointment (?appointment=): start
  // the intake with what's already known.
  const fromAppointment = params.get("appointment");
  const dueFromCalendar = params.get("due");
  const fromAsset = params.get("asset");
  useEffect(() => {
    if (fromAppointment) {
      void supabase
        .from("appointments")
        .select("id, client_id, title, description, appointment_date, appointment_time, job_id, asset_id, request_id")
        .eq("id", fromAppointment)
        .maybeSingle()
        .then(({ data }) => {
          if (!data) {
            toast.error("Couldn't open that booking. It may have been deleted, or you may not have access.");
            return;
          }
          if (data.job_id) {
            toast.info("This appointment is already linked to a project");
            return;
          }
          setPrefill(bookingPrefill(data));
          setFormKey((k) => k + 1);
        });
    } else if (dueFromCalendar) {
      setPrefill({ dueDate: dueFromCalendar });
      setFormKey((k) => k + 1);
    } else if (fromAsset) {
      // "New project" on an asset's page: start the intake linked to it.
      setPrefill({ assetId: fromAsset });
      setFormKey((k) => k + 1);
    }
  }, [fromAppointment, dueFromCalendar, fromAsset]);

  const industry = useIndustry();
  const personFirst = industry.customer.personFirst;
  const logLabel = `Log a ${industry.asset.singular}`;
  const clientName = useMemo(() => Object.fromEntries(clients.map((c) => [c.id, clientLabel(c, personFirst)])), [clients, personFirst]);
  const setTab = (t: string) => setParams(t === "requests" ? { tab: "requests" } : {}, { replace: true });

  const receive = (r: Request) => {
    setPrefill({
      requestId: r.id,
      clientId: r.client_id,
      title: r.title,
      description: r.description,
      // A repair request still needs a price agreed first, so it starts as a quote too.
      intakeType: "quote",
      dueDate: r.preferred_date,
      priority: r.priority,
      assetId: r.asset_id ?? null,
    });
    setFormKey((k) => k + 1);
    setTab("log");
  };

  const receiveBooking = (b: Booking) => {
    setPrefill(bookingPrefill(b));
    setFormKey((k) => k + 1);
    setTab("log");
  };
  const dueToday = bookings.filter((b) => b.appointment_date === today);
  const dropOffFor = (requestId: string) => bookings.find((b) => b.request_id === requestId);

  if (!permLoading && !has("reception")) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-xl space-y-4">
          <PageBar title="Reception" />
          <div data-card="" className="px-4 py-10 text-center">
            <EmptyState title="You don't have reception access" description="Ask an admin to tick Can do reception for you in People." />
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="mx-auto min-w-0 max-w-5xl space-y-4">
        <PageBar
          title="Reception"
          subtitle="Log machines as they arrive and handle requests from the client portal."
          actions={<NewCalloutDialog clients={clients} personFirst={personFirst} />}
        />

        {loadError && (
          <div role="alert" data-card="" className="flex flex-wrap items-center justify-between gap-3 border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive">
            <span>{loadError}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="log" className="gap-1.5">
              <PackagePlus className="h-4 w-4" aria-hidden />
              {logLabel}
            </TabsTrigger>
            <TabsTrigger value="requests" className="gap-1.5">
              <Inbox className="h-4 w-4" aria-hidden />
              Client requests
              {requests.length > 0 && <span className="tabular-nums opacity-70">{requests.length}</span>}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="log" className="mt-4">
            <div className="grid items-start gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader className="pb-2">
                  <CardTitle>{prefill?.requestId ? `Receive "${prefill.title}"` : logLabel}</CardTitle>
                  {prefill?.requestId && (
                    <p className="text-sm text-muted-foreground">
                      Filled in from the client's request. Check the details, add photos and log it.{" "}
                      <button type="button" className="text-primary underline" onClick={() => { setPrefill(undefined); setFormKey((k) => k + 1); }}>
                        Start a blank form
                      </button>
                    </p>
                  )}
                </CardHeader>
                <CardContent>
                  {loading ? <Skeleton className="h-96 w-full" /> : <IntakeForm key={formKey} clients={clients} prefill={prefill} />}
                </CardContent>
              </Card>
              <div className="space-y-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Due in today</CardTitle>
                </CardHeader>
                <CardContent>
                  {dueToday.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No bookings left for today.</p>
                  ) : (
                    <ul className="divide-y divide-border/60">
                      {dueToday.map((b) => (
                        <li key={b.id} className="flex items-start justify-between gap-2 py-2.5">
                          <span className="min-w-0">
                            <span className="block font-mono text-xs text-muted-foreground">{b.appointment_time.slice(0, 5)}</span>
                            <Link to={`/appointments/${b.id}`} className="block truncate text-sm font-medium hover:underline">{b.title}</Link>
                            <span className="text-xs text-muted-foreground">{clientName[b.client_id] ?? "Client"}</span>
                          </span>
                          <Button size="sm" variant="outline" onClick={() => receiveBooking(b)}>
                            Receive
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Received this week</CardTitle>
                </CardHeader>
                <CardContent>
                  {recent.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nothing logged in the last 7 days.</p>
                  ) : (
                    <ul className="divide-y divide-border/60">
                      {recent.map((p) => (
                        <li key={p.id}>
                          <Link to={projectPath(p.id)} className="flex items-start justify-between gap-2 py-2.5 hover:underline">
                            <span className="min-w-0">
                              <span className="block font-mono text-xs text-muted-foreground">{p.ref}</span>
                              <span className="block truncate text-sm font-medium">{p.title}</span>
                              <span className="text-xs text-muted-foreground">
                                {(p.client_id && clientName[p.client_id]) || p.contact_name || "No client"} · {p.received_at ? formatDate(p.received_at) : ""}
                              </span>
                            </span>
                            <JobStatusPill status={p.status} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="requests" className="mt-4">
            {loading ? (
              <Skeleton className="h-48 w-full" />
            ) : requests.length === 0 ? (
              <div data-card="" className="px-4 py-10 text-center">
                <EmptyState title="No requests waiting" description="Requests clients send from the portal appear here until you receive them." />
              </div>
            ) : (
              <ul className="space-y-3">
                {requests.map((r) => {
                  const dropOff = r.status === "approved" ? dropOffFor(r.id) : undefined;
                  return (
                  <li key={r.id} data-card="" className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill tone={r.request_type === "quote" ? "warning" : "info"}>{r.request_type === "quote" ? "Wants a quote" : "Wants a repair"}</StatusPill>
                          {r.status === "approved" && (
                            <StatusPill tone="success">
                              {dropOff ? `Drop-off ${formatDate(dropOff.appointment_date)} ${dropOff.appointment_time.slice(0, 5)}` : "Accepted"}
                            </StatusPill>
                          )}
                          {r.priority === "urgent" && <StatusPill tone="danger">Urgent</StatusPill>}
                          {r.priority === "high" && <StatusPill tone="warning">High priority</StatusPill>}
                        </div>
                        <h2 className="text-base font-semibold">{r.title}</h2>
                        {r.description && <p className="whitespace-pre-line text-sm text-muted-foreground">{r.description}</p>}
                        <p className="text-xs text-muted-foreground">
                          {clientName[r.client_id] ?? "Client"} · sent {formatDate(r.created_at)}
                          {r.preferred_date && ` · would like it by ${formatDate(r.preferred_date)}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {r.status === "pending" && (
                          <>
                            <Button variant="outline" onClick={() => setDeclining(r)}>
                              Decline
                            </Button>
                            {appointmentsOn && (
                              <Button variant="outline" onClick={() => setAccepting(r)}>
                                Accept and book drop-off
                              </Button>
                            )}
                          </>
                        )}
                        <Button onClick={() => (dropOff ? receiveBooking(dropOff) : receive(r))}>Receive item</Button>
                      </div>
                    </div>
                  </li>
                  );
                })}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </div>

      {accepting && (
        <AcceptDialog
          request={accepting}
          onClose={() => setAccepting(null)}
          onDone={() => {
            setAccepting(null);
            void load();
          }}
        />
      )}
      {declining && (
        <DeclineDialog
          request={declining}
          onClose={() => setDeclining(null)}
          onDone={() => {
            setDeclining(null);
            void load();
          }}
        />
      )}
    </DashboardLayout>
  );
}

function AcceptDialog({ request, onClose, onDone }: { request: Request; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(request.preferred_date && request.preferred_date >= localISODate() ? request.preferred_date : "");
  const [time, setTime] = useState("09:00");
  const [saving, setSaving] = useState(false);
  // Staff may double-book on purpose (several bays), so a taken time is a warning, not a block.
  const [clash, setClash] = useState(false);
  const submit = async () => {
    setSaving(true);
    if (!clash && (await slotTaken(date, time))) {
      setClash(true);
      setSaving(false);
      return;
    }
    const { data: appointmentId, error } = await supabase.rpc("book_request_dropoff", { _request_id: request.id, _date: date, _time: time });
    setSaving(false);
    if (error) return toast.error(error.message);
    if (appointmentId) void sendClientEmail({ mode: "request_approved", appointment_id: appointmentId });
    toast.success(`Accepted "${request.title}". The client has been told when to bring it in.`);
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Accept "{request.title}"</DialogTitle>
          <DialogDescription>Pick when the client should bring it in. They get an email and a notice in the portal. Log it here when it arrives.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="f-dropoff-date">Drop-off date</Label>
            <DatePickerInput id="f-dropoff-date" value={date} onChange={(v) => { setDate(v); setClash(false); }} />
          </div>
          <div>
            <Label htmlFor="f-dropoff-time">Time</Label>
            <Input id="f-dropoff-time" type="time" value={time} onChange={(e) => { setTime(e.target.value); setClash(false); }} />
          </div>
        </div>
        {clash && <p role="alert" className="text-sm text-warning">That time is already booked. Pick another, or book it anyway.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={saving || !date || !time}>
            {saving ? "Booking…" : clash ? "Book anyway" : "Accept and book"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeclineDialog({ request, onClose, onDone }: { request: Request; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    const { error } = await supabase.rpc("decline_client_request", { _request_id: request.id, _reason: reason.trim() });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(`Declined "${request.title}". The client has been told.`);
    onDone();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Decline "{request.title}"?</DialogTitle>
          <DialogDescription>The client sees your reason in the portal and gets a notification.</DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="f-decline-reason">Reason</Label>
          <Textarea id="f-decline-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} placeholder="e.g. We don't repair this type of machine" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep request
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={saving || !reason.trim()}>
            {saving ? "Declining…" : "Decline request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
