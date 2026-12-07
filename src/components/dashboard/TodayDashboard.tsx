import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CalendarPlus, CheckCircle2, ChevronDown, Clock, Info, PackagePlus, Plus, Receipt, RefreshCw, UserPlus, Users, Wrench, type LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AdminOnboardingChecklist } from "@/components/onboarding/AdminOnboardingChecklist";
import { ActivityFeed } from "./ActivityFeed";
import { CardCustomiser } from "./CardCustomiser";
import { CardError } from "./CardError";
import { ChartFigure } from "./ChartFigure";
import { GoLink, Panel } from "./Panel";
import { JobStatusPill } from "./StatusPill";
import { useAttentionItems } from "@/hooks/useAttentionItems";
import { useCurrency } from "@/hooks/useCurrency";
import { useDashboardPrefs } from "@/hooks/useDashboardPrefs";
import { useFeature } from "@/hooks/useFeatureFlags";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkshopSettings } from "@/hooks/useWorkshopSettings";
import { useTodayData, type OpenJob, type TeamLoadEntry, type TodayAppointment, type TodayData } from "@/hooks/useTodayData";
import type { CardId } from "@/lib/dashboardCards";
import { todayIso } from "@/lib/dashboardQueries";
import { conversionFigure, efficiencyFigure, plural, todoHint, todoTotals, type TodoItem, type TodoSeverity } from "@/lib/dashboardTodo";
import { useIndustry } from "@/lib/industry";
import { projectStatusLabel } from "@/lib/projects";
import { WEEK_HOURS } from "@/lib/shopBoard";
import { cn } from "@/lib/utils";

type Role = "admin" | "manager";

const hours = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const money = (format: (n: number) => string, n: number) => format(n).replace(/\.00$/, "");
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

function formatDue(due: string | null): { text: string; late: boolean; today: boolean } {
  if (!due) return { text: "No due date", late: false, today: false };
  const today = todayIso();
  if (due < today) return { text: `Late · ${shortDate(due)}`, late: true, today: false };
  if (due === today) return { text: "Due today", late: false, today: true };
  return { text: new Date(due).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), late: false, today: false };
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** A person as an initials avatar; no one assigned shows a dashed placeholder. */
function PersonAvatar({ name }: { name: string | null }) {
  if (!name) return <span aria-hidden className="h-7 w-7 shrink-0 rounded-full border-[1.5px] border-dashed border-muted-foreground/50" />;
  return (
    <Avatar aria-hidden className="h-7 w-7">
      <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary">{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

/** Empty state that keeps the card's shape: a muted icon, one line in bold, then what to do. */
function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 pb-5 pt-1">
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <p className="min-w-0 pt-1 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{title}.</span> {children}
      </p>
    </div>
  );
}

const inlineLink = "rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Severity dots. The title says the state too, so colour is never the only cue. */
const DOT: Record<TodoSeverity, string> = { danger: "bg-destructive", warning: "bg-warning", info: "bg-glow" };

