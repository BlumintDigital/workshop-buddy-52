import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { storeProjectFile } from "@/lib/attachments";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SignaturePad } from "./SignaturePad";

/**
 * The customer signs on site to say the work is done. Saves the signature as a project file,
 * then finishes the callout (sign_off_callout): no shipping queue, the draft invoice is made.
 */
export function SignOffDialog({
  jobId,
  open,
  onOpenChange,
  onSignedOff,
}: {
  jobId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSignedOff: () => void;
}) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!user || !signature) return;
    if (name.trim().length < 2) {
      toast.error("Add the customer's name.");
      return;
    }
    setSaving(true);
    try {
      const blob = await (await fetch(signature)).blob();
      const file = new File([blob], "signature.png", { type: "image/png" });
      const stored = await storeProjectFile(jobId, "delivery", file, user.id);
      if ("error" in stored) throw new Error(stored.error);
      const { error } = await supabase.rpc("sign_off_callout", {
        _job_id: jobId,
        _name: name.trim(),
        _signature_path: stored.path,
        _note: note.trim() || undefined,
      });
      if (error) throw error;
      toast.success("Signed off. The draft invoice is ready for billing.");
      onOpenChange(false);
      setName("");
      setNote("");
      setSignature(null);
      onSignedOff();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't sign off. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Sign off on site</DialogTitle>
          <DialogDescription>Ask the customer to check the work, then sign.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="signoff-name">Customer name</Label>
            <Input id="signoff-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="signoff-signature">Signature</Label>
            {open && <SignaturePad id="signoff-signature" label="Customer signature" onChange={setSignature} />}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="signoff-note">Note (optional)</Label>
            <Textarea id="signoff-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} placeholder="Anything the customer mentioned" />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={saving || !signature || name.trim().length < 2}>
            {saving ? "Signing off…" : "Sign off"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
