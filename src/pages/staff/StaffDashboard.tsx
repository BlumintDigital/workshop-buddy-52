import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, CheckCircle2, Clock, MessageSquare, MoonStar, X, FolderOpen, Package, Pause, Play, Plus } from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { StatusPill, JobStatusPill } from "@/components/dashboard/StatusPill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { QuickHandoff, type Task } from "@/components/project/ProjectTasks";
import { uploadProjectFile } from "@/lib/attachments";
import { RequestDialog } from "@/components/project/ProjectParts";
import { TaskNotesDialog } from "@/components/quick/TaskNotesDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useFeature } from "@/hooks/useFeatureFlags";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { useNow } from "@/hooks/useVisibleInterval";
import { todayIso } from "@/lib/dashboardQueries";
import { projectPath } from "@/lib/projects";
import { plural } from "@/lib/format";
import { initials } from "@/lib/profileNames";
import { elapsedMs, formatElapsed, formatMinutes, isForgotten } from "@/lib/timer";
import { isAssessmentStage, isWorkStage } from "@/lib/workStages";
import { cn } from "@/lib/utils";

type ProjectRef = { id: string; ref: string; title: string; priority: string | null; due_date: string | null; status: string };
export type MyTask = Task & { jobs: ProjectRef | null };
type Appointment = { id: string; title: string | null; appointment_time: string; duration_minutes: number | null };
export type Timer = { task_id: string; started_at: string; job_tasks?: { title: string } | null };