/** "Waiting on you": the to-do total, the urgent count, a hint about where to start, and each line as a link to its list. */
function HeroCard({ items, isLoading, isError, onRetry }: { items: TodoItem[]; isLoading: boolean; isError: boolean; onRetry: () => void }) {
  const { total, urgent } = todoTotals(items);
  const hint = todoHint(items);
  return (
    // The ink card is dark in both themes, so it takes the dark theme's tokens (red, amber, focus ring).
    <Panel title="Waiting on you" tone="ink" divided={false} className="dark flex h-full flex-col">
      {isLoading ? (
        <div className="grid gap-4 px-5 pb-5 md:grid-cols-2" aria-busy="true" aria-label="Loading what's waiting on you">
          <Skeleton className="h-28 w-24 bg-white/10" />
          <div className="space-y-2">
            <Skeleton className="h-11 w-full bg-white/10" />
            <Skeleton className="h-11 w-full bg-white/10" />
            <Skeleton className="h-11 w-full bg-white/10" />
          </div>
        </div>
      ) : isError ? (
        <CardError what="what's waiting on you" onRetry={onRetry} />
      ) : total === 0 ? (
        <div className="flex flex-1 flex-col justify-end gap-3 px-5 pb-6 pt-2">
          <CheckCircle2 className="h-10 w-10 text-glow" aria-hidden />
          <p className="font-wide text-3xl leading-tight sm:text-4xl">Nothing waiting on you</p>
          <p className="max-w-md text-sm text-muted-foreground">Overdue invoices, sign-offs, approvals and low stock show up here when they need you.</p>
        </div>
      ) : (
        <div className="grid flex-1 gap-x-6 gap-y-5 px-5 pb-5 md:grid-cols-2">
          <div className="flex min-w-0 flex-col">
            <p className="font-wide text-[88px] leading-[0.9] sm:text-[112px]">
              {total}
              <span className="sr-only"> {plural(total, "thing", "things")} to do</span>
            </p>
            {urgent > 0 && (
              <p className="mt-4">
                <span className="inline-flex items-center gap-2 rounded-full bg-destructive py-1 pl-1.5 pr-3 text-sm font-semibold text-destructive-foreground">
                  <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-black/20 px-1 text-xs tabular-nums">{urgent}</span>
                  urgent
                </span>
              </p>
            )}
            {hint && <p className="mt-6 max-w-xs text-sm text-muted-foreground md:mt-auto md:pt-6">{hint}</p>}
          </div>
          <ul className="flex min-w-0 flex-col gap-2" aria-label="Waiting on you">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  to={item.to}
                  className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-white/[0.06] px-3 py-2.5 transition-colors hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-glow"
                >
                  <span aria-hidden className={cn("h-2.5 w-2.5 shrink-0 rounded-full", DOT[item.severity])} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="sr-only">{item.label}: </span>
                    {item.title}
                  </span>
                  {item.count !== null && <span className="font-wide text-base">{item.count}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/** "Paid in <month>": the money card. Six months of payments as bars, then what's owed. */
function MoneyCard({ data, format, role }: { data: TodayData; format: (n: number) => string; role: Role }) {
  const { revenueSeries: series, figures } = data;
  const last = series[series.length - 1];
  const previous = series[series.length - 2];
  const max = Math.max(...series.map((p) => p.value), 1);
  const month = new Date().toLocaleDateString(undefined, { month: "long" });
  const delta = figures.revenueDelta;
  const overdue = figures.overdueAmount > 0;
  const tile =
    "flex min-h-[64px] flex-col justify-center rounded-2xl bg-white/45 px-3.5 py-2.5 transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/5 dark:hover:bg-white/10";
  return (
    <Panel
      title={`Paid in ${month}`}
      description="Paid invoices, by the month they were paid"
      tone="glow"
      divided={false}
      link={{ label: "View reports", to: "/reports" }}
      linkStyle="icon"
      className="flex h-full flex-col"
    >
      <div className="flex flex-1 flex-col px-5 pb-5">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="font-wide text-5xl leading-none sm:text-6xl">{money(format, last?.value ?? 0)}</span>
          {delta !== null && previous && (
            <span className="inline-flex items-center gap-1 rounded-full bg-glow-panel-foreground px-2.5 py-1 text-xs font-semibold text-glow-panel">
              <span aria-hidden>{delta >= 0 ? "▲" : "▼"}</span>
              <span className="sr-only">{delta >= 0 ? "Up" : "Down"}</span>
              {Math.abs(delta)}% vs {previous.label}
            </span>
          )}
        </p>
        {delta === null && previous && <p className="mt-2 text-sm text-muted-foreground">Nothing paid in {previous.label} to compare</p>}
        <div className="mt-auto pt-6">
          <ChartFigure
            label="Paid invoices for the last six months"
            rows={series.map((p) => ({ label: p.label, value: p.value > 0 ? money(format, p.value) : "Nothing paid" }))}
            valueHeader="Paid"
          >
            <div className="flex h-[118px] items-end gap-2 sm:gap-2.5">
              {series.map((p, i) => (
                <div
                  key={p.label}
                  className={cn("min-w-0 flex-1 rounded-xl", i === series.length - 1 ? "bg-glow-panel-foreground" : "bg-hatch")}
                  style={{ height: `${Math.max(4, (p.value / max) * 100)}%` }}
                />
              ))}
            </div>
            <div className="mt-1.5 flex gap-2 text-center text-xs sm:gap-2.5">
              {series.map((p) => (
                <span key={p.label} className="min-w-0 flex-1 truncate">
                  {p.label}
                </span>
              ))}
            </div>
          </ChartFigure>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <Link to={`/${role}/invoices?status=sent`} className={tile}>
              <span className="text-xs">Awaiting payment</span>
              <span className="font-wide text-xl">{money(format, figures.awaitingPayment)}</span>
            </Link>
            <Link to={`/${role}/invoices?status=overdue`} className={tile}>
              <span className="text-xs">Overdue</span>
              <span className={cn("font-wide text-xl", overdue && "text-destructive")}>{overdue ? money(format, figures.overdueAmount) : "None"}</span>
            </Link>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** Received to Ready to ship: a tile each, in order. "completed" is Ready to ship. */
const STAGES = ["received", "evaluation", "quote", "pending", "in_progress", "review", "completed"] as const;

/** "Where the work is": projects at each stage, each tile opening that stage's list. A stage with a problem turns amber and says why. */
function StageStrip({ data, role }: { data: TodayData; role: Role }) {
  const count = (s: string) => data.stageCounts[s]?.count ?? 0;
  const total = STAGES.reduce((sum, s) => sum + count(s), 0);
  const max = Math.max(...STAGES.map(count), 1);
  const conversion = conversionFigure(data.figures.quoteConversion);
  return (
    <Panel
      title="Where the work is"
      description={`Projects by stage, Received to Ready to ship · ${total} in all`}
      divided={false}
      link={{ label: "View all open projects", to: `/${role}/projects?status=open` }}
      linkStyle="icon"
    >
      <ul className="grid grid-cols-2 gap-2 px-5 pb-5 sm:grid-cols-4 lg:grid-cols-7">
        {STAGES.map((status) => {
          const n = count(status);
          const late = data.stageCounts[status]?.late ?? 0;
          const problem =
            status === "quote" && data.figures.staleQuotes > 0
              ? { text: `${data.figures.staleQuotes} with no reply`, tone: "text-warning" }
              : status === "in_progress" && late > 0
                ? { text: `${late} past due`, tone: "text-destructive" }
                : null;
          return (
            <li key={status} className="min-w-0">
              <Link
                to={`/${role}/projects?status=${status}`}
                className={cn(
                  "flex h-full min-h-[118px] flex-col gap-0.5 rounded-2xl px-3.5 pb-3 pt-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  problem ? "bg-warning-soft hover:bg-warning-soft/70" : "bg-surface hover:bg-secondary",
                )}
              >
                <span className="text-[13px] text-muted-foreground">{projectStatusLabel(status)}</span>
                <span className="font-wide text-[40px] leading-[1.05]">
                  {n}
                  <span className="sr-only"> {plural(n, "project", "projects")}</span>
                </span>
                {problem && <span className={cn("text-xs font-semibold", problem.tone)}>{problem.text}</span>}
                {status === "quote" && conversion.value && <span className="text-xs text-muted-foreground" title="Quotes approved out of quotes decided, last 90 days">{conversion.value} approved</span>}
                <span aria-hidden className="mt-auto block h-2 overflow-hidden rounded-full bg-hatch">
                  <span className={cn("block h-full rounded-full", problem ? "bg-warning" : "bg-primary")} style={{ width: `${(n / max) * 100}%` }} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

type JobView = "due" | "priority" | "mine";

const VIEW_LINE: Record<JobView, string> = {
  due: "Open projects, soonest due first",
  priority: "Open projects, urgent first",
  mine: "Projects you lead, soonest due first",
};

/** "Due soonest": six open projects as a list, by due date, by priority or just the ones you lead. */
function JobsCard({ data, role }: { data: TodayData; role: Role }) {
  const [view, setView] = useState<JobView>("due");
  const logLabel = `Log a ${useIndustry().asset.singular}`;
  const jobs: OpenJob[] = view === "due" ? data.openJobs : view === "priority" ? data.priorityJobs : data.myJobs;
  const listPath = `/${role}/projects?status=${view === "mine" ? "mine" : "open"}`;
  // The switch and the list share one Tabs, so each tab points at a real panel.
  return (
    <Tabs value={view} onValueChange={(v) => setView(v as JobView)} className="h-full">
      <Panel
      title="Due soonest"
      description={VIEW_LINE[view]}
      divided={false}
      className="h-full"
      actions={
        <>
          <TabsList variant="pill" aria-label="Which projects">
            <TabsTrigger value="due">Due</TabsTrigger>
            <TabsTrigger value="priority">Priority</TabsTrigger>
            <TabsTrigger value="mine">Mine</TabsTrigger>
          </TabsList>
          <GoLink to={listPath} label={view === "mine" ? "View all your projects" : "View all open projects"} className="hidden sm:inline-flex" />
        </>
      }
    >
      <TabsContent value={view} className="mt-0">
      {jobs.length === 0 ? (
        view === "mine" ? (
          <EmptyState icon={Wrench} title="You don't lead any open projects">
            Projects where you are the lead show here.
          </EmptyState>
        ) : (
          <EmptyState icon={Wrench} title="No open projects">
            <Link to="/reception" className={inlineLink}>
              {logLabel}
            </Link>{" "}
            when work comes in.
          </EmptyState>
        )
      ) : (
        <ul className="px-3 pb-3">
          {jobs.map((job) => {
            const due = formatDue(job.due_date);
            const dueClass = due.late ? "font-semibold text-destructive" : due.today ? "font-semibold text-foreground" : "text-muted-foreground";
            return (
              <li
                key={job.id}
                className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-2xl border-t px-2 py-3 transition-colors first:border-t-0 focus-within:bg-surface hover:bg-surface sm:grid-cols-[minmax(0,1fr)_10rem_8.5rem_6.5rem_2.25rem]"
              >
                <div className="min-w-0">
                  {/* The title is the row's one link; it stretches over the whole row. */}
                  <Link
                    to={`/projects/${job.id}`}
                    className="block truncate text-sm font-semibold after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {job.title}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    <span className="font-mono">{job.ref}</span>
                    <span className="sm:hidden">
                      {" · "}
                      {job.assignee ?? "No lead"}
                      {" · "}
                      <span className={dueClass}>{due.text}</span>
                    </span>
                  </span>
                </div>
                <span className="hidden min-w-0 items-center gap-2 text-sm text-muted-foreground sm:flex">
                  <PersonAvatar name={job.assignee} />
                  <span className="truncate">{job.assignee ?? "No lead"}</span>
                </span>
                <span>
                  <JobStatusPill status={job.status} />
                </span>
                <span className={cn("hidden whitespace-nowrap text-right text-sm sm:block", dueClass)}>{due.text}</span>
                <span aria-hidden className="hidden h-9 w-9 items-center justify-center justify-self-end rounded-full border text-foreground sm:flex">
                  <ArrowUpRightIcon />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      </TabsContent>
      </Panel>
    </Tabs>
  );
}

function ArrowUpRightIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  );
}

function HowItWorks({ title, how }: { title: string; how: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-11 w-11 rounded-full text-muted-foreground" aria-label={`How ${title.toLowerCase()} is worked out`}>
          <Info />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 text-sm leading-relaxed">
        <p className="font-medium">How it's worked out</p>
        <p className="mt-1 text-muted-foreground">{how}</p>
      </PopoverContent>
    </Popover>
  );
}

const LABOUR_HOW =
  "Hours technicians logged on projects this week, divided by the hours available: 7.5 hours a working day for each active technician. Shoplane doesn't record clock-in times, so this uses a standard day. Each bar is the estimated work left on that person's open tasks; a full bar is a week (37.5 hours).";

/** Half-ring gauge: brand arc over a hatched track. */
function Gauge({ pct }: { pct: number }) {
  const id = `hatch-${useId().replace(/:/g, "")}`;
  const arc = "M16 100 A84 84 0 0 1 184 100";
  const value = Math.min(100, Math.max(0, pct));
  return (
    <svg viewBox="0 0 200 112" className="w-full" aria-hidden>
      <defs>
        <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="1.5" height="6" className="fill-muted-foreground" opacity="0.55" />
        </pattern>
      </defs>
      <path d={arc} fill="none" stroke={`url(#${id})`} strokeWidth="20" strokeLinecap="round" />
      {value > 0 && <path d={arc} fill="none" className="stroke-primary" strokeWidth="20" strokeLinecap="round" pathLength={100} strokeDasharray={`${value} 100`} />}
    </svg>
  );
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "Labour this week": efficiency as a gauge, then the work left per person. Anyone over a week turns red. */
function LabourCard({ data }: { data: TodayData }) {
  const e = data.figures.efficiency;
  const figure = efficiencyFigure(e);
  const team = data.teamLoad;
  const shown = team.slice(0, 5);
  const over = team.filter((t) => t.remaining_hours > WEEK_HOURS);
  return (
    <Panel
      title="Labour this week"
      description="Hours logged ÷ hours available"
      divided={false}
      actions={
        <>
          <HowItWorks title="Labour this week" how={LABOUR_HOW} />
          <GoLink to="/board" label="Open the board" />
        </>
      }
      className="flex h-full flex-col"
    >
      <div className="flex flex-1 flex-col px-5 pb-5">
        <div className="relative mx-auto w-full max-w-[280px]">
          <Gauge pct={figure.value ? (e.pct ?? 0) : 0} />
          <div className="absolute inset-x-0 bottom-1 text-center">
            {figure.value ? (
              <>
                <p className="font-wide text-5xl leading-none">{figure.value}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {hours(e.logged_hours)} of {hours(e.available_hours)} h
                </p>
              </>
            ) : (
              <p className="mx-auto max-w-[180px] text-sm text-muted-foreground">{figure.detail}</p>
            )}
          </div>
        </div>
        {team.length === 0 ? (
          <p className="mt-5 text-sm text-muted-foreground">No open tasks assigned and no hours logged this week. Give people tasks on a project or on the Workshop board.</p>
        ) : (
          <>
            <p className="mt-5 text-xs text-muted-foreground">Work left on open tasks</p>
            <ul className="mt-2 space-y-2.5">
              {shown.map((t) => (
                <PersonLoad key={t.id} person={t} />
              ))}
            </ul>
            {team.length > shown.length && (
              <p className="mt-2 text-xs text-muted-foreground">
                and {team.length - shown.length} more on the{" "}
                <Link to="/board" className={inlineLink}>
                  board
                </Link>
              </p>
            )}
          </>
        )}
        <p className="mt-4 flex items-start gap-2.5 rounded-2xl bg-surface p-3 text-sm text-muted-foreground lg:mt-auto">
          <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {over.length === 0 ? (
              <span className="font-medium text-foreground">Nobody has more than a week of work.</span>
            ) : (
              <>
                <span className="font-medium text-foreground">
                  {over.length === 1 ? `${firstName(over[0].name)} has` : `${over.length} people have`} more than a week of work.
                </span>{" "}
                <Link to="/board" className={inlineLink}>
                  Move a task on the board
                </Link>
                .
              </>
            )}
          </span>
        </p>
      </div>
    </Panel>
  );
}

function PersonLoad({ person }: { person: TeamLoadEntry }) {
  const over = person.remaining_hours > WEEK_HOURS;
  return (
    <li className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.25rem] items-center gap-2.5 text-[13px]">
      <span className="truncate text-muted-foreground">{person.name}</span>
      <span aria-hidden className="block h-2.5 overflow-hidden rounded-full bg-hatch">
        <span
          className={cn("block h-full rounded-full", over ? "bg-destructive" : "bg-foreground")}
          style={{ width: `${Math.min(100, (person.remaining_hours / WEEK_HOURS) * 100)}%` }}
        />
      </span>
      <span className={cn("text-right font-semibold tabular-nums", over && "text-destructive")}>
        {hours(person.remaining_hours)} h<span className="sr-only"> of work left{over ? ", more than a week" : ""}</span>
      </span>
    </li>
  );
}

function ScheduleCard({ appointments, role }: { appointments: TodayAppointment[]; role: Role }) {
  return (
    <Panel
      title="Today's appointments"
      description={appointments.length > 0 ? `${appointments.length} booked` : undefined}
      link={{ label: "Open the calendar", to: `/${role}/calendar` }}
      linkStyle="icon"
      divided={false}
      className="h-full"
    >
      {appointments.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nothing booked for today">
          <Link to={`/${role}/appointments`} className={inlineLink}>
            Book an appointment
          </Link>
        </EmptyState>
      ) : (
        <ul className="space-y-2 px-5 pb-5">
          {appointments.map((a) => (
            <li key={a.id}>
              <Link
                to={`/appointments/${a.id}`}
                className="flex min-h-[56px] items-center gap-3.5 rounded-2xl bg-surface px-3 py-2 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-wide w-14 shrink-0 text-base">{(a.appointment_time || "").slice(0, 5)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.title || "Appointment"}</span>
                  {a.duration_minutes ? (
                    <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                      <Clock className="h-3 w-3" aria-hidden />
                      {a.duration_minutes} min
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const pill = "h-11 rounded-full px-5 font-semibold";

/** The admin and manager home screen: what's waiting, the money, where the work is, then the day's work. Cards are user-configurable. */
export function TodayDashboard({ role }: { role: Role }) {
  const logLabel = `Log a ${useIndustry().asset.singular}`;
  const appointmentsEnabled = useFeature("appointments");
  const { format } = useCurrency();
  const { has } = usePermissions();
  const workshop = useWorkshopSettings().data?.workshop_name;
  const canSeeMoney = has("billing");
  const attention = useAttentionItems();
  const today = useTodayData({ appointmentsEnabled });
  const prefs = useDashboardPrefs({ appointments: appointmentsEnabled });

  const refresh = () => {
    attention.refresh();
    today.refresh();
  };

  /** Skeleton while loading, an error with "Try again" if it failed, the card once the data is in. */
  const withData = (what: string, skeleton: string, render: (data: TodayData) => ReactNode): ReactNode => {
    if (today.isError) {
      return (
        <div className="rounded-3xl bg-card">
          <CardError what={what} onRetry={refresh} />
        </div>
      );
    }
    if (!today.data) return <Skeleton className={cn("h-full w-full rounded-3xl", skeleton)} aria-label={`Loading ${what}`} />;
    return render(today.data);
  };

  // Money stays hidden from anyone without Billing.
  const visible = prefs.layout.filter((e) => e.visible && (e.meta.id !== "revenue" || canSeeMoney));
  const shown = new Set(visible.map((e) => e.meta.id));

  // A 12-column grid on large screens: hero 7 + money 5, the strip full width, due soonest 8 +
  // labour 4, the rest two-up. A card without its partner takes the full width.
  const span = (id: CardId): string => {
    switch (id) {
      case "attention":
        return shown.has("revenue") ? "lg:col-span-7" : "lg:col-span-12";
      case "revenue":
        return "lg:col-span-5";
      case "jobs":
        return shown.has("efficiency") ? "lg:col-span-8" : "lg:col-span-12";
      case "efficiency":
        return shown.has("jobs") ? "lg:col-span-4" : "lg:col-span-6";
      case "figures":
      case "onboarding":
        return "lg:col-span-12";
      default:
        return "lg:col-span-6";
    }
  };

  const renderCard = (id: CardId): ReactNode => {
    switch (id) {
      case "attention":
        return <HeroCard items={attention.items} isLoading={attention.isLoading} isError={attention.isError} onRetry={refresh} />;
      case "revenue":
        return withData("the money", "h-[420px]", (d) => <MoneyCard data={d} format={format} role={role} />);
      case "onboarding":
        return <AdminOnboardingChecklist />;
      case "figures":
        return withData("where the work is", "h-[220px]", (d) => <StageStrip data={d} role={role} />);
      case "jobs":
        return withData("due soonest", "h-[420px]", (d) => <JobsCard data={d} role={role} />);
      case "efficiency":
        return withData("labour this week", "h-[420px]", (d) => <LabourCard data={d} />);
      case "schedule":
        return withData("today's appointments", "h-48", (d) => <ScheduleCard appointments={d.appointments} role={role} />);
      case "activity":
        return <ActivityFeed />;
    }
  };

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-4 lg:space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
        <div className="min-w-0">
          <h1 className="font-wide text-[40px] leading-none sm:text-[44px]">Today</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
            {workshop ? ` · ${workshop}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={refresh}
            disabled={today.isFetching}
            aria-label="Refresh dashboard"
            className="h-11 w-11 rounded-full bg-card hover:bg-card/70"
          >
            <RefreshCw className={cn(today.isFetching && "motion-safe:animate-spin")} />
          </Button>
          <Button asChild variant="ghost" className={cn(pill, "hidden bg-card hover:bg-card/70 sm:inline-flex")}>
            <Link to="/reception">{logLabel}</Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className={cn(pill, "bg-ink text-ink-foreground hover:bg-ink/90 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90")}>
                <Plus />
                New
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem asChild className="min-h-[44px]">
                <Link to="/reception">
                  <PackagePlus className="mr-2 h-4 w-4" />
                  {logLabel}
                </Link>
              </DropdownMenuItem>
              {appointmentsEnabled && (
                <DropdownMenuItem asChild className="min-h-[44px]">
                  <Link to={`/${role}/appointments`}>
                    <CalendarPlus className="mr-2 h-4 w-4" />
                    Appointment
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild className="min-h-[44px]">
                <Link to="/invoices/new">
                  <Receipt className="mr-2 h-4 w-4" />
                  Invoice
                </Link>
              </DropdownMenuItem>
              {role === "admin" && (
                <DropdownMenuItem asChild className="min-h-[44px]">
                  <Link to="/admin/clients">
                    <UserPlus className="mr-2 h-4 w-4" />
                    Client
                  </Link>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="grid grid-flow-row-dense grid-cols-1 gap-4 lg:grid-cols-12">
        {visible.map(({ meta }) => (
          <div key={meta.id} className={cn("min-w-0 empty:hidden", span(meta.id))}>
            {renderCard(meta.id)}
          </div>
        ))}
      </div>

      <div className="flex justify-center">
        <CardCustomiser layout={prefs.layout} onVisibleChange={prefs.setVisible} onMove={prefs.move} onReset={prefs.reset} />
      </div>
    </div>
  );
}
