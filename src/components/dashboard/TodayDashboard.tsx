import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowRight,
  Banknote,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  Gauge,
  Inbox,
  Info,
  MoreVertical,
  PackagePlus,
  Plus,
  Receipt,
  RefreshCw,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis } from "recharts";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AdminOnboardingChecklist } from "@/components/onboarding/AdminOnboardingChecklist";
import { ActivityFeed } from "./ActivityFeed";
import { CardCustomiser } from "./CardCustomiser";
import { CardError } from "./CardError";
import { ChartFigure } from "./ChartFigure";
import { Figures, IconChip, MiniSplit, Sparkline, TrendBadge, type Figure } from "./Figures";
import { Panel } from "./Panel";
import { JobStatusPill, PriorityLabel, StatusPill } from "./StatusPill";
import { TodoSummary } from "./TodoSummary";
import { useAttentionItems } from "@/hooks/useAttentionItems";
import { useCurrency } from "@/hooks/useCurrency";
import { useDashboardPrefs } from "@/hooks/useDashboardPrefs";
import { useFeature } from "@/hooks/useFeatureFlags";
import { usePermissions } from "@/hooks/usePermissions";
import {
  useTodayData,
  type OpenJob,
  type RevenuePoint,
  type TeamLoadEntry,
  type TodayAppointment,
  type TodayData,
} from "@/hooks/useTodayData";
import type { CardId } from "@/lib/dashboardCards";
import { todayIso } from "@/lib/dashboardQueries";
import { conversionFigure, efficiencyFigure, plural, type RatioFigure, type TodoItem } from "@/lib/dashboardTodo";
import { useIndustry } from "@/lib/industry";
import { cn } from "@/lib/utils";

/** Cards that take the full width; the rest pair up two per row on large screens. */
const WIDE: ReadonlySet<CardId> = new Set(["attention", "onboarding", "figures", "jobs", "revenue", "activity"]);

function formatDue(due: string | null): { text: string; late: boolean } {
  if (!due) return { text: "No due date", late: false };
  const today = todayIso();
  if (due < today) return { text: `Late · ${new Date(due).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`, late: true };
  if (due === today) return { text: "Due today", late: false };
  return { text: new Date(due).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), late: false };
}

