import { OPEN_PROJECT_STATUSES } from "@/lib/projects";
import { isForgotten } from "@/lib/timer";

/**
 * The workshop board as a control room (simplicity audit B1–B8): counts that filter, people
 * tiles with a workload bar grouped by team, and open projects with progress. Shapes what
 * public.shop_board() returns; everything here is pure so it can be tested.
 */

export type BoardTask = {
  id: string;
  title: string;
  status: string;
  assigned_to: string | null;
  department_id: string | null;
  due_date: string | null;
  estimated_hours: number | null;
  job_id: string;
  job_ref: string;
  job_title: string;
  job_status: string;
  job_stage_since: string | null;
  last_activity_at: string | null;
  timer_started_at: string | null;
  parts_waiting: number;
};

export type BoardProject = {
  id: string;
  ref: string;
  title: string;
  status: string;
  client: string | null;
  due_date: string | null;
  stage_since: string | null;
  is_callout?: boolean;
  callout_crew?: string[];
  tasks_done: number;
  tasks_total: number;
};

export type BoardTimer = {
  user_id: string;
  task_id: string;
  task_title: string;
  task_status: string;
  job_id: string;
  job_ref: string;
  job_status: string;
  started_at: string;
};

export type BoardPerson = { id: string; name: string; teams: string[] };
export type BoardTeam = { id: string; name: string };

export type ShopBoardData = {
  tasks: BoardTask[];
  projects: BoardProject[];
  timers: BoardTimer[];
  people: BoardPerson[];
  teams: BoardTeam[];
};

/** One working week, at the 7.5 h a day the efficiency card uses. */
export const WEEK_HOURS = 37.5;
/** A task with no estimate still takes someone's time. */
export const NO_ESTIMATE_HOURS = 1;
const STUCK_STAGE_DAYS = 7;
const STUCK_PAUSED_WORKING_DAYS = 2;

export const taskHours = (t: Pick<BoardTask, "estimated_hours">) =>
  Number(t.estimated_hours) > 0 ? Number(t.estimated_hours) : NO_ESTIMATE_HOURS;

const LIVE_STAGES = new Set<string>(OPEN_PROJECT_STATUSES);

/** A timer is stale when its task is handed off or its project has closed or moved on. */
export const isStaleTimer = (t: BoardTimer) => t.task_status === "completed" || !LIVE_STAGES.has(t.job_status);

/** The local calendar day as YYYY-MM-DD, to compare with due dates. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Whole Monday-to-Friday days between two moments (weekends don't count). */
export function workingDaysBetween(from: Date, to: Date): number {
  if (!(to > from)) return 0;
  let days = 0;
  const d = new Date(from);
  d.setDate(d.getDate() + 1);
  while (d <= to) {
    if (d.getDay() !== 0 && d.getDay() !== 6) days++;
    d.setDate(d.getDate() + 1);
  }
  return days;
}

const stageStuck = (stageSince: string | null, now: Date) =>
  !!stageSince && now.getTime() - Date.parse(stageSince) > STUCK_STAGE_DAYS * 86_400_000;

// ------------------------------------------------------------------ counts

export type CountKey = "late" | "stuck" | "timer" | "nobody" | "parts" | "left_on";

export const COUNTS: { key: CountKey; label: string; tone: "danger" | "warning" | "info" }[] = [
  { key: "late", label: "Late", tone: "danger" },
  { key: "stuck", label: "Stuck", tone: "warning" },
  { key: "timer", label: "On a timer", tone: "info" },
  { key: "nobody", label: "Nobody on it", tone: "warning" },
  { key: "parts", label: "Waiting for parts", tone: "warning" },
  { key: "left_on", label: "Timer left on", tone: "danger" },
];

export const isCountKey = (v: string | null): v is CountKey => COUNTS.some((c) => c.key === v);

export const isLate = (due: string | null, now: Date) => !!due && due.slice(0, 10) < isoDay(now);

/**
 * Stuck: the project has sat in the same stage for over 7 days (Today's rule), or the task was
 * started, is paused, and nothing has happened on it for 2 working days.
 */
