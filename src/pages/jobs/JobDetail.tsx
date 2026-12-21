import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { jobEditSchema } from "@/lib/schemas/job";
import { useAuth } from "@/hooks/useAuth";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft, ChevronDown, Pencil, Trash2,
  FileUp, FileText, Download, MessageSquare, Paperclip,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { toast } from "sonner";
import ProjectConversation from "@/components/project/ProjectConversation";
import ProjectTasks from "@/components/project/ProjectTasks";
import ProjectParts from "@/components/project/ProjectParts";
import ShipmentPanel from "@/components/shipping/ShipmentPanel";
import { CalloutPanel } from "@/components/callouts/CalloutPanel";
import { CalloutStatusPill } from "@/components/callouts/CalloutStatusPill";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeature } from "@/hooks/useFeatureFlags";
import ProjectActivity from "@/components/project/ProjectActivity";
import ProjectFiles from "@/components/project/ProjectFiles";
import { EmptyState } from "@/components/list/EmptyState";
import { PrintMenu } from "@/components/print/PrintMenu";
import ClientProjectView from "@/components/project/ClientProjectView";
import { JobStatusPill, PriorityLabel } from "@/components/dashboard/StatusPill";
import { projectPath, projectsListPath, projectStatusLabel } from "@/lib/projects";
import StageTracker, { type Stage } from "@/components/project/StageTracker";
import ProjectMoney from "@/components/project/ProjectMoney";
import { formatDate } from "@/lib/format";
import type { NextStepKey } from "@/lib/projectNextStep";
import ProjectQuotes from "@/components/project/ProjectQuotes";
import QuoteWorkPrompt from "@/components/project/QuoteWorkPrompt";
import ProjectStageActions from "@/components/project/ProjectStageActions";
import IntakeDetails from "@/components/project/IntakeDetails";
import { useBreadcrumbLabel } from "@/lib/breadcrumbs";

interface UserOption { id: string; full_name: string; }

// The team's stage strip: every stored stage, in order. A callout ends at "Signed off".
const STAGE_KEYS = ["received", "evaluation", "quote", "pending", "in_progress", "review", "completed", "shipped"];
const TEAM_STAGES: Stage[] = STAGE_KEYS.map((s) => ({ key: s, label: projectStatusLabel(s), statuses: [s] }));
const CALLOUT_STAGES: Stage[] = [...TEAM_STAGES.slice(0, 6), { key: "shipped", label: "Signed off", statuses: ["completed", "shipped"] }];

