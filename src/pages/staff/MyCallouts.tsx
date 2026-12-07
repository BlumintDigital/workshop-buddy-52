import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FolderOpen, MapPin, Navigation, PenLine, Phone, Play } from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { PageBar } from "@/components/dashboard/PageBar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { QuickHandoff } from "@/components/project/ProjectTasks";
import { RequestDialog } from "@/components/project/ProjectParts";
import { TakePayment } from "@/components/shipping/TakePayment";
import { CalloutStatusPill } from "@/components/callouts/CalloutStatusPill";
import { SignOffDialog } from "@/components/callouts/SignOffDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { todayIso } from "@/lib/dashboardQueries";
import { canSignOff, groupByVisit, mapsUrl, telHref, visitLabel } from "@/lib/callouts";
import { emailOutcomeNote, sendOnMyWayEmail } from "@/lib/email";
import { formatMinutes } from "@/lib/timer";
import { projectPath } from "@/lib/projects";
import { RunningTimer, TaskInHand, type MyTask, type Timer } from "./StaffDashboard";

type Callout = {
  id: string;
  ref: string;
  title: string;
  description: string | null;
  status: string;
  site_address: string | null;
  visit_date: string | null;
  visit_from: string | null;
  visit_to: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  client_id: string | null;
};

/**
 * A field worker's home: the callouts they're going on, today's first, with the address,
 * the customer's number, their timer, and sign-off on site. Built for a phone.
 */