export function isStuck(t: BoardTask, now: Date): boolean {
  if (stageStuck(t.job_stage_since, now)) return true;
  return (
    t.status === "in_progress" &&
    !t.timer_started_at &&
    !!t.last_activity_at &&
    workingDaysBetween(new Date(t.last_activity_at), now) >= STUCK_PAUSED_WORKING_DAYS
  );
}

export function taskMatches(key: CountKey, t: BoardTask, now: Date): boolean {
  switch (key) {
    case "late":
      return isLate(t.due_date, now);
    case "stuck":
      return isStuck(t, now);
    case "timer":
      return !!t.timer_started_at;
    case "nobody":
      return !t.assigned_to;
    case "parts":
      return t.parts_waiting > 0;
    case "left_on":
      return isForgotten(t.timer_started_at, now.getTime());
  }
}

export function countTasks(tasks: BoardTask[], now: Date): Record<CountKey, number> {
  const out = Object.fromEntries(COUNTS.map((c) => [c.key, 0])) as Record<CountKey, number>;
  for (const t of tasks) for (const c of COUNTS) if (taskMatches(c.key, t, now)) out[c.key]++;
  return out;
}

// ------------------------------------------------------------------ filters

/** team: a team id, "all", or "none" for work and people with no team. */
export type BoardFilters = { show: CountKey | null; q: string; team: string };

export const NO_TEAM = "none";
export const ALL_TEAMS = "all";

/** A task for a team that has since been deleted counts as no team. */
export const teamOf = (t: BoardTask, teamIds: Set<string>) => (t.department_id && teamIds.has(t.department_id) ? t.department_id : null);

const inTeam = (t: BoardTask, team: string, teamIds: Set<string>) =>
  team === ALL_TEAMS || (teamOf(t, teamIds) ?? NO_TEAM) === team;

export function matchesSearch(t: BoardTask, q: string, names: Map<string, string>, clients: Map<string, string | null>): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [t.title, t.job_ref, t.job_title, clients.get(t.job_id) ?? "", t.assigned_to ? (names.get(t.assigned_to) ?? "") : ""].some((s) =>
    s.toLowerCase().includes(needle),
  );
}

function lookups(data: ShopBoardData) {
  return {
    teamIds: new Set(data.teams.map((t) => t.id)),
    names: new Map(data.people.map((p) => [p.id, p.name])),
    clients: new Map(data.projects.map((p) => [p.id, p.client])),
    crews: calloutCrews(data),
  };
}

/** Tasks in the chosen team that match the search: what the counts are worked out from. */
export function tasksInScope(data: ShopBoardData, f: Pick<BoardFilters, "q" | "team">): BoardTask[] {
  const { teamIds, names, clients } = lookups(data);
  return data.tasks.filter((t) => inTeam(t, f.team, teamIds) && matchesSearch(t, f.q.trim(), names, clients));
}

export function visibleTasks(data: ShopBoardData, f: BoardFilters, now: Date): BoardTask[] {
  return tasksInScope(data, f).filter((t) => !f.show || taskMatches(f.show, t, now));
}

export const isFiltered = (f: BoardFilters) => !!f.show || !!f.q.trim() || f.team !== ALL_TEAMS;

// ------------------------------------------------------------------ load

export type PersonLoad = { hours: number; tasks: number; noEstimate: number };

export function personLoad(personId: string, tasks: BoardTask[]): PersonLoad {
  const mine = tasks.filter((t) => t.assigned_to === personId);
  return {
    hours: mine.reduce((s, t) => s + taskHours(t), 0),
    tasks: mine.length,
    noEstimate: mine.filter((t) => !(Number(t.estimated_hours) > 0)).length,
  };
}

/** Share of a working week, as a whole percentage. */
export const loadPct = (hours: number) => Math.round((hours / WEEK_HOURS) * 100);

/** Green up to 80% of a week, amber to 120%, red above. */
export function loadTone(hours: number): "ok" | "warn" | "over" {
  const r = hours / WEEK_HOURS;
  return r > 1.2 ? "over" : r > 0.8 ? "warn" : "ok";
}

/** Bar width: the bar's full length is 140% of a week, so overload still shows. */
export const barWidth = (hours: number) => Math.min(100, (hours / WEEK_HOURS / 1.4) * 100);

// ------------------------------------------------------------------ People view

