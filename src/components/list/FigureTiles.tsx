import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface Figure {
  label: string;
  value: ReactNode;
  /** One short line under the figure, e.g. "2 past due". */
  note?: ReactNode;
  /** "warning" turns the tile amber, as a problem stage does on Today's strip. */
  tone?: "plain" | "warning";
  /** Filled share of a hatched bar (0–1), e.g. a stage's share of the open work. */
  meter?: number;
}

/**
 * A row of small figure tiles above a list, in the look of Today's stage strip: a muted label, one big
 * wide number, an optional note and hatched bar. Read-only; the list's filter pills do the filtering.
 */
export function FigureTiles({ figures, label, className }: { figures: Figure[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={cn("grid grid-cols-2 gap-2.5 sm:gap-3", figures.length >= 4 ? "lg:grid-cols-4" : "sm:grid-cols-3", className)}>
      {figures.map((f) => (
        <li
          key={f.label}
          className={cn(
            "flex min-h-[104px] min-w-0 flex-col gap-0.5 rounded-2xl px-4 pb-3.5 pt-3.5",
            f.tone === "warning" ? "bg-warning-soft" : "bg-card",
          )}
        >
          <span className="text-[13px] text-muted-foreground">{f.label}</span>
          <span className="font-wide text-[32px] leading-[1.05] sm:text-[36px]">{f.value}</span>
          {f.note && <span className={cn("mb-2 text-xs font-semibold", f.tone === "warning" ? "text-warning" : "text-muted-foreground")}>{f.note}</span>}
          {f.meter != null && (
            <span aria-hidden className="mt-auto block h-2 overflow-hidden rounded-full bg-hatch">
              <span className={cn("block h-full rounded-full", f.tone === "warning" ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(1, Math.max(0, f.meter)) * 100}%` }} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
