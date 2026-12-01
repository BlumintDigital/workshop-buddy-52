import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrency } from "@/hooks/useCurrency";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { formatDate } from "@/lib/format";
import { amountLeft, checkPaymentAmount, PAYMENT_METHOD_LABEL, PAYMENT_METHODS, todayInWorkshop, type PaymentMethod } from "@/lib/payments";

type Invoice = { id: string; invoice_number: string; total: number; amount_paid: number; currency: string; status?: string };
export type PaymentResult = { status: string; amount_paid: number; paid_at: string | null };

/** Record one payment on an invoice: amount, date, method and an optional reference. */
export function RecordPaymentDialog({ invoice, onClose, onRecorded }: { invoice: Invoice; onClose: () => void; onRecorded: (r: PaymentResult) => void }) {
  const { format: fmt } = useCurrency();
  const owed = amountLeft(invoice.total, invoice.amount_paid);
  const [amount, setAmount] = useState(String(owed));
  const [paidOn, setPaidOn] = useState(todayInWorkshop());
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const checked = checkPaymentAmount(amount, owed);
    if ("error" in checked) return toast.error(checked.error);
    if (!paidOn) return toast.error("Choose the date it was paid");
    setSaving(true);
    const { data, error } = await supabase.rpc("record_invoice_payment", {
      _invoice_id: invoice.id,
      _amount: checked.amount,
      _paid_on: paidOn,
      _method: method,
      _reference: reference.trim() || undefined,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    onRecorded(data as PaymentResult);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>
            {invoice.invoice_number}: {fmt(owed, invoice.currency)} left to pay. Record part of it if that's all they paid.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="f-pay-amount">Amount ({invoice.currency})</Label>
            <Input id="f-pay-amount" type="number" min={0.01} step={0.01} max={owed} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="f-pay-date">Paid on</Label>
            <DatePickerInput id="f-pay-date" value={paidOn} onChange={setPaidOn} />
          </div>
          <div>
            <Label htmlFor="f-pay-method">How they paid</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger id="f-pay-method"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="f-pay-ref">Reference (optional)</Label>
            <Input id="f-pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} placeholder="e.g. bank reference" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Record payment"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Payment = {
  id: string;
  amount: number;
  paid_on: string;
  method: string;
  reference: string | null;
  voided_at: string | null;
  void_reason: string | null;
};

/**
 * The payments on an invoice, for billing. Reloads when `version` changes.
 * A wrong or bounced payment can be voided with a reason; it stays listed, struck through.
 */
export function InvoicePayments({ invoice, version, onChanged }: { invoice: Invoice; version: number; onChanged: (r: PaymentResult) => void }) {
  const { format: fmt } = useCurrency();
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [voiding, setVoiding] = useState<Payment | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void supabase
      .from("invoice_payments")
      .select("id, amount, paid_on, method, reference, voided_at, void_reason")
      .eq("invoice_id", invoice.id)
      .order("paid_on")
      .order("created_at")
      .then(({ data }) => setPayments(data ?? []));
  }, [invoice.id, version]);
  if (!payments?.length) return null;
  const left = amountLeft(invoice.total, invoice.amount_paid);

  const voidPayment = async () => {
    if (!voiding) return;
    if (!reason.trim()) return toast.error("Say why this payment is void");
    setSaving(true);
    const { data, error } = await supabase.rpc("void_invoice_payment", { _payment_id: voiding.id, _reason: reason.trim() });
    setSaving(false);
    if (error) return toast.error(error.message);
    setVoiding(null);
    setReason("");
    toast.success("Payment voided.");
    onChanged(data as PaymentResult);
  };

  return (
    <Card>
      <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <ul className="divide-y text-sm">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className={p.voided_at ? "text-muted-foreground line-through" : undefined}>
                {formatDate(p.paid_on)} · {PAYMENT_METHOD_LABEL[p.method] ?? p.method}
                {p.reference && <span className="text-muted-foreground"> · {p.reference}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className={p.voided_at ? "text-muted-foreground line-through" : "font-medium"}>{fmt(Number(p.amount), invoice.currency)}</span>
                {!p.voided_at && invoice.status !== "cancelled" && (
                  <Button variant="ghost" size="sm" onClick={() => setVoiding(p)}>Void</Button>
                )}
              </span>
              {p.voided_at && <span className="w-full text-xs text-muted-foreground">Void: {p.void_reason}</span>}
            </li>
          ))}
        </ul>
        <p className="border-t pt-2 text-sm font-medium">
          {left > 0 ? `${fmt(left, invoice.currency)} left to pay` : "Paid in full"}
        </p>
      </CardContent>
      {voiding && (
        <Dialog open onOpenChange={(o) => !o && !saving && setVoiding(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Void payment</DialogTitle>
              <DialogDescription>
                {fmt(Number(voiding.amount), invoice.currency)} on {formatDate(voiding.paid_on)} will no longer count as paid. It stays listed as void.
                If an accounting system is connected, remove the payment there too. Until that system shows a different payment, Shoplane won't mark this invoice paid from it again.
              </DialogDescription>
            </DialogHeader>
            <div>
              <Label htmlFor="f-void-reason">Why is it void?</Label>
              <Textarea id="f-void-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. card payment declined, entered twice" />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setVoiding(null)} disabled={saving}>Cancel</Button>
              <Button variant="destructive" onClick={() => void voidPayment()} disabled={saving}>{saving ? "Saving…" : "Void payment"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
