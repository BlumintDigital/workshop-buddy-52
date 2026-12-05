import { isReservedTaskTitle } from "@/lib/taskTitles";

/**
 * Quality-check rules the Pass dialog shows before the server enforces them
 * (public.quality_check). Keep in step with it.
 */

/** Open tasks Pass would close. Stage-named leftovers ("Quality check") don't count. */
export function openWorkTasks<T extends { title: string; status: string }>(tasks: T[]): T[] {
  return tasks.filter((t) => t.status !== "completed" && !isReservedTaskTitle(t.title));
}

/** Checklist items not yet ticked. */
export const unticked = (checklist: string[], ticked: string[]) => checklist.filter((item) => !ticked.includes(item));

/** Did this person work on the project: marked a task done or was given a task, or logged time on it? */
export const didWorkOn = (
  userId: string | undefined,
  tasks: { completed_by?: string | null; assigned_to?: string | null }[],
  loggedTime = false,
) => !!userId && (loggedTime || tasks.some((t) => t.completed_by === userId || t.assigned_to === userId));

/** One checklist item per line: trimmed, blanks and repeats dropped, at most 30. */
export function parseChecklist(text: string): string[] {
  const items = text
    .split("\n")
    .map((l) => l.trim().slice(0, 200))
    .filter(Boolean);
  return [...new Set(items)].slice(0, 30);
}
