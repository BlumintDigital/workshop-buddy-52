import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { appointmentSchema } from "@/lib/schemas/appointment";
import { slotTaken } from "@/lib/appointments";
import { emailAppointmentStatus } from "@/lib/email";
import { useIndustry } from "@/lib/industry";
import { Button } from "@/components/ui/button";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AddressInput } from "@/components/lookup/AddressInput";

const APPT_TYPES = ["consultation", "repair", "inspection"] as const;

export function QuickAppointmentDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void }) {
  const [clients, setClients] = useState<{ id: string; full_name: string }[]>([]);
  const [form, setForm] = useState({
    title: "",
    client_id: "",
    appointment_date: "",
    appointment_time: "09:00",
    type: "consultation",
    duration_minutes: "60",
    notes: "",
  });
  const [clash, setClash] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || clients.length > 0) return;
    void supabase
      .from("user_roles")
      .select("user_id")
      .eq("role", "client")
      .then(async ({ data: roles }) => {
        const ids = [...new Set((roles ?? []).map((r) => r.user_id))];
        if (ids.length === 0) return;
        const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", ids);
        setClients((profiles ?? []).map((p) => ({ id: p.id, full_name: p.full_name || "Unknown" })));
      });
  }, [open, clients.length]);

  const setWhen = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setClash(false);
  };

  const handleSave = async () => {
    const parsed = appointmentSchema.safeParse({
      ...form,
      duration_minutes: parseInt(form.duration_minutes, 10) || 60,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Please fix form errors");
      return;
    }
    setSaving(true);
    if (!clash && (await slotTaken(form.appointment_date, form.appointment_time))) {
      setClash(true);
      setSaving(false);
      return;
    }
    const { data, error } = await supabase
      .from("appointments")
      .insert({
        title: form.title.trim(),
        client_id: form.client_id,
        appointment_date: form.appointment_date,
        appointment_time: form.appointment_time,
        type: form.type,
        duration_minutes: parseInt(form.duration_minutes, 10) || 60,
        notes: form.notes.trim() || null,
        status: "confirmed",
      })
      .select("id")
      .single();
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (data?.id) void emailAppointmentStatus(data.id, "confirmed");
    toast.success("Appointment booked");
    setForm({ title: "", client_id: "", appointment_date: "", appointment_time: "09:00", type: "consultation", duration_minutes: "60", notes: "" });
    setClash(false);
    onOpenChange(false);
    onCreated();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New appointment</DialogTitle>
          <DialogDescription>Book a slot without leaving Today.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="qa-title">Title</Label>
            <Input id="qa-title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="e.g. Drop-off inspection" className="mt-1" />
          </div>
          <div>
            <Label htmlFor="qa-client">Client</Label>
            <Select value={form.client_id} onValueChange={(v) => setForm((f) => ({ ...f, client_id: v }))}>
              <SelectTrigger id="qa-client" className="mt-1"><SelectValue placeholder="Choose a client" /></SelectTrigger>
              <SelectContent>
                {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="qa-date">Date</Label>
              <DatePickerInput id="qa-date" value={form.appointment_date} onChange={(v) => setWhen({ appointment_date: v })} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="qa-time">Time</Label>
              <Input id="qa-time" type="time" value={form.appointment_time} onChange={(e) => setWhen({ appointment_time: e.target.value })} className="mt-1" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="qa-type">Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v }))}>
                <SelectTrigger id="qa-type" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {APPT_TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="qa-duration">Duration (min)</Label>
              <Input id="qa-duration" type="number" min={15} max={480} step={15} value={form.duration_minutes} onChange={(e) => setForm((f) => ({ ...f, duration_minutes: e.target.value }))} className="mt-1" />
            </div>
          </div>
          <div>
            <Label htmlFor="qa-notes">Notes (optional)</Label>
            <Textarea id="qa-notes" rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="mt-1" />
          </div>
          {clash && <p role="alert" className="text-sm text-warning">That time is already booked. Pick another, or book it anyway.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving ? "Booking…" : clash ? "Book anyway" : "Book appointment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const EMPTY_CLIENT = { name: "", company: "", contact: "", email: "", phone: "", address: "" };

export function QuickClientDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: () => void }) {
  const personFirst = useIndustry().customer.personFirst;
  const [form, setForm] = useState(EMPTY_CLIENT);
  const [adding, setAdding] = useState(false);

  const primary = (personFirst ? form.name : form.company).trim();

  const handleAdd = async () => {
    if (!form.email.trim() || !primary) {
      toast.error(personFirst ? "Enter a name and email" : "Enter a company name and email");
      return;
    }
    setAdding(true);
    const { data, error } = await supabase.functions.invoke("create-client", {
      body: {
        email: form.email.trim(),
        full_name: primary,
        phone: form.phone.trim() || undefined,
        company_name: personFirst ? form.company.trim() || undefined : form.company.trim(),
        contact_person: personFirst ? undefined : form.contact.trim() || undefined,
        address: form.address.trim() || undefined,
      },
    });
    setAdding(false);
    if (error || data?.error) {
      toast.error(data?.error || error?.message || "Couldn't create the client");
      return;
    }
    const invite = await supabase.functions.invoke("admin-resend-invite", { body: { user_id: data.user_id } });
    if (invite.error || (invite.data as { error?: string } | null)?.error) {
      toast.warning(`${primary} added, but the invite email didn't send. Use "Send sign-in link" in Clients to retry.`);
    } else {
      toast.success(`${primary} added and emailed a link to set their password.`);
    }
    setForm(EMPTY_CLIENT);
    onOpenChange(false);
    onCreated?.();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !adding && onOpenChange(o)}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add client</DialogTitle>
          <DialogDescription>They'll get an email link to set their password and sign in to the portal.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {personFirst ? (
            <>
              <div>
                <Label htmlFor="qc-name">Full name</Label>
                <Input id="qc-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="mt-1" />
              </div>
              <div>
                <Label htmlFor="qc-company">Company (optional)</Label>
                <Input id="qc-company" value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} className="mt-1" />
              </div>
            </>
          ) : (
            <>
              <div>
                <Label htmlFor="qc-company">Company name</Label>
                <Input id="qc-company" value={form.company} onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))} className="mt-1" />
              </div>
              <div>
                <Label htmlFor="qc-contact">Contact person (optional)</Label>
                <Input id="qc-contact" value={form.contact} onChange={(e) => setForm((f) => ({ ...f, contact: e.target.value }))} className="mt-1" />
              </div>
            </>
          )}
          <div>
            <Label htmlFor="qc-email">Email</Label>
            <Input id="qc-email" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="qc-phone">Phone (optional)</Label>
            <Input id="qc-phone" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="qc-address">Address (optional)</Label>
            <AddressInput id="qc-address" value={form.address} onChange={(v) => setForm((f) => ({ ...f, address: v }))} className="mt-1" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={adding}>Cancel</Button>
          <Button onClick={() => void handleAdd()} disabled={adding || !form.email.trim() || !primary}>
            {adding ? "Adding…" : "Add client"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
