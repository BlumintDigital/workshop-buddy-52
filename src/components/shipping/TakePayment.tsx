import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrency } from "@/hooks/useCurrency";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { checkPaymentAmount, PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments";

/**
 * Take payment at the counter during hand-over. Shown only to people who may take it
 * (Billing, or Shipping with Take payment) and only while something is owed.
 * record_handover_payment checks all of this again.
 */
export function TakePayment({ jobId, onPaid }: { jobId: string; onPaid: () => void }) {
  const { format: fmt } = useCurrency();
  const [balance, setBalance] = useState<{ owed: number; currency: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void supabase.rpc("handover_balance", { _job_id: jobId }).then(({ data }) => {
      const b = data?.[0];
      setBalance(b?.can_take && Number(b.owed) > 0 ? { owed: Number(b.owed), currency: b.currency } : null);
      if (b) setAmount(String(Number(b.owed)));
    });
  }, [jobId]);

  if (!balance) return null;
  const owed = fmt(balance.owed, balance.currency ?? undefined);
  if (!open) {
    return (
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        Take payment ({owed})
      </Button>
    );
  }

  const save = async () => {
    const checked = checkPaymentAmount(amount, balance.owed);
    if ("error" in checked) return toast.error(checked.error);
    setSaving(true);
    const { data: left, error } = await supabase.rpc("record_handover_payment", {
      _job_id: jobId,
      _amount: checked.amount,
      _method: method,
      _reference: reference.trim() || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(Number(left) > 0 ? `Payment taken. ${fmt(Number(left), balance.currency ?? undefined)} still to pay.` : "Paid in full.");
    onPaid();
  };

  return (
    <div className="space-y-3 rounded-lg border bg-card p-3">
      <p className="text-sm font-medium">Take payment: {owed} to pay</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="f-counter-amount">Amount</Label>
          <Input id="f-counter-amount" type="number" min={0.01} step={0.01} max={balance.owed} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="f-counter-method">How they paid</Label>
          <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
            <SelectTrigger id="f-counter-method"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="f-counter-ref">Reference (optional)</Label>
          <Input id="f-counter-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} placeholder="e.g. card receipt number" />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Record payment"}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
      </div>
    </div>
  );
}
