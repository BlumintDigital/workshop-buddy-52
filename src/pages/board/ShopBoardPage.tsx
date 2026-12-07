import { useEffect, useMemo, useState, type DragEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronDown, GripVertical, RefreshCw, Search, Timer, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { CardError } from "@/components/dashboard/CardError";
import { JobStatusPill, StatusPill } from "@/components/dashboard/StatusPill";
import { EmptyState } from "@/components/list/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { plural } from "@/lib/format";
import { projectPath } from "@/lib/projects";
import {
  ALL_TEAMS,
  COUNTS,
  NO_TEAM,
  PEOPLE_SORTS,
  PROJECT_SORTS,
  barWidth,
  buildPeopleView,
  buildProjectsView,
  calloutCrews,
  canTake,
  countTasks,
  dueText,
  isCountKey,
  isLate,
  isStaleTimer,
  loadPct,
  loadTone,
  personLoad,
  reassignChoices,
  taskHours,
  tasksInScope,
  teamOf,
  timerSince,
  type BoardFilters,
  type BoardTask,
  type CountKey,
  type PeopleSort,
  type PersonTile,
  type ProjectRow,
  type ProjectSort,
  type ShopBoardData,
  type TeamGroup,
} from "@/lib/shopBoard";
import { elapsedMs, formatMinutes } from "@/lib/timer";
import { cn } from "@/lib/utils";

const hours = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Initials in a circle; a dashed empty circle means nobody. */
function Avatar({ name, size = "md", title }: { name: string | null; size?: "sm" | "md" | "lg"; title?: string }) {
  const box = size === "sm" ? "h-6 w-6 text-xs" : size === "lg" ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs";
  return (
    <span
      aria-hidden
      title={title}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        box,
        name ? "bg-primary-soft text-primary" : "border-[1.5px] border-dashed border-muted-foreground text-muted-foreground",
      )}
    >
      {name ? initials(name) : "?"}
    </span>
  );
}

const TONE_BAR = { ok: "bg-success", warn: "bg-warning", over: "bg-destructive" } as const;
const STRIPES = "repeating-linear-gradient(45deg, #000 0 3px, transparent 3px 6px)";

/** Hours left against a working week. No-estimate tasks are the striped part; `extra` shows a drop's effect. */
function LoadBar({ hrs, noEstimate = 0, extra = 0 }: { hrs: number; noEstimate?: number; extra?: number }) {
  const tone = loadTone(hrs + extra);
  const solid = barWidth(hrs - noEstimate);
  const striped = barWidth(hrs) - solid;
  return (
    <span aria-hidden className="flex h-2 min-w-10 flex-1 overflow-hidden rounded-full bg-hatch">
      <span className={cn("h-full", TONE_BAR[tone])} style={{ width: `${solid}%` }} />
      {striped > 0 && <span className={cn("h-full opacity-60", TONE_BAR[tone])} style={{ width: `${striped}%`, maskImage: STRIPES }} />}
      {extra > 0 && <span className="h-full bg-primary opacity-70" style={{ width: `${barWidth(hrs + extra) - barWidth(hrs)}%`, maskImage: STRIPES }} />}
    </span>
  );
}

const shortRef = (ref: string) => ref.split("-").pop() ?? ref;
const minutesOn = (startedAt: string | null, now: number) => formatMinutes(Math.floor(elapsedMs(startedAt, now) / 60_000));

function taskState(t: BoardTask, now: number): string {
  if (t.timer_started_at) return `On a timer, ${minutesOn(t.timer_started_at, now)}`;
  return t.status === "in_progress" ? "Started, paused" : "Not started";
}

const tileBase =
  "grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1 rounded-2xl border border-transparent bg-card px-3 py-3 text-left transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const badge = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 text-xs font-semibold";

/** Props that make an element accept a dragged task, and whether one is hovering over it. */
function useDropTarget(accepts: boolean, onDrop: () => void) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!accepts) setOver(false);
  }, [accepts]);
  const props = accepts
    ? {
        onDragOver: (e: DragEvent) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          onDrop();
        },
      }
    : {};
  return { over, props };
}

// ================================================================== counts strip

const COUNT_TONE = {
  danger: { n: "text-destructive", on: "border-destructive bg-destructive-soft ring-1 ring-destructive", hover: "hover:border-destructive" },
  warning: { n: "text-warning", on: "border-warning bg-warning-soft ring-1 ring-warning", hover: "hover:border-warning" },
  info: { n: "text-info", on: "border-info bg-info-soft ring-1 ring-info", hover: "hover:border-info" },
} as const;

