import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { appointmentSchema } from "@/lib/schemas/appointment";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Plus, MoreHorizontal, Briefcase, Download, FileText } from "lucide-react";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Checkbox } from "@/components/ui/checkbox";
import { generateICS, downloadICS } from "@/lib/ical";
import { toast } from "sonner";
import { sendEmail, appointmentConfirmedEmailHtml, emailAppointmentStatus } from "@/lib/email";
import { usePagination, PAGE_SIZE } from "@/hooks/usePagination";
import { PageBar } from "@/components/dashboard/PageBar";
import { StatusPill, type StatusTone } from "@/components/dashboard/StatusPill";
import { ListControls, type FilterOption } from "@/components/list/ListControls";
import { DataList, type Column } from "@/components/list/DataList";
import { ListPagination } from "@/components/list/ListPagination";
import { EmptyState } from "@/components/list/EmptyState";
import { todayIso } from "@/lib/dashboardQueries";
import { slotTaken } from "@/lib/appointments";

const APPT_TONE: Record<string, StatusTone> = {
  pending: "neutral", confirmed: "info", in_progress: "info", completed: "success", cancelled: "neutral",
};
const APPT_LABEL: Record<string, string> = {
  pending: "Pending", confirmed: "Confirmed", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled",
};

function formatDate(iso: string) {
  return iso ? new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "—";
}

// Collections and deliveries are booked from the client's choice in Shipping,
// which keeps them linked to the project, so they aren't offered here.
const APPT_TYPES = ["consultation", "repair", "inspection"];
const APPT_STATUSES = ["pending", "confirmed", "in_progress", "completed", "cancelled"];

interface UserOption { id: string; full_name: string; }

const emptyForm = {
  title: "", client_id: "", appointment_date: "", appointment_time: "",
  type: "consultation", duration_minutes: "60", notes: "",
};

