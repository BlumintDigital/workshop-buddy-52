import { describe, expect, it } from "vitest";
import {
  buildPeopleView,
  buildProjectsView,
  countTasks,
  dueText,
  isStaleTimer,
  isStuck,
  loadTone,
  personLoad,
  reassignChoices,
  tasksInScope,
  timerSince,
  visibleTasks,
  workingDaysBetween,
  type BoardFilters,
  type BoardProject,
  type BoardTask,
  type BoardTimer,
  type ShopBoardData,
} from "@/lib/shopBoard";

// Friday 4 December 2026, mid-afternoon.
const NOW = new Date(2026, 11, 4, 15, 0);
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const task = (over: Partial<BoardTask>): BoardTask => ({
  id: "t",
  title: "Task",
  status: "pending",
  assigned_to: null,
  department_id: null,
  due_date: null,
  estimated_hours: null,
  job_id: "j1",
  job_ref: "EDL-1",
  job_title: "Gearbox",
  job_status: "in_progress",
  job_stage_since: daysAgo(1),
  last_activity_at: daysAgo(0),
  timer_started_at: null,
  parts_waiting: 0,
  ...over,
});

const project = (over: Partial<BoardProject>): BoardProject => ({
  id: "j1",
  ref: "EDL-1",
  title: "Gearbox",
  status: "in_progress",
  client: "Harlow Plant Hire",
  due_date: null,
  stage_since: daysAgo(1),
  tasks_done: 0,
  tasks_total: 0,
  ...over,
});

const timer = (over: Partial<BoardTimer>): BoardTimer => ({
  user_id: "u1",
  task_id: "t1",
  task_title: "Strip",
  task_status: "in_progress",
  job_id: "j1",
  job_ref: "EDL-1",
  job_status: "in_progress",
  started_at: "2026-11-30T08:12:00Z",
  ...over,
});

const data: ShopBoardData = {
  people: [
    { id: "u1", name: "Tom", teams: ["mach"] },
    { id: "u2", name: "Amy", teams: ["mach"] },
    { id: "u3", name: "Bea", teams: ["mach"] },
    { id: "u4", name: "Cal", teams: [] },
  ],
  teams: [
    { id: "mach", name: "Machining" },
    { id: "elec", name: "Electrical" },
  ],
  projects: [
    project({ id: "j1", ref: "EDL-1", due_date: "2026-12-01", tasks_done: 1, tasks_total: 5 }),
    project({ id: "j2", ref: "EDL-2", title: "Forklift", client: "Avon Lift Trucks", due_date: "2026-12-10", tasks_done: 3, tasks_total: 4 }),
    project({ id: "j3", ref: "EDL-3", title: "Roller", status: "review", stage_since: daysAgo(9), tasks_done: 2, tasks_total: 2 }),
  ],
  tasks: [
    task({ id: "t1", assigned_to: "u1", department_id: "mach", estimated_hours: 30, due_date: "2026-12-01", timer_started_at: daysAgo(0.1), status: "in_progress" }),
    task({ id: "t2", assigned_to: "u1", department_id: "mach", estimated_hours: 8 }),
    task({ id: "t3", assigned_to: "u2", department_id: "mach", estimated_hours: null, parts_waiting: 2 }),
    task({ id: "t4", department_id: "mach", due_date: "2026-12-01" }),
    task({ id: "t5", department_id: "elec", job_id: "j2", job_ref: "EDL-2", job_title: "Forklift" }),
    task({ id: "t6", department_id: "gone", job_id: "j2", job_ref: "EDL-2", job_title: "Forklift" }),
  ],
  timers: [timer({})],
};

const none: BoardFilters = { show: null, q: "", team: "all" };

