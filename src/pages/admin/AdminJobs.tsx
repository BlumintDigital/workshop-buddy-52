import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { formatDate } from "@/lib/format";
import { PROJECT_STATUSES, projectSearchFilter, projectStatusLabel } from "@/lib/projects";
import { applyProjectFilter, isProjectChip, localToday, PROJECT_CHIPS, projectChipFilter } from "@/lib/projectFilters";
import { useAuth } from "@/hooks/useAuth";
import { useIndustry } from "@/lib/industry";
import ProjectName from "@/components/project/ProjectName";
import { MoreHorizontal, PackagePlus, Pencil } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { usePagination, PAGE_SIZE } from "@/hooks/usePagination";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { PageBar } from "@/components/dashboard/PageBar";
import { JobStatusPill, PriorityLabel } from "@/components/dashboard/StatusPill";
import { ListControls, type FilterOption } from "@/components/list/ListControls";
import { DataList, type Column } from "@/components/list/DataList";
import { ListPagination } from "@/components/list/ListPagination";
import { EmptyState } from "@/components/list/EmptyState";
import { FigureTiles } from "@/components/list/FigureTiles";

// Single-stage filters, from the stage tiles on Today and older links (?status=quote). Each is exactly
// one status, so the list matches the tile's count. Shown as a chip only while active.
const STAGE_FILTERS: FilterOption[] = PROJECT_STATUSES.map((s) => ({ value: s, label: projectStatusLabel(s) }));
const isStageFilter = (f: string) => STAGE_FILTERS.some((s) => s.value === f);

// Lists the Today dashboard links to. Each one is the same server definition (dashboard_todo_projects)
// that gives Today its count, so the list always matches the number. Shown as a chip only while active.
const TODO_FILTERS: FilterOption[] = [
  { value: "open", label: "Open" },
  { value: "intake", label: "Intake" },
  { value: "uninvoiced", label: "Finished, not invoiced" },
  { value: "stuck", label: "Same stage over 7 days" },
  { value: "at_risk", label: "At risk or losing money" },
];
const isTodoFilter = (f: string) => TODO_FILTERS.some((t) => t.value === f);

