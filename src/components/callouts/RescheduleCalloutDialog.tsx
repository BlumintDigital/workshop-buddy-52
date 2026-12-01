import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Visit = { id: string; visit_date: string | null; visit_from: string | null; visit_to: string | null; callout_crew: string[] };

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");

/** Move the visit or change who's going. The server tells the client and the crew. */
export function RescheduleCalloutDialog({ project, open, onOpenChange, onSaved }: { project: Visit; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [date, setDate] = useState(project.visit_date ?? "");
  const [from, setFrom] = useState(hhmm(project.visit_from));
  const [to, setTo] = useState(hhmm(project.visit_to));
  const [crew, setCrew] = useState<string[]>(project.callout_crew);
  const [workers, setWorkers] = useState<{ id: string; full_name: string }[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void supabase.rpc("field_workers").then(({ data }) => setWorkers(data ?? []));
  }, []);

  const save = async () => {
    if (!date) return toast.error("Choose the visit date.");
    if (from && to && to <= from) return toast.error("The visit must end after it starts.");
    if (!crew.length) return toast.error("Choose who's going.");
    setSaving(true);
    const { error } = await supabase.rpc("reschedule_callout", {
      _job_id: project.id,
      _p: { visit_date: date, visit_from: from || null, visit_to: to || null, crew },
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Visit changed. The client and field workers have been told.");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Change visit</DialogTitle>
          <DialogDescription>Move the visit or change who's going.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="reschedule-date">Visit date</Label>
              <DatePickerInput id="reschedule-date" value={date} onChange={setDate} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reschedule-from">From</Label>
              <Input id="reschedule-from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reschedule-to">To</Label>
              <Input id="reschedule-to" type="time" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Who's going</legend>
            {workers === null ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (
              workers.map((w) => (
                <div key={w.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`reschedule-crew-${w.id}`}
                    checked={crew.includes(w.id)}
                    onCheckedChange={(on) => setCrew((c) => (on ? [...c, w.id] : c.filter((x) => x !== w.id)))}
                  />
                  <Label htmlFor={`reschedule-crew-${w.id}`} className="font-normal">
                    {w.full_name}
                  </Label>
                </div>
              ))
            )}
          </fieldset>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