export default function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const { role, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Task detail (notes + files)
  const [viewTask, setViewTask] = useState<any | null>(null);
  const [taskNotes, setTaskNotes] = useState<any[]>([]);
  const [newTaskNote, setNewTaskNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const [taskAttachments, setTaskAttachments] = useState<any[]>([]);

  // Task attachments
  const [uploadingTask, setUploadingTask] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [generatingReport, setGeneratingReport] = useState(false);
  const taskFileInputRef = useRef<HTMLInputElement>(null);

  // Edit job
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<any>({});

  const canEdit = role === "admin" || role === "manager";
  const { has } = usePermissions();
  const canPlan = canEdit || has("planning");
  const canQuote = canEdit || has("reception") || has("planning");
  const canQuality = canEdit || has("quality");
  // Bumped when tasks and parts are made from a quote, so the parts list reloads.
  const [partsVersion, setPartsVersion] = useState(0);
  const isStores = has("inventory");
  const canAddUpdate = role === "admin" || role === "manager" || role === "staff";
  const inventoryOn = useFeature("inventory");
  const shippingOn = useFeature("shipping");
  // Boxes hidden before their stage, opened from the "Add tasks · Request parts" line.
  const [revealed, setRevealed] = useState<{ tasks?: boolean; parts?: boolean }>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const [partsEmpty, setPartsEmpty] = useState(true);
  // Bumped by the stage banner to open the matching box's dialog.
  const [signals, setSignals] = useState<Partial<Record<NextStepKey, number>>>({});

  const jobQuery = useQuery({
    queryKey: ["job", id],
    enabled: !!id,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("jobs").select("*").eq("id", id!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const job: any = jobQuery.data ?? null;
  const loadState: "loading" | "error" | "not_found" | "ready" =
    jobQuery.isLoading ? "loading" : jobQuery.isError ? "error" : !job ? "not_found" : "ready";

  const tasksQuery = useQuery({
    queryKey: ["job-tasks", id],
    enabled: !!id && role !== "client",
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("job_tasks").select("*").eq("job_id", id!).order("created_at");
      if (error) throw error;
      if (!data) return [];
      const assigneeIds = [...new Set(data.filter((t) => t.assigned_to).map((t) => t.assigned_to as string))];
      const nameMap: Record<string, string> = {};
      if (assigneeIds.length > 0) {
        const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", assigneeIds);
        if (profiles) profiles.forEach((p) => { nameMap[p.id] = p.full_name || "Unknown"; });
      }
      return data.map((t) => ({ ...t, assignee_name: t.assigned_to ? nameMap[t.assigned_to] || "Unknown" : null }));
    },
  });
  const tasks: any[] = tasksQuery.data ?? [];

  // Only editors (admins/managers) need the full staff/client dropdown lists.
  const usersQuery = useQuery({
    queryKey: ["job-edit-users"],
    enabled: canEdit,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data: roles, error: rolesErr } = await supabase.from("user_roles").select("user_id, role").in("role", ["staff", "client"]);
      if (rolesErr) throw rolesErr;
      if (!roles?.length) return { staff: [] as UserOption[], clients: [] as UserOption[] };
      const allIds = [...new Set(roles.map((r) => r.user_id))];
      const { data: profiles, error: profErr } = await supabase.from("profiles").select("id, full_name").in("id", allIds);
      if (profErr) throw profErr;
      const profileMap = new Map((profiles ?? []).map((p) => [p.id, p.full_name || "Unknown"]));
      return {
        staff: roles.filter((r) => r.role === "staff").map((r) => ({ id: r.user_id, full_name: profileMap.get(r.user_id) || "Unknown" })),
        clients: roles.filter((r) => r.role === "client").map((r) => ({ id: r.user_id, full_name: profileMap.get(r.user_id) || "Unknown" })),
      };
    },
  });
  const staffUsers = usersQuery.data?.staff ?? [];
  const clientUsers = usersQuery.data?.clients ?? [];

  // Staff can't read profiles directly, so the people on this project come from an RPC.
  // Reloaded whenever they change: after an edit, a reload, or someone else's update.
  const clientId = job?.client_id ?? null;
  const leadId = job?.assigned_staff_id ?? null;
  const receivedById = job?.received_by ?? null;
  const peopleQuery = useQuery({
    queryKey: ["job-people", id, clientId, leadId, receivedById],
    enabled: !!id && !!job,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: people, error } = await supabase.rpc("project_people", { _job_id: id! });
      if (error) throw error;
      const find = (person: string) => people?.find((p) => p.person === person);
      const client = find("client");
      return {
        staffName: find("lead")?.full_name || "—",
        clientName: client?.full_name || "—",
        clientContact: client ? { company: client.company_name, phone: client.phone, email: client.email } : null,
        receivedBy: find("received_by")?.full_name || undefined,
      };
    },
  });
  const staffName = peopleQuery.data?.staffName ?? "—";
  const clientName = peopleQuery.data?.clientName ?? "—";
  const clientContact = peopleQuery.data?.clientContact ?? null;
  const receivedBy = peopleQuery.data?.receivedBy;

  const setJobCache = (updater: (prev: any) => any) => {
    if (!id) return;
    queryClient.setQueryData(["job", id], (prev: any) => updater(prev));
  };

  useBreadcrumbLabel(projectPath(id ?? ""), job?.ref);

  // Mark any unread notifications that link to this job as read
  useEffect(() => {
    if (!id || !user?.id) return;
    void supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", user.id)
      .eq("read", false)
      .in("link", [`/jobs/${id}`, projectPath(id)]);
  }, [id, user?.id]);

  // Real-time job status updates
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`job-detail-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "jobs", filter: `id=eq.${id}` },
        (payload) => queryClient.setQueryData(["job", id], (prev: any) => (prev ? { ...prev, ...payload.new } : prev)))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [id, queryClient]);

  // Status and logged hours change when tasks are marked done or time is logged.
  const reloadJob = async () => {
    if (!id) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["job", id] }),
      queryClient.invalidateQueries({ queryKey: ["job-tasks", id] }),
    ]);
  };
  const loadJob = () => jobQuery.refetch();


  const fetchTaskDetails = async (taskId: string) => {
    const [{ data: notes }, { data: files }] = await Promise.all([
      (supabase.from as any)("job_task_notes").select("*").eq("task_id", taskId).order("created_at"),
      (supabase.from as any)("job_attachments").select("*").eq("task_id", taskId).order("created_at", { ascending: false }),
    ]);
    const noteList = notes || [];
    const authorIds = [...new Set(noteList.map((n: any) => n.user_id))] as string[];
    let authorMap: Record<string, string> = {};
    if (authorIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", authorIds);
      if (profiles) profiles.forEach(p => { authorMap[p.id] = p.full_name || "Unknown"; });
    }
    setTaskNotes(noteList.map((n: any) => ({ ...n, author_name: authorMap[n.user_id] || "Unknown" })));
    const fileList = files || [];
    setTaskAttachments(fileList);
    if (fileList.length > 0) generateSignedUrls(fileList);
  };

  // Storage helpers
  const generateSignedUrls = async (attachments: any[]) => {
    const newUrls: Record<string, string> = {};
    await Promise.all(
      attachments.map(async (a) => {
        const { data } = await supabase.storage.from("job-attachments").createSignedUrl(a.file_path, 3600);
        if (data?.signedUrl) newUrls[a.file_path] = data.signedUrl;
      })
    );
    setSignedUrls(prev => ({ ...prev, ...newUrls }));
  };
  const getFileUrl = (path: string) => signedUrls[path] || "";
  const isImage = (type: string) => type.startsWith("image/");


  const handleUploadTaskFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !viewTask) return;
    setUploadingTask(true);
    const ext = file.name.split(".").pop();
    const path = `${id}/${viewTask.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error: uploadErr } = await supabase.storage.from("job-attachments").upload(path, file);
    if (uploadErr) { toast.error(uploadErr.message); setUploadingTask(false); return; }
    const { error: dbErr } = await (supabase.from as any)("job_attachments").insert({
      job_id: id!, task_id: viewTask.id, uploaded_by: user!.id,
      file_name: file.name, file_path: path, file_type: file.type, file_size: file.size,
    });
    if (dbErr) {
      toast.error(dbErr.message);
      setUploadingTask(false);
      return;
    }
    toast.success("File uploaded");
    setUploadingTask(false);
    fetchTaskDetails(viewTask.id);
    e.target.value = "";
  };

  const handleDeleteAttachment = async (attachmentId: string, filePath: string, isTaskLevel: boolean) => {
    const { error: storageErr } = await supabase.storage.from("job-attachments").remove([filePath]);
    if (storageErr) { toast.error(storageErr.message); return; }
    const { error: dbErr } = await (supabase.from as any)("job_attachments").delete().eq("id", attachmentId);
    if (dbErr) { toast.error(dbErr.message); return; }
    if (isTaskLevel && viewTask) fetchTaskDetails(viewTask.id);
    toast.success("File removed");
  };

  const handleAddTaskNote = async () => {
    if (!newTaskNote.trim() || !viewTask) return;
    setAddingNote(true);
    const { error } = await (supabase.from as any)("job_task_notes").insert({
      task_id: viewTask.id, user_id: user!.id, note: newTaskNote.trim(),
    });
    setAddingNote(false);
    if (error) { toast.error(error.message); return; }
    setNewTaskNote("");
    fetchTaskDetails(viewTask.id);
  };

  const handleOpenEdit = () => {
    if (!job) return;
    setEditForm({
      title: job.title, description: job.description || "", priority: job.priority,
      due_date: job.due_date || "", estimated_hours: job.estimated_hours?.toString() || "",
      assigned_staff_id: job.assigned_staff_id || "", client_id: job.client_id || "",
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!job) return;
    const validation = jobEditSchema.safeParse({
      ...editForm,
      estimated_hours: editForm.estimated_hours ? parseFloat(editForm.estimated_hours as string) : null,
      assigned_staff_id: editForm.assigned_staff_id || null,
      client_id: editForm.client_id || null,
    });
    if (!validation.success) {
      toast.error(validation.error.issues[0]?.message ?? "Please fix form errors");
      return;
    }
    const payload: any = {
      title: editForm.title, description: editForm.description || null, priority: editForm.priority,
      due_date: editForm.due_date || null,
      estimated_hours: editForm.estimated_hours ? parseFloat(editForm.estimated_hours) : null,
      assigned_staff_id: editForm.assigned_staff_id || null, client_id: editForm.client_id || null,
    };
    // A walk-in project given a registered client: their record holds the contact details now,
    // so clear the walk-in ones before they go stale (quote emails would use them).
    if (payload.client_id && payload.client_id !== job.client_id) {
      Object.assign(payload, { contact_name: null, contact_phone: null, contact_email: null });
    }
    const { error } = await supabase.from("jobs").update(payload).eq("id", job.id);
    if (error) { toast.error(error.message); return; }
    setJobCache((prev) => (prev ? { ...prev, ...payload } : prev));
    setEditOpen(false);
    toast.success("Project updated");
  };

  if (loadState === "error" || loadState === "not_found") {
    const isError = loadState === "error";
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-xl space-y-4">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate(projectsListPath(role))}>
            <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
            Back to projects
          </Button>
          <div data-card="" className="px-4 py-10 text-center">
            <EmptyState
              title={isError ? "Couldn't load this project" : "Project not found"}
              description={
                isError
                  ? "Check your connection and try again."
                  : "It may have been deleted, or you may not have access to it."
              }
              action={
                isError ? (
                  <Button onClick={() => void loadJob()}>Try again</Button>
                ) : (
                  <Button asChild>
                    <Link to={projectsListPath(role)}>Back to projects</Link>
                  </Button>
                )
              }
            />
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (!job) return (
    <DashboardLayout>
      <div className="space-y-6 max-w-6xl" aria-busy="true">
        <h1 className="sr-only">Loading project…</h1>
        <Skeleton className="h-9 w-40 rounded-full" />
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-3">
            <Skeleton className="h-11 w-72" />
            <Skeleton className="h-4 w-80" />
          </div>
          <Skeleton className="h-11 w-32 shrink-0 rounded-full" />
        </div>
        <Skeleton className="h-24 rounded-3xl" />
        <Skeleton className="h-40 rounded-3xl" />
        <Skeleton className="h-48 rounded-3xl" />
      </div>
    </DashboardLayout>
  );

  if (role === "client") {
    return (
      <DashboardLayout>
        <ClientProjectView project={job} onStatusChange={(status) => setJobCache((prev) => (prev ? { ...prev, status } : prev))} />
      </DashboardLayout>
    );
  }

  const backPath = projectsListPath(role);
  const canUploadIntake = canEdit || job.assigned_staff_id === user?.id;
  const hoursProgress = job.estimated_hours && job.actual_hours
    ? Math.min(100, (parseFloat(job.actual_hours) / parseFloat(job.estimated_hours)) * 100) : null;

  const status: string = job.status;
  // Before approval (or once closed) tasks and parts can't have content yet, so their boxes wait.
  const early = ["received", "evaluation", "quote", "cancelled"].includes(status);
  // A technician (no quoting or planning) gets the short view: tasks, photos, parts, notes. No prices.
  const isTech = !canPlan && !canQuote;
  const showQuotes = canQuote || canPlan || has("billing");
  const canInvoice = canEdit || (has("billing") && !!job.client_id);
  const canSeeMoney = canEdit || has("billing");
  const invoiceInHeader = canInvoice && status === "completed";
  const canSign = role === "admin" || role === "manager" || (job.callout_crew ?? []).includes(user?.id);
  const showTasks = !early || tasks.length > 0 || !!revealed.tasks;
  // Parts that already exist always show; only an empty box waits for its stage.
  const hideEmptyParts = early && !revealed.parts;
  const machine = [job.make_model, job.registration, job.serial_number].filter(Boolean).join(" · ");
  const clientLabel = clientName !== "—" ? clientName : null;

  const scrollTo = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  const onStep = (key: NextStepKey) => {
    if (key === "plan_work") {
      // The first button in the plan area is the accepted quote's "Plan the work", or else "Add task".
      const area = document.getElementById("project-plan");
      area?.scrollIntoView({ behavior: "smooth", block: "start" });
      area?.querySelector<HTMLButtonElement>("button:not([disabled])")?.click();
      return;
    }
    setSignals((v) => ({ ...v, [key]: (v[key] ?? 0) + 1 }));
  };

  const arrivalPhotos = (
    <ProjectFiles
      jobId={job.id}
      title="Condition on arrival"
      description="Photos taken when the machine was received. The client can see these."
      kinds={["intake"]}
      uploadKind={canUploadIntake ? "intake" : undefined}
      photos
      canDelete={() => role === "admin"}
      emptyText="No arrival photos yet. Add them when the machine comes in."
    />
  );
  const tasksBox = showTasks && (
    <div id="project-tasks" className="space-y-6">
      {showQuotes && <QuoteWorkPrompt project={job} canPlan={canPlan} onPlanned={() => setPartsVersion((v) => v + 1)} />}
      <ProjectTasks
        project={job}
        canPlan={canPlan}
        onChanged={reloadJob}
        onOpenTask={(task) => { setViewTask(task); setNewTaskNote(""); fetchTaskDetails(task.id); }}
      />
    </div>
  );
  const partsBox = inventoryOn && (
    <div id="project-parts">
      <ProjectParts key={partsVersion} project={job} isStores={isStores} onChanged={reloadJob} hideWhenEmpty={hideEmptyParts} onEmpty={setPartsEmpty} />
    </div>
  );
  const quotesBox = showQuotes && (
    <ProjectQuotes project={job} canQuote={canQuote} customerName={clientLabel} onChanged={reloadJob} openSignal={signals.write_quote ?? 0} />
  );
  const laterLinks = [
    !showTasks && canPlan && { label: "Add tasks", onClick: () => { setRevealed((r) => ({ ...r, tasks: true })); scrollTo("project-tasks"); } },
    inventoryOn && hideEmptyParts && partsEmpty && { label: "Request parts", onClick: () => { setRevealed((r) => ({ ...r, parts: true })); scrollTo("project-parts"); } },
    early && { label: "Upload file", onClick: () => { setMoreOpen(true); scrollTo("project-files"); } },
  ].filter(Boolean) as { label: string; onClick: () => void }[];

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-6xl">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate(backPath)}>
          <ArrowLeft className="mr-2 h-4 w-4" />Back to projects
        </Button>

        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
          <div className="min-w-0 max-w-3xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {job.is_callout ? <CalloutStatusPill status={job.status} /> : <JobStatusPill status={job.status} />}
              {(job.priority === "urgent" || job.priority === "high") && <PriorityLabel priority={job.priority} />}
            </div>
            <h1 className="font-wide break-words text-[32px] leading-none sm:text-[40px] lg:text-[44px]">{job.title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              <span className="font-mono text-foreground">{job.ref}</span>
              {clientLabel && <> · {clientLabel}</>}
              {job.due_date && <> · Due {formatDate(job.due_date)}</>}
            </p>
            {job.description && <p className="mt-3 max-w-prose whitespace-pre-line text-sm text-muted-foreground">{job.description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
          {canAddUpdate && <PrintMenu projectId={job.id} />}
          {canEdit && (
            <>
              <Button variant="outline" size="lg" disabled={generatingReport} onClick={async () => {
                setGeneratingReport(true);
                try {
                  // The PDF library is large; load it only when a report is requested.
                  const { generateJobReport } = await import("@/lib/jobReportPdf");
                  await generateJobReport(job.id);
                } finally {
                  setGeneratingReport(false);
                }
              }}>
                <Download className="h-4 w-4" />{generatingReport ? "Generating…" : "Project report"}
              </Button>
              <Button variant="outline" size="lg" onClick={handleOpenEdit}>
                <Pencil className="h-4 w-4" />Edit
              </Button>
            </>
          )}
          {/* Before Ready to ship, Create invoice (for a deposit, say) is in the stage banner's "…" menu. */}
          {invoiceInHeader && (
            <Button size="lg" asChild>
              <Link to={`/invoices/new?jobId=${job.id}`}>Create invoice</Link>
            </Button>
          )}
          </div>
        </header>

        <section aria-label="Where the project is" data-card="" className="p-4 sm:p-5">
          <StageTracker status={job.status} stages={job.is_callout ? CALLOUT_STAGES : TEAM_STAGES} />
        </section>

        {/* Left: stage banner, this stage's work, conversation. Right: who, what and when, and "More". */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">

        <ProjectStageActions
          project={job}
          tasks={tasks}
          can={{
            quote: canQuote, plan: canPlan, quality: canQuality, edit: canEdit,
            ship: shippingOn && has("shipping"), invoice: canInvoice, sign: canSign,
          }}
          invoiceInHeader={invoiceInHeader}
          onStep={onStep}
          onChanged={reloadJob}
        />

        {job.is_callout ? (
          <CalloutPanel
            project={job}
            canSign={canSign}
            canReschedule={role === "manager" || has("reception") || has("planning")}
            onChanged={reloadJob}
            openSignal={signals.sign_off ?? 0}
          />
        ) : (
          shippingOn && <ShipmentPanel project={job} canShip={has("shipping")} onChanged={reloadJob} openSignal={signals.tell_client ?? 0} />
        )}

        {early ? <>{quotesBox}{tasksBox}{isTech && arrivalPhotos}{partsBox}</> : <>{tasksBox}{isTech && arrivalPhotos}{partsBox}{quotesBox}</>}

        {laterLinks.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
            <span className="mr-1">Later:</span>
            {laterLinks.map((l, i) => (
              <span key={l.label} className="inline-flex items-center gap-x-1">
                {i > 0 && <span aria-hidden>·</span>}
                <Button variant="link" size="sm" className="h-auto px-1 py-1" onClick={l.onClick}>{l.label}</Button>
              </span>
            ))}
          </p>
        )}

        <ProjectConversation
          project={job}
          clientName={clientLabel ?? undefined}
          teamIds={tasks.map((t) => t.assigned_to).filter(Boolean)}
        />

        </div>{/* end left column */}

        <aside className="space-y-6" aria-label="Project details">
          {canSeeMoney && <ProjectMoney projectId={job.id} refreshKey={`${job.status}|${job.updated_at}`} />}
          <Card>
            <CardContent className="pt-6">
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Client</dt>
                  <dd data-testid="project-client">{clientName}</dd>
                  {clientContact?.company && clientContact.company !== clientName && (
                    <dd className="text-xs text-muted-foreground">{clientContact.company}</dd>
                  )}
                  {clientContact?.phone && (
                    <dd><a href={`tel:${clientContact.phone}`} className="text-xs text-muted-foreground hover:underline">{clientContact.phone}</a></dd>
                  )}
                  {clientContact?.email && (
                    <dd><a href={`mailto:${clientContact.email}`} className="break-all text-xs text-muted-foreground hover:underline">{clientContact.email}</a></dd>
                  )}
                </div>
                {(machine || job.asset_id) && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Machine</dt>
                    {machine && <dd>{machine}</dd>}
                    {job.asset_id && (
                      <dd><Link to={`/assets/${job.asset_id}`} className="font-medium text-primary hover:underline">Service history</Link></dd>
                    )}
                  </div>
                )}
                <div>
                  <dt className="text-xs text-muted-foreground">Project lead</dt>
                  <dd data-testid="project-lead">{staffName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Priority</dt>
                  <dd className="capitalize">{job.priority}</dd>
                </div>
                {job.due_date && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Due date</dt>
                    <dd>{formatDate(job.due_date)}</dd>
                  </div>
                )}
                {(job.estimated_hours || job.actual_hours) && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Hours</dt>
                    <dd className="tabular-nums">
                      {job.actual_hours ? `${job.actual_hours} h logged` : "None logged"}
                      {job.estimated_hours ? ` of ${job.estimated_hours} h estimated` : ""}
                    </dd>
                    {hoursProgress !== null && (
                      <dd className="mt-2">
                        <span role="progressbar" aria-label="Hours used against estimate" aria-valuenow={Math.round(hoursProgress)} aria-valuemin={0} aria-valuemax={100} className="block h-2 overflow-hidden rounded-full bg-hatch">
                          <span className="block h-full rounded-full bg-primary" style={{ width: `${hoursProgress}%` }} />
                        </span>
                      </dd>
                    )}
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          <Collapsible open={moreOpen} onOpenChange={setMoreOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="lg" className="w-full justify-between">
                <span>More <span className="font-normal text-muted-foreground">· intake, {isTech ? "" : "photos, "}files, activity</span></span>
                <ChevronDown className={`h-4 w-4 transition-transform ${moreOpen ? "rotate-180" : ""}`} aria-hidden />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-4 pt-4">
              <IntakeDetails project={job} receivedBy={receivedBy} canEdit={canQuote} onChanged={reloadJob} />
              {!isTech && arrivalPhotos}
              <div id="project-files">
                <ProjectFiles
                  jobId={job.id}
                  title="Files"
                  description="Team only unless you share a file with the client."
                  kinds={["work", "shared", "client", "delivery", "handoff"]}
                  includeTaskFiles
                  uploadKind="work"
                  canShare={canEdit}
                  canDelete={(a) => canEdit || a.uploaded_by === user?.id}
                  emptyText="No files yet."
                />
              </div>
              <ProjectActivity jobId={job.id} createdAt={job.created_at} refreshKey={`${job.status}|${job.updated_at}`} callout={job.is_callout} />
            </CollapsibleContent>
          </Collapsible>
        </aside>
        </div>{/* end grid */}

        {/* Edit Job Dialog */}
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Edit project</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div><Label htmlFor="f-title">Title</Label><Input id="f-title" value={editForm.title || ""} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></div>
              <div><Label htmlFor="f-description">Description</Label><Textarea id="f-description" value={editForm.description || ""} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="f-priority">Priority</Label>
                  <Select value={editForm.priority} onValueChange={(v) => setEditForm({ ...editForm, priority: v })}>
                    <SelectTrigger id="f-priority" className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["low", "medium", "high", "urgent"].map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div><Label htmlFor="f-due-date">Due Date</Label><DatePickerInput id="f-due-date" value={editForm.due_date || ""} onChange={(v) => setEditForm({ ...editForm, due_date: v })} className="mt-1" /></div>
              </div>
              <div>
                <Label htmlFor="f-estimated-hours">Estimated Hours</Label>
                <Input id="f-estimated-hours" type="number" min="0" step="0.5" value={editForm.estimated_hours || ""} onChange={(e) => setEditForm({ ...editForm, estimated_hours: e.target.value })} className="mt-1" />
              </div>
              <div>
                <Label htmlFor="f-assign-staff">Project lead</Label>
                <Select value={editForm.assigned_staff_id || "__none__"} onValueChange={(v) => setEditForm({ ...editForm, assigned_staff_id: v === "__none__" ? "" : v })}>
                  <SelectTrigger id="f-assign-staff" className="mt-1"><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {staffUsers.map(u => <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">The person the client deals with. Give out the work itself as tasks.</p>
              </div>
              <div>
                <Label htmlFor="f-assign-client">Assign Client</Label>
                <Select value={editForm.client_id || "__none__"} onValueChange={(v) => setEditForm({ ...editForm, client_id: v === "__none__" ? "" : v })}>
                  <SelectTrigger id="f-assign-client" className="mt-1"><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {clientUsers.map(u => <SelectItem key={u.id} value={u.id}>{u.full_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={handleSaveEdit} className="w-full">Save Changes</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Task Detail Dialog (notes + files) */}
        <Dialog open={!!viewTask} onOpenChange={(v) => { if (!v) { setViewTask(null); setTaskNotes([]); setTaskAttachments([]); } }}>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{viewTask?.title}</DialogTitle></DialogHeader>
            {viewTask?.description && <p className="text-sm text-muted-foreground -mt-2 mb-1">{viewTask.description}</p>}
            <div className="space-y-6">
              <div>
                <h4 className="text-sm font-semibold mb-3 flex items-center gap-2">
                  <MessageSquare className="h-4 w-4" />Notes
                </h4>
                {taskNotes.length > 0 && (
                  <div className="space-y-3 mb-4">
                    {taskNotes.map(n => (
                      <div key={n.id} className="border-l-2 border-border pl-3">
                        <p className="text-sm">{n.note}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{n.author_name} · {new Date(n.created_at).toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                )}
                {taskNotes.length === 0 && <p className="text-sm text-muted-foreground mb-3">No notes yet.</p>}
                {canAddUpdate && (
                  <div className="space-y-2">
                    <Textarea aria-label="Task note" placeholder="Add a note..." value={newTaskNote} onChange={(e) => setNewTaskNote(e.target.value)} rows={2} />
                    <Button size="sm" disabled={addingNote || !newTaskNote.trim()} onClick={handleAddTaskNote}>
                      {addingNote ? "Saving..." : "Add Note"}
                    </Button>
                  </div>
                )}
              </div>
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-semibold flex items-center gap-2">
                    <Paperclip className="h-4 w-4" />Files
                  </h4>
                  {canAddUpdate && (
                    <Button size="sm" variant="outline" disabled={uploadingTask} onClick={() => taskFileInputRef.current?.click()}>
                      <FileUp className="mr-2 h-3 w-3" />{uploadingTask ? "Uploading..." : "Upload"}
                    </Button>
                  )}
                </div>
                <input ref={taskFileInputRef} type="file" className="hidden" onChange={handleUploadTaskFile} />
                {taskAttachments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No files attached.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {taskAttachments.map(a => (
                      <div key={a.id} className="relative group border rounded-lg overflow-hidden">
                        {isImage(a.file_type) ? (
                          <img src={getFileUrl(a.file_path)} alt={a.file_name} className="w-full h-20 object-cover" loading="lazy" />
                        ) : (
                          <div className="w-full h-20 flex items-center justify-center bg-muted">
                            <FileText className="h-7 w-7 text-muted-foreground" />
                          </div>
                        )}
                        <div className="p-1.5"><p className="text-xs truncate">{a.file_name}</p></div>
                        <div className="absolute right-1 top-1 flex gap-1 transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                          <Button size="icon" variant="secondary" className="relative h-8 w-8 after:absolute after:-inset-1 after:content-['']" asChild>
                            <a href={getFileUrl(a.file_path)} target="_blank" rel="noreferrer" aria-label={`Download ${a.file_name}`}>
                              <Download className="h-4 w-4" aria-hidden />
                            </a>
                          </Button>
                          {canEdit && (
                            <Button
                              size="icon"
                              variant="destructive"
                              className="relative h-8 w-8 after:absolute after:-inset-1 after:content-['']"
                              aria-label={`Delete ${a.file_name}`}
                              onClick={() => handleDeleteAttachment(a.id, a.file_path, true)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}