describe("workshop board: counts", () => {
  it("counts late, stuck, timers, nobody and parts", () => {
    const c = countTasks(data.tasks, NOW);
    expect(c.late).toBe(2);
    expect(c.timer).toBe(1);
    expect(c.nobody).toBe(3);
    expect(c.parts).toBe(1);
    expect(c.stuck).toBe(0);
    expect(c.left_on).toBe(0);
  });

  it("counts a timer running over 10 hours as left on", () => {
    expect(countTasks([task({ timer_started_at: daysAgo(1) })], NOW).left_on).toBe(1);
  });

  it("calls a task stuck when its project sat in one stage over 7 days", () => {
    expect(isStuck(task({ job_stage_since: daysAgo(8) }), NOW)).toBe(true);
    expect(isStuck(task({ job_stage_since: daysAgo(6) }), NOW)).toBe(false);
  });

  it("calls a paused task stuck after 2 working days with nothing done", () => {
    // Wednesday 2 Dec to Friday 4 Dec is 2 working days.
    expect(isStuck(task({ status: "in_progress", last_activity_at: daysAgo(2) }), NOW)).toBe(true);
    expect(isStuck(task({ status: "in_progress", last_activity_at: daysAgo(1) }), NOW)).toBe(false);
    // On a timer, or not started, isn't stuck.
    expect(isStuck(task({ status: "in_progress", last_activity_at: daysAgo(5), timer_started_at: daysAgo(0.1) }), NOW)).toBe(false);
    expect(isStuck(task({ status: "pending", last_activity_at: daysAgo(5) }), NOW)).toBe(false);
  });

  it("skips weekends when counting working days", () => {
    // Friday 27 Nov 17:00 to Monday 30 Nov 18:00 is one working day; to Monday 09:00 is none yet.
    expect(workingDaysBetween(new Date(2026, 10, 27, 17), new Date(2026, 10, 30, 18))).toBe(1);
    expect(workingDaysBetween(new Date(2026, 10, 27, 17), new Date(2026, 10, 30, 9))).toBe(0);
    expect(workingDaysBetween(NOW, NOW)).toBe(0);
  });
});

