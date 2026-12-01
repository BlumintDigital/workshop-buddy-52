import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import { Area, AreaChart } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

export type Figure = {
  label: string;
  value: string;
  /** Icon shown in the tinted chip at the top right of the card. */
  icon?: LucideIcon;
  /** A change against a stated baseline, e.g. "12% vs October". The arrow and the words carry the direction. */
  delta?: { text: string; direction: "up" | "down"; tone: "good" | "bad" };
  /** Context line under the value. */
  detail?: string;
  detailTone?: "default" | "good" | "bad";
  /** A small chart drawn from the same data as the figure. Decorative: the value and detail say it in words. */
  chart?: ReactNode;
  to: string;
};

const DETAIL_TONE = {
  default: "text-muted-foreground",
  good: "text-success",
  bad: "text-destructive",
};

/** Soft tinted badge, as in shadcnstudio's statistics cards: arrow, then the change in words. */
const DELTA_TONE = {
  good: "bg-success-soft text-success",
  bad: "bg-destructive-soft text-destructive",
};

const COLUMNS: Record<number, string> = { 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5" };

/** A change against a baseline, as a small tinted badge with a trend arrow. */
export function TrendBadge({ text, direction, tone, className }: NonNullable<Figure["delta"]> & { className?: string }) {
  const Icon = direction === "down" ? TrendingDown : TrendingUp;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums",
        DELTA_TONE[tone],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {text}
    </span>
  );
}

/** Square tinted chip holding an icon, the shadcnstudio card motif. */
export function IconChip({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary", className)}>
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

/**
 * The headline figures, one statistics card each, every card opening the list behind it. Two per row on
 * phones; an odd last figure takes the full width so the row never ends in a gap.
 */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <section aria-label="Figures" className={cn("grid grid-cols-2 gap-3 sm:gap-4 lg:gap-6", COLUMNS[items.length] ?? "lg:grid-cols-4")}>
      {items.map((f, i) => (
        <Link
          key={f.label}
          to={f.to}
          className={cn(
            "group relative flex min-h-[148px] min-w-0 flex-col rounded-xl border bg-card p-4 text-card-foreground shadow-sm transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5",
            items.length % 2 === 1 && i === items.length - 1 && "col-span-2 lg:col-span-1",
          )}
        >
          <span className="flex items-start justify-between gap-2">
            <span className="min-w-0 pt-1 text-sm font-medium text-muted-foreground">{f.label}</span>
            {f.icon ? (
              <IconChip icon={f.icon} className="transition-colors group-hover:bg-primary group-hover:text-primary-foreground" />
            ) : (
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            )}
          </span>
          <span className="mt-3 truncate text-2xl font-semibold leading-tight tabular-nums tracking-tight sm:text-[1.75rem]">{f.value}</span>
          {f.chart && (
            <span className="mt-2 block h-8" aria-hidden>
              {f.chart}
            </span>
          )}
          <span className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 text-xs">
            {f.delta && <TrendBadge {...f.delta} />}
            {f.detail && <span className={cn("min-w-0", DETAIL_TONE[f.detailTone ?? "default"])}>{f.detail}</span>}
          </span>
        </Link>
      ))}
    </section>
  );
}

const sparkConfig = { value: { label: "Paid", color: "hsl(var(--primary))" } } satisfies ChartConfig;

/**
 * Sparkline for a figure card, drawn from a real series (oldest first). Decorative: the card's value and
 * badge say the same thing in words.
 */
export function Sparkline({ values, id }: { values: number[]; id: string }) {
  const data = values.map((value, i) => ({ i, value }));
  return (
    <ChartContainer config={sparkConfig} className="aspect-auto h-full w-full">
      <AreaChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
        <defs>
          <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={2}
          fill={`url(#spark-${id})`}
          isAnimationActive={false}
          dot={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

/** Tiny bar chart for a figure card: the last bar is the current period. Zero periods keep a hairline stub. */
export function MiniBars({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const last = values.length - 1;
  return (
    <span className="flex h-full items-end gap-1">
      {values.map((v, i) => (
        <span
          key={i}
          className={cn("flex-1 rounded-[2px]", i === last ? "bg-primary" : v > 0 ? "bg-primary/30" : "bg-border")}
          style={{ height: v > 0 ? `${Math.max(12, (v / max) * 100)}%` : "2px" }}
        />
      ))}
    </span>
  );
}

/** Tiny split bar for a figure card: how much of the whole is the part, e.g. overdue within unpaid. */
export function MiniSplit({ part, whole }: { part: number; whole: number }) {
  const pct = whole > 0 ? Math.min(100, (part / whole) * 100) : 0;
  return (
    <span className="flex h-full flex-col justify-end">
      <span className="flex h-2 overflow-hidden rounded-full bg-primary/25">
        <span className="h-full bg-destructive" style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}