/** The note the server writes when it pauses a timer at closing time (timer_closing_time migration). */
const CLOSING_NOTE = "Timer (paused at closing time)";
const DISMISSED_KEY = "shoplane.myday.closing-notices";
function readDismissed(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function dueLabel(due: string | null): { text: string; late: boolean } {
  if (!due) return { text: "No due date", late: false };
  const today = todayIso();
  const date = new Date(due).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  if (due < today) return { text: `Late · was due ${date}`, late: true };
  if (due === today) return { text: "Due today", late: false };
  return { text: `Due ${date}`, late: false };
}

function PriorityPill({ priority }: { priority: string | null | undefined }) {
  if (priority === "urgent") return <StatusPill tone="danger">Urgent</StatusPill>;
  if (priority === "high") return <StatusPill tone="warning">High priority</StatusPill>;
  return null;
}

/** A task's own due date, or its project's. */
const dueOf = (t: MyTask) => t.due_date ?? t.jobs?.due_date ?? null;
const PRIORITY: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const byUrgency = (a: MyTask, b: MyTask) =>
  (a.status === "in_progress" ? 0 : 1) - (b.status === "in_progress" ? 0 : 1) ||
  (PRIORITY[a.jobs?.priority ?? "medium"] ?? 2) - (PRIORITY[b.jobs?.priority ?? "medium"] ?? 2) ||
  (dueOf(a) ?? "9999").localeCompare(dueOf(b) ?? "9999");

/** Monday 00:00 of this week, local time. */
function startOfWeek(): Date {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * A technician's home screen, built for a phone at the bench: the task in hand with its timer,
 * the rest of their tasks, work waiting in their teams, and today's bookings.
 */
export default function StaffDashboard() {
  const appointmentsEnabled = useFeature("appointments");
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [handingOff, setHandingOff] = useState<MyTask | null>(null);
  const [requesting, setRequesting] = useState<MyTask | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["my-day", user?.id, appointmentsEnabled],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (!user) throw new Error("Signed out");
      const weekStart = startOfWeek();
      const select = "*, jobs(id, ref, title, priority, due_date, status)";

      const { data: memberships } = await supabase.from("department_members").select("department_id, departments(name)").eq("user_id", user.id);
      const teamIds = (memberships ?? []).map((m) => m.department_id);

      const [mineRes, queueRes, leadRes, doneRes, apptsRes, timerRes, closedRes, weekRes] = await Promise.all([
        supabase.from("job_tasks").select(select).eq("assigned_to", user.id).neq("status", "completed"),
        teamIds.length
          ? supabase.from("job_tasks").select(select).is("assigned_to", null).in("department_id", teamIds).neq("status", "completed")
          : Promise.resolve({ data: [] as MyTask[], error: null }),
        supabase.from("jobs").select("id, ref, title, priority, due_date, status").eq("assigned_staff_id", user.id).in("status", ["pending", "in_progress", "review"]).order("due_date", { ascending: true, nullsFirst: false }),
        supabase.from("task_handoffs").select("created_at").eq("from_user", user.id).gte("created_at", weekStart.toISOString()),
        appointmentsEnabled
          ? supabase
              .from("appointments")
              .select("id, title, appointment_time, duration_minutes, status")
              .eq("appointment_date", todayIso())
              .not("status", "in", "(completed,cancelled)")
              .order("appointment_time", { ascending: true })
          : Promise.resolve({ data: [] as Appointment[] }),
        supabase.from("task_timers").select("task_id, started_at, job_tasks(title)").eq("user_id", user.id).maybeSingle(),
        // Timers the server paused at closing time this past week (see auto_pause_task_timers), so a
        // Friday-night pause still shows on Monday. Dismissed ones are hidden by id below.
        supabase
          .from("time_entries")
          .select("id, hours, job_tasks(title)")
          .eq("user_id", user.id)
          .eq("note", CLOSING_NOTE)
          .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
          .order("created_at", { ascending: false })
          .limit(3),
        // Your own time this week, for the This week tiles.
        supabase.from("time_entries").select("hours, work_date").eq("user_id", user.id).gte("work_date", todayIso(weekStart)),
      ]);
      if (mineRes.error) toast.error("Couldn't load your tasks. Reload the page to try again.");
      const timer = (timerRes.data ?? null) as Timer | null;
      // Checking work counts too (tagged on the card); closed and finished projects don't.
      const live = (t: MyTask) => isWorkStage(t.jobs?.status);
      // The task being timed always comes first, so it's the task in hand.
      const timedFirst = (a: MyTask, b: MyTask) => Number(b.id === timer?.task_id) - Number(a.id === timer?.task_id) || byUrgency(a, b);
      const mine = ((mineRes.data ?? []) as MyTask[]).filter(live).sort(timedFirst);
      // Time already logged on the task in hand, for its meter. Only fetched when there's an estimate to measure against.
      const inHand = mine[0];
      const inHandTime = inHand?.estimated_hours ? await supabase.from("time_entries").select("hours").eq("task_id", inHand.id) : null;
      const weekTime = (weekRes.data ?? []) as { hours: number; work_date: string }[];
      const handoffs = (doneRes.data ?? []) as { created_at: string }[];
      return {
        mine,
        queue: ((queueRes.data ?? []) as MyTask[]).filter(live).sort(byUrgency),
        leading: (leadRes.data ?? []) as ProjectRef[],
        teamNames: Object.fromEntries((memberships ?? []).map((m) => [m.department_id, (m.departments as { name: string } | null)?.name ?? "Team"])) as Record<string, string>,
        handedOff: handoffs.length,
        appointments: (apptsRes.data ?? []) as Appointment[],
        timer,
        autoPaused: (closedRes.data ?? []).map((e) => ({ id: e.id, hours: Number(e.hours), title: (e.job_tasks as { title: string } | null)?.title ?? "a task" })),
        inHandLogged: inHandTime && !inHandTime.error ? (inHandTime.data ?? []).reduce((sum, e) => sum + Number(e.hours), 0) : undefined,
        week: {
          hours: weekRes.error ? null : weekTime.reduce((sum, e) => sum + Number(e.hours), 0),
          workedDays: weekTime.filter((e) => Number(e.hours) > 0).map((e) => e.work_date),
          doneDays: handoffs.map((h) => todayIso(new Date(h.created_at))),
        },
      };
    },
  });
  const { mine = [], queue = [], leading = [], teamNames = {}, handedOff = 0, appointments = [], timer = null, autoPaused = [], inHandLogged, week } = data ?? {};
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);
  const closedNotices = autoPaused.filter((e) => !dismissed.includes(e.id));
  const dismissClosed = () => {
    const next = [...dismissed, ...closedNotices.map((e) => e.id)].slice(-20);
    setDismissed(next);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the note just comes back on the next visit.
    }
  };
  const load = () => void queryClient.invalidateQueries({ queryKey: ["my-day", user?.id] });

  // Live: tasks given to you or your teams. Timers aren't broadcast (their delete events would
  // reach everyone), so start and pause refetch here instead.
  useRealtimeRefresh(user ? `my-day-${user.id}` : null, [{ table: "job_tasks" }], ["my-day", user?.id]);

  const start = async (t: MyTask) => {
    setBusy(t.id);
    const { error } = await supabase.rpc("start_task_timer", { _task_id: t.id });
    setBusy(null);
    if (error) return toast.error(`Couldn't start "${t.title}". Check your connection and try again.`);
    toast.success(`Started: ${t.title}`);
    load();
  };

  const pause = async (title: string, busyId: string) => {
    setBusy(busyId);
    const { data: hours, error } = await supabase.rpc("stop_task_timer");
    setBusy(null);
    if (error) return toast.error("Couldn't pause the timer. Check your connection and try again.");
    const minutes = Math.round(Number(hours ?? 0) * 60);
    // The page can still show a timer the server already paused at closing time.
    if (minutes === 0 && timer && Date.now() - new Date(timer.started_at).getTime() > 60_000) {
      toast.info("This timer was already paused at closing time. Press Start to carry on.");
      return load();
    }
    toast.success(minutes > 0 ? `Paused. ${formatMinutes(minutes)} logged on "${title}".` : "Paused. Under a minute, so no time logged.");
    load();
  };

  const take = async (t: MyTask) => {
    setBusy(t.id);
    const { data: taken, error } = await supabase.from("job_tasks").update({ assigned_to: user!.id }).eq("id", t.id).is("assigned_to", null).select("id");
    setBusy(null);
    if (error) return toast.error(`Couldn't take "${t.title}". Check your connection and try again.`);
    // No row changed: a colleague took it first.
    if (!taken?.length) {
      toast.info(`Someone else took "${t.title}" first.`);
      return load();
    }
    toast.success(`"${t.title}" is yours`);
    load();
  };

  const [current, ...rest] = mine;
  const late = mine.filter((t) => dueLabel(dueOf(t)).late).length;
  const subtitle = [
    new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }),
    !isLoading && plural(mine.length, "task"),
    late > 0 && `${late} late`,
  ]
    .filter(Boolean)
    .join(" · ");
  const leadingOnly = useMemo(() => leading.filter((p) => !mine.some((t) => t.job_id === p.id)), [leading, mine]);
  const timedTitle = timer ? (mine.find((t) => t.id === timer.task_id)?.title ?? timer.job_tasks?.title) : undefined;
  // The task in hand shows its own timer and Pause. A timer on anything else (say, a project that
  // was just closed) gets a pill in the header, so it can always be stopped.
  const timerElsewhere = timer && timer.task_id !== current?.id;
  const teamList = Object.values(teamNames);

  return (
    <DashboardLayout>
      <div className="mx-auto min-w-0 max-w-2xl space-y-6">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-wide text-4xl leading-tight sm:text-5xl">My day</h1>
            <p className="mt-1 text-sm text-muted-foreground sm:text-base">{subtitle}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {timerElsewhere && <RunningTimer timer={timer} title={timedTitle} onPause={() => void pause(timedTitle ?? "the task", timer.task_id)} busy={busy === timer.task_id} />}
            {profile?.full_name && (
              <span role="img" aria-label={profile.full_name} className="flex h-12 w-12 items-center justify-center rounded-full bg-glow text-base font-semibold text-glow-foreground">
                {initials(profile.full_name)}
              </span>
            )}
          </div>
        </header>

        {closedNotices.length > 0 && (
          <section role="status" className="flex items-start gap-3 rounded-3xl bg-warning-soft p-5">
            <MoonStar className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">Your timer was paused at closing time</p>
              <ul className="mt-1 space-y-0.5 text-muted-foreground">
                {closedNotices.map((e) => (
                  <li key={e.id}>
                    {formatMinutes(Math.round(e.hours * 60))} logged on "{e.title}", up to closing.
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-muted-foreground">If you worked later, add the extra time on the project. Press Start to carry on.</p>
            </div>
            <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0 rounded-full" onClick={dismissClosed} aria-label="Dismiss">
              <X className="h-4 w-4" aria-hidden />
            </Button>
          </section>
        )}

        {isLoading ? (
          <>
            <Skeleton className="h-72 w-full rounded-3xl" />
            <Skeleton className="h-40 w-full rounded-3xl" />
          </>
        ) : !current ? (
          <section className="rounded-3xl bg-card p-6 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-success" aria-hidden />
            <h2 className="mt-2 font-sans text-lg font-semibold">No tasks assigned to you</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {queue.length > 0 ? "Pick something up from your team's queue below." : "When a planner gives you a task it appears here."}
              {handedOff > 0 && ` You've finished ${plural(handedOff, "task")} this week.`}
            </p>
          </section>
        ) : (
          <>
            <TaskInHand
              task={current}
              team={current.department_id ? teamNames[current.department_id] : undefined}
              timer={timer?.task_id === current.id ? timer : null}
              loggedHours={inHandLogged}
              busy={busy === current.id}
              onStart={() => void start(current)}
              onPause={() => void pause(current.title, current.id)}
              onHandOff={() => setHandingOff(current)}
              onRequestPart={() => setRequesting(current)}
            />
            {rest.length > 0 && (
              <Section title="Up next" aside={<AsideLink to="/staff/projects">My projects</AsideLink>}>
                <ul className="divide-y">
                  {rest.map((t, i) => (
                    <TaskRow key={t.id} task={t} tile={<span className="font-wide text-lg">{i + 2}</span>}>
                      {t.status !== "pending" && (
                        <Button variant="outline" className="h-11 rounded-full px-4" onClick={() => setHandingOff(t)}>
                          Done<span className="sr-only"> {t.title}</span>
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-12 w-12 rounded-full [&_svg]:size-5"
                        disabled={busy === t.id}
                        onClick={() => void start(t)}
                        aria-label={`${t.status === "pending" ? "Start" : "Resume"} ${t.title}`}
                      >
                        <Play className="fill-current" aria-hidden />
                      </Button>
                    </TaskRow>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}

        {!isLoading && queue.length > 0 && (
          <Section title="Team queue" aside={teamList.length === 1 ? <span className="text-sm text-muted-foreground">{teamList[0]}</span> : undefined}>
            <ul className="divide-y">
              {queue.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  team={teamList.length > 1 && t.department_id ? teamNames[t.department_id] : undefined}
                  tile={<Plus className="h-5 w-5" aria-hidden />}
                  dashed
                >
                  <Button variant="outline" className="h-11 rounded-full px-5" disabled={busy === t.id} onClick={() => void take(t)}>
                    Take<span className="sr-only"> {t.title}</span>
                  </Button>
                </TaskRow>
              ))}
            </ul>
          </Section>
        )}

        {!isLoading && leadingOnly.length > 0 && (
          <Section title="Projects you lead">
            <ul className="divide-y">
              {leadingOnly.map((p) => (
                <li key={p.id}>
                  <Link to={projectPath(p.id)} className="flex min-h-[64px] items-center justify-between gap-3 rounded-3xl px-5 py-3 hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.title}</span>
                      <span className="block font-mono text-xs text-muted-foreground">{p.ref}</span>
                    </span>
                    <JobStatusPill status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {appointmentsEnabled && !isLoading && (
          <Section title="Today's bookings" aside={<AsideLink to="/staff/schedule">Schedule</AsideLink>}>
            {appointments.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted-foreground">No bookings today.</p>
            ) : (
              <ul className="divide-y">
                {appointments.map((a) => (
                  <li key={a.id}>
                    <Link to={`/appointments/${a.id}`} className="flex min-h-[56px] items-center gap-3 rounded-3xl px-5 py-2.5 hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="w-12 shrink-0 text-sm tabular-nums">{(a.appointment_time || "").slice(0, 5)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm">{a.title || "Appointment"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {!isLoading && week && <ThisWeek hours={week.hours} done={handedOff} workedDays={week.workedDays} doneDays={week.doneDays} />}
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
    </DashboardLayout>
  );
}

/** A heading with an optional aside on the canvas, then a white rounded card. */
function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex min-h-[44px] items-center justify-between gap-3 px-1">
        <h2 className="font-wide text-xl">{title}</h2>
        {aside}
      </div>
      <div className="min-w-0 rounded-3xl bg-card text-card-foreground">{children}</div>
    </section>
  );
}

function AsideLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-[44px] items-center rounded-md text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </Link>
  );
}

function TaskRow({ task, team, tile, dashed, children }: { task: MyTask; team?: string; tile: ReactNode; dashed?: boolean; children: ReactNode }) {
  const due = dueLabel(dueOf(task));
  return (
    <li className="flex min-h-[76px] items-center gap-3 px-4 py-3">
      <span aria-hidden className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", dashed ? "border-2 border-dashed" : "bg-surface")}>
        {tile}
      </span>
      <Link to={projectPath(task.job_id)} className="min-w-0 flex-1 rounded-md hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="line-clamp-2 font-semibold">{task.title}</span>
        <span className="block text-sm text-muted-foreground">
          <span className={cn(due.late && "font-medium text-destructive")}>{due.text}</span> · {task.jobs?.ref}
          {team && ` · ${team}`}
        </span>
        {(task.jobs?.priority === "urgent" || task.jobs?.priority === "high" || isAssessmentStage(task.jobs?.status)) && (
          <span className="mt-1 flex flex-wrap gap-1.5">
            <PriorityPill priority={task.jobs?.priority} />
            {isAssessmentStage(task.jobs?.status) && <StatusPill tone="info">Checking</StatusPill>}
          </span>
        )}
      </Link>
      <span className="flex shrink-0 items-center gap-2">{children}</span>
    </li>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Logged hours and tasks done this week, each with a Mon–Fri strip: filled = that day counts, hatched = not here yet. */
function ThisWeek({ hours, done, workedDays, doneDays }: { hours: number | null; done: number; workedDays: string[]; doneDays: string[] }) {
  const monday = startOfWeek();
  const days = WEEKDAYS.map((_, i) => todayIso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
  const today = todayIso();
  const strip = (hit: string[], what: string) => {
    const on = days.filter((d) => hit.includes(d));
    return (
      <div role="img" aria-label={on.length ? `${what}: ${on.map((d) => WEEKDAYS[days.indexOf(d)]).join(", ")}` : `No ${what.toLowerCase()} yet`} className="mt-4 flex gap-1.5">
        {days.map((d) => (
          <span key={d} className={cn("h-2.5 flex-1 rounded-full", hit.includes(d) ? "bg-foreground" : d > today ? "bg-hatch" : "bg-muted")} />
        ))}
      </div>
    );
  };
  return (
    <section className="space-y-3">
      <div className="flex min-h-[44px] items-center justify-between gap-3 px-1">
        <h2 className="font-wide text-xl">This week</h2>
        <span className="text-sm text-muted-foreground">Mon–Fri</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl bg-card p-5">
          <p className="text-sm text-muted-foreground">Logged</p>
          <p className="font-wide mt-1 text-3xl sm:text-4xl">{hours == null ? "—" : `${Math.round(hours * 10) / 10} h`}</p>
          {strip(workedDays, "Days with time logged")}
        </div>
        <div className="rounded-3xl bg-card p-5">
          <p className="text-sm text-muted-foreground">Tasks done</p>
          <p className="font-wide mt-1 text-3xl sm:text-4xl">{done}</p>
          {strip(doneDays, "Days with tasks done")}
        </div>
      </div>
    </section>
  );
}

/** Running time, ticking once a second. Mounted only while a timer runs. */
function Elapsed({ startedAt, className }: { startedAt: string; className?: string }) {
  const now = useNow(1000);
  return <span className={cn("tabular-nums", className)}>{formatElapsed(elapsedMs(startedAt, now))}</span>;
}

/** Logged against estimated hours on the task in hand, counting the running timer. Refreshes once a minute. */
function HoursMeter({ logged, estimated, startedAt }: { logged: number; estimated: number; startedAt?: string }) {
  const now = useNow(60_000);
  const minutes = Math.round(logged * 60 + elapsedMs(startedAt, now) / 60_000);
  const pct = Math.min(100, (minutes / (estimated * 60)) * 100);
  return (
    <div>
      <div aria-hidden className="bg-hatch h-3 overflow-hidden rounded-full">
        <div className="h-full rounded-full bg-glow" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 flex justify-between gap-3 text-sm text-muted-foreground">
        <span>{formatMinutes(minutes)} logged</span>
        <span>{estimated} h estimated</span>
      </p>
    </div>
  );
}

/** A nudge when the timer has run past a working day, probably left on by mistake. */
function ForgottenTimer({ startedAt }: { startedAt: string }) {
  const now = useNow(60_000);
  if (!isForgotten(startedAt, now)) return null;
  const since = new Date(startedAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <p role="status" className="rounded-2xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
      Your timer has been running since {since}. Pause it, then correct the hours under Time on the task if needed.
    </p>
  );
}

/** The header's reminder that a timer is running, and on what. */
export function RunningTimer({ timer, title, onPause, busy }: { timer: Timer; title?: string; onPause?: () => void; busy?: boolean }) {
  return (
    <div className={cn("flex max-w-[18rem] items-center gap-2 rounded-full bg-success-soft py-1.5 pl-3 text-success", onPause ? "pr-1.5" : "pr-4")}>
      <Clock className="h-4 w-4 shrink-0" aria-hidden />
      <span className="sr-only">Timer running{title ? ` on ${title}` : ""}:</span>
      <Elapsed startedAt={timer.started_at} className="text-base font-semibold" />
      {title && (
        <span aria-hidden className="min-w-0 truncate text-sm">
          {title}
        </span>
      )}
      {onPause && (
        <Button
          size="icon"
          variant="ghost"
          className="h-9 w-9 shrink-0 rounded-full text-success hover:text-success"
          onClick={onPause}
          disabled={busy}
          aria-label={`Pause the timer${title ? ` on ${title}` : ""}`}
        >
          <Pause className="h-4 w-4" aria-hidden />
        </Button>
      )}
    </div>
  );
}

/** Buttons on the ink card: a quiet translucent fill, so the glow Done stays the one bright action. */
const INK_BUTTON = "bg-ink-foreground/10 text-ink-foreground hover:bg-ink-foreground/20 hover:text-ink-foreground";

/** The ink "Working on now" card: the task in hand, its big running timer and its actions. */
export function TaskInHand({
  task,
  team,
  timer,
  loggedHours,
  busy,
  onStart,
  onPause,
  onHandOff,
  onRequestPart,
  partLabel = "Request part",
}: {
  task: MyTask;
  team?: string;
  timer: Timer | null;
  /** Hours already logged on the task; with an estimate, shows the hours meter. */
  loggedHours?: number;
  busy: boolean;
  onStart: () => void;
  onPause: () => void;
  onHandOff: () => void;
  onRequestPart: () => void;
  partLabel?: string;
}) {
  const { user } = useAuth();
  const due = dueLabel(dueOf(task));
  const working = task.status === "in_progress";
  const photoInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const meter = loggedHours != null && !!task.estimated_hours;

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length || !user) return;
    setAdding(true);
    let done = 0;
    for (const file of Array.from(files)) {
      const error = await uploadProjectFile(task.job_id, "work", file, user.id, task.id);
      if (error) toast.error(`Couldn't add ${file.name}: ${error}`);
      else done++;
    }
    setAdding(false);
    if (photoInput.current) photoInput.current.value = "";
    if (done) toast.success(`${done === 1 ? "Photo" : `${done} photos`} added to ${task.jobs?.ref ?? "the project"}. It's on the task and in Files.`);
  };

  return (
    <section
      aria-label="Task in hand"
      // Inside the ink card, muted text and the hatch re-point to light-on-dark values.
      className="space-y-5 rounded-3xl bg-ink p-5 text-ink-foreground [--hatch:var(--ink-foreground)_/_0.28] [--muted-foreground:var(--ink-muted)] sm:p-7"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span aria-live="polite" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <span aria-hidden className={cn("flex h-5 w-5 items-center justify-center rounded-full", timer ? "bg-glow/25" : "bg-ink-foreground/10")}>
            <span className={cn("h-2.5 w-2.5 rounded-full", timer ? "bg-glow" : "bg-ink-muted")} />
          </span>
          {timer ? "Working on now" : working ? "Paused" : "Up first"}
        </span>
        <PriorityPill priority={task.jobs?.priority} />
        {due.late && <StatusPill tone="danger">Late</StatusPill>}
        {task.rework_of && <StatusPill tone="warning">Rework</StatusPill>}
        {isAssessmentStage(task.jobs?.status) && <StatusPill tone="info">Checking</StatusPill>}
      </div>
      <div>
        <h2 className="font-wide text-2xl leading-tight sm:text-3xl">{task.title}</h2>
        <p className="mt-1.5 font-mono text-sm text-muted-foreground">
          {task.jobs?.ref} · {task.jobs?.title}
        </p>
        {task.description && <p className="mt-2 text-sm text-muted-foreground">{task.description}</p>}
        <p className={cn("mt-1 text-sm", due.late ? "font-medium text-ink-foreground" : "text-muted-foreground")}>
          {due.text}
          {task.estimated_hours && !meter ? ` · estimated ${task.estimated_hours} h` : ""}
          {team ? ` · ${team}` : ""}
        </p>
      </div>

      {timer && (
        <p>
          <span className="sr-only">Time on this task: </span>
          <Elapsed startedAt={timer.started_at} className="font-wide block text-6xl leading-none sm:text-7xl" />
        </p>
      )}
      {meter && <HoursMeter logged={loggedHours} estimated={Number(task.estimated_hours)} startedAt={timer?.started_at} />}
      {timer && <ForgottenTimer startedAt={timer.started_at} />}

      <div className="grid grid-cols-[2fr_3fr] gap-3">
        {timer ? (
          <Button variant="ghost" className={cn("h-16 rounded-full text-base [&_svg]:size-5", INK_BUTTON)} onClick={onPause} disabled={busy}>
            <Pause aria-hidden />
            {busy ? "Pausing…" : "Pause"}
          </Button>
        ) : (
          <Button
            variant="ghost"
            className={cn("h-16 rounded-full text-base [&_svg]:size-5", working ? INK_BUTTON : "bg-glow text-glow-foreground hover:bg-glow/90 hover:text-glow-foreground")}
            onClick={onStart}
            disabled={busy}
          >
            <Play aria-hidden />
            {busy ? "Starting…" : working ? "Resume" : "Start"}
          </Button>
        )}
        {working ? (
          <Button className="h-16 rounded-full bg-glow text-base font-semibold text-glow-foreground hover:bg-glow/90 [&_svg]:size-5" onClick={onHandOff}>
            Done
            <CheckCircle2 aria-hidden />
          </Button>
        ) : (
          <Button asChild variant="ghost" className={cn("h-16 rounded-full text-base [&_svg]:size-5", INK_BUTTON)}>
            <Link to={projectPath(task.job_id)}>
              <FolderOpen aria-hidden />
              Open project
            </Link>
          </Button>
        )}
      </div>

      <div className={cn("grid gap-2", working ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void addPhotos(e.target.files)}
        />
        <Button variant="ghost" className={cn("h-16 flex-col gap-1 rounded-2xl px-1 text-sm [&_svg]:size-5", INK_BUTTON)} onClick={() => photoInput.current?.click()} disabled={adding}>
          <Camera aria-hidden />
          {adding ? "Adding…" : "Add photo"}
        </Button>
        <Button variant="ghost" className={cn("h-16 flex-col gap-1 rounded-2xl px-1 text-sm [&_svg]:size-5", INK_BUTTON)} onClick={() => setNotesOpen(true)}>
          <MessageSquare aria-hidden />
          Notes & files
        </Button>
        <Button variant="ghost" className={cn("h-16 flex-col gap-1 rounded-2xl px-1 text-sm [&_svg]:size-5", INK_BUTTON)} onClick={onRequestPart}>
          <Package aria-hidden />
          {partLabel}
        </Button>
        {working && (
          <Button asChild variant="ghost" className={cn("h-16 flex-col gap-1 rounded-2xl px-1 text-sm [&_svg]:size-5", INK_BUTTON)}>
            <Link to={projectPath(task.job_id)}>
              <FolderOpen aria-hidden />
              Open project
            </Link>
          </Button>
        )}
      </div>
      {notesOpen && <TaskNotesDialog task={task} onClose={() => setNotesOpen(false)} />}
    </section>
  );
}
