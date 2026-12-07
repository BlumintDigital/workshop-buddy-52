import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * plain: white card on the canvas, no border or shadow. ink: the near-black hero card. glow: the pale
 * brand card (a dark brand tint in the dark theme). ink and glow re-point --muted-foreground and --border
 * so muted text and rules inside them stay readable without per-child classes.
 */
const TONE = {
  plain: "bg-card text-card-foreground",
  ink: "bg-ink text-ink-foreground [--muted-foreground:var(--ink-muted)] [--border:144_7%_22%]",
  glow: "bg-glow-panel text-glow-panel-foreground [--muted-foreground:var(--glow-panel-foreground)] [--border:var(--glow-panel-foreground)_/_0.15]",
} as const;

export type PanelTone = keyof typeof TONE;

interface PanelProps {
  title: ReactNode;
  /** One muted line under the title saying what the card shows. */
  description?: ReactNode;
  /** Optional link in the header, e.g. "View all jobs". */
  link?: { label: string; to: string };
  /** "text" (default) shows the link's label; "icon" shows a round ↗ button named by the label. */
  linkStyle?: "text" | "icon";
  actions?: ReactNode;
  /** Optional icon chip before the title. */
  icon?: ReactNode;
  /** Optional small badge after the title, e.g. a count. */
  badge?: ReactNode;
  /** Optional footer row under the body, e.g. "Showing 5 of 23" and a link. */
  footer?: ReactNode;
  /** Draw a rule under the header. Off for cards whose body is a figure or a chart rather than a list. */
  divided?: boolean;
  tone?: PanelTone;
  className?: string;
  children: ReactNode;
}

/**
 * Round ↗ button that opens the list behind a card. 36px circle with a 44px hit area; `label` is its
 * accessible name, e.g. "View all projects".
 */
export function GoLink({ to, label, className }: { to: string; label: string; className?: string }) {
  return (
    <Link
      to={to}
      aria-label={label}
      title={label}
      className={cn(
        "relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-current hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring after:absolute after:-inset-1 after:content-['']",
        className,
      )}
    >
      <ArrowUpRight className="h-4 w-4" aria-hidden />
    </Link>
  );
}

/**
 * Dashboard card with a title, an optional one-line description and a header link. `icon`, `badge` and
 * `footer` are optional and leave the card exactly as before when unset.
 */
export function Panel({
  title,
  description,
  link,
  linkStyle = "text",
  actions,
  icon,
  badge,
  footer,
  divided = true,
  tone = "plain",
  className,
  children,
}: PanelProps) {
  return (
    <section className={cn("min-w-0 rounded-3xl", TONE[tone], className)}>
      <header className={cn("flex min-h-[56px] items-start justify-between gap-3 px-5 pb-3 pt-5", divided && "border-b")}>
        <div className="flex min-w-0 items-start gap-3">
          {icon}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 font-sans text-base font-semibold leading-6 tracking-normal">{title}</h2>
              {/* Outside the heading, so the heading's name stays just the title. */}
              {badge}
            </div>
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
        <div className="-my-2.5 flex shrink-0 items-center gap-2">
          {actions}
          {link && linkStyle === "icon" && <GoLink to={link.to} label={link.label} className="my-1" />}
          {link && linkStyle === "text" && (
            <Link
              to={link.to}
              className={cn(
                "inline-flex min-h-[44px] items-center rounded-md text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tone === "plain" ? "text-primary" : "text-current",
              )}
            >
              {link.label}
            </Link>
          )}
        </div>
      </header>
      {children}
      {footer && (
        <footer className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-5 py-2.5 text-sm text-muted-foreground">
          {footer}
        </footer>
      )}
    </section>
  );
}
