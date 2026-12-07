import { cn } from "@/lib/utils";

interface StepTrackerProps {
  steps: string[];
  /** Index of the current step; steps before it are done. */
  current: number;
  className?: string;
}

/**
 * Horizontal progress through a fixed sequence of named steps, e.g. a job's lifecycle. Done steps are
 * filled, the current one is ringed, steps not reached yet are hatched. Underneath, one line names the
 * current and next step, since six labels can't fit side by side on a phone or a half-width card.
 */
export function StepTracker({ steps, current, className }: StepTrackerProps) {
  const cols = { gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` };
  return (
    <div className={cn("space-y-2", className)}>
      <ol className="grid gap-1" style={cols}>
        {steps.map((step, i) => (
          <li
            key={step}
            aria-current={i === current ? "step" : undefined}
            className={cn(
              "h-2 rounded-full",
              i < current ? "bg-primary" : i === current ? "bg-glow ring-2 ring-inset ring-primary" : "bg-hatch",
            )}
          >
            <span className="sr-only">
              {step}
              {i < current ? " (done)" : i === current ? " (current)" : ""}
            </span>
          </li>
        ))}
      </ol>
      <p aria-hidden className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{steps[current]}</span>
        {steps[current + 1] && <span className="truncate">Next: {steps[current + 1]}</span>}
      </p>
    </div>
  );
}