const hours = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** A person as an initials avatar; no one assigned shows a dashed placeholder. */
function PersonAvatar({ name }: { name: string | null }) {
  if (!name) {
    return <span aria-hidden className="h-8 w-8 shrink-0 rounded-full border border-dashed" />;
  }
  return (
    <Avatar aria-hidden className="h-8 w-8">
      <AvatarFallback className="bg-primary-soft text-xs font-medium text-primary">{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

function CountBadge({ n }: { n: number }) {
  return <span className="rounded-md bg-secondary px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">{n}</span>;
}

/** Empty state that keeps the card's shape: a muted icon, one line in bold, then what to do. */
function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 py-5">
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <p className="min-w-0 pt-1 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{title}.</span> {children}
      </p>
    </div>
  );
}

const inlineLink = "font-medium text-primary underline-offset-4 hover:underline";

/** The line under the page title: what To do holds, in words. */
function Summary({ items, ready }: { items: TodoItem[]; ready: boolean }) {
  if (!ready) return <>Here's how the workshop stands</>;
  const total = items.reduce((sum, i) => sum + (i.count ?? 1), 0);
  const urgent = items.filter((i) => i.severity === "danger").reduce((sum, i) => sum + (i.count ?? 1), 0);
  if (total === 0) return <>Nothing waiting on you</>;
  return (
    <>
      {total} {plural(total, "thing", "things")} to do
      {urgent > 0 && (
        <>
          , <span className="font-medium text-destructive">{urgent} urgent</span>
        </>
      )}
    </>
  );
}

function JobsCard({ jobs, total, role }: { jobs: OpenJob[]; total: number; role: "admin" | "manager" }) {
  const logLabel = `Log a ${useIndustry().asset.singular}`;
  const navigate = useNavigate();
  const listPath = `/${role}/projects?status=open`;
  const copyRef = (ref: string) => {
    void navigator.clipboard?.writeText(ref).then(
      () => toast.success(`Copied ${ref}`),
      () => toast.error("Couldn't copy the reference"),
    );
  };
  return (
    <Panel
      title="Projects in progress"
      icon={<IconChip icon={Wrench} />}
      description={jobs.length > 0 ? "Open projects, soonest due first" : undefined}
      actions={
        <Button asChild variant="outline" size="sm" className="hidden h-9 sm:inline-flex">
          <Link to={listPath}>View all</Link>
        </Button>
      }
      footer={
        jobs.length > 0 ? (
          <>
            <span className="tabular-nums">
              Showing {jobs.length} of {total} open {plural(total, "project", "projects")}
            </span>
            <Link to={listPath} className={cn(inlineLink, "inline-flex min-h-[44px] items-center gap-1 sm:min-h-0")}>
              View all projects
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </>
        ) : undefined
      }
    >
      {jobs.length === 0 ? (
        <EmptyState icon={Wrench} title="No open projects">
          <Link to="/reception" className={inlineLink}>
            {logLabel}
          </Link>{" "}
          when work comes in.
        </EmptyState>
      ) : (
        <>
          {/* Phones: a stacked list, every row opens the project. */}
          <ul className="divide-y sm:hidden">
            {jobs.map((job) => {
              const due = formatDue(job.due_date);
              return (
                <li key={job.id}>
                  <Link
                    to={`/projects/${job.id}`}
                    className="flex min-h-[64px] items-center gap-3 px-5 py-3 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <PersonAvatar name={job.assignee} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{job.title}</span>
                      <span className={cn("block truncate text-xs", due.late ? "font-medium text-destructive" : "text-muted-foreground")}>
                        <span className="font-mono text-muted-foreground">{job.ref}</span> · {due.text}
                      </span>
                    </span>
                    <JobStatusPill status={job.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
          {/* Wider screens: a proper table with avatars, status badges and row actions. */}
          <div className="hidden sm:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-10 pl-5">Project</TableHead>
                  <TableHead className="h-10">Lead</TableHead>
                  <TableHead className="h-10">Status</TableHead>
                  <TableHead className="hidden h-10 lg:table-cell">Priority</TableHead>
                  <TableHead className="h-10 text-right">Due</TableHead>
                  <TableHead className="h-10 w-14 pr-5">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => {
                  const due = formatDue(job.due_date);
                  return (
                    <TableRow
                      key={job.id}
                      className="cursor-pointer"
                      onClick={(e) => {
                        // The title is the real link; the rest of the row is a shortcut for the mouse.
                        if ((e.target as HTMLElement).closest("a,button,[role=menuitem]")) return;
                        navigate(`/projects/${job.id}`);
                      }}
                    >
                      <TableCell className="max-w-0 py-3 pl-5">
                        <Link
                          to={`/projects/${job.id}`}
                          className="block truncate font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {job.title}
                        </Link>
                        <span className="block font-mono text-xs text-muted-foreground">{job.ref}</span>
                      </TableCell>
                      <TableCell className="w-[13rem] py-3">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <PersonAvatar name={job.assignee} />
                          <span className={cn("truncate", !job.assignee && "text-muted-foreground")}>{job.assignee ?? "No lead"}</span>
                        </span>
                      </TableCell>
                      <TableCell className="w-[9.5rem] py-3">
                        <JobStatusPill status={job.status} />
                      </TableCell>
                      <TableCell className="hidden w-[7rem] py-3 lg:table-cell">
                        <PriorityLabel priority={job.priority ?? "normal"} />
                      </TableCell>
                      <TableCell className="w-[8.5rem] whitespace-nowrap py-3 text-right tabular-nums">
                        {due.late ? (
                          <StatusPill tone="danger">{due.text}</StatusPill>
                        ) : (
                          <span className={cn(due.text === "Due today" ? "font-medium text-foreground" : "text-muted-foreground")}>{due.text}</span>
                        )}
                      </TableCell>
                      <TableCell className="py-3 pr-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground" aria-label={`Actions for ${job.title}`}>
                              <MoreVertical />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem asChild>
                              <Link to={`/projects/${job.id}`}>
                                <ExternalLink className="mr-2 h-4 w-4" />
                                Open project
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => copyRef(job.ref)}>
                              <Copy className="mr-2 h-4 w-4" />
                              Copy reference
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </Panel>
  );
}

function ScheduleCard({ appointments, role }: { appointments: TodayAppointment[]; role: "admin" | "manager" }) {
  return (
    <Panel
      title="Today's appointments"
      icon={<IconChip icon={CalendarDays} />}
      badge={appointments.length > 0 ? <CountBadge n={appointments.length} /> : undefined}
      link={{ label: "Calendar", to: `/${role}/calendar` }}
      className="h-full"
    >
      {appointments.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nothing booked for today">
          <Link to={`/${role}/appointments`} className={inlineLink}>
            Book an appointment
          </Link>
        </EmptyState>
      ) : (
        <ul className="divide-y">
          {appointments.map((a) => (
            <li key={a.id}>
              <Link
                to={`/appointments/${a.id}`}
                className="flex min-h-[60px] items-center gap-3.5 px-5 py-2.5 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg border bg-muted/40 text-sm font-semibold tabular-nums">
                  {(a.appointment_time || "").slice(0, 5)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.title || "Appointment"}</span>
                  {a.duration_minutes ? (
                    <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                      <Clock className="h-3 w-3" aria-hidden />
                      {a.duration_minutes} min
                    </span>
                  ) : null}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TeamCard({ team, role }: { team: TeamLoadEntry[]; role: "admin" | "manager" }) {
  const max = Math.max(1, ...team.map((t) => t.logged_hours));
  return (
    <Panel
      title="Team load"
      icon={<IconChip icon={Users} />}
      description={team.length > 0 ? "Hours logged this week, and open tasks assigned" : undefined}
      link={{ label: "View team", to: role === "admin" ? "/admin/users" : "/manager/staff" }}
      className="h-full"
    >
      {team.length === 0 ? (
        <EmptyState icon={Users} title="No load to show yet">
          No hours logged this week and no open tasks assigned. Assign tasks on a project to see who has capacity.
        </EmptyState>
      ) : (
        <ul className="space-y-4 px-5 py-4">
          {team.map((t) => (
            <li key={t.id} className="flex items-center gap-3">
              <PersonAvatar name={t.name} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{t.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{hours(t.logged_hours)} h</span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(t.logged_hours / max) * 100}%` }} />
                </span>
                <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                  {t.tasks} open {plural(t.tasks, "task", "tasks")}
                  {t.remaining_hours > 0 ? `, ${hours(t.remaining_hours)} h left` : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function HowItWorks({ title, how }: { title: string; how: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-11 w-11 text-muted-foreground" aria-label={`How ${title.toLowerCase()} is worked out`}>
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

/**
 * A ratio with its working: the percentage, a meter, and the counts behind it. With nothing to divide,
 * the card stays short and says why.
 */
function RatioCard({ title, icon, figure, pct, how }: { title: string; icon: LucideIcon; figure: RatioFigure; pct: number | null; how: string }) {
  return (
    <Panel title={title} icon={<IconChip icon={icon} />} actions={<HowItWorks title={title} how={how} />} divided={false} className="flex h-full flex-col">
      <div className="mt-auto px-5 pb-5 pt-1">
        {figure.value ? (
          <>
            <p className="text-[2rem] font-semibold leading-none tabular-nums tracking-tight">{figure.value}</p>
            <span className="mt-4 block h-2 overflow-hidden rounded-full bg-secondary" aria-hidden>
              <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }} />
            </span>
            <p className="mt-2 text-sm text-muted-foreground">{figure.detail}</p>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">No figure yet.</span> {figure.detail}.
            </p>
            {/* An empty track where the meter will be, so the pair of cards still lines up. */}
            <span className="mt-4 block h-2 rounded-full border border-dashed" aria-hidden />
          </>
        )}
      </div>
    </Panel>
  );
}

const money = (format: (n: number) => string, n: number) => format(n).replace(/\.00$/, "");

/** Short money for bar labels: "£1.2k", "£12k", "£840". */
function compactMoney(format: (n: number) => string, n: number): string {
  if (n < 1000) return money(format, n);
  const k = n / 1000;
  const symbol = format(0).replace(/[\d.,\s]/g, "");
  return `${symbol}${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")}k`;
}

const revenueConfig = {
  value: { label: "Paid", color: "hsl(var(--primary))" },
} satisfies ChartConfig;

type Range = "3" | "6";

function RevenueCard({ series, format }: { series: RevenuePoint[]; format: (n: number) => string }) {
  const [range, setRange] = useState<Range>("6");
  const shown = series.slice(-Number(range));
  const last = series[series.length - 1];
  const previous = series[series.length - 2];
  const total = shown.reduce((sum, p) => sum + p.value, 0);
  const best = shown.reduce((b, p) => (p.value > b.value ? p : b), shown[0] ?? { label: "", value: 0 });
  const delta = previous && previous.value > 0 ? Math.round(((last.value - previous.value) / previous.value) * 100) : null;
  const data = shown.map((p, i) => ({ ...p, current: i === shown.length - 1 }));

  return (
    <Panel
      title="Revenue"
      icon={<IconChip icon={Banknote} />}
      description="Paid invoices, by the month they were paid"
      footer={
        <>
          <span aria-hidden />
          <Link to="/reports" className={cn(inlineLink, "inline-flex min-h-[44px] items-center gap-1 sm:min-h-0")}>
            View reports
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </>
      }
      divided={false}
      className="h-full"
    >
      {series.every((p) => p.value === 0) ? (
        <EmptyState icon={Banknote} title="Nothing paid in the last six months">
          Paid invoices show here by the month they were paid.
        </EmptyState>
      ) : (
        <div className="grid gap-6 px-5 pb-5 lg:grid-cols-[minmax(0,1fr)_15rem]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
              <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-[2rem] font-semibold leading-none tabular-nums tracking-tight">{money(format, last.value)}</span>
                  {delta !== null && (
                    <TrendBadge
                      text={`${Math.abs(delta)}% vs ${previous.label}`}
                      direction={delta >= 0 ? "up" : "down"}
                      tone={delta >= 0 ? "good" : "bad"}
                    />
                  )}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">Paid so far in {last.label}</p>
              </div>
              <Tabs value={range} onValueChange={(v) => setRange(v as Range)}>
                <TabsList className="h-9" aria-label="Revenue range">
                  <TabsTrigger value="3" className="h-7 px-2.5 text-xs">
                    3 months
                  </TabsTrigger>
                  <TabsTrigger value="6" className="h-7 px-2.5 text-xs">
                    6 months
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            <ChartFigure
              label={`Paid revenue for the last ${range} months`}
              rows={shown.map((p) => ({ label: p.label, value: p.value > 0 ? money(format, p.value) : "Nothing paid" }))}
              valueHeader="Paid"
            >
              <ChartContainer config={revenueConfig} className="mt-4 aspect-auto h-52 w-full">
                <BarChart data={data} margin={{ top: 22, right: 4, bottom: 0, left: 4 }} barCategoryGap="22%">
                  <CartesianGrid vertical={false} strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} />
                  <ChartTooltip
                    cursor={false}
                    content={
                      <ChartTooltipContent
                        hideIndicator
                        formatter={(v) => <span className="font-medium tabular-nums">{money(format, Number(v))}</span>}
                      />
                    }
                  />
                  <Bar dataKey="value" radius={[6, 6, 2, 2]} minPointSize={2} maxBarSize={72} isAnimationActive={false}>
                    {data.map((d) => (
                      <Cell key={d.label} fill={d.current ? "var(--color-value)" : "hsl(var(--primary) / 0.22)"} />
                    ))}
                    <LabelList
                      dataKey="value"
                      position="top"
                      offset={8}
                      className="fill-muted-foreground text-xs tabular-nums"
                      formatter={(v: number) => (v > 0 ? compactMoney(format, v) : "")}
                    />
                  </Bar>
                </BarChart>
              </ChartContainer>
            </ChartFigure>
          </div>
          <dl className="grid content-start gap-3 sm:grid-cols-3 lg:grid-cols-1 lg:border-l lg:pl-6">
            <RevenueStat icon={Banknote} label={`Total, last ${range} months`} value={money(format, total)} />
            <RevenueStat
              icon={Trophy}
              label="Best month"
              value={best.value > 0 ? money(format, best.value) : "None yet"}
              sub={best.value > 0 ? best.label : undefined}
            />
            <RevenueStat
              icon={CalendarDays}
              label={`Paid in ${previous?.label ?? "last month"}`}
              value={previous && previous.value > 0 ? money(format, previous.value) : "Nothing"}
            />
          </dl>
        </div>
      )}
    </Panel>
  );
}

function RevenueStat({ icon, label, value, sub }: { icon: LucideIcon; label: string; value: string; sub?: string }) {
  return (
    // dt and dd sit directly in the div under <dl>, as screen readers expect; the icon spans both rows.
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-lg border px-3 py-2.5">
      <IconChip icon={icon} className="row-span-2 h-8 w-8 rounded-md" />
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-base font-semibold tabular-nums">
        {value}
        {sub && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{sub}</span>}
      </dd>
    </div>
  );
}

const EFFICIENCY_HOW =
  "Hours technicians logged on projects this week, divided by the hours available: 7.5 hours a working day for each active technician. Shoplane doesn't record clock-in times, so this uses a standard day.";
const CONVERSION_HOW = "Quotes approved, divided by quotes approved or declined in the last 90 days. Change requests aren't counted.";

interface TodayDashboardProps {
  role: "admin" | "manager";
}

/** The admin and manager home screen: headline figures, what's waiting, then the day's work. Cards are user-configurable. */
export function TodayDashboard({ role }: TodayDashboardProps) {
  const logLabel = `Log a ${useIndustry().asset.singular}`;
  const appointmentsEnabled = useFeature("appointments");
  const { format } = useCurrency();
  const { has } = usePermissions();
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
        <div className="rounded-xl border bg-card shadow-sm">
          <CardError what={what} onRetry={refresh} />
        </div>
      );
    }
    if (!today.data) return <Skeleton className={cn("w-full rounded-xl", skeleton)} aria-label={`Loading ${what}`} />;
    return render(today.data);
  };

  const figureItems = ({ figures, revenueSeries }: TodayData): Figure[] => {
    const previousMonth = revenueSeries[revenueSeries.length - 2]?.label ?? "last month";
    return [
      {
        label: "Open projects",
        icon: Wrench,
        value: String(figures.openProjects),
        detail: figures.dueToday > 0 ? `${figures.dueToday} due today or late` : "None due today",
        detailTone: figures.dueToday > 0 ? "bad" : "default",
        to: `/${role}/projects?status=open`,
      },
      {
        label: "Intake",
        icon: Inbox,
        value: String(figures.intake),
        detail: "Received, being checked or quoted",
        to: `/${role}/projects?status=intake`,
      },
      ...(canSeeMoney
        ? [
            {
              label: "Awaiting payment",
              icon: Wallet,
              value: format(figures.awaitingPayment),
              detail: figures.overdueAmount > 0 ? `${format(figures.overdueAmount)} overdue` : "Nothing overdue",
              detailTone: figures.overdueAmount > 0 ? ("bad" as const) : ("default" as const),
              chart: figures.overdueAmount > 0 ? <MiniSplit part={figures.overdueAmount} whole={figures.awaitingPayment} /> : undefined,
              to: figures.overdueAmount > 0 ? `/${role}/invoices?status=overdue` : `/${role}/invoices`,
            },
          ]
        : []),
      ...(role === "admin" && canSeeMoney
        ? [
            {
              label: `Revenue, ${new Date().toLocaleDateString(undefined, { month: "long" })}`,
              icon: Banknote,
              value: format(figures.revenueMonth),
              delta:
                figures.revenueDelta === null
                  ? undefined
                  : {
                      text: `${Math.abs(figures.revenueDelta)}% vs ${previousMonth}`,
                      direction: figures.revenueDelta >= 0 ? ("up" as const) : ("down" as const),
                      tone: figures.revenueDelta >= 0 ? ("good" as const) : ("bad" as const),
                    },
              detail: figures.revenueDelta === null ? `Nothing paid in ${previousMonth} to compare` : undefined,
              chart: <Sparkline id="revenue" values={revenueSeries.map((p) => p.value)} />,
              to: "/reports",
            },
          ]
        : [
            {
              label: "In quality check",
              icon: ClipboardCheck,
              value: String(figures.inReview),
              detail: figures.inReview > 0 ? "Waiting for sign-off" : "Nothing waiting",
              to: `/${role}/projects?status=review`,
            },
          ]),
      ...(appointmentsEnabled
        ? [
            {
              label: "Appointments today",
              icon: CalendarCheck,
              value: String(figures.appointmentsToday),
              detail: figures.appointmentsToday > 0 ? "See today's list below" : "Nothing booked",
              to: `/${role}/calendar`,
            },
          ]
        : []),
    ];
  };

  const renderCard = (id: CardId): ReactNode => {
    switch (id) {
      case "attention":
        return <TodoSummary items={attention.items} isLoading={attention.isLoading} isError={attention.isError} onRetry={refresh} />;
      case "onboarding":
        return <AdminOnboardingChecklist />;
      case "figures":
        return withData("the figures", "h-[148px]", (d) => <Figures items={figureItems(d)} />);
      case "jobs":
        return withData("open projects", "h-64", (d) => <JobsCard jobs={d.openJobs} total={d.figures.openProjects} role={role} />);
      case "efficiency":
        return withData("labour efficiency", "h-32", (d) => (
          <RatioCard
            title="Labour efficiency"
            icon={Gauge}
            figure={efficiencyFigure(d.figures.efficiency)}
            pct={d.figures.efficiency.pct}
            how={EFFICIENCY_HOW}
          />
        ));
      case "conversion":
        return withData("quote conversion", "h-32", (d) => (
          <RatioCard
            title="Quote conversion"
            icon={Receipt}
            figure={conversionFigure(d.figures.quoteConversion)}
            pct={d.figures.quoteConversion.pct}
            how={CONVERSION_HOW}
          />
        ));
      case "schedule":
        return withData("today's appointments", "h-48", (d) => <ScheduleCard appointments={d.appointments} role={role} />);
      case "team":
        return withData("team load", "h-48", (d) => <TeamCard team={d.teamLoad} role={role} />);
      case "revenue":
        // Money stays hidden from anyone without Billing.
        return canSeeMoney ? withData("revenue", "h-64", (d) => <RevenueCard series={d.revenueSeries} format={format} />) : null;
      case "activity":
        return <ActivityFeed />;
    }
  };

  const visible = prefs.layout.filter((e) => e.visible);

  return (
    <div className="mx-auto min-w-0 max-w-6xl space-y-6 lg:space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
        <div className="min-w-0">
          <p className="mb-2 inline-flex items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs font-medium text-muted-foreground shadow-sm">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden />
            {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Today</h1>
          <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">
            <Summary items={attention.items} ready={!attention.isLoading && !attention.isError} />
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm" className="hidden h-10 px-4 sm:inline-flex">
            <Link to="/reception">
              <PackagePlus />
              {logLabel}
            </Link>
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={refresh}
            disabled={today.isFetching}
            aria-label="Refresh dashboard"
            className="h-10 w-10"
          >
            <RefreshCw className={cn(today.isFetching && "animate-spin")} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="h-10 px-4">
                <Plus />
                New
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem asChild className="min-h-[44px]">
                <Link to="/reception"><PackagePlus className="mr-2 h-4 w-4" />{logLabel}</Link>
              </DropdownMenuItem>
              {appointmentsEnabled && (
                <DropdownMenuItem asChild className="min-h-[44px]">
                  <Link to={`/${role}/appointments`}><CalendarPlus className="mr-2 h-4 w-4" />Appointment</Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild className="min-h-[44px]">
                <Link to="/invoices/new"><Receipt className="mr-2 h-4 w-4" />Invoice</Link>
              </DropdownMenuItem>
              {role === "admin" && (
                <DropdownMenuItem asChild className="min-h-[44px]">
                  <Link to="/admin/clients"><UserPlus className="mr-2 h-4 w-4" />Client</Link>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="grid grid-flow-row-dense grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
        {visible.map(({ meta }) => (
          <div key={meta.id} className={cn("min-w-0 empty:hidden", WIDE.has(meta.id) && "lg:col-span-2")}>
            {renderCard(meta.id)}
          </div>
        ))}
      </div>

      <div className="flex justify-center">
        <CardCustomiser
          layout={prefs.layout}
          onVisibleChange={prefs.setVisible}
          onMove={prefs.move}
          onReset={prefs.reset}
        />
      </div>
    </div>
  );
}