function CountsStrip({ counts, show, onShow }: { counts: Record<CountKey, number>; show: CountKey | null; onShow: (k: CountKey | null) => void }) {
  // "Timer left on" only appears when there is one.
  const items = COUNTS.filter((c) => c.key !== "left_on" || counts.left_on > 0 || show === "left_on");
  return (
    <div
      role="group"
      aria-label="Show only what needs attention"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:auto-cols-fr md:grid-flow-col md:px-0"
    >
      {items.map((c) => {
        const n = counts[c.key];
        const tone = COUNT_TONE[c.tone];
        const pressed = show === c.key;
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onShow(pressed ? null : c.key)}
            className={cn(
              "flex min-w-[7.5rem] shrink-0 flex-col items-start gap-0.5 rounded-2xl border border-transparent bg-card px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-w-0",
              tone.hover,
              pressed && tone.on,
            )}
          >
            <span className={cn("text-[13px]", n > 0 ? "text-foreground" : "text-muted-foreground")}>{c.label}</span>
            <span className={cn("font-wide text-[28px] leading-[1.05] md:text-[32px]", n > 0 ? tone.n : "text-muted-foreground")}>{n}</span>
          </button>
        );
      })}
    </div>
  );
}

// ================================================================== People view

type DragState = { task: BoardTask } | null;
type Selection = { kind: "person"; id: string } | { kind: "queue"; teamId: string | null } | null;
type MoveFn = (task: BoardTask, to: string | null) => void;

function Tile({ tile, current, drag, teamIds, crews, now, onOpen, onMove }: {
  tile: PersonTile;
  current: boolean;
  drag: DragState;
  teamIds: Set<string>;
  crews: Map<string, string[]>;
  now: number;
  onOpen: () => void;
  onMove: MoveFn;
}) {
  const { person, load } = tile;
  const droppable = !!drag && canTake(drag.task, person, teamIds, crews);
  const drop = useDropTarget(droppable, () => drag && onMove(drag.task, person.id));
  // While dragging, every tile that could take the task shows its load as it would be after the drop.
  const extra = droppable ? taskHours(drag.task) : 0;
  const after = load.hours + extra;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={current || undefined}
      aria-label={`${person.name}: ${hours(load.hours)} hours of work, ${plural(load.tasks, "task")}${tile.late ? `, ${tile.late} late` : ""}`}
      {...drop.props}
      className={cn(
        tileBase,
        "bg-card",
        current && "border-primary ring-1 ring-primary",
        drag && !droppable && "opacity-40",
        drop.over && "border-primary bg-primary-soft",
      )}
    >
      <span className="row-span-2">
        <Avatar name={person.name} />
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-semibold">{person.name}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {load.tasks === 0 && <span className={cn(badge, "bg-secondary text-muted-foreground")}>Free</span>}
          {tile.late > 0 && <span className={cn(badge, "bg-destructive-soft text-destructive")}>{tile.late} late</span>}
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <LoadBar hrs={load.hours} noEstimate={load.noEstimate} extra={extra} />
        <span className={cn("whitespace-nowrap text-xs tabular-nums", extra && loadTone(after) === "over" ? "font-semibold text-warning" : "text-muted-foreground")}>
          {extra ? `will be ${loadPct(after)}%` : load.tasks ? `${hours(load.hours)} h · ${plural(load.tasks, "task")}` : "No open tasks"}
        </span>
      </span>
      {(tile.timer || tile.stuck > 0 || tile.parts > 0) && (
        <span className="col-start-2 flex flex-wrap gap-1">
          {tile.timer && (
            <span className={cn(badge, "bg-info-soft text-info")}>
              <Timer className="h-3 w-3" aria-hidden />
              {shortRef(tile.timer.job_ref)} · {minutesOn(tile.timer.timer_started_at, now)}
            </span>
          )}
          {tile.stuck > 0 && <span className={cn(badge, "bg-warning-soft text-warning")}>{tile.stuck} stuck</span>}
          {tile.parts > 0 && <span className={cn(badge, "bg-warning-soft text-warning")}>parts</span>}
        </span>
      )}
    </button>
  );
}

