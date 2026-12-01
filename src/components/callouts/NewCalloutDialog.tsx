import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AddressInput } from "@/components/lookup/AddressInput";
import { clientLabel, type ReceptionClient } from "@/components/project/IntakeForm";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { calloutFormError, calloutPayload, type CalloutForm } from "@/lib/callouts";
import { projectPath } from "@/lib/projects";

const ONE_OFF = "__one_off__";

const PRICING: { value: CalloutForm["pricing"]; label: string; description: string }[] = [
  { value: "quote", label: "Quote first", description: "Assess and send a quote. The visit goes ahead once it's approved." },
  { value: "fixed", label: "Fixed price", description: "Agreed up front. The draft invoice uses this price." },
  { value: "on_site", label: "Quote on site", description: "Go straight to the visit and price the work there." },
];

const EMPTY: CalloutForm = {
  title: "",
  clientId: "",
  contactName: "",
  contactPhone: "",
  siteAddress: "",
  visitDate: "",
  visitFrom: "",
  visitTo: "",
  crew: [],
  pricing: "on_site",
  fixedPrice: "",
};

/** Book a job at the customer's site, with who's going and when. */
export function NewCalloutDialog({ clients, personFirst }: { clients: ReceptionClient[]; personFirst?: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CalloutForm>(EMPTY);
  const [description, setDescription] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [workers, setWorkers] = useState<{ id: string; full_name: string }[] | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof CalloutForm>(k: K, v: CalloutForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!open || workers) return;
    void supabase.rpc("field_workers").then(({ data }) => setWorkers(data ?? []));
  }, [open, workers]);

  const submit = async () => {
    const problem = calloutFormError(form);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("create_callout", { _p: calloutPayload(form, { description, contactEmail }) });
    setSaving(false);
    if (error || !data) {
      toast.error(error?.message ?? "Couldn't book the callout. Try again.");
      return;
    }
    toast.success("Callout booked. The field workers have been told.");
    setOpen(false);
    setForm(EMPTY);
    setDescription("");
    setContactEmail("");
    navigate(projectPath(data));
  };

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        New callout
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New callout</DialogTitle>
            <DialogDescription>A job at the customer's site. Field workers see it in My callouts.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="callout-title">What's the job?</Label>
              <Input id="callout-title" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={200} placeholder="Boiler service" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="callout-client">Customer</Label>
              <Select
                value={form.clientId || ONE_OFF}
                onValueChange={(v) => {
                  const id = v === ONE_OFF ? "" : v;
                  // The field workers call the number on the callout, so start from the client's.
                  setForm((f) => ({ ...f, clientId: id, contactPhone: f.contactPhone || clients.find((c) => c.id === id)?.phone || "" }));
                }}
              >
                <SelectTrigger id="callout-client">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ONE_OFF}>One-off customer</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {clientLabel(c, personFirst)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!form.clientId && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="callout-contact-name">Customer name</Label>
                  <Input id="callout-contact-name" value={form.contactName} onChange={(e) => set("contactName", e.target.value)} maxLength={200} autoComplete="off" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="callout-contact-email">Email (optional)</Label>
                  <Input id="callout-contact-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} maxLength={200} autoComplete="off" />
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="callout-phone">Phone on the day</Label>
              <Input
                id="callout-phone"
                type="tel"
                value={form.contactPhone}
                onChange={(e) => set("contactPhone", e.target.value)}
                maxLength={40}
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="callout-address">Site address</Label>
              <AddressInput id="callout-address" value={form.siteAddress} onChange={(v) => set("siteAddress", v)} maxLength={500} rows={3} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="callout-date">Visit date</Label>
                <DatePickerInput id="callout-date" value={form.visitDate} onChange={(v) => set("visitDate", v)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="callout-from">From</Label>
                <Input id="callout-from" type="time" value={form.visitFrom} onChange={(e) => set("visitFrom", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="callout-to">To</Label>
                <Input id="callout-to" type="time" value={form.visitTo} onChange={(e) => set("visitTo", e.target.value)} />
              </div>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Who's going</legend>
              {workers === null ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : workers.length === 0 ? (
                <p className="text-sm text-muted-foreground">No field workers yet. An admin can make someone a field worker in Users.</p>
              ) : (
                workers.map((w) => (
                  <div key={w.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`callout-crew-${w.id}`}
                      checked={form.crew.includes(w.id)}
                      onCheckedChange={(on) => set("crew", on ? [...form.crew, w.id] : form.crew.filter((x) => x !== w.id))}
                    />
                    <Label htmlFor={`callout-crew-${w.id}`} className="font-normal">
                      {w.full_name}
                    </Label>
                  </div>
                ))
              )}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Price</legend>
              <RadioGroup value={form.pricing} onValueChange={(v) => set("pricing", v as CalloutForm["pricing"])}>
                {PRICING.map((p) => (
                  <div key={p.value} className="flex items-start gap-2">
                    <RadioGroupItem id={`callout-pricing-${p.value}`} value={p.value} className="mt-0.5" />
                    <Label htmlFor={`callout-pricing-${p.value}`} className="font-normal">
                      <span className="font-medium">{p.label}</span>
                      <span className="block text-xs text-muted-foreground">{p.description}</span>
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              {form.pricing === "fixed" && (
                <div className="space-y-1.5 pl-6">
                  <Label htmlFor="callout-price">Fixed price, before tax</Label>
                  <Input id="callout-price" type="number" inputMode="decimal" min={0} step="0.01" value={form.fixedPrice} onChange={(e) => set("fixedPrice", e.target.value)} />
                </div>
              )}
            </fieldset>
            <div className="space-y-1.5">
              <Label htmlFor="callout-notes">Notes for the field workers (optional)</Label>
              <Textarea id="callout-notes" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={4000} placeholder="Access, parking, what the customer said" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" onClick={submit} disabled={saving}>
              {saving ? "Booking…" : "Book callout"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