export default function AdminJobs() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [params, setParams] = useSearchParams();
  const initial = params.get("status");
  const [filter, setFilter] = useState(initial && (isProjectChip(initial) || isStageFilter(initial) || isTodoFilter(initial)) ? initial : "all");
  const { has } = usePermissions();
  const { user, role } = useAuth();
  const canQuickEdit = role === "admin" || role === "manager";
  const userId = user?.id ?? null;
  const logLabel = `Log a ${useIndustry().asset.singular}`;
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [quickEdit, setQuickEdit] = useState<any | null>(null);
  const [quickForm, setQuickForm] = useState<{ priority: string; due_date: string; assigned_staff_id: string }>({
    priority: "medium",
    due_date: "",
    assigned_staff_id: "",
  });
  const [staffOptions, setStaffOptions] = useState<{ id: string; full_name: string }[]>([]);
  const [savingQuick, setSavingQuick] = useState(false);
  const { page, setPage, reset } = usePagination();

  const fetchJobs = useCallback(async (currentPage: number, currentFilter: string, currentSearch: string) => {
    setIsLoading(true);
    const todo = isTodoFilter(currentFilter);
    let query = todo
      ? supabase.rpc("dashboard_todo_projects", { p_kind: currentFilter }, { count: "exact" }).select("*").order("created_at", { ascending: false })
      : supabase.from("jobs").select("*", { count: "exact" }).order("created_at", { ascending: false });
    if (isProjectChip(currentFilter)) query = applyProjectFilter(query, projectChipFilter(currentFilter, { today: localToday(), userId }));
    else if (!todo) query = query.eq("status", currentFilter);
    const searchClause = projectSearchFilter(currentSearch);
    if (searchClause) query = query.or(searchClause);
    query = query.range(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE - 1);

    const { data, count, error } = await query;
    if (error) {
      toast.error("Couldn't load projects. Reload the page to try again.");
      setJobs([]);
      setTotalCount(0);
      setIsLoading(false);
      return;
    }
    setTotalCount(count ?? 0);
    if (!data) { setJobs([]); setIsLoading(false); return; }

    const staffIds = [...new Set(data.filter(j => j.assigned_staff_id).map(j => j.assigned_staff_id!))];
    const clientIds = [...new Set(data.filter(j => j.client_id).map(j => j.client_id!))];
    const allIds = [...new Set([...staffIds, ...clientIds])];
    const profileMap: Record<string, string> = {};
    if (allIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", allIds);
      if (profiles) profiles.forEach(p => { profileMap[p.id] = p.full_name || "Unknown"; });
    }
    setJobs(data.map(j => ({
      ...j,
      staff_name: j.assigned_staff_id ? profileMap[j.assigned_staff_id] || "—" : "—",
      client_name: j.client_id ? profileMap[j.client_id] || "—" : "—",
    })));
    setIsLoading(false);
  }, [userId]);

  // A count on each chip, ignoring the search box.
  useEffect(() => {
    const ctx = { today: localToday(), userId };
    void Promise.all(
      PROJECT_CHIPS.map(async (c) => {
        const { count } = await applyProjectFilter(supabase.from("jobs").select("id", { count: "exact", head: true }), projectChipFilter(c.value, ctx));
        return [c.value, count ?? 0] as const;
      }),
    ).then((pairs) => setCounts(Object.fromEntries(pairs)));
  }, [userId]);

  // Debounce search — reset page then update debounced value (React 18 batches both setState calls)
  useEffect(() => {
    const timer = setTimeout(() => {
      reset();
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Re-fetch whenever page, filter, or debounced search changes
  useEffect(() => {
    void fetchJobs(page, filter, debouncedSearch);
  }, [page, filter, debouncedSearch, fetchJobs]);

  const handleFilterChange = (f: string) => {
    setFilter(f);
    setParams(f === "all" ? {} : { status: f }, { replace: true });
    reset();
  };

  const openQuickEdit = async (job: any) => {
    setQuickEdit(job);
    setQuickForm({
      priority: job.priority || "medium",
      due_date: job.due_date || "",
      assigned_staff_id: job.assigned_staff_id || "",
    });
    if (staffOptions.length === 0) {
      const { data: roles } = await supabase.from("user_roles").select("user_id").eq("role", "staff");
      const ids = (roles ?? []).map((r) => r.user_id);
      if (ids.length > 0) {
        const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", ids);
        setStaffOptions((profiles ?? []).map((p) => ({ id: p.id, full_name: p.full_name || "Unknown" })));
      }
    }
  };

  const saveQuickEdit = async () => {
    if (!quickEdit) return;
    setSavingQuick(true);
    const payload = {
      priority: quickForm.priority,
      due_date: quickForm.due_date || null,
      assigned_staff_id: quickForm.assigned_staff_id || null,
    };
    const { error } = await supabase.from("jobs").update(payload).eq("id", quickEdit.id);
    setSavingQuick(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Updated ${quickEdit.ref}`);
    setQuickEdit(null);
    void fetchJobs(page, filter, debouncedSearch);
  };

  const clearFilters = () => {
    setFilter("all");
    setParams({}, { replace: true });
    setSearch("");
    setDebouncedSearch("");
    reset();
  };

  const chips: FilterOption[] = PROJECT_CHIPS.map((c) => ({ ...c, count: c.value === "all" ? undefined : counts[c.value] }));
  const extra = [...STAGE_FILTERS, ...TODO_FILTERS].find((f) => f.value === filter);
  const filters = extra ? [...chips, extra] : chips;

  const columns: Column<any>[] = [
    {
      key: "title",
      header: "Project",
      cell: (job) => <ProjectName refId={job.ref} title={job.title} />,
    },
    { key: "status", header: "Status", cell: (job) => <JobStatusPill status={job.status} /> },
    { key: "priority", header: "Priority", cell: (job) => <PriorityLabel priority={job.priority} />, hideBelow: "md" },
    { key: "staff", header: "Lead", cell: (job) => job.staff_name, hideBelow: "lg" },
    { key: "client", header: "Client", cell: (job) => job.client_name, hideBelow: "md" },
    { key: "due", header: "Due", cell: (job) => formatDate(job.due_date), hideBelow: "lg" },
    { key: "created", header: "Created", cell: (job) => formatDate(job.created_at) },
  ];

  const hasQuery = filter !== "all" || debouncedSearch.trim() !== "";

  return (
    <DashboardLayout>
      <div className="min-w-0 max-w-full space-y-4">
        <PageBar
          title="Projects"
          subtitle={isLoading ? "Loading…" : `${totalCount} ${totalCount === 1 ? "project" : "projects"}${filter !== "all" ? ` · ${filters.find((f) => f.value === filter)?.label}` : ""}`}
          actions={
            has("reception") ? (
              <Button asChild size="lg">
                <Link to="/reception">
                  <PackagePlus aria-hidden />
                  {logLabel}
                </Link>
              </Button>
            ) : undefined
          }
        />

        {/* The chip counts, already loaded, as figures; the late tile turns amber when anything is late. */}
        {Object.keys(counts).length > 0 && (
          <FigureTiles
            label="Projects by stage"
            figures={(["needs_quote", "workshop", "ready", "late"] as const).map((k) => {
              const n = counts[k] ?? 0;
              const max = Math.max(counts.needs_quote ?? 0, counts.workshop ?? 0, counts.ready ?? 0, counts.late ?? 0, 1);
              const late = k === "late" && n > 0;
              return {
                label: PROJECT_CHIPS.find((c) => c.value === k)!.label,
                value: n,
                tone: late ? "warning" : "plain",
                note: late ? "Past their due date" : undefined,
                meter: n / max,
              };
            })}
          />
        )}

        <ListControls
          filters={filters}
          filter={filter}
          onFilterChange={handleFilterChange}
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by project ID or title"
        />

        <DataList
          rows={jobs}
          columns={columns}
          isLoading={isLoading}
          getRowKey={(job) => job.id}
          getRowHref={(job) => `/projects/${job.id}`}
          actions={
            canQuickEdit
              ? (job) => (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Actions for ${job.ref}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem className="min-h-[40px]" onClick={() => void openQuickEdit(job)}>
                        <Pencil className="mr-2 h-4 w-4" aria-hidden />
                        Quick edit
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild className="min-h-[40px]">
                        <Link to={`/projects/${job.id}`}>Open project</Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )
              : undefined
          }
          mobile={{
            title: (job) => <ProjectName refId={job.ref} title={job.title} />,
            trailing: (job) => <JobStatusPill status={job.status} />,
            meta: (job) => [job.client_name !== "—" && job.client_name, job.staff_name !== "—" && `Lead: ${job.staff_name}`, job.due_date && `Due ${formatDate(job.due_date)}`].filter(Boolean).join(" · "),
          }}
          empty={
            hasQuery ? (
              <EmptyState
                title="No projects match"
                description="Try another filter or clear the search."
                action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                title="No projects yet"
                description="Projects start at reception, when a machine comes in or a client request is received."
                action={has("reception") ? <Button asChild><Link to="/reception"><PackagePlus aria-hidden />{logLabel}</Link></Button> : undefined}
              />
            )
          }
        />

        <ListPagination page={page} pageSize={PAGE_SIZE} total={totalCount} onPageChange={setPage} noun="projects" />
      </div>

      <Dialog open={!!quickEdit} onOpenChange={(open) => !open && !savingQuick && setQuickEdit(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Quick edit {quickEdit?.ref}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="qe-priority">Priority</Label>
              <Select value={quickForm.priority} onValueChange={(v) => setQuickForm((f) => ({ ...f, priority: v }))}>
                <SelectTrigger id="qe-priority" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {["low", "medium", "high", "urgent"].map((p) => (
                    <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="qe-due">Due date</Label>
              <DatePickerInput
                id="qe-due"
                value={quickForm.due_date}
                onChange={(v) => setQuickForm((f) => ({ ...f, due_date: v }))}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="qe-lead">Project lead</Label>
              <Select
                value={quickForm.assigned_staff_id || "__none__"}
                onValueChange={(v) => setQuickForm((f) => ({ ...f, assigned_staff_id: v === "__none__" ? "" : v }))}
              >
                <SelectTrigger id="qe-lead" className="mt-1"><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  {staffOptions.map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQuickEdit(null)} disabled={savingQuick}>Cancel</Button>
            <Button onClick={() => void saveQuickEdit()} disabled={savingQuick}>
              {savingQuick ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}


