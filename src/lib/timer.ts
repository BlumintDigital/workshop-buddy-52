/**
 * Timer maths for My day. The server logs the time (public._stop_task_timer);
 * these mirror its rules so the screen shows what will be logged.
 */

/** The most one time entry can hold. */
const MAX_MINUTES = 24 * 60;

/** Milliseconds since the timer started; 0 with no start, a bad date or a clock behind the server. */
export function elapsedMs(startedAt: string | null | undefined, now: number): number {
  if (!startedAt) return 0;
  const start = Date.parse(startedAt);
  return Number.isFinite(start) ? Math.max(0, now - start) : 0;
}

/** Whole minutes a stop would log: rounded to the nearest minute, capped at 24 hours. */
export function minutesToLog(startedAt: string | null | undefined, stoppedAt: number): number {
  return Math.min(Math.round(elapsedMs(startedAt, stoppedAt) / 60_000), MAX_MINUTES);
}

/** A timer running longer than a working day was probably left on by mistake. */
export const FORGOTTEN_AFTER_MS = 10 * 3_600_000;
export const isForgotten = (startedAt: string | null | undefined, now: number) => elapsedMs(startedAt, now) > FORGOTTEN_AFTER_MS;

/** Running time for display: "4:07" under an hour, "1:04:07" after. */
export function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Logged time in words: "45 min", "1 h 5 min", "2 h". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Where a time entry came from, read from the note the server writes. */
export type TimeSource = "timer" | "handoff" | "typed";
export function timeSource(note: string | null | undefined): TimeSource {
  if (note?.startsWith("Timer")) return "timer";
  if (note === "Logged at handoff") return "handoff";
  return "typed";
}

/** "2.5 h logged of 4 h estimated" for planners; "You've logged 2.5 h" for everyone else (they only see their own time). */
export function loggedLabel(hours: number | undefined, estimated: number | null, everyone: boolean): string {
  const est = estimated != null ? `${estimated} h estimated` : "";
  if (!hours) return est;
  if (!everyone) return est ? `You've logged ${hours} h · ${est}` : `You've logged ${hours} h`;
  return est ? `${hours} h logged of ${estimated} h estimated` : `${hours} h logged`;
}

/** Hours logged per task id, to 2 decimals. Entries without a task are left out. */
export function hoursByTask(entries: { task_id: string | null; hours: number | string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) {
    if (!e.task_id) continue;
    out[e.task_id] = Math.round(((out[e.task_id] ?? 0) + Number(e.hours)) * 100) / 100;
  }
  return out;
}