function TeamSection({ group, open, onToggle, drag, teamIds, crews, selected, now, onOpenPerson, onOpenQueue, onMove }: {
  group: TeamGroup;
  open: boolean;
  onToggle: () => void;
  drag: DragState;
  teamIds: Set<string>;
  crews: Map<string, string[]>;
  selected: Selection;
  now: number;
  onOpenPerson: (id: string) => void;
  onOpenQueue: (teamId: string | null) => void;
  onMove: MoveFn;
}) {
  // A dragged task can go back to its own team's queue: drop it on the heading or the queue tile.
  const backToQueue = !!drag && !!drag.task.assigned_to && teamOf(drag.task, teamIds) === group.teamId;
  const toQueue = () => drag && onMove(drag.task, null);
  const head = useDropTarget(backToQueue, toQueue);
  const queueTile = useDropTarget(backToQueue, toQueue);
  const queueOpen = selected?.kind === "queue" && selected.teamId === group.teamId;
  return (
    <section className="mt-4 rounded-3xl bg-surface p-3 sm:p-4" aria-label={group.name}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        {...head.props}
        className={cn(
          "flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          head.over && "bg-primary-soft",
        )}
      >
        <span className="font-semibold [font-stretch:108%]">{group.name}</span>
        <span className="text-sm tabular-nums text-muted-foreground">
          {plural(group.peopleCount, "person", "people")} · {Math.round(group.openHours)} h open
          {group.lateCount > 0 && <span className="font-semibold text-destructive"> · {group.lateCount} late</span>}
        </span>
        <ChevronDown aria-hidden className={cn("ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
      </button>
      {open && (
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
          {group.queue.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenQueue(group.teamId)}
              aria-current={queueOpen || undefined}
              {...queueTile.props}
              className={cn(tileBase, "border-dashed border-muted-foreground/40 bg-transparent", queueOpen && "border-primary ring-1 ring-primary", queueTile.over && "border-primary bg-primary-soft")}
            >
              <span className="row-span-2">
                <Avatar name={null} />
              </span>
              <span className="truncate text-sm font-semibold">Nobody on it</span>
              <span className="text-xs text-muted-foreground">{plural(group.queue.length, "task")} in the team queue</span>
            </button>
          )}
          {group.people.map((tile) => (
            <Tile
              key={tile.person.id}
              tile={tile}
              current={selected?.kind === "person" && selected.id === tile.person.id}
              drag={drag}
              teamIds={teamIds}
              crews={crews}
              now={now}
              onOpen={() => onOpenPerson(tile.person.id)}
              onMove={onMove}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// ================================================================== a task line, with Reassign…

function TaskLine({ task, data, now, showAssignee, draggable, onDragStart, onDragEnd, onMove }: {
  task: BoardTask;
  data: ShopBoardData;
  now: number;
  showAssignee?: boolean;
  draggable?: boolean;
  onDragStart?: (t: BoardTask) => void;
  onDragEnd?: () => void;
  onMove: MoveFn;
}) {
  const [picking, setPicking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const today = new Date(now);
  const who = task.assigned_to ? (data.people.find((p) => p.id === task.assigned_to)?.name ?? "Someone") : null;
  const choices = picking ? reassignChoices(task, data) : [];
  const teamName = data.teams.find((t) => t.id === task.department_id)?.name;
  const pick = (to: string | null) => {
    setPicking(false);
    onMove(task, to);
  };
  const pickClass =
    "w-full items-center gap-2 rounded-xl bg-card px-2 py-1.5 text-left text-sm hover:ring-1 hover:ring-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <li
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(true);
        onDragStart?.(task);
      }}
      onDragEnd={() => {
        setDragging(false);
        onDragEnd?.();
      }}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-2 border-b py-2.5 last:border-b-0",
        draggable && "md:grid-cols-[1rem_minmax(0,1fr)_auto]",
        dragging && "opacity-40",
      )}
    >
      {draggable && <GripVertical aria-hidden className="hidden h-4 w-4 cursor-grab text-muted-foreground md:block" />}
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{task.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className={cn(isLate(task.due_date, today) && "font-semibold text-destructive")}>{dueText(task.due_date, today)}</span>
          <span>{taskState(task, now)}</span>
          <span className="tabular-nums">{Number(task.estimated_hours) > 0 ? `${hours(Number(task.estimated_hours))} h` : "No estimate"}</span>
          {task.parts_waiting > 0 && <StatusPill tone="warning">Waiting for parts</StatusPill>}
          {showAssignee && (
            <span className="inline-flex items-center gap-1.5">
              <Avatar name={who} size="sm" />
              {who ?? "Nobody"}
            </span>
          )}
        </span>
      </span>
      <Button type="button" variant="outline" size="sm" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
        Reassign…
      </Button>
      {picking && (
        <div className="col-span-full rounded-2xl bg-surface p-2" role="group" aria-label={`Give ${task.title} to`}>
          <p className="px-1 pb-1.5 text-xs text-muted-foreground">{teamName ? `${teamName}, least busy first` : "Least busy first"}</p>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {task.assigned_to && (
              <li>
                <button type="button" onClick={() => pick(null)} className={cn(pickClass, "flex")}>
                  <Avatar name={null} size="sm" />
                  Team queue
                </button>
              </li>
            )}
            {choices.map(({ person, hours: h }) => (
              <li key={person.id}>
                <button type="button" onClick={() => pick(person.id)} className={cn(pickClass, "grid grid-cols-[1.5rem_minmax(0,1fr)_5rem_2.75rem]")}>
                  <Avatar name={person.name} size="sm" />
                  <span className="truncate">{person.name}</span>
                  <LoadBar hrs={h} />
                  <span className="text-right text-xs tabular-nums text-muted-foreground">{loadPct(h)}%</span>
                </button>
              </li>
            ))}
            {choices.length === 0 && <li className="px-1 py-1.5 text-sm text-muted-foreground">Nobody else in this team.</li>}
          </ul>
        </div>
      )}
    </li>
  );
}

// ================================================================== side panel / bottom sheet

function WorkPanel({ selection, data, now, onClose, onDragStart, onDragEnd, onMove }: {
  selection: Selection;
  data: ShopBoardData;
  now: number;
  onClose: () => void;
  onDragStart: (t: BoardTask) => void;
  onDragEnd: () => void;
  onMove: MoveFn;
}) {
  const mobile = useIsMobile();
  const teamIds = new Set(data.teams.map((t) => t.id));
  const teamName = (id: string | null) => (id ? (data.teams.find((t) => t.id === id)?.name ?? "No team") : "No team");
  const person = selection?.kind === "person" ? data.people.find((p) => p.id === selection.id) : undefined;
  const tasks = !selection
    ? []
    : selection.kind === "person"
      ? data.tasks.filter((t) => t.assigned_to === selection.id)
      : data.tasks.filter((t) => !t.assigned_to && teamOf(t, teamIds) === selection.teamId);
  const byProject = new Map<string, BoardTask[]>();
  for (const t of tasks) byProject.set(t.job_id, [...(byProject.get(t.job_id) ?? []), t]);
  const load = person ? personLoad(person.id, data.tasks) : null;
  const staleTimer = person ? data.timers.find((t) => t.user_id === person.id && isStaleTimer(t)) : undefined;
  const sub = person
    ? person.teams.filter((id) => teamIds.has(id)).map(teamName).join(", ") || "No team"
    : selection?.kind === "queue"
      ? `${teamName(selection.teamId)} team queue`
      : "";
  // Dragging is for desktop; on a phone, Reassign… does the same.
  const canDrag = !mobile;

  return (
    <DialogPrimitive.Root open={!!selection} onOpenChange={(o) => !o && onClose()} modal={mobile}>
      <DialogPrimitive.Portal>
        {mobile && <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30" />}
        <DialogPrimitive.Content
          // On desktop the panel sits beside the tiles, so clicking a tile switches person and tasks can be dragged onto them.
          onInteractOutside={(e) => {
            if (!mobile) e.preventDefault();
          }}
          className={cn(
            "fixed z-50 flex flex-col bg-card shadow-xl focus:outline-none",
            mobile ? "inset-x-0 bottom-0 h-[82%] rounded-t-3xl pb-[env(safe-area-inset-bottom)]" : "inset-y-0 right-0 w-[26rem] border-l border-border/60",
          )}
        >
          <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-b px-5 pb-3 pt-4">
            <span className="row-span-2">
              <Avatar name={person ? person.name : null} size="lg" />
            </span>
            <DialogPrimitive.Title className="truncate text-lg font-semibold">{person ? person.name : "Nobody on it"}</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon" className="row-span-2 h-10 w-10" aria-label="Close">
                <X />
              </Button>
            </DialogPrimitive.Close>
            <DialogPrimitive.Description className="truncate text-sm text-muted-foreground">{sub}</DialogPrimitive.Description>
            {load && (
              <span className="col-span-full mt-2 flex items-center gap-2">
                <LoadBar hrs={load.hours} noEstimate={load.noEstimate} />
                <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                  {hours(load.hours)} h · {loadPct(load.hours)}% of a week
                </span>
              </span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-5">
            {staleTimer && (
              <p className="mt-3 rounded-2xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
                Timer still running on {staleTimer.task_title} ({staleTimer.job_ref}), {timerSince(staleTimer.started_at, new Date(now))}. That work is closed, so
                ask them to stop it on My day.
              </p>
            )}
            {tasks.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No open tasks.{person ? " Free to take work." : ""}</p>
            ) : (
              [...byProject.entries()].map(([jobId, ts]) => (
                <div key={jobId} className="mt-4">
                  <h3 className="flex items-baseline gap-2 text-sm font-semibold">
                    <span className="font-mono text-xs font-medium text-muted-foreground">{ts[0].job_ref}</span>
                    <span className="min-w-0 truncate">{ts[0].job_title}</span>
                    <Link to={projectPath(jobId)} className="ml-auto shrink-0 text-xs font-medium text-primary hover:underline">
                      Open project
                    </Link>
                  </h3>
                  <ul>
                    {ts.map((t) => (
                      <TaskLine key={t.id} task={t} data={data} now={now} draggable={canDrag} onDragStart={onDragStart} onDragEnd={onDragEnd} onMove={onMove} />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
          {canDrag && tasks.length > 0 && (
            <p className="border-t px-5 py-2.5 text-xs text-muted-foreground">Drag a task onto someone's tile to give it to them, or use Reassign…</p>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// ================================================================== Projects view

function ProjectLine({ row, data, now, open, onToggle, canCheck, onMove }: {
  row: ProjectRow;
  data: ShopBoardData;
  now: number;
  open: boolean;
  onToggle: () => void;
  canCheck: boolean;
  onMove: MoveFn;
}) {
  const { project: p } = row;
  const today = new Date(now);
  const name = (id: string | null) => (id ? (data.people.find((x) => x.id === id)?.name ?? "Someone") : null);
  const pct = p.tasks_total > 0 ? (p.tasks_done / p.tasks_total) * 100 : 0;
  return (
    <li className="min-w-0 rounded-2xl bg-card">
      <div className="flex items-center gap-2 pr-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1.5 rounded-2xl px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_10rem_6rem_7.5rem]"
        >
          <span className="min-w-0">
            <span className="block font-mono text-xs text-muted-foreground">{p.ref}</span>
            <span className="block truncate font-semibold">{p.title}</span>
          </span>
          <span className="hidden truncate text-sm text-muted-foreground md:block">{p.client ?? "No client"}</span>
          <span className="col-span-full flex min-w-0 flex-col gap-1 md:col-span-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <JobStatusPill status={p.status} />
              {row.stuck && <StatusPill tone="warning">Stuck</StatusPill>}
            </span>
            <span className="flex items-center gap-2">
              <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-hatch">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
              </span>
              <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                {p.tasks_done} of {p.tasks_total} done
              </span>
            </span>
          </span>
          <span className="hidden md:flex">
            {row.people.slice(0, 4).map((id) => (
              <span key={id ?? "nobody"} className="-ml-1.5 rounded-full bg-card ring-2 ring-card first:ml-0">
                <Avatar name={name(id)} size="sm" title={name(id) ?? "Nobody"} />
              </span>
            ))}
            {row.people.length > 4 && (
              <span className="-ml-1.5 flex h-6 items-center rounded-full bg-secondary px-1.5 text-xs font-semibold ring-2 ring-card">+{row.people.length - 4}</span>
            )}
          </span>
          <span className="col-start-2 row-start-1 whitespace-nowrap text-right text-sm tabular-nums md:col-start-auto md:row-start-auto md:text-left">
            <span className={cn(isLate(p.due_date, today) && "font-semibold text-destructive")}>{dueText(p.due_date, today)}</span>
            {row.lateTasks > 0 && <span className="block text-xs font-semibold text-destructive">{plural(row.lateTasks, "task")} late</span>}
          </span>
        </button>
        {canCheck && p.status === "review" && (
          <Button asChild size="sm">
            <Link to={projectPath(p.id)}>Check it</Link>
          </Button>
        )}
        <ChevronDown aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
      </div>
      {open && (
        <div className="border-t border-border/60 px-4 pb-2">
          {row.tasks.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">No open tasks.</p>
          ) : (
            <ul>
              {row.tasks.map((t) => (
                <TaskLine key={t.id} task={t} data={data} now={now} showAssignee onMove={onMove} />
              ))}
            </ul>
          )}
          <Link to={projectPath(p.id)} className="inline-block py-1.5 text-xs font-medium text-primary hover:underline">
            Open project
          </Link>
        </div>
      )}
    </li>
  );
}

function NothingMatches({ onClear }: { onClear?: () => void }) {
  return (
    <div data-card="" className="mt-6 px-4 py-10 text-center text-sm text-muted-foreground">
      Nothing matches.
      {onClear && (
        <Button variant="outline" size="sm" className="ml-2" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

// ================================================================== page

type View = "people" | "projects";

/**
 * The workshop board as a control room (simplicity audit B1–B8): counts that filter, one tile per
 * person with a workload bar, grouped by team, or open projects with progress. Tasks are
 * reassigned with Reassign… or, on desktop, by dragging onto a tile. For people with Project planning.
 */
export default function ShopBoardPage() {
  const { user } = useAuth();
  const { has, loading: permLoading } = usePermissions();
  const allowed = has("planning");
  const canCheck = has("quality");
  const mobile = useIsMobile();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [now, setNow] = useState(() => Date.now());
  const [selection, setSelection] = useState<Selection>(null);
  const [drag, setDrag] = useState<DragState>(null);
  const [confirm, setConfirm] = useState<{ task: BoardTask; to: string | null } | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Search, filters, view and sort live in the web address, so a view can be bookmarked.
  const view: View = params.get("view") === "projects" ? "projects" : "people";
  const showParam = params.get("show");
  const show = isCountKey(showParam) ? showParam : null;
  const q = params.get("q") ?? "";
  const team = params.get("team") ?? ALL_TEAMS;
  const filters: BoardFilters = useMemo(() => ({ show, q, team }), [show, q, team]);
  const sortParam = params.get("sort");
  const peopleSort: PeopleSort = PEOPLE_SORTS.some((s) => s.key === sortParam) ? (sortParam as PeopleSort) : "busiest";
  const projectSort: ProjectSort = PROJECT_SORTS.some((s) => s.key === sortParam) ? (sortParam as ProjectSort) : "late";
  const setParam = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );

  const queryKey = useMemo(() => ["shop-board", user?.id], [user?.id]);
  const query = useQuery({
    queryKey,
    enabled: !!user && allowed,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("shop_board");
      if (error) throw error;
      const board = data as unknown as ShopBoardData;
      // A database still on the old shop_board() has no projects list yet.
      return { ...board, projects: board.projects ?? [] };
    },
  });

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (query.dataUpdatedAt) setNow(Date.now());
  }, [query.dataUpdatedAt]);

  const data = query.data;
  const teamIds = useMemo(() => new Set((data?.teams ?? []).map((t) => t.id)), [data?.teams]);
  const crews = useMemo(() => calloutCrews({ projects: data?.projects ?? [] }), [data?.projects]);
  const counts = useMemo(() => (data ? countTasks(tasksInScope(data, filters), new Date(now)) : null), [data, filters, now]);
  const groups = useMemo(() => (data && view === "people" ? buildPeopleView(data, filters, peopleSort, new Date(now)) : []), [data, view, filters, peopleSort, now]);
  const rows = useMemo(() => (data && view === "projects" ? buildProjectsView(data, filters, projectSort, new Date(now)) : []), [data, view, filters, projectSort, now]);

  const nameOf = (id: string | null) => (id ? (data?.people.find((p) => p.id === id)?.name ?? "Someone") : null);

  const reassign = async (task: BoardTask, to: string | null, isUndo = false) => {
    const from = task.assigned_to;
    // Show the move straight away; the refetch brings back the server's view.
    queryClient.setQueryData<ShopBoardData>(queryKey, (old) =>
      old ? { ...old, tasks: old.tasks.map((t) => (t.id === task.id ? { ...t, assigned_to: to, timer_started_at: null } : t)) } : old,
    );
    const { error } = await supabase.rpc("reassign_task", { _task_id: task.id, _to: to });
    void queryClient.invalidateQueries({ queryKey });
    if (error) {
      toast.error(error.message);
      return;
    }
    if (isUndo) {
      toast(`Moved back: ${task.title}`);
      return;
    }
    const where = to ? nameOf(to) : `${data?.teams.find((t) => t.id === task.department_id)?.name ?? "the"} team queue`;
    toast(`${task.title} → ${where}`, {
      duration: 8000,
      action: { label: "Undo", onClick: () => void reassign({ ...task, assigned_to: to, timer_started_at: null }, from, true) },
    });
  };

  const move: MoveFn = (task, to) => {
    setDrag(null);
    if (task.assigned_to === to) return;
    if (task.timer_started_at) setConfirm({ task, to });
    else void reassign(task, to);
  };

  if (!permLoading && !allowed) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-xl space-y-4">
          <h1 className="font-wide text-[32px] leading-none sm:text-[40px] lg:text-[44px]">Workshop board</h1>
          <div data-card="" className="px-4 py-10 text-center">
            <EmptyState title="You don't have planning access" description="Ask an admin to tick Can plan work for you on the People page." />
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const updated = query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : null;
  const showLabel = show ? COUNTS.find((c) => c.key === show)!.label.toLowerCase() : null;
  const teamLabel = team === ALL_TEAMS ? null : team === NO_TEAM ? "No team" : (data?.teams.find((t) => t.id === team)?.name ?? null);
  const shownCount = view === "people" ? new Set(groups.flatMap((g) => g.people.map((p) => p.person.id))).size : rows.length;
  const what = view === "people" ? plural(shownCount, "person", "people") : plural(shownCount, "project");
  const filtered = !!(show || q || teamLabel);
  const clear = () => setParam({ show: null, q: null, team: null });
  const people = data?.people ?? [];
  const noTeamPeople = people.filter((p) => !p.teams.some((id) => teamIds.has(id))).length;
  const hasNoTeamWork = !!data?.tasks.some((t) => !teamOf(t, teamIds));
  // A phone with a big workshop starts with teams closed, so the counts and headings fit.
  const collapsedByDefault = mobile && people.length > 20 && !filtered;
  const panelBeside = !!selection && !mobile && view === "people";

  return (
    <DashboardLayout>
      <div className={cn("mx-auto min-w-0 max-w-6xl pb-16", panelBeside && "md:pr-[27rem]")}>
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
          <div className="min-w-0">
            <h1 className="font-wide text-[32px] leading-none sm:text-[40px] lg:text-[44px]">Workshop board</h1>
            <p className="mt-2 text-sm text-muted-foreground">{updated ? `Updated ${updated} · refreshes every minute` : "Who has what across every project"}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void query.refetch()} disabled={query.isFetching} aria-label="Refresh the board" className="h-11 w-11 rounded-full bg-card hover:bg-card/70">
            <RefreshCw className={cn(query.isFetching && "animate-spin")} />
          </Button>
        </header>

        {query.isError && !data ? (
          <div data-card="" className="mt-6">
            <CardError what="the workshop board" onRetry={() => void query.refetch()} />
          </div>
        ) : !data || !counts ? (
          <div className="mt-6 space-y-3">
            <Skeleton className="h-20 w-full rounded-2xl" aria-label="Loading the workshop board" />
            <Skeleton className="h-96 w-full rounded-3xl" />
          </div>
        ) : (
          <>
            <div className="sticky top-0 z-20 -mx-1 mt-4 space-y-2.5 bg-background px-1 py-2">
              <CountsStrip counts={counts} show={show} onShow={(k) => setParam({ show: k })} />
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative min-w-0 flex-[1_1_15rem]">
                  <span className="sr-only">Search the board</span>
                  <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={q}
                    onChange={(e) => setParam({ q: e.target.value || null })}
                    placeholder="Person, project, client or task"
                    autoComplete="off"
                    className="h-11 rounded-full border-transparent bg-card pl-10"
                  />
                </label>
                <div role="group" aria-label="View" className="inline-flex h-11 rounded-full bg-card p-1">
                  {(["people", "projects"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={view === v}
                      onClick={() => {
                        setSelection(null);
                        setParam({ view: v === "people" ? null : v, sort: null });
                      }}
                      className={cn(
                        "rounded-full px-4 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        view === v && "bg-foreground text-background hover:text-background",
                      )}
                    >
                      {v === "people" ? "People" : "Projects"}
                    </button>
                  ))}
                </div>
                <Select value={view === "people" ? peopleSort : projectSort} onValueChange={(v) => setParam({ sort: v })}>
                  <SelectTrigger className="h-11 w-auto min-w-[9.5rem] rounded-full border-transparent bg-card" aria-label="Sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(view === "people" ? PEOPLE_SORTS : PROJECT_SORTS).map((s) => (
                      <SelectItem key={s.key} value={s.key}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {data.teams.length > 0 && (
                <div role="group" aria-label="Teams" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
                  {[
                    { key: ALL_TEAMS, label: "All teams", n: people.length },
                    ...data.teams.map((t) => ({ key: t.id, label: t.name, n: people.filter((p) => p.teams.includes(t.id)).length })),
                    ...(noTeamPeople > 0 || hasNoTeamWork ? [{ key: NO_TEAM, label: "No team", n: noTeamPeople }] : []),
                  ].map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      aria-pressed={team === c.key}
                      onClick={() => setParam({ team: c.key === ALL_TEAMS ? null : c.key })}
                      className={cn(
                        "h-9 shrink-0 rounded-full bg-card px-3.5 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        team === c.key && "bg-foreground text-background hover:text-background",
                      )}
                    >
                      {c.label}
                      <span className="ml-1 tabular-nums opacity-70">{c.n}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <p className="mt-1 flex min-h-7 flex-wrap items-center gap-x-2 text-sm text-muted-foreground" aria-live="polite">
              {filtered ? (
                <>
                  <span>
                    Showing {what}
                    {showLabel && (
                      <>
                        {" "}
                        with <b className="font-semibold text-foreground">{showLabel}</b> work
                      </>
                    )}
                    {teamLabel && ` in ${teamLabel}`}
                    {q && ` matching “${q}”`}.
                  </span>
                  <button type="button" onClick={clear} className="font-semibold text-primary hover:underline">
                    Clear
                  </button>
                </>
              ) : (
                <span>{view === "people" ? `${what}. Click a count above to see only what needs attention.` : `${what} open.`}</span>
              )}
            </p>

            {view === "people" ? (
              people.length === 0 && data.tasks.length === 0 ? (
                <div data-card="" className="mt-6 px-4 py-10">
                  <EmptyState title="No staff yet" description="Add people on the People page." />
                </div>
              ) : groups.length === 0 ? (
                <NothingMatches onClear={clear} />
              ) : (
                groups.map((g) => {
                  const key = g.teamId ?? NO_TEAM;
                  return (
                    <TeamSection
                      key={key}
                      group={g}
                      open={!(collapsed[key] ?? collapsedByDefault)}
                      onToggle={() => setCollapsed((c) => ({ ...c, [key]: !(c[key] ?? collapsedByDefault) }))}
                      drag={drag}
                      teamIds={teamIds}
                      crews={crews}
                      selected={selection}
                      now={now}
                      onOpenPerson={(id) => setSelection({ kind: "person", id })}
                      onOpenQueue={(teamId) => setSelection({ kind: "queue", teamId })}
                      onMove={move}
                    />
                  );
                })
              )
            ) : rows.length === 0 ? (
              <NothingMatches onClear={filtered ? clear : undefined} />
            ) : (
              <ul className="mt-3 flex flex-col gap-2">
                {rows.map((r) => (
                  <ProjectLine
                    key={r.project.id}
                    row={r}
                    data={data}
                    now={now}
                    open={!!expanded[r.project.id]}
                    onToggle={() => setExpanded((x) => ({ ...x, [r.project.id]: !x[r.project.id] }))}
                    canCheck={canCheck}
                    onMove={move}
                  />
                ))}
              </ul>
            )}

            <WorkPanel
              selection={view === "people" ? selection : null}
              data={data}
              now={now}
              onClose={() => setSelection(null)}
              onDragStart={(task) => setDrag({ task })}
              onDragEnd={() => setDrag(null)}
              onMove={move}
            />
          </>
        )}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? `${nameOf(data?.timers.find((t) => t.task_id === confirm.task.id)?.user_id ?? null) ?? "Someone"} is on a timer for this. Move it anyway?` : ""}</AlertDialogTitle>
            <AlertDialogDescription>Their timer stops and the time so far is logged.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirm) void reassign(confirm.task, confirm.to);
                setConfirm(null);
              }}
            >
              Move it
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