export default function AdminAppointments() {
  const navigate = useNavigate();
  const [appointments, setAppointments] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [clients, setClients] = useState<UserOption[]>([]);

  // Appointment create/edit dialog
  const [open, setOpen] = useState(false);
  const [editItem, setEditItem] = useState<any | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  // Staff may double-book on purpose (several bays), so a taken time is a warning, not a block.
  const [clash, setClash] = useState(false);
  const setWhen = (patch: Partial<typeof emptyForm>) => { setForm((f) => ({ ...f, ...patch })); setClash(false); };

  // Delete confirmation
  const [deleteId, setDeleteId] = useState<string | null>(null);


  const { page, setPage, reset } = usePagination();
  const [filter, setFilter] = useState("upcoming");

  const fetchAppointments = async (currentPage = page, currentFilter = filter) => {
    setIsLoading(true);
    const today = todayIso();
    let query = supabase.from("appointments").select("*", { count: "exact" });
    if (currentFilter === "upcoming") {
      query = query.gte("appointment_date", today).not("status", "in", "(completed,cancelled)")
        .order("appointment_date", { ascending: true }).order("appointment_time", { ascending: true });
    } else if (currentFilter === "today") {
      query = query.eq("appointment_date", today).order("appointment_time", { ascending: true });
    } else if (currentFilter === "past") {
      query = query.lt("appointment_date", today).order("appointment_date", { ascending: false });
    } else {
      query = query.order("appointment_date", { ascending: false });
    }
    const { data: appts, count } = await query.range(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE - 1);

    setTotalCount(count ?? 0);
    if (!appts) { setAppointments([]); setIsLoading(false); return; }

    const clientIds = [...new Set(appts.map(a => a.client_id).filter(Boolean))];
    let clientMap: Record<string, string> = {};
    if (clientIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", clientIds);
      if (profiles) profiles.forEach(p => { clientMap[p.id] = p.full_name || "Unknown"; });
    }
    setAppointments(appts.map(a => ({ ...a, client_name: clientMap[a.client_id] || "—" })));
    setIsLoading(false);
  };

  const fetchUsers = async () => {
    const { data: roles } = await supabase.from("user_roles").select("user_id, role").eq("role", "client");
    if (!roles) return;
    const allIds = [...new Set(roles.map(r => r.user_id))];
    if (allIds.length === 0) return;
    const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", allIds);
    if (!profiles) return;
    const profileMap = new Map(profiles.map(p => [p.id, p.full_name || "Unknown"]));
    setClients(roles.filter(r => r.role === "client").map(r => ({ id: r.user_id, full_name: profileMap.get(r.user_id) || "Unknown" })));
  };

  useEffect(() => {
    fetchAppointments(page, filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, filter]);
  useEffect(() => { fetchUsers(); }, []);

  // Appointment save (create or update)
  const handleSave = async () => {
    const validation = appointmentSchema.safeParse({
      ...form,
      duration_minutes: parseInt(form.duration_minutes) || 60,
    });
    if (!validation.success) {
      toast.error(validation.error.issues[0]?.message ?? "Please fix form errors");
      return;
    }
    const payload = {
      title: form.title,
      client_id: form.client_id,
      appointment_date: form.appointment_date,
      appointment_time: form.appointment_time,
      type: form.type,
      duration_minutes: parseInt(form.duration_minutes) || 60,
      notes: form.notes || null,
    };

    // Only check when the time is new: an edited booking's own slot isn't a clash.
    const moved = !editItem || editItem.appointment_date !== form.appointment_date
      || String(editItem.appointment_time).slice(0, 5) !== form.appointment_time.slice(0, 5);
    if (moved && !clash && (await slotTaken(form.appointment_date, form.appointment_time))) {
      setClash(true);
      return;
    }

    if (editItem) {
      const { error } = await supabase.from("appointments").update(payload).eq("id", editItem.id);
      if (error) { toast.error(error.message); return; }
      toast.success("Appointment updated");
    } else {
      // The workshop made it, so it's confirmed (and the email says so).
      const { error } = await supabase.from("appointments").insert({ ...payload, status: "confirmed" });
      if (error) { toast.error(error.message); return; }
      toast.success("Appointment created");
      if (form.client_id) {
        sendEmail({
          to_user_id: form.client_id,
          subject: `Appointment confirmed: ${form.title}`,
          html: appointmentConfirmedEmailHtml(form.title, form.appointment_date, form.appointment_time),
        }).catch(() => {});
      }
    }

    setOpen(false);
    setEditItem(null);
    setForm({ ...emptyForm });
    setClash(false);
    fetchAppointments(page);
  };

  const handleOpenEdit = (appt: any) => {
    setEditItem(appt);
    setForm({
      title: appt.title,
      client_id: appt.client_id,
      appointment_date: appt.appointment_date,
      appointment_time: appt.appointment_time,
      type: appt.type || "consultation",
      duration_minutes: appt.duration_minutes?.toString() || "60",
      notes: appt.notes || "",
    });
    setOpen(true);
  };

  const handleStatusChange = async (id: string, status: string) => {
    const { error } = await supabase.from("appointments").update({ status }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    const appt = appointments.find((a) => a.id === id);
    if (appt) emailAppointmentStatus(appt, status);
    setAppointments(prev => prev.map(a => a.id === id ? { ...a, status } : a));
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from("appointments").delete().eq("id", deleteId);
    if (error) { toast.error(error.message); return; }
    toast.success("Appointment deleted");
    setDeleteId(null);
    fetchAppointments(page);
  };

  // Projects start at Reception; an appointment that already became one opens it.
  const handleOpenCreateJob = (appt: any) => navigate(appt.job_id ? `/projects/${appt.job_id}` : `/reception?appointment=${appt.id}`);

  const handleExportCalendar = () => {
    const events = appointments.map(a => ({
      title: a.title,
      date: a.appointment_date,
      time: a.appointment_time?.slice(0, 5),
      durationMinutes: a.duration_minutes || 60,
      description: a.notes || undefined,
    }));
    downloadICS("appointments", generateICS(events, "Workshop Appointments"));
  };

  const filters: FilterOption[] = [
    { value: "upcoming", label: "Upcoming" },
    { value: "today", label: "Today" },
    { value: "past", label: "Past" },
    { value: "all", label: "All" },
  ];

  const statusPill = (a: any) => (
    <StatusPill tone={APPT_TONE[a.status] ?? "neutral"}>{APPT_LABEL[a.status] ?? a.status}</StatusPill>
  );

  const columns: Column<any>[] = [
    { key: "title", header: "Appointment", cell: (a) => a.title },
    { key: "client", header: "Client", cell: (a) => a.client_name, hideBelow: "md" },
    { key: "when", header: "When", cell: (a) => `${formatDate(a.appointment_date)} · ${(a.appointment_time || "").slice(0, 5)}` },
    { key: "type", header: "Type", cell: (a) => <span className="capitalize">{a.type}</span>, hideBelow: "lg" },
    { key: "status", header: "Status", cell: statusPill },
  ];

  return (
    <DashboardLayout>
      <div className="min-w-0 max-w-full space-y-4">
        <PageBar
          title="Appointments"
          subtitle={isLoading ? "Loading…" : `${totalCount} ${filters.find((f) => f.value === filter)?.label.toLowerCase()} ${totalCount === 1 ? "appointment" : "appointments"}`}
          actions={
            <>
              {appointments.length > 0 && (
                <Button variant="outline" onClick={handleExportCalendar}>
                  <Download />
                  <span className="hidden sm:inline">Export to calendar</span>
                  <span className="sr-only sm:hidden">Export to calendar</span>
                </Button>
              )}
              <Button onClick={() => { setEditItem(null); setForm({ ...emptyForm }); setOpen(true); }}>
                <Plus />
                New appointment
              </Button>
            </>
          }
        />

        <ListControls filters={filters} filter={filter} onFilterChange={(v) => { setFilter(v); reset(); }} />

        <DataList
          rows={appointments}
          columns={columns}
          isLoading={isLoading}
          getRowKey={(a) => a.id}
          getRowHref={(a) => `/appointments/${a.id}`}
          mobile={{
            title: (a) => a.title,
            trailing: statusPill,
            meta: (a) => [`${formatDate(a.appointment_date)} · ${(a.appointment_time || "").slice(0, 5)}`, a.client_name !== "—" && a.client_name].filter(Boolean).join(" · "),
          }}
          actions={(a) => (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Actions for ${a.title}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Mark as</DropdownMenuLabel>
                {APPT_STATUSES.filter((st) => st !== a.status).map((st) => (
                  <DropdownMenuItem key={st} className="min-h-[40px]" onClick={() => handleStatusChange(a.id, st)}>
                    {APPT_LABEL[st]}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-[40px]" onClick={() => handleOpenCreateJob(a)}>
                  <Briefcase className="mr-2 h-4 w-4" />{a.job_id ? "Open its project" : "Log as a project"}
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-[40px]" onClick={() => handleOpenEdit(a)}>Edit</DropdownMenuItem>
                <DropdownMenuItem className="min-h-[40px] text-destructive focus:text-destructive" onClick={() => setDeleteId(a.id)}>Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          empty={
            filter === "upcoming" || filter === "today" ? (
              <EmptyState
                title={filter === "today" ? "Nothing booked today" : "No upcoming appointments"}
                description="Book a consultation, collection or delivery and it will show here."
                action={<Button onClick={() => { setEditItem(null); setForm({ ...emptyForm }); setOpen(true); }}><Plus />New appointment</Button>}
              />
            ) : (
              <EmptyState title="No appointments here" description="Try another filter." />
            )
          }
        />

        <ListPagination page={page} pageSize={PAGE_SIZE} total={totalCount} onPageChange={setPage} noun="appointments" />
      </div>

      {/* Create / Edit appointment dialog */}
      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditItem(null); setForm({ ...emptyForm }); setClash(false); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editItem ? "Edit Appointment" : "New Appointment"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div><Label htmlFor="f-title">Title *</Label><Input id="f-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="mt-1" /></div>
            <div>
              <Label htmlFor="f-client">Client *</Label>
              <Select value={form.client_id} onValueChange={(v) => setForm({ ...form, client_id: v })}>
                <SelectTrigger id="f-client" className="mt-1"><SelectValue placeholder="Select client" /></SelectTrigger>
                <SelectContent>
                  {clients.map(c => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div><Label htmlFor="f-date">Date *</Label><DatePickerInput id="f-date" value={form.appointment_date} onChange={(v) => setWhen({ appointment_date: v })} className="mt-1" /></div>
              <div><Label htmlFor="f-time">Time *</Label><Input id="f-time" type="time" value={form.appointment_time} onChange={(e) => setWhen({ appointment_time: e.target.value })} className="mt-1" /></div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="f-type">Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger id="f-type" className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {APPT_TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div><Label htmlFor="f-duration-min">Duration (min)</Label><Input id="f-duration-min" type="number" min="15" step="15" value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })} className="mt-1" /></div>
            </div>
            <div><Label htmlFor="f-notes">Notes</Label><Textarea id="f-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="mt-1" /></div>
            {clash && <p role="alert" className="text-sm text-warning">That time is already booked. Pick another, or save it anyway.</p>}
            <Button onClick={handleSave} className="w-full">{clash ? "Save anyway" : editItem ? "Save Changes" : "Create Appointment"}</Button>
          </div>
        </DialogContent>
      </Dialog>


      {/* Delete confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Appointment?</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
