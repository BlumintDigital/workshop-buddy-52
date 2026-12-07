import { clientStages } from "@/lib/projects";
import { cn } from "@/lib/utils";

export type Stage = { key: string; label: string; statuses: string[] };

/**
 * Where the project is, as a strip of stage tiles like Today's "Where the work is": done stages carry a
 * full brand bar, the current one is highlighted, the ones ahead are hatched. By default the stages are
 * the client's (the same as the status pill and the emails, "Received" to "Collected or delivered"; a
 * callout ends at "Signed off"); the team's page passes its own. A cancelled project shows one line.
 */
export default function StageTracker({ status, dates, callout, stages: given }: { status: string; dates?: Partial<Record<string, string>>; callout?: boolean; stages?: Stage[] }) {
  if (status === "cancelled") {
    return <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">This project was closed.</p>;
  }
  const stages = given ?? clientStages(callout);
  const current = stages.findIndex((s) => s.statuses.includes(status));

  return (
    <ol className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-2" aria-label="Project progress">
      {stages.map((stage, i) => {
        const done = i < current || (i === current && stage.key === "shipped");
        const active = i === current && !done;
        return (
          <li
            key={stage.key}
            className={cn("flex min-w-0 flex-col gap-2 rounded-2xl px-3 pb-3 pt-2.5", active ? "bg-glow-panel text-glow-panel-foreground" : "bg-surface")}
            aria-current={active ? "step" : undefined}
          >
            <span className={cn("text-[13px] leading-tight", active ? "font-semibold" : done ? "text-foreground" : "text-muted-foreground")}>
              {stage.label}
              {dates?.[stage.key] && <span className={cn("block text-xs", !active && "text-muted-foreground")}>{dates[stage.key]}</span>}
              <span className="sr-only">{done ? " (done)" : active ? " (current)" : ""}</span>
            </span>
            <span aria-hidden className="mt-auto block h-2 overflow-hidden rounded-full bg-hatch">
              {(done || active) && <span className={cn("block h-full rounded-full", done ? "w-full bg-primary" : "w-1/2 bg-glow-panel-foreground")} />}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
