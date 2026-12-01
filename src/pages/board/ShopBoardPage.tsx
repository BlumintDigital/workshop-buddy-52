import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Timer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Panel } from "@/components/dashboard/Panel";
import { CardError } from "@/components/dashboard/CardError";
import { StatusPill } from "@/components/dashboard/StatusPill";
import { EmptyState } from "@/components/list/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { todayIso } from "@/lib/dashboardQueries";
import { formatDate, plural } from "@/lib/format";
import { projectPath } from "@/lib/projects";
import { buildShopBoard, isStaleTimer, timerSince, type BoardTask, type ShopBoardData } from "@/lib/shopBoard";
import { elapsedMs, formatMinutes, isForgotten } from "@/lib/timer";
import { cn } from "@/lib/utils";

const hours = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

function Initials({ name }: { name: string }) {
  return (
    <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-medium text-primary">
      {initials(name)}
    </span>
  );
}

function EmptyRow({ children }: { children: ReactNode }) {
  return <p className="px-5 py-5 text-sm text-muted-foreground">{children}</p>;
}

const rowLink =
  "flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** One task: what it is, which project, when it's due, and anything holding it up. */
function TaskRow({ task, now }: { task: BoardTask; now: number }) {
  const late = !!task.due_date && task.due_date < todayIso();
  return (
    <li>
      <Link to={projectPath(task.job_id)} className={rowLink}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{task.title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            <span className="font-mono">{task.job_ref}</span> · {task.job_title}
          </span>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-1.5">
          {task.timer_started_at ? (
            <StatusPill tone="info">
              On a timer, {formatMinutes(Math.floor(elapsedMs(task.timer_started_at, now) / 60_000))}
            </StatusPill>
          ) : task.status === "in_progress" ? (
            <StatusPill tone="neutral">Started, paused</StatusPill>
          ) : null}
          {task.parts_waiting > 0 && <StatusPill tone="warning">Waiting for parts</StatusPill>}
          {task.estimated_hours ? <span className="text-xs tabular-nums text-muted-foreground">{hours(Number(task.estimated_hours))} h</span> : null}
          {task.due_date && (
            <span className={cn("text-xs tabular-nums", late ? "font-medium text-destructive" : "text-muted-foreground")}>
              {late ? "Late · " : "Due "}
              {formatDate(task.due_date)}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/**
 * The workshop board (audit SF5): who has which task, who is on a timer right now, and team
 * work nobody has taken yet. For people with Project planning. Refreshes every minute.
 */
export default function ShopBoardPage() {
  const { user } = useAuth();
  const { has, loading: permLoading } = usePermissions();
  const allowed = has("planning");
  const [now, setNow] = useState(() => Date.now());

  const query = useQuery({
    queryKey: ["shop-board", user?.id],
    enabled: !!user && allowed,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("shop_board");
      if (error) throw error;
      return data as unknown as ShopBoardData;
    },
  });

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (query.dataUpdatedAt) setNow(Date.now());
  }, [query.dataUpdatedAt]);

  const board = useMemo(() => (query.data ? buildShopBoard(query.data) : null), [query.data]);

  if (!permLoading && !allowed) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-xl space-y-4">
          <h1 className="text-3xl font-semibold tracking-tight">Workshop board</h1>
          <div className="rounded-xl border bg-card px-4 py-10 text-center">
            <EmptyState title="You don't have planning access" description="Ask an admin to give you Project planning in Teams and access." />
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const updated = query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <DashboardLayout>
      <div className="mx-auto min-w-0 max-w-6xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Workshop board</h1>
            <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">
              {board
                ? `${board.timers.length} on a timer · ${plural(board.unassigned, "task")} waiting for someone${updated ? ` · Updated ${updated}` : ""}`
                : "Who has what across every project"}
            </p>
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
            aria-label="Refresh the board"
            className="h-10 w-10"
          >
            <RefreshCw className={cn(query.isFetching && "animate-spin")} />
          </Button>
        </header>

        {query.isError && !board ? (
          <div className="rounded-xl border bg-card shadow-sm">
            <CardError what="the workshop board" onRetry={() => void query.refetch()} />
          </div>
        ) : !board ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Skeleton className="h-96 w-full rounded-xl lg:col-span-2" aria-label="Loading the workshop board" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
            <Panel
              title="Who has what"
              description="Open tasks for each person, with the estimated hours left"
              className="lg:col-span-2 lg:row-span-2"
            >
              {board.people.length === 0 ? (
                <EmptyRow>No staff yet. Add people in Teams and access.</EmptyRow>
              ) : (
                <ul className="divide-y">
                  {board.people.map(({ person, tasks, hoursLeft, timer }) => (
                    <li key={person.id}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/40 px-5 py-2.5">
                        <Initials name={person.name} />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{person.name}</span>
                        <span className="text-sm tabular-nums text-muted-foreground">
                          {tasks.length === 0 ? (
                            "Free: no open tasks"
                          ) : (
                            <>
                              <span className="font-medium text-foreground">
                                {plural(tasks.length, "task")}
                              </span>
                              {hoursLeft > 0 ? ` · ${hours(hoursLeft)} h left` : ""}
                            </>
                          )}
                        </span>
                      </div>
                      {tasks.length > 0 && (
                        <ul className="divide-y">
                          {tasks.map((t) => (
                            <TaskRow key={t.id} task={t} now={now} />
                          ))}
                        </ul>
                      )}
                      {timer && !tasks.some((t) => t.id === timer.task_id) && (
                        <p className="px-5 py-2.5 text-sm text-destructive">
                          Timer still running on {timer.task_title} ({timer.job_ref}), which is no longer open.
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              title={
                <>
                  <Timer className="h-4 w-4 text-muted-foreground" aria-hidden />
                  On a timer now
                </>
              }
              description={board.timers.length > 0 ? "Who is clocked on to a task, and since when" : undefined}
            >
              {board.timers.length === 0 ? (
                <EmptyRow>Nobody is on a timer. Timers start when someone presses Start on My day.</EmptyRow>
              ) : (
                <ul className="divide-y">
                  {board.timers.map((t) => {
                    const stale = isStaleTimer(t);
                    const forgotten = isForgotten(t.started_at, now);
                    return (
                      <li key={t.user_id}>
                        <Link to={projectPath(t.job_id)} className={rowLink}>
                          <Initials name={t.name} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{t.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {t.task_title} · <span className="font-mono">{t.job_ref}</span>
                            </span>
                          </span>
                          <span className="flex flex-col items-end gap-1 text-xs tabular-nums text-muted-foreground">
                            <span>
                              {timerSince(t.started_at, new Date(now))} · {formatMinutes(Math.floor(elapsedMs(t.started_at, now) / 60_000))}
                            </span>
                            {stale ? (
                              <StatusPill tone="danger">{t.task_status === "completed" ? "Task handed off" : "Project closed"}</StatusPill>
                            ) : forgotten ? (
                              <StatusPill tone="warning">Left on?</StatusPill>
                            ) : null}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel
              title="Waiting in team queues"
              description={board.unassigned > 0 ? "Tasks nobody has taken yet. Open one to assign it." : undefined}
            >
              {board.queues.length === 0 ? (
                <EmptyRow>Every open task has someone on it.</EmptyRow>
              ) : (
                <ul className="divide-y">
                  {board.queues.map((q) => (
                    <li key={q.teamId ?? "none"}>
                      <p className="flex items-center justify-between bg-muted/40 px-5 py-2 text-sm">
                        <span className="font-semibold">{q.name}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {plural(q.tasks.length, "task")}
                        </span>
                      </p>
                      <ul className="divide-y">
                        {q.tasks.map((t) => (
                          <TaskRow key={t.id} task={t} now={now} />
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