export default function MyCallouts() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [handingOff, setHandingOff] = useState<MyTask | null>(null);
  const [requesting, setRequesting] = useState<MyTask | null>(null);
  const [signing, setSigning] = useState<Callout | null>(null);
  const key = ["my-callouts", user?.id];

  const { data, isLoading } = useQuery({
    queryKey: key,
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (!user) throw new Error("Signed out");
      const today = todayIso();
      const [jobsRes, tasksRes, timerRes] = await Promise.all([
        supabase
          .from("jobs")
          .select("id, ref, title, description, status, site_address, visit_date, visit_from, visit_to, contact_name, contact_phone, client_id")
          .eq("is_callout", true)
          .contains("callout_crew", [user.id])
          .neq("status", "cancelled")
          // Open callouts, and ones signed off today (to take payment after).
          .or(`status.neq.shipped,visit_date.eq.${today}`)
          .order("visit_date", { ascending: true }),
        supabase.from("job_tasks").select("*, jobs(id, ref, title, priority, due_date, status)").eq("assigned_to", user.id).neq("status", "completed"),
        supabase.from("task_timers").select("task_id, started_at, job_tasks(title)").eq("user_id", user.id).maybeSingle(),
      ]);
      if (jobsRes.error) toast.error("Couldn't load your callouts. Reload the page to try again.");
      return {
        callouts: (jobsRes.data ?? []) as Callout[],
        tasks: (tasksRes.data ?? []) as MyTask[],
        timer: (timerRes.data ?? null) as Timer | null,
      };
    },
  });
  const { callouts = [], tasks = [], timer = null } = data ?? {};
  const load = () => void queryClient.invalidateQueries({ queryKey: key });
  useRealtimeRefresh(user ? `my-callouts-${user.id}` : null, [{ table: "job_tasks" }], key);

  const open = callouts.filter((c) => c.status !== "shipped");
  const done = callouts.filter((c) => c.status === "shipped");
  const groups = groupByVisit(open, todayIso());
  const taskFor = (jobId: string) => tasks.find((t) => t.job_id === jobId);
  // The task in hand: the one being timed, or the first on today's (or an overdue) callout.
  const timed = timer ? tasks.find((t) => t.id === timer.task_id) : undefined;
  const inHand = timed ?? [...groups.earlier, ...groups.today].map((c) => taskFor(c.id)).find(Boolean);

  const start = async (t: MyTask) => {
    setBusy(t.id);
    const { error } = await supabase.rpc("start_task_timer", { _task_id: t.id });
    setBusy(null);
    if (error) return toast.error(error.message || `Couldn't start "${t.title}". Check your connection and try again.`);
    toast.success(`Started: ${t.jobs?.ref ?? t.title}`);
    load();
  };

  const pause = async (busyId: string) => {
    setBusy(busyId);
    const { data: hours, error } = await supabase.rpc("stop_task_timer");
    setBusy(null);
    if (error) return toast.error("Couldn't pause the timer. Check your connection and try again.");
    const minutes = Math.round(Number(hours ?? 0) * 60);
    if (minutes === 0 && timer && Date.now() - new Date(timer.started_at).getTime() > 60_000) {
      toast.info("This timer was already paused at closing time. Press Start to carry on.");
      return load();
    }
    toast.success(minutes > 0 ? `Paused. ${formatMinutes(minutes)} logged.` : "Paused. Under a minute, so no time logged.");
    load();
  };

  const onMyWay = async (c: Callout) => {
    setBusy(`way-${c.id}`);
    const { error } = await supabase.rpc("callout_on_my_way", { _job_id: c.id });
    if (error) {
      setBusy(null);
      return toast.error(error.message);
    }
    const outcome = await sendOnMyWayEmail(c.id);
    setBusy(null);
    if (outcome === "sent") toast.success("The customer has been told you're on your way.");
    else if (outcome === "no_email") toast.success("Noted on the project. The customer has no email address, so call them if needed.");
    else toast.success(`Noted on the project. ${emailOutcomeNote(outcome)}`);
  };

  const card = (c: Callout) => {
    const task = taskFor(c.id);
    return (
      <CalloutCard
        key={c.id}
        callout={c}
        busy={busy}
        showStart={!!task && task.id !== inHand?.id && timer?.task_id !== task.id}
        onStart={() => task && void start(task)}
        onMyWay={() => void onMyWay(c)}
        onSignOff={() => setSigning(c)}
        onPaid={load}
      />
    );
  };

  return (
    <DashboardLayout>
      <div className="mx-auto min-w-0 max-w-2xl space-y-4">
        <PageBar
          title="My callouts"
          subtitle={new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
          actions={timer && <RunningTimer timer={timer} title={timed?.jobs?.ref} onPause={timed?.id === inHand?.id ? undefined : () => void pause(timer.task_id)} busy={busy === timer.task_id} />}
        />

        {isLoading ? (
          <>
            <Skeleton className="h-52 w-full rounded-3xl" />
            <Skeleton className="h-40 w-full rounded-3xl" />
          </>
        ) : open.length === 0 && done.length === 0 ? (
          <section className="rounded-3xl bg-card p-6 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-success" aria-hidden />
            <h2 className="mt-2 font-sans text-lg font-semibold">No callouts booked for you</h2>
            <p className="mt-1 text-sm text-muted-foreground">When the office books you on a visit, it appears here.</p>
          </section>
        ) : (
          <>
            {inHand && (
              <TaskInHand
                task={inHand}
                timer={timer?.task_id === inHand.id ? timer : null}
                busy={busy === inHand.id}
                onStart={() => void start(inHand)}
                onPause={() => void pause(inHand.id)}
                onHandOff={() => setHandingOff(inHand)}
                onRequestPart={() => setRequesting(inHand)}
                partLabel="Parts used"
              />
            )}
            <Group title="Earlier, not signed off" items={groups.earlier} render={card} />
            <Group title="Today" items={groups.today} render={card} empty="Nothing booked for today." />
            <Group title="Upcoming" items={groups.upcoming} render={card} />
            <Group title="Signed off today" items={done} render={card} />
          </>
        )}
      </div>

      {handingOff?.jobs && (
        <QuickHandoff
          task={handingOff}
          project={{ id: handingOff.job_id, ref: handingOff.jobs.ref }}
          onClose={() => setHandingOff(null)}
          onDone={() => {
            setHandingOff(null);
            load();
          }}
        />
      )}
      {requesting?.jobs && (
        <RequestDialog project={{ id: requesting.job_id, ref: requesting.jobs.ref }} taskId={requesting.id} onClose={() => setRequesting(null)} onDone={() => setRequesting(null)} />
      )}
      {signing && (
        <SignOffDialog
          jobId={signing.id}
          walkIn={!signing.client_id}
          signed={signing.status === "completed"}
          open
          onOpenChange={(o) => !o && setSigning(null)}
          onSignedOff={() => {
            setSigning(null);
            load();
          }}
        />
      )}
    </DashboardLayout>
  );
}