describe("workshop board: filters", () => {
  it("narrows by count, team and search", () => {
    expect(visibleTasks(data, { ...none, show: "late" }, NOW).map((t) => t.id)).toEqual(["t1", "t4"]);
    expect(tasksInScope(data, { q: "", team: "elec" }).map((t) => t.id)).toEqual(["t5"]);
    // A task for a deleted team counts as no team.
    expect(tasksInScope(data, { q: "", team: "none" }).map((t) => t.id)).toEqual(["t6"]);
    // Search covers the person, project number, project name and client.
    expect(tasksInScope(data, { q: "tom", team: "all" }).map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(tasksInScope(data, { q: "edl-2", team: "all" }).map((t) => t.id)).toEqual(["t5", "t6"]);
    expect(tasksInScope(data, { q: "avon", team: "all" }).map((t) => t.id)).toEqual(["t5", "t6"]);
  });
});

describe("workshop board: load", () => {
  it("adds estimated hours, counting a task with no estimate as 1 hour", () => {
    expect(personLoad("u1", data.tasks)).toEqual({ hours: 38, tasks: 2, noEstimate: 0 });
    expect(personLoad("u2", data.tasks)).toEqual({ hours: 1, tasks: 1, noEstimate: 1 });
  });

  it("colours load against a 37.5 hour week", () => {
    expect(loadTone(30)).toBe("ok");
    expect(loadTone(31)).toBe("warn");
    expect(loadTone(45)).toBe("warn");
    expect(loadTone(46)).toBe("over");
  });
});

describe("workshop board: People view", () => {
  it("groups people by team, busiest first and free people last, with each team's queue", () => {
    const groups = buildPeopleView(data, none, "busiest", NOW);
    expect(groups.map((g) => g.name)).toEqual(["Machining", "Electrical", "No team"]);
    const mach = groups[0];
    expect(mach.people.map((p) => p.person.name)).toEqual(["Tom", "Amy", "Bea"]);
    expect(mach.queue.map((t) => t.id)).toEqual(["t4"]);
    expect(mach.openHours).toBe(39);
    expect(mach.lateCount).toBe(1);
    expect(mach.people[0].timer?.id).toBe("t1");
    // Electrical has nobody, but work waiting; No team has Cal and a task for a deleted team.
    expect(groups[1].people).toEqual([]);
    expect(groups[2].people.map((p) => p.person.name)).toEqual(["Cal"]);
    expect(groups[2].queue.map((t) => t.id)).toEqual(["t6"]);
  });

  it("shows only people and queues with matching work when a count is picked", () => {
    const groups = buildPeopleView(data, { ...none, show: "parts" }, "busiest", NOW);
    expect(groups.map((g) => [g.name, g.people.map((p) => p.person.name), g.queue.length])).toEqual([["Machining", ["Amy"], 0]]);
  });

  it("finds a person by name even with nothing matching in their work", () => {
    const groups = buildPeopleView(data, { ...none, q: "bea" }, "name", NOW);
    expect(groups.flatMap((g) => g.people.map((p) => p.person.name))).toEqual(["Bea"]);
  });
});

describe("workshop board: Projects view", () => {
  it("lists every open project, most late first", () => {
    const rows = buildProjectsView(data, none, "late", NOW);
    expect(rows.map((r) => r.project.ref)).toEqual(["EDL-1", "EDL-2", "EDL-3"]);
    expect(rows[0].people).toEqual(["u1", "u2", null]);
    expect(rows[0].lateTasks).toBe(2);
    expect(rows[2].stuck).toBe(true);
  });

  it("sorts least done first", () => {
    expect(buildProjectsView(data, none, "progress", NOW).map((r) => r.project.ref)).toEqual(["EDL-1", "EDL-2", "EDL-3"]);
  });

  it("keeps a stuck project with no open tasks when filtering by Stuck", () => {
    expect(buildProjectsView(data, { ...none, show: "stuck" }, "late", NOW).map((r) => r.project.ref)).toEqual(["EDL-3"]);
  });
});

describe("workshop board: reassigning", () => {
  it("offers the task's team, least busy first, without whoever has it", () => {
    expect(reassignChoices(data.tasks[0], data).map((c) => c.person.name)).toEqual(["Bea", "Amy"]);
  });

  it("offers only the callout crew for a callout task with no team", () => {
    const callout: ShopBoardData = {
      ...data,
      projects: [...data.projects, project({ id: "c1", ref: "EDL-9", is_callout: true, callout_crew: ["u4", "u2"] })],
      tasks: [task({ id: "c-t1", job_id: "c1", assigned_to: "u4" })],
    };
    expect(reassignChoices(callout.tasks[0], callout).map((c) => c.person.name)).toEqual(["Amy"]);
  });

  it("offers everyone for a task with no team", () => {
    expect(reassignChoices(data.tasks[5], data).map((c) => c.person.name)).toEqual(["Bea", "Cal", "Amy", "Tom"]);
  });
});

describe("workshop board: words", () => {
  it("says how late or how soon", () => {
    expect(dueText("2026-12-01", NOW)).toBe("3 days late");
    expect(dueText("2026-12-03", NOW)).toBe("1 day late");
    expect(dueText("2026-12-04", NOW)).toBe("Due today");
    expect(dueText("2026-12-05", NOW)).toBe("Due tomorrow");
    expect(dueText("2026-12-10", NOW)).toBe("Due in 6 days");
    expect(dueText(null, NOW)).toBe("No due date");
  });

  it("flags timers left on finished tasks or closed projects", () => {
    expect(isStaleTimer(timer({}))).toBe(false);
    expect(isStaleTimer(timer({ task_status: "completed" }))).toBe(true);
    expect(isStaleTimer(timer({ job_status: "cancelled" }))).toBe(true);
  });

  it("says when a timer started, in words", () => {
    const now = new Date(2026, 10, 30, 14, 0);
    expect(timerSince(new Date(2026, 10, 30, 8, 12).toISOString(), now)).toBe("since 08:12");
    expect(timerSince(new Date(2026, 10, 29, 16, 40).toISOString(), now)).toBe("since yesterday 16:40");
    expect(timerSince(new Date(2026, 10, 23, 16, 40).toISOString(), now)).toBe("since Mon 23 Nov 16:40");
  });
});
