import type { ReactNode } from "react";

interface PageBarProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

/** Page header as on Today: a big wide title, one muted line under it, pill actions on the right. */
export function PageBar({ title, subtitle, actions }: PageBarProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
      <div className="min-w-0">
        <h1 className="font-wide break-words text-[32px] leading-none sm:text-[40px] lg:text-[44px]">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
