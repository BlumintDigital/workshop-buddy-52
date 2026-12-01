/**
 * Which projects have work on them. My day, the nav badge and the timer agree on this.
 * Keep in step with start_task_timer, which refuses closed, ready-to-ship and shipped projects.
 */

/** Still being assessed: tasks here are diagnosis, before the client approves the work. */
export const ASSESSMENT_STAGES = ["received", "evaluation", "quote"] as const;

/** Every stage whose open tasks can be worked on and timed. */
export const WORK_STAGES = [...ASSESSMENT_STAGES, "pending", "in_progress", "review"] as const;

export const isWorkStage = (status: string | null | undefined) => (WORK_STAGES as readonly string[]).includes(status ?? "");
export const isAssessmentStage = (status: string | null | undefined) => (ASSESSMENT_STAGES as readonly string[]).includes(status ?? "");
