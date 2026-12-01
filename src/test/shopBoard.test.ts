import { describe, expect, it } from "vitest";
import { buildShopBoard, isStaleTimer, timerSince, type BoardTask, type BoardTimer, type ShopBoardData } from "@/lib/shopBoard";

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
  timer_started_at: null,
  parts_waiting: 0,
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
    { id: "u2", name: "Amy", teams: [] },
    { id: "u3", name: "Bea", teams: [] },
  ],
  teams: [
    { id: "mach", name: "Machining" },
    { id: "elec", name: "Electrical" },
  ],
  tasks: [
    task({ id: "t1", assigned_to: "u1", estimated_hours: 3 }),
    task({ id: "t2", assigned_to: "u2", estimated_hours: 2 }),
    task({ id: "t3", assigned_to: "u2", estimated_hours: null }),
    task({ id: "t4", department_id: "elec" }),
    task({ id: "t5", department_id: "mach" }),
    task({ id: "t6", department_id: "mach" }),
    task({ id: "t7", department_id: "gone" }),
  ],
  timers: [timer({})],
};

describe("workshop board", () => {
  const board = buildShopBoard(data);

  it("puts people on a timer first, then the busiest", () => {
    expect(board.people.map((p) => p.person.name)).toEqual(["Tom", "Amy", "Bea"]);
    expect(board.people[0].timer?.task_id).toBe("t1");
  });

  it("adds up each person's tasks and estimated hours left", () => {
    const amy = board.people.find((p) => p.person.id === "u2")!;
    expect(amy.tasks.map((t) => t.id)).toEqual(["t2", "t3"]);
    expect(amy.hoursLeft).toBe(2);
  });

  it("groups unassigned work by team, busiest first, with no team last", () => {
    expect(board.queues.map((q) => [q.name, q.tasks.length])).toEqual([
      ["Machining", 2],
      ["Electrical", 1],
      ["No team", 1],
    ]);
    expect(board.unassigned).toBe(4);
  });

  it("names whoever is on each timer", () => {
    expect(board.timers[0].name).toBe("Tom");
    expect(buildShopBoard({ ...data, people: [] }).timers[0].name).toBe("Someone");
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
