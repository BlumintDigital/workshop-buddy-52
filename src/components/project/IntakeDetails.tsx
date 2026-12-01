import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusPill } from "@/components/dashboard/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/lib/format";
import { normaliseRegistration, useIndustry } from "@/lib/industry";
import { useCurrency } from "@/hooks/useCurrency";
import { AGREED_VIA } from "@/components/project/IntakeForm";

export interface IntakeFields {
  id?: string;
  intake_type: string;
  make_model: string | null;
  serial_number: string | null;
  accessories: string | null;
  condition_notes: string | null;
  received_at: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  client_id: string | null;
  asset_id?: string | null;
  registration?: string | null;
  meter_reading?: number | null;
  authorised_by?: string | null;
  authorised_via?: string | null;
  authorised_limit?: number | null;
  authorised_at?: string | null;
}

const INTAKE_LABEL: Record<string, string> = { evaluation: "Came in for evaluation", quote: "Came in for a quote", approved: "Came in approved" };
const VIA_LABEL: Record<string, string> = Object.fromEntries(AGREED_VIA.map((o) => [o.value, o.label.toLowerCase()]));

/** "Agreed by Jo Smith in person, up to £300 · 3 Dec 2026", or null when nothing was recorded. */
export function goAheadSummary(p: Pick<IntakeFields, "authorised_by" | "authorised_via" | "authorised_limit" | "authorised_at">, fmt: (n: number) => string): string | null {
  if (!p.authorised_by) return null;
  const via = p.authorised_via ? ` ${VIA_LABEL[p.authorised_via] ?? p.authorised_via}` : "";
  const limit = p.authorised_limit != null ? `, up to ${fmt(Number(p.authorised_limit))}` : ", no spend limit";
  return `Agreed by ${p.authorised_by}${via}${limit}${p.authorised_at ? ` · ${formatDate(p.authorised_at)}` : ""}`;
}

/**
 * What reception recorded when the machine arrived. Reception and planning can correct it
 * (arrival photos stay locked) and record the client's go-ahead.
 */
export default function IntakeDetails({
  project,
  receivedBy,
  forClient,
  canEdit,
  onChanged,
}: {
  project: IntakeFields;
  receivedBy?: string;
  forClient?: boolean;
  canEdit?: boolean;
  onChanged?: () => void;
}) {
  const industry = useIndustry();
  const { format: fmt } = useCurrency();
  const [editing, setEditing] = useState<"intake" | "go-ahead" | null>(null);
  const rows: [string, string | null][] = [
    ["Registration", project.registration ?? null],
    ["Make and model", project.make_model],
    [industry.intake.serialLabel, project.serial_number],
    [industry.intake.meterLabel.replace(/ \(optional\)$/, ""), project.meter_reading != null ? Math.round(project.meter_reading).toLocaleString() : null],
    ["Received with it", project.accessories],
    ["Condition on arrival", project.condition_notes],
  ];
  if (!forClient && !project.client_id && (project.contact_name || project.contact_phone || project.contact_email)) {
    rows.unshift(["Customer (no portal account)", [project.contact_name, project.contact_phone, project.contact_email].filter(Boolean).join(" · ")]);
  }
  if (!forClient) rows.push(["Client's go-ahead", goAheadSummary(project, fmt)]);
  const shown = rows.filter(([, v]) => v);
  if (shown.length === 0 && forClient) return null;
  const editable = canEdit && !forClient && !!project.id;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Intake</CardTitle>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing("go-ahead")}>
                {project.authorised_by ? "Change go-ahead" : "Record go-ahead"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditing("intake")}>
                Edit intake
              </Button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {!forClient && <StatusPill tone="neutral">{INTAKE_LABEL[project.intake_type] ?? "Received"}</StatusPill>}
          {project.asset_id && (
            <Link to={`/assets/${project.asset_id}`} className="font-medium text-primary hover:underline">
              Service history
            </Link>
          )}
          {project.received_at && (
            <span>
              Received {formatDate(project.received_at)}
              {receivedBy && !forClient ? ` by ${receivedBy}` : ""}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No machine details were recorded at intake.</p>
        ) : (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {shown.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="whitespace-pre-line text-sm">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
      {editable && editing === "intake" && (
        <EditIntakeDialog project={project} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged?.(); }} />
      )}
      {editable && editing === "go-ahead" && (
        <GoAheadDialog project={project} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged?.(); }} />
      )}
    </Card>
  );
}