export type PeopleSort = "busiest" | "late" | "name";
export const PEOPLE_SORTS: { key: PeopleSort; label: string }[] = [
  { key: "busiest", label: "Busiest first" },
  { key: "late", label: "Most late" },
  { key: "name", label: "Name" },
];

export type PersonTile = {
  person: BoardPerson;
  load: PersonLoad;
  late: number;
  stuck: number;
  parts: number;
  timer: BoardTask | null;
};

export type TeamGroup = {
  /** null for "No team". */
  teamId: string | null;
  name: string;
  people: PersonTile[];
  /** Tasks in this team with nobody on them (after filters). */
  queue: BoardTask[];
  peopleCount: number;
  openHours: number;
  lateCount: number;
};

export function personTile(person: BoardPerson, tasks: BoardTask[], now: Date): PersonTile {
  const mine = tasks.filter((t) => t.assigned_to === person.id);
  return {
    person,
    load: personLoad(person.id, tasks),
    late: mine.filter((t) => isLate(t.due_date, now)).length,
    stuck: mine.filter((t) => isStuck(t, now)).length,
    parts: mine.filter((t) => t.parts_waiting > 0).length,
    timer: mine.find((t) => !!t.timer_started_at) ?? null,
  };
}

export function buildPeopleView(data: ShopBoardData, f: BoardFilters, sort: PeopleSort, now: Date): TeamGroup[] {
  const { teamIds } = lookups(data);
  const vt = visibleTasks(data, f, now);
  const q = f.q.trim().toLowerCase();
  const narrowed = !!f.show || !!q;
  const withVisible = new Set(vt.map((t) => t.assigned_to).filter((x): x is string => !!x));
  const tiles = new Map(data.people.map((p) => [p.id, personTile(p, data.tasks, now)]));

  const sorter: Record<PeopleSort, (a: PersonTile, b: PersonTile) => number> = {
    busiest: (a, b) => b.load.hours - a.load.hours,
    late: (a, b) => b.late - a.late || b.load.hours - a.load.hours,
    name: () => 0,
  };

  const groups: { teamId: string | null; name: string }[] = [
    ...data.teams.map((t) => ({ teamId: t.id as string | null, name: t.name })),
    { teamId: null, name: "No team" },
  ];

  const out: TeamGroup[] = [];
  for (const g of groups) {
    if (f.team !== ALL_TEAMS && (g.teamId ?? NO_TEAM) !== f.team) continue;
    const members = data.people.filter((p) => {
      const valid = p.teams.filter((id) => teamIds.has(id));
      return g.teamId ? valid.includes(g.teamId) : valid.length === 0;
    });
    const shown = members
      .filter((p) => !narrowed || withVisible.has(p.id) || (!!q && !f.show && p.name.toLowerCase().includes(q)))
      .map((p) => tiles.get(p.id)!)
      .sort(
        (a, b) =>
          Number(a.load.tasks === 0) - Number(b.load.tasks === 0) || sorter[sort](a, b) || a.person.name.localeCompare(b.person.name),
      );
    const queue = vt.filter((t) => !t.assigned_to && teamOf(t, teamIds) === g.teamId);
    if (shown.length === 0 && queue.length === 0) continue;
    const teamWork = data.tasks.filter((t) => t.assigned_to && teamOf(t, teamIds) === g.teamId);
    out.push({
      teamId: g.teamId,
      name: g.name,
      people: shown,
      queue,
      peopleCount: members.length,
      openHours: teamWork.reduce((s, t) => s + taskHours(t), 0),
      lateCount: teamWork.filter((t) => isLate(t.due_date, now)).length,
    });
  }
  return out;
}

// ------------------------------------------------------------------ Projects view

export type ProjectSort = "late" | "progress";
export const PROJECT_SORTS: { key: ProjectSort; label: string }[] = [
  { key: "late", label: "Most late first" },
  { key: "progress", label: "Least done" },
];

export type ProjectRow = {
  project: BoardProject;
  tasks: BoardTask[];
  /** Everyone with an open task on it; null means a task with nobody on it. */
  people: (string | null)[];
  lateTasks: number;
  stuck: boolean;
};

const progress = (p: BoardProject) => (p.tasks_total > 0 ? p.tasks_done / p.tasks_total : 0);