function Group({ title, items, render, empty }: { title: string; items: Callout[]; render: (c: Callout) => React.ReactNode; empty?: string }) {
  if (items.length === 0 && !empty) return null;
  return (
    <section aria-label={title} className="space-y-2.5">
      <h2 className="px-1 pt-2 font-sans text-sm font-semibold text-muted-foreground">{title}</h2>
      {items.length ? items.map(render) : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
}

function CalloutCard({
  callout: c,
  busy,
  showStart,
  onStart,
  onMyWay,
  onSignOff,
  onPaid,
}: {
  callout: Callout;
  busy: string | null;
  showStart: boolean;
  onStart: () => void;
  onMyWay: () => void;
  onSignOff: () => void;
  onPaid: () => void;
}) {
  const tel = telHref(c.contact_phone);
  const finished = c.status === "shipped";
  return (
    <article aria-label={`Callout ${c.ref}`} className="space-y-3 rounded-3xl bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">{c.ref}</p>
          <h3 className="font-sans text-[17px] font-semibold leading-snug [font-stretch:108%]">{c.title}</h3>
          <p className="text-sm text-muted-foreground">{visitLabel(c.visit_date, c.visit_from, c.visit_to)}</p>
        </div>
        <CalloutStatusPill status={c.status} />
      </div>
      {c.site_address && (
        <p className="flex items-start gap-2 whitespace-pre-line text-sm">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          {c.site_address}
        </p>
      )}
      {c.description && <p className="text-sm text-muted-foreground">{c.description}</p>}
      <div className="grid grid-cols-2 gap-2">
        {c.site_address && (
          <Button asChild variant="outline" className="h-12">
            <a href={mapsUrl(c.site_address)} target="_blank" rel="noopener noreferrer">
              <MapPin aria-hidden />
              Open in Maps
            </a>
          </Button>
        )}
        {tel && (
          <Button asChild variant="outline" className="h-12">
            <a href={tel}>
              <Phone aria-hidden />
              Call {c.contact_name?.split(" ")[0] || "customer"}
            </a>
          </Button>
        )}
        {!finished && c.status !== "completed" && (
          <Button variant="outline" className="h-12" onClick={onMyWay} disabled={busy === `way-${c.id}`}>
            <Navigation aria-hidden />
            {busy === `way-${c.id}` ? "Sending…" : "On my way"}
          </Button>
        )}
        {showStart && (
          <Button variant="outline" className="h-12" onClick={onStart} disabled={!!busy}>
            <Play aria-hidden />
            Start
          </Button>
        )}
        {canSignOff(c.status) && (
          <Button className="h-12" onClick={onSignOff}>
            <PenLine aria-hidden />
            {c.status === "completed" ? "Finish sign-off" : "Sign off on site"}
          </Button>
        )}
        <Button asChild variant="ghost" className="h-12">
          <Link to={projectPath(c.id)}>
            <FolderOpen aria-hidden />
            Open project
          </Link>
        </Button>
      </div>
      {!finished && !canSignOff(c.status) && (
        <p className="text-sm text-muted-foreground">Waiting for the customer to approve the quote. You can visit to assess, but sign-off comes after approval.</p>
      )}
      {finished && <TakePayment jobId={c.id} onPaid={onPaid} />}
    </article>
  );
}