function EditIntakeDialog({ project, onClose, onSaved }: { project: IntakeFields; onClose: () => void; onSaved: () => void }) {
  const industry = useIndustry();
  const [f, setF] = useState({
    contact_name: project.contact_name ?? "",
    contact_phone: project.contact_phone ?? "",
    contact_email: project.contact_email ?? "",
    make_model: project.make_model ?? "",
    serial_number: project.serial_number ?? "",
    registration: project.registration ?? "",
    meter_reading: project.meter_reading != null ? String(project.meter_reading) : "",
    accessories: project.accessories ?? "",
    condition_notes: project.condition_notes ?? "",
  });
  const [updateAsset, setUpdateAsset] = useState(true);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const oneOff = !project.client_id;

  const save = async () => {
    const reading = f.meter_reading.trim() === "" ? null : Number(f.meter_reading);
    if (reading != null && (Number.isNaN(reading) || reading < 0)) return toast.error("The reading must be a number of 0 or more");
    if (f.contact_email.trim() && !/^\S+@\S+\.\S+$/.test(f.contact_email.trim())) return toast.error("That email address doesn't look right");
    setSaving(true);
    const { error } = await supabase.rpc("update_project_intake", {
      _job_id: project.id!,
      _p: { ...f, registration: f.registration.trim() ? normaliseRegistration(f.registration) : "", meter_reading: reading ?? "" },
      _update_asset: !!project.asset_id && updateAsset,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Intake details saved");
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit intake</DialogTitle>
          <DialogDescription>Correct what was recorded when it came in. Arrival photos can't be changed.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {oneOff && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div><Label htmlFor="e-contact-name">Name</Label><Input id="e-contact-name" value={f.contact_name} onChange={set("contact_name")} /></div>
              <div><Label htmlFor="e-contact-phone">Phone</Label><Input id="e-contact-phone" type="tel" value={f.contact_phone} onChange={set("contact_phone")} /></div>
              <div><Label htmlFor="e-contact-email">Email</Label><Input id="e-contact-email" type="email" value={f.contact_email} onChange={set("contact_email")} /></div>
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><Label htmlFor="e-make">Make and model</Label><Input id="e-make" value={f.make_model} onChange={set("make_model")} /></div>
            <div><Label htmlFor="e-serial">{industry.intake.serialLabel}</Label><Input id="e-serial" value={f.serial_number} onChange={set("serial_number")} /></div>
            <div><Label htmlFor="e-reg">Registration</Label><Input id="e-reg" value={f.registration} onChange={set("registration")} className="font-mono uppercase" /></div>
            <div><Label htmlFor="e-meter">{industry.intake.meterLabel}</Label><Input id="e-meter" inputMode="decimal" value={f.meter_reading} onChange={set("meter_reading")} /></div>
          </div>
          <div><Label htmlFor="e-accessories">Received with it</Label><Textarea id="e-accessories" rows={2} value={f.accessories} onChange={set("accessories")} /></div>
          <div><Label htmlFor="e-condition">Condition on arrival</Label><Textarea id="e-condition" rows={2} value={f.condition_notes} onChange={set("condition_notes")} /></div>
          {project.asset_id && (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={updateAsset} onCheckedChange={(v) => setUpdateAsset(v === true)} className="mt-0.5" />
              <span>Also correct the make, model, {industry.intake.serialLabel.toLowerCase()} and registration on the saved {industry.asset.singular}</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GoAheadDialog({ project, onClose, onSaved }: { project: IntakeFields; onClose: () => void; onSaved: () => void }) {
  const [by, setBy] = useState(project.authorised_by ?? "");
  const [via, setVia] = useState(project.authorised_via ?? "in_person");
  const [limit, setLimit] = useState(project.authorised_limit != null ? String(project.authorised_limit) : "");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const n = limit.trim() === "" ? null : Number(limit);
    if (n != null && (Number.isNaN(n) || n < 0)) return toast.error("The spend limit must be a number of 0 or more");
    setSaving(true);
    const { error } = await supabase.rpc("record_project_authorisation", { _job_id: project.id!, _agreed_by: by, _via: via, _limit: n });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Go-ahead recorded");
    onSaved();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>The client's go-ahead</DialogTitle>
          <DialogDescription>Who agreed to the work, how, and how much they agreed to spend. It shows on the project and the job card.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div><Label htmlFor="g-by">Agreed by</Label><Input id="g-by" value={by} onChange={(e) => setBy(e.target.value)} maxLength={200} placeholder="Their name" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="g-via">How</Label>
              <Select value={via} onValueChange={setVia}>
                <SelectTrigger id="g-via"><SelectValue /></SelectTrigger>
                <SelectContent>{AGREED_VIA.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label htmlFor="g-limit">Spend up to (optional)</Label><Input id="g-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="No limit" /></div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving || !by.trim()}>{saving ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