export function buildProjectsView(data: ShopBoardData, f: BoardFilters, sort: ProjectSort, now: Date): ProjectRow[] {
  const { teamIds } = lookups(data);
  const vt = visibleTasks(data, f, now);
  const ids = new Set(vt.map((t) => t.job_id));
  const q = f.q.trim().toLowerCase();
  const filtered = isFiltered(f);

  for (const p of data.projects) {
    if (!filtered || ids.has(p.id) || (!f.show && !q)) continue;
    // A project can match on its own: late or stuck as a whole, or by its number, name or client.
    const ownTeam = f.team === ALL_TEAMS || data.tasks.some((t) => t.job_id === p.id && inTeam(t, f.team, teamIds));
    const ownSearch = !q || [p.ref, p.title, p.client ?? ""].some((s) => s.toLowerCase().includes(q));
    const ownShow = !f.show || (f.show === "late" && isLate(p.due_date, now)) || (f.show === "stuck" && stageStuck(p.stage_since, now));
    if (ownTeam && ownSearch && ownShow) ids.add(p.id);
  }

  const rows = data.projects
    .filter((p) => !filtered || ids.has(p.id))
    .map((project) => {
      const tasks = data.tasks.filter((t) => t.job_id === project.id);
      return {
        project,
        tasks,
        people: [...new Set(tasks.map((t) => t.assigned_to))],
        lateTasks: tasks.filter((t) => isLate(t.due_date, now)).length,
        stuck: stageStuck(project.stage_since, now),
      };
    });
  const due = (p: BoardProject) => (p.due_date ? Date.parse(p.due_date) : Infinity);
  const byDue = (a: ProjectRow, b: ProjectRow) => {
    const da = due(a.project);
    const db = due(b.project);
    return da === db ? 0 : da < db ? -1 : 1;
  };
  return rows.sort(
    sort === "late"
      ? (a, b) => byDue(a, b) || b.lateTasks - a.lateTasks
      : (a, b) => progress(a.project) - progress(b.project) || byDue(a, b),
  );
}

// ------------------------------------------------------------------ reassigning

/** Who is going on each callout, by project id. Only callouts are listed. */
export function calloutCrews(data: Pick<ShopBoardData, "projects">): Map<string, string[]> {
  return new Map(data.projects.filter((p) => p.is_callout).map((p) => [p.id, p.callout_crew ?? []]));
}

/**
 * Whether a task may go to this person (reassign_task checks the same rule): someone in the task's
 * team; with no team, someone going on the callout, or anyone for a workshop project.
 */
export function canTake(task: BoardTask, person: BoardPerson, teamIds: Set<string>, crews: Map<string, string[]>): boolean {
  if (person.id === task.assigned_to) return false;
  const team = teamOf(task, teamIds);
  if (team) return person.teams.includes(team);
  const crew = crews.get(task.job_id);
  return !crew || crew.includes(person.id);
}

/** Who a task can go to, least busy first. */
export function reassignChoices(task: BoardTask, data: ShopBoardData): { person: BoardPerson; hours: number }[] {
  const { teamIds, crews } = lookups(data);
  return data.people
    .filter((p) => canTake(task, p, teamIds, crews))
    .map((person) => ({ person, hours: personLoad(person.id, data.tasks).hours }))
    .sort((a, b) => a.hours - b.hours || a.person.name.localeCompare(b.person.name));
}

// ------------------------------------------------------------------ words

/** "3 days late", "Due today", "Due tomorrow", "Due in 5 days". */
export function dueText(due: string | null, now: Date): string {
  if (!due) return "No due date";
  const [y, m, d] = due.slice(0, 10).split("-").map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return days === -1 ? "1 day late" : `${-days} days late`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

/** "since 08:12", or "since yesterday 16:40" / "since Mon 16:40" for a timer started before today. */
export function timerSince(startedAt: string, now: Date): string {
  const start = new Date(startedAt);
  const time = start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = Math.round((day(now) - day(start)) / 86_400_000);
  if (daysAgo <= 0) return `since ${time}`;
  if (daysAgo === 1) return `since yesterday ${time}`;
  return `since ${start.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${time}`;
}
