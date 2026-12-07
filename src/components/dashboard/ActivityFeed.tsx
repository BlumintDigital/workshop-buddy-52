import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistanceToNow } from "date-fns";
import {
  CalendarDays,
  History,
  ListChecks,
  Package,
  Receipt,
  ShieldCheck,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Panel } from "./Panel";
import { StatusPill, type StatusTone } from "./StatusPill";
import { useFeature } from "@/hooks/useFeatureFlags";
import { useVisibleInterval } from "@/hooks/useVisibleInterval";

type LogEntry = {
  id: string;
  action: string;
  table_name: string;
  summary: string | null;
  created_at: string;
};

const ACTION_LABEL: Record<string, string> = { created: "Created", updated: "Updated", deleted: "Deleted" };

const ACTION_TONE: Record<string, StatusTone> = { created: "success", updated: "info", deleted: "danger" };

const TABLE_ICON: Record<string, LucideIcon> = {
  jobs: Wrench,
  appointments: CalendarDays,
  invoices: Receipt,
  inventory_items: Package,
  profiles: UserRound,
  user_roles: ShieldCheck,
  job_tasks: ListChecks,
};

const tableLabels: Record<string, string> = {
  jobs: "Projects",
  appointments: "Appointments",
  invoices: "Invoices",
  inventory_items: "Inventory",
  profiles: "Profiles",
  user_roles: "Roles",
  job_tasks: "Tasks",
};

export function ActivityFeed() {
  const appointmentsEnabled = useFeature("appointments");
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchEntries = useCallback(async () => {
    const { data } = await supabase
      .from("activity_logs")
      .select("id, action, table_name, summary, created_at")
      .order("created_at", { ascending: false })
      .limit(5);
    setEntries((data || []).filter((entry) => appointmentsEnabled || entry.table_name !== "appointments"));
    setLoading(false);
  }, [appointmentsEnabled]);

  useEffect(() => {
    void fetchEntries();
  }, [fetchEntries]);

  // activity_logs isn't in the realtime publication, so poll: once a minute, and only while visible.
  useVisibleInterval(() => void fetchEntries(), 60_000);

  return (
    <Panel
      title="Recent activity"
      description="The last five changes across the workshop"
      link={{ label: "View all activity", to: "/admin/activity-logs" }}
      linkStyle="icon"
      divided={false}
      className="h-full"
    >
      {loading ? (
        <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading activity">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <p className="px-5 py-5 text-sm text-muted-foreground">No activity yet. Changes to projects, invoices and stock show here.</p>
      ) : (
        <ol className="px-5 py-4">
          {entries.map((e, i) => {
            const Icon = TABLE_ICON[e.table_name] ?? History;
            const last = i === entries.length - 1;
            return (
              <li key={e.id} className="relative flex gap-4 pb-5 last:pb-0">
                {/* The rail joining each entry to the next. */}
                {!last && <span aria-hidden className="absolute bottom-0 left-[17px] top-10 w-px bg-border" />}
                <span aria-hidden className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <StatusPill tone={ACTION_TONE[e.action] ?? "neutral"}>{ACTION_LABEL[e.action] ?? e.action}</StatusPill>
                    <span className="text-sm font-medium">{tableLabels[e.table_name] || e.table_name}</span>
                    <span className="ml-auto whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                      {formatDistanceToNow(new Date(e.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  {e.summary ? <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{e.summary}</p> : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
