import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useCurrency } from "@/hooks/useCurrency";
import { storeProjectFile } from "@/lib/attachments";
import { kickAccountingSync } from "@/lib/accounting";
import { notifyClientOfInvoice, notifyOutcomeMessage } from "@/lib/invoiceNotify";
import { billingState, fetchHandoverPayment, type BillingStatus, type HandoverPayment } from "@/lib/billing";
import { TakePayment } from "@/components/shipping/TakePayment";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SignaturePad } from "./SignaturePad";

/**
 * The customer signs on site to say the work is done. Saves the signature as a project file,
 * then sign_off_callout finishes the work (the draft invoice is made). If the workshop wants
 * payment before hand-over and it isn't paid, the callout waits at Ready: take payment here,
 * or give a reason, then finish. sign_off_callout checks the same rule.
 */
export function SignOffDialog({
  jobId,
  walkIn,
  signed = false,
  open,
  onOpenChange,
  onSignedOff,
}: {
  jobId: string;
  walkIn: boolean;
  /** The customer has already signed; only payment was outstanding. */
  signed?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSignedOff: () => void;
}) {
  const { user, role } = useAuth();
  const { format } = useCurrency();
  const [isSigned, setIsSigned] = useState(signed);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<HandoverPayment | null>(null);
  const [bill, setBill] = useState<BillingStatus | undefined>();
  const [paidVersion, setPaidVersion] = useState(0);

  useEffect(() => {
    void fetchHandoverPayment().then(setPolicy);
  }, []);
  useEffect(() => {
    if (!isSigned) return;
    void supabase.rpc("callout_billing_status", { _job_id: jobId }).then(({ data }) => setBill(data?.[0] as BillingStatus | undefined));
  }, [jobId, isSigned, paidVersion]);

  const pay = isSigned && policy ? billingState(bill, walkIn, policy) : null;
  const due = !!pay && !pay.paid && policy !== "off";
  const override = due && !!pay?.blocked && role === "admin";
  const refused = due && !!pay?.blocked && !override;
  const needsReason = due && (!!pay?.needsReason || override);

  const close = () => {
    onOpenChange(false);
    // Signed in this dialog but not finished: the callout moved on, so the page reloads.
    if (isSigned && !signed) onSignedOff();
  };

  const tellClient = async () => {
    const { data } = await supabase.rpc("callout_sent_invoice", { _job_id: jobId });
    const inv = data?.[0];
    if (!inv) return;
    // The connected accounting system emails it when it's set to; Shoplane still notifies in the app.
    const viaBooks = inv.send_from === "provider";
    if (inv.send_from) kickAccountingSync();
    const result = await notifyClientOfInvoice(inv, `Invoice ${inv.invoice_number}`, `Total: ${format(Number(inv.total) || 0, inv.currency)} — view and pay online.`, viaBooks);
    const msg = notifyOutcomeMessage(result, viaBooks ? " The accounting system will email it once the invoice syncs." : "");
    toast[msg.tone](`Invoice ${inv.invoice_number} sent. ${msg.text}`);
  };

  const submit = async () => {
    if (!user) return;
    if (!isSigned && (!signature || name.trim().length < 2)) return toast.error("Add the customer's name and signature.");
    if (needsReason && !reason.trim()) return toast.error("Say why it's closed before it's paid for");
    setSaving(true);
    try {
      let path = "";
      if (!isSigned) {
        // Decoded here, not with fetch(): the site's Content-Security-Policy blocks fetching data: URLs.
        const blob = new Blob([Uint8Array.from(atob(signature!.split(",")[1]), (c) => c.charCodeAt(0))], { type: "image/png" });
        const stored = await storeProjectFile(jobId, "delivery", new File([blob], "signature.png", { type: "image/png" }), user.id);
        if ("error" in stored) throw new Error(stored.error);
        path = stored.path;
      }
      const { data, error } = await supabase.rpc("sign_off_callout", {
        _job_id: jobId,
        _name: name.trim(),
        _signature_path: path,
        _note: note.trim() || undefined,
        _reason: needsReason ? reason.trim() : undefined,
      });
      if (error) throw error;
      // The first press sends a portal client's invoice: tell them as Send to client does.
      if (!isSigned) void tellClient();
      if (data === "payment_due") {
        if (!isSigned) toast.info("Signed. This callout needs payment before it's closed.");
        setIsSigned(true);
        setPaidVersion((v) => v + 1);
        return;
      }
      toast.success("Signed off. The invoice is ready for billing.");
      onOpenChange(false);
      onSignedOff();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't sign off. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : !saving && close())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isSigned ? "Finish sign-off" : "Sign off on site"}</DialogTitle>
          <DialogDescription>
            {isSigned ? "The customer has signed. Take payment, then finish." : "Ask the customer to check the work, then sign."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!isSigned && policy && policy !== "off" && (
            <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
              {policy === "block"
                ? "This workshop needs payment before a callout is closed. After the customer signs, take payment here."
                : "After the customer signs, take payment here, or say why it's unpaid."}
            </p>
          )}
          {due && pay && (
            <div role="alert" className="space-y-2 rounded-lg border border-warning/30 bg-warning-soft p-3">
              <p className="text-sm font-medium text-foreground">
                {pay.label.replace(/\.$/, "")}
                {bill?.invoice_number ? ` · ${bill.invoice_number}` : ""}
                {Number(bill?.outstanding) > 0 ? ` · ${format(Number(bill?.outstanding), bill?.currency ?? undefined)} still owed` : ""}
                {pay.blocked
                  ? `. This workshop needs payment before a callout is closed. ${override ? "As an admin, you can close it if you say why." : "Take payment, or ask an admin."}`
                  : needsReason
                    ? ". It hasn't been paid for yet."
                    : ""}
              </p>
              <TakePayment key={paidVersion} jobId={jobId} onPaid={() => setPaidVersion((v) => v + 1)} />
              {needsReason && (
                <>
                  <Label htmlFor="signoff-unpaid-reason" className="text-sm">
                    Why is it closed before payment?
                  </Label>
                  <Textarea
                    id="signoff-unpaid-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder="e.g. Account customer, pays monthly."
                  />
                </>
              )}
            </div>
          )}
          {!isSigned && (
            <>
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
            </>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={saving}>
            {isSigned ? "Close" : "Cancel"}
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={saving || (isSigned ? !pay || refused || (needsReason && !reason.trim()) : !signature || name.trim().length < 2)}
          >
            {saving ? "Saving…" : isSigned ? "Finish" : "Sign off"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
