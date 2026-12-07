import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  /** Icon in the dashed circle; a tray by default. */
  icon?: LucideIcon;
}

/** Says what is missing and offers the next step, as on Today: a dashed round icon, one bold line, then what to do. */
export function EmptyState({ title, description, action, icon: Icon = Inbox }: EmptyStateProps) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-1">
      <span aria-hidden className="mb-2 flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 text-muted-foreground">
        <Icon className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      {action && <div className="pt-3">{action}</div>}
    </div>
  );
}
