import { OPEN_PROJECT_STATUSES } from "@/lib/projects";

/**
 * The workshop board (audit SF5): shapes what public.shop_board() returns into
 * the three things a planner looks for. Who has what and how loaded they are,
 * who is on a timer right now, and team work nobody has taken yet.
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
  timer_started_at: string | null;
  parts_waiting: number;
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

export type ShopBoardData = { tasks: BoardTask[]; timers: BoardTimer[]; people: BoardPerson[]; teams: BoardTeam[] };

export type PersonLoad = {
  person: BoardPerson;
  tasks: BoardTask[];
  /** Estimated hours left on their open tasks. */
  hoursLeft: number;
  timer: BoardTimer | null;
};

export type TeamQueue = { teamId: string | null; name: string; tasks: BoardTask[] };

export type ShopBoard = { people: PersonLoad[]; queues: TeamQueue[]; timers: (BoardTimer & { name: string })[]; unassigned: number };

const LIVE_STAGES = new Set<string>(OPEN_PROJECT_STATUSES);

/** A timer is stale when its task is handed off or its project has closed or moved on. */
export const isStaleTimer = (t: BoardTimer) => t.task_status === "completed" || !LIVE_STAGES.has(t.job_status);

export function buildShopBoard(data: ShopBoardData): ShopBoard {
  const name = new Map(data.people.map((p) => [p.id, p.name]));
  const timerOf = new Map(data.timers.map((t) => [t.user_id, t]));

  const people = data.people
    .map((person) => {
      const tasks = data.tasks.filter((t) => t.assigned_to === person.id);
      return {
        person,
        tasks,
        hoursLeft: tasks.reduce((sum, t) => sum + (Number(t.estimated_hours) || 0), 0),
        timer: timerOf.get(person.id) ?? null,
      };
    })
    // On a timer first, then the busiest, then by name.
    .sort((a, b) => Number(!!b.timer) - Number(!!a.timer) || b.tasks.length - a.tasks.length || a.person.name.localeCompare(b.person.name));

  const teamName = new Map(data.teams.map((t) => [t.id, t.name]));
  const waiting = data.tasks.filter((t) => !t.assigned_to);
  const byTeam = new Map<string | null, BoardTask[]>();
  for (const t of waiting) {
    // A task for a team that has since been deleted counts as no team.
    const key = t.department_id && teamName.has(t.department_id) ? t.department_id : null;
    byTeam.set(key, [...(byTeam.get(key) ?? []), t]);
  }
  const queues = [...byTeam.entries()]
    .map(([teamId, tasks]) => ({ teamId, name: teamId ? teamName.get(teamId)! : "No team", tasks }))
    .sort((a, b) => Number(a.teamId === null) - Number(b.teamId === null) || b.tasks.length - a.tasks.length || a.name.localeCompare(b.name));

  return {
    people,
    queues,
    timers: data.timers.map((t) => ({ ...t, name: name.get(t.user_id) ?? "Someone" })),
    unassigned: waiting.length,
  };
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
