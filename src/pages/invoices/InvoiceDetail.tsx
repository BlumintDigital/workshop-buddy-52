import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { AccountingSyncStatus } from "@/components/invoices/AccountingSyncStatus";
import { kickAccountingSync, loadInvoiceAccounting, PROVIDER_LABEL, type InvoiceAccounting } from "@/lib/accounting";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusPill, type StatusTone } from "@/components/dashboard/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Plus, Trash2, FileDown, ExternalLink, Link2, Bell, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { clientFriendlyInvoiceStatus, isUnpaying, nextInvoiceStatuses } from "@/lib/invoiceStatus";

import { Skeleton } from "@/components/ui/skeleton";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { toast } from "sonner";
import { friendlyErrorMessage, friendlyErrorMessageSync } from "@/lib/friendlyError";
import { notifyClientOfInvoice, notifyOutcomeMessage } from "@/lib/invoiceNotify";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useCurrency } from "@/hooks/useCurrency";
import InvoicePdfVersions from "@/components/invoices/InvoicePdfVersions";
import { DiscountField } from "@/components/invoices/DiscountField";
import { discountColumns, discountLabel, invoiceTotals, type InvoiceDiscount } from "@/lib/invoiceTotals";
import { useBreadcrumbLabel } from "@/lib/breadcrumbs";
import { useWorkshopDetails } from "@/hooks/useWorkshopDetails";
import { InvoicePayments, RecordPaymentDialog, type PaymentResult } from "@/components/invoices/RecordPayment";
import { amountLeft } from "@/lib/payments";
import { formatDate } from "@/lib/format";

const STATUS_TONE: Record<string, StatusTone> = { draft: "neutral", sent: "info", paid: "success", overdue: "danger", cancelled: "neutral" };

interface LineItem {
  id?: string;
  description: string;
  quantity: number;
  unit_price: number;
}

export default function InvoiceDetail() {
  const { id } = useParams<{ id: string }>();
  const { role } = useAuth();
  const navigate = useNavigate();
  const { format: fmt } = useCurrency();
  const { workshop } = useWorkshopDetails();

  const [invoice, setInvoice] = useState<any>(null);
  useBreadcrumbLabel(`/invoices/${id}`, invoice?.invoice_number);
  const [clientName, setClientName] = useState("—");
  const [items, setItems] = useState<LineItem[]>([]);
  // Snapshot of last loaded/saved editable fields — used to warn about unsaved edits.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [sourceRequestId, setSourceRequestId] = useState<string | null>(null);

  const { has } = usePermissions();
  // Admins, managers and staff with the Billing permission run invoices.
  const canManage = role === "admin" || role === "manager" || (role === "staff" && has("billing"));
  const canEdit = canManage && invoice?.status === "draft";

  // Where this invoice stands in the connected accounting system, if any.
  const [accounting, setAccounting] = useState<InvoiceAccounting | null>(null);
  const refreshAccounting = useCallback(() => {
    if (id && canManage) void loadInvoiceAccounting(id).then(setAccounting);
  }, [id, canManage]);
  useEffect(() => refreshAccounting(), [refreshAccounting]);
  // After a change: push it now, then show where it landed.
  const pushToAccounting = () => {
    if (!accounting) return;
    kickAccountingSync();
    window.setTimeout(refreshAccounting, 3000);
  };
  const isClient = role === "client";

  const editableSnapshot = (inv: any, lineItems: LineItem[]) =>
    JSON.stringify({
      due_date: inv?.due_date ?? null,
      tax_rate: inv?.tax_rate ?? 0,
      discount_type: inv?.discount_type ?? null,
      discount_value: Number(inv?.discount_value ?? 0),
      discount_reason: inv?.discount_reason ?? null,
      notes: inv?.notes ?? null,
      stripe_payment_url: inv?.stripe_payment_url ?? null,
      payment_instructions: inv?.payment_instructions ?? null,
      items: lineItems,
    });

  const isDirty = savedSnapshot !== null && invoice !== null && editableSnapshot(invoice, items) !== savedSnapshot;

  // Warn before leaving the page with unsaved invoice edits.
  useEffect(() => {
    if (!isDirty || !canManage) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty, canManage]);


  useEffect(() => {
    if (!id) return;
    const load = async () => {
      const { data: inv } = await supabase.from("invoices").select("*").eq("id", id).single();
      if (!inv) { toast.error("Invoice not found"); navigate(-1); return; }
      setInvoice(inv);

      if (inv.client_id) {
        const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", inv.client_id).single();
        setClientName(profile?.full_name || "Unknown");
      } else {
        setClientName(inv.bill_to_name || "—");
      }

      const { data: lineItems } = await supabase.from("invoice_items").select("*").eq("invoice_id", id).order("id");
      const mappedItems = (lineItems || []).map((i: any) => ({
        id: i.id,
        description: i.description,
        quantity: Number(i.quantity),
        unit_price: Number(i.unit_price),
      }));
      setItems(mappedItems);
      setSavedSnapshot(editableSnapshot(inv, mappedItems));

      // Trace back to originating client request via the linked job (admin/manager only).
      if (inv.job_id && (role === "admin" || role === "manager")) {
        const { data: job } = await supabase.from("jobs").select("source_request_id").eq("id", inv.job_id).maybeSingle();
        setSourceRequestId((job as any)?.source_request_id ?? null);
      }

    };
    load();
  }, [id]);

  const discount: InvoiceDiscount = {
    type: invoice?.discount_type ?? null,
    value: Number(invoice?.discount_value ?? 0),
    reason: invoice?.discount_reason ?? "",
  };
  const lineTotal = items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
  const { subtotal, discountAmount, taxAmount, total } = invoiceTotals(lineTotal, invoice?.tax_rate ?? 0, discount);
  const setDiscount = (d: InvoiceDiscount) =>
    setInvoice({ ...invoice, discount_type: d.type, discount_value: d.type ? d.value : 0, discount_reason: d.reason ?? null });

  const addItem = () => setItems([...items, { description: "", quantity: 1, unit_price: 0 }]);
  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));
  const updateItem = (idx: number, field: keyof LineItem, value: string | number) =>
    setItems(items.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));

  const handleSave = async () => {
    if (!invoice) return;
    const draft = invoice.status === "draft";
    if (draft && items.every((i) => !i.description.trim())) { toast.error("Add at least one line item"); return; }
    if (draft && discount.type === "percent" && discount.value > 100) { toast.error("A percentage discount can't be more than 100%"); return; }
    setSaving(true);

    const payment = {
      stripe_payment_url: invoice.stripe_payment_url || null,
      payment_instructions: invoice.payment_instructions || null,
    };
    const discountCols = discountColumns(subtotal, discount);
    // One transaction on the server: the lines are replaced and the totals worked out together.
    // Once sent, only the payment link and how-to-pay text can change.
    const { error } = await supabase.rpc("save_invoice", draft
      ? {
          _invoice_id: invoice.id,
          _header: {
            due_date: invoice.due_date || null,
            tax_rate: invoice.tax_rate ?? 0,
            notes: invoice.notes || null,
            discount_type: discountCols.discount_type,
            discount_value: discountCols.discount_value,
            discount_reason: discountCols.discount_reason,
            ...payment,
          },
          _items: items
            .filter((i) => i.description.trim())
            .map((i) => ({ description: i.description, quantity: i.quantity, unit_price: i.unit_price })),
        }
      : { _invoice_id: invoice.id, _header: payment, _items: null });
    if (error) {
      toast.error(friendlyErrorMessageSync(error, "Couldn't save the invoice. Nothing was changed."));
      setSaving(false);
      return;
    }

    // Show what the server stored, not what the form guessed.
    const [{ data: fresh }, { data: lineItems }] = await Promise.all([
      supabase.from("invoices").select("*").eq("id", invoice.id).single(),
      supabase.from("invoice_items").select("*").eq("invoice_id", invoice.id).order("id"),
    ]);
    const savedInvoice = fresh ?? invoice;
    const savedItems = lineItems
      ? lineItems.map((i) => ({ id: i.id, description: i.description, quantity: Number(i.quantity), unit_price: Number(i.unit_price) }))
      : items;
    setInvoice(savedInvoice);
    setItems(savedItems);
    setSavedSnapshot(editableSnapshot(savedInvoice, savedItems));
    toast.success("Invoice saved");
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!invoice) return;
    setDeleting(true);
    // The lines go with the invoice. Only drafts can be deleted; otherwise nothing comes back.
    const { data: gone, error } = await supabase.from("invoices").delete().eq("id", invoice.id).select("id");
    if (error || !gone?.length) {
      toast.error(error ? friendlyErrorMessageSync(error, "Couldn't delete this invoice.") : "Only a draft can be deleted. Cancel this invoice instead.");
      setDeleting(false);
      return;
    }
    toast.success("Invoice deleted");
    const path = role === "client" ? "/client/invoices" : role === "manager" ? "/manager/invoices" : role === "staff" ? "/invoices" : "/admin/invoices";
    navigate(path);
  };

  const handleDownloadPDF = async () => {
    if (!invoice) return;
    setDownloading(true);
    try {
      // The PDF library is large; load it only when someone downloads a PDF.
      const { generateInvoicePDF } = await import("@/lib/invoicePdf");
      await generateInvoicePDF({ invoice, clientName, items });
      toast.success("PDF downloaded");
    } catch (e) {
      toast.error(friendlyErrorMessageSync(e, "Couldn't generate the PDF. Please retry or check your browser's download settings."));
    } finally {
      setDownloading(false);
    }
  };

  const notifyClient = async (title: string, body: string, skipEmail = false, reminder = false) => {
    if (!invoice?.client_id) {
      toast.error("This invoice has no client to notify.");
      return;
    }
    setNotifying(true);
    const result = await notifyClientOfInvoice(invoice, title, body, skipEmail, reminder);
    setNotifying(false);
    // The accounting sync sends that email later, so don't claim it went yet.
    const later = skipEmail && accounting ? ` ${PROVIDER_LABEL[accounting.provider]} will email it once the invoice syncs.` : "";
    const msg = notifyOutcomeMessage(result, later);
    toast[msg.tone](msg.text);
  };

  // Who changed the status, when and why.
  const [history, setHistory] = useState<{ id: number; kind: string; from_status: string | null; to_status: string | null; reason: string | null; actor: string; created_at: string }[]>([]);
  const loadHistory = useCallback(async () => {
    if (!id || !canManage) return;
    const { data } = await supabase.from("invoice_events").select("*").eq("invoice_id", id).order("created_at", { ascending: false });
    const actorIds = [...new Set((data ?? []).map((e) => e.actor_id).filter(Boolean))] as string[];
    const { data: people } = actorIds.length
      ? await supabase.from("profiles").select("id, full_name").in("id", actorIds)
      : { data: [] as { id: string; full_name: string | null }[] };
    const names = new Map((people ?? []).map((p) => [p.id, p.full_name || "Someone"]));
    setHistory((data ?? []).map((e) => ({
      ...e,
      actor: e.actor_id ? names.get(e.actor_id) ?? "Someone"
        : e.source ? PROVIDER_LABEL[e.source as keyof typeof PROVIDER_LABEL] ?? e.source
        : "System",
    })));
  }, [id, canManage]);
  useEffect(() => void loadHistory(), [loadHistory]);

  const [paying, setPaying] = useState(false);
  const [paymentsVersion, setPaymentsVersion] = useState(0);

  // Every status change goes through the server, which checks the move and keeps the trail.
  // Paid records what was owed as a payment and un-paying voids it, so the payments list reloads.
  const changeStatus = async (status: string, reason?: string): Promise<boolean> => {
    if (!invoice) return false;
    const { error } = await supabase.rpc("set_invoice_status", { _invoice_id: invoice.id, _status: status, _reason: reason ?? null });
    if (error) { toast.error(friendlyErrorMessageSync(error, "Couldn't update invoice status.")); return false; }
    const { data: fresh } = await supabase.from("invoices").select("*").eq("id", invoice.id).single();
    setInvoice((prev: any) => ({ ...prev, ...(fresh ?? { status }) }));
    setPaymentsVersion((n) => n + 1);
    pushToAccounting();
    void loadHistory();
    return true;
  };
  const [unpayTo, setUnpayTo] = useState<string | null>(null);
  const [unpayReason, setUnpayReason] = useState("");

  // Explicit Send/Resend to client: marks status `sent`, then notifies via in-app + email (+ push best-effort).
  const sendInvoiceToClient = async () => {
    if (!invoice?.client_id) { toast.error("This invoice has no client to send to."); return; }
    if (isDirty) { toast.error("Save your changes first, so the client gets the invoice you see."); return; }
    if (sending) return;
    setSending(true);
    try {
      // Sending fills in an empty due date from the payment terms.
      if (invoice.status === "draft" && !(await changeStatus("sent"))) return;
      // The connected accounting system emails it when it's set to; Shoplane still notifies in the app.
      await notifyClient(
        `Invoice ${invoice.invoice_number}`,
        `Total: ${fmt(Number(invoice.total) || 0, invoice.currency)} — view and pay online.`,
        accounting?.send_from === "provider",
      );
      pushToAccounting();
    } finally {
      setSending(false);
    }
  };

  // Client confirms they have paid out-of-band. Admin/manager still needs to verify.
  const [markingPaid, setMarkingPaid] = useState(false);
  const clientMarkPaid = async () => {
    if (!invoice) return;
    setMarkingPaid(true);
    try {
      const { data, error } = await supabase.rpc("client_mark_invoice_paid", { _invoice_id: invoice.id });
      if (error) { toast.error(friendlyErrorMessageSync(error, "Couldn't submit your payment notice.")); return; }
      setInvoice({ ...invoice, client_marked_paid_at: data });
      toast.success("Thanks — we'll confirm shortly.");
    } finally {
      setMarkingPaid(false);
    }
  };

  // Billing records a payment (Record payment dialog). Once payments cover the total, it's paid.
  const markPaymentReceived = (paid: PaymentResult) => {
    if (!invoice) return;
    setPaying(false);
    setPaymentsVersion((v) => v + 1);
    setInvoice({ ...invoice, ...paid });
    if (paid.status !== "paid") {
      toast.success(`Payment recorded. ${fmt(amountLeft(invoice.total, paid.amount_paid), invoice.currency)} left to pay.`);
      return;
    }
    pushToAccounting();
    void loadHistory();
    // The server emails the receipt and writes the outcome to History.
    toast.success(invoice.client_id ? "Marked as paid. The client's receipt shows in History." : "Marked as paid.");
    if (invoice.client_id) setTimeout(() => void loadHistory(), 8000);
  };




  if (!invoice) return (
    <DashboardLayout>
      <div className="space-y-6 max-w-3xl" aria-busy="true">
        <h1 className="sr-only">Loading invoice…</h1>
        <Skeleton className="h-8 w-28" />
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-9 w-44" />
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-16 rounded-full" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
        <Skeleton className="h-40 rounded-3xl" />
        <Skeleton className="h-56 rounded-3xl" />
        <Skeleton className="h-24 rounded-3xl" />
      </div>
    </DashboardLayout>
  );

  const backPath = role === "client" ? "/client/invoices" : role === "manager" ? "/manager/invoices" : role === "staff" ? "/invoices" : "/admin/invoices";

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-3xl">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate(backPath)}>
          <ArrowLeft className="mr-2 h-4 w-4" />Back to Invoices
        </Button>

        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-1">
          <div className="min-w-0">
            <h1 className="font-wide break-words text-[32px] leading-none sm:text-[40px] lg:text-[44px]">{invoice.invoice_number}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Client: <span className="font-medium text-foreground">{clientName}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">

            <Button variant="outline" size="lg" className="px-5" onClick={handleDownloadPDF} disabled={downloading}>
              <FileDown className="mr-2 h-4 w-4" />{downloading ? "Generating..." : "PDF"}
            </Button>
            {canManage && invoice.client_id && ["draft", "sent", "overdue"].includes(invoice.status) && (
              <Button
                size="lg" className="px-5"
                disabled={sending || notifying}
                onClick={() => void sendInvoiceToClient()}
              >
                <Send className="mr-2 h-4 w-4" />
                {sending
                  ? "Sending..."
                  : invoice.status === "draft" ? "Send to client" : "Resend to client"}
              </Button>
            )}
            {canManage && invoice.client_id && ["sent", "overdue"].includes(invoice.status) && (
              <Button
                variant="outline"
                size="lg" className="px-5"
                disabled={notifying || sending}
                onClick={() =>
                  void notifyClient(
                    `Invoice ${invoice.invoice_number} reminder`,
                    `Total: ${fmt(Number(invoice.total) || 0, invoice.currency)} — view and pay online.`,
                    false,
                    true,
                  )
                }
              >
                <Bell className="mr-2 h-4 w-4" />{notifying ? "Sending..." : "Remind client"}
              </Button>
            )}

            {/* A walk-in's invoice can't be sent in the portal, so it can be paid as a draft. */}
            {canManage && invoice.status !== "paid" && (invoice.status !== "draft" || !invoice.client_id) && invoice.status !== "cancelled" && (
              <Button variant="default" size="lg" className="px-5" onClick={() => setPaying(true)}>
                {invoice.client_marked_paid_at ? "Confirm payment received" : "Record payment"}
              </Button>
            )}

            {isClient && (invoice.status === "sent" || invoice.status === "overdue") && !invoice.client_marked_paid_at && (
              <Button
                size="lg" className="px-5"
                disabled={markingPaid}
                onClick={() => void clientMarkPaid()}
              >
                {markingPaid ? "Submitting..." : "I've paid"}
              </Button>
            )}


            {role === "admin" && invoice.status === "draft" && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="lg" className="px-5" disabled={deleting}>
                    <Trash2 className="mr-2 h-4 w-4" />{deleting ? "Deleting..." : "Delete"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete Invoice?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete {invoice.invoice_number}. This action cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>


        <InvoiceSummary
          total={Number(invoice.total) || 0}
          paid={invoice.status === "paid" ? Number(invoice.total) || 0 : Number(invoice.amount_paid) || 0}
          dueDate={invoice.due_date}
          currency={invoice.currency}
          status={
            isClient ? (
              <StatusPill tone={invoice.client_marked_paid_at && invoice.status !== "paid" ? "warning" : STATUS_TONE[invoice.status] ?? "neutral"}>
                {clientFriendlyInvoiceStatus(invoice.status, invoice.client_marked_paid_at)}
              </StatusPill>
            ) : (
              <StatusPill tone={STATUS_TONE[invoice.status] ?? "neutral"}>
                <span className="capitalize">{invoice.status}</span>
              </StatusPill>
            )
          }
        />

        {canManage && sourceRequestId && invoice.job_id && (
          <div className="rounded-2xl bg-primary-soft px-4 py-3 text-sm">
            Billed for a project that started as a client request.{" "}
            <Link to={`/projects/${invoice.job_id}`} className="font-medium text-primary hover:underline">
              View project →
            </Link>
          </div>
        )}

        {canManage && accounting && (
          <AccountingSyncStatus info={accounting} invoiceId={invoice.id} invoiceStatus={invoice.status} isAdmin={role === "admin"} onChanged={refreshAccounting} />
        )}

        {canManage && invoice.client_marked_paid_at && invoice.status !== "paid" && (
          <div className="rounded-2xl bg-warning-soft px-4 py-3 text-sm flex items-center justify-between gap-3 flex-wrap">
            <span>The client marked this invoice as paid on {new Date(invoice.client_marked_paid_at).toLocaleString()}.</span>
            <Button size="sm" onClick={() => setPaying(true)}>
              Confirm payment received
            </Button>
          </div>
        )}





        {/* Invoice meta */}
        <Card>
          <CardContent className="pt-6 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <Label htmlFor="f-due-date" className="text-xs text-muted-foreground">Due Date</Label>
                {canEdit ? (
                  <DatePickerInput id="f-due-date"
                    value={invoice.due_date || ""}
                    onChange={(v) => setInvoice({ ...invoice, due_date: v })}
                    className="mt-1"
                  />
                ) : (
                  <p className="mt-1 text-sm">{invoice.due_date || "—"}</p>
                )}
                {canEdit && !invoice.due_date && (
                  <p className="text-xs text-muted-foreground mt-1">Left empty, it's set from your payment terms when you send it.</p>
                )}
              </div>
              <div>
                <Label htmlFor="f-tax-rate" className="text-xs text-muted-foreground">Tax Rate</Label>
                {canEdit ? (
                  <Input id="f-tax-rate"
                    type="number"
                    min={0}
                    step={0.5}
                    value={invoice.tax_rate ?? 0}
                    onChange={(e) => setInvoice({ ...invoice, tax_rate: Number(e.target.value) })}
                    className="mt-1 w-24"
                  />
                ) : (
                  <p className="mt-1 text-sm">{invoice.tax_rate ?? 0}%</p>
                )}
              </div>
              {canManage && (
                <div>
                  <Label className="text-xs text-muted-foreground">Status</Label>
                  <Select
                    value={invoice.status}
                    onValueChange={(v) => {
                      if (isUnpaying(invoice.status, v)) { setUnpayReason(""); setUnpayTo(v); return; }
                      void changeStatus(v).then((ok) => ok && toast.success(`Status updated to ${v}`));
                    }}
                  >
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {/* The current status is listed (disabled) so the trigger shows it. A draft goes out with
                          the Send to client button, so the client is told. */}
                      <SelectItem value={invoice.status} disabled>{invoice.status}</SelectItem>
                      {nextInvoiceStatuses(invoice.status)
                        .filter((s) => !(invoice.status === "draft" && s === "sent"))
                        .map((s) => (
                          <SelectItem key={s} value={s}>{isUnpaying(invoice.status, s) ? `${s} (not paid)` : s}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {/* Payment link — editable by admin/manager, visible as button to client */}
            {canManage && (
              <div>
                <Label htmlFor="f-payment-link" className="text-xs text-muted-foreground flex items-center gap-1">
                  <Link2 className="h-3 w-3" />Payment Link
                </Label>
                <div className="flex gap-2 mt-1">
                  <Input id="f-payment-link"
                    value={invoice.stripe_payment_url || ""}
                    onChange={(e) => setInvoice({ ...invoice, stripe_payment_url: e.target.value })}
                    placeholder="https://buy.stripe.com/… or any payment URL"
                    className="flex-1"
                  />
                  {invoice.stripe_payment_url && (
                    <Button variant="outline" size="sm" asChild>
                      <a href={invoice.stripe_payment_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">Paste any payment URL — shown to the client as a "Pay Now" button once the invoice is sent.</p>
              </div>
            )}

            {/* Payment instructions — used when no payment link is available (e.g. bank transfer) */}
            {canManage && (
              <div>
                <Label htmlFor="f-payment-instructions" className="text-xs text-muted-foreground">Payment Instructions</Label>
                <Textarea id="f-payment-instructions"
                  value={invoice.payment_instructions || ""}
                  onChange={(e) => setInvoice({ ...invoice, payment_instructions: e.target.value })}
                  placeholder="e.g. Bank transfer to Acme Ltd, Sort code 12-34-56, Account 12345678. Reference: invoice number."
                  className="mt-1 min-h-[80px]"
                />
                <p className="text-xs text-muted-foreground mt-1">Shown to the client when no payment link is set. Save the invoice to apply changes.</p>
              </div>
            )}

            {isClient && !invoice.stripe_payment_url && invoice.payment_instructions && invoice.status !== "paid" && (
              <div className="rounded-2xl bg-primary-soft px-4 py-3">
                <p className="text-xs font-medium text-foreground mb-1">Payment instructions</p>
                <p className="text-sm whitespace-pre-wrap text-foreground/80">{invoice.payment_instructions}</p>
              </div>
            )}

            {isClient && invoice.client_marked_paid_at && invoice.status !== "paid" && (
              <div className="rounded-2xl bg-warning-soft px-4 py-3 text-sm">
                You've let us know you paid on {new Date(invoice.client_marked_paid_at).toLocaleString()}. We'll confirm shortly.
              </div>
            )}

            {/* Pay Now button for clients */}
            {role === "client" && invoice.stripe_payment_url && invoice.status !== "paid" && (
              <Button asChild className="w-full sm:w-auto">
                <a href={invoice.stripe_payment_url} target="_blank" rel="noopener noreferrer">
                  Pay Now <ExternalLink className="ml-2 h-4 w-4" />
                </a>
              </Button>
            )}

          </CardContent>
        </Card>

        {/* Line items */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Line items</CardTitle>
            {canEdit && (
              <Button variant="outline" size="sm" onClick={addItem}>
                <Plus className="mr-2 h-4 w-4" />Add Item
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {/* min-w keeps columns readable on phones — the wrapper scrolls horizontally */}
            <Table className={canEdit ? "min-w-[560px]" : undefined}>
              <TableHeader>
                <TableRow>
                  <TableHead>Description</TableHead>
                  <TableHead className="w-14 text-right">Qty</TableHead>
                  {/* Read-only on a phone: qty and line total are enough, so the table needs no sideways scroll. */}
                  <TableHead className={canEdit ? "w-28 text-right" : "hidden w-28 text-right sm:table-cell"}>Unit Price</TableHead>
                  <TableHead className="w-28 text-right">Total</TableHead>
                  {canEdit && <TableHead className="w-10"><span className="sr-only">Remove</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow><TableCell colSpan={canEdit ? 5 : 4} className="text-center py-6 text-muted-foreground">No line items</TableCell></TableRow>
                ) : items.map((item, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      {canEdit ? (
                        <Input value={item.description} onChange={(e) => updateItem(idx, "description", e.target.value)} placeholder="Item description" />
                      ) : item.description}
                    </TableCell>
                    <TableCell className="text-right">
                      {canEdit ? (
                        <Input type="number" min={1} value={item.quantity} onChange={(e) => updateItem(idx, "quantity", Number(e.target.value))} className="w-16 text-right ml-auto" />
                      ) : item.quantity}
                    </TableCell>
                    <TableCell className={canEdit ? "text-right" : "hidden text-right sm:table-cell"}>
                      {canEdit ? (
                        <Input type="number" min={0} step={0.01} value={item.unit_price} onChange={(e) => updateItem(idx, "unit_price", Number(e.target.value))} className="w-24 text-right ml-auto" />
                      ) : fmt(Number(item.unit_price), invoice.currency)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium">{fmt(item.quantity * item.unit_price, invoice.currency)}</TableCell>
                    {canEdit && (
                      <TableCell>
                        {items.length > 1 && (
                          <Button variant="ghost" size="icon" onClick={() => removeItem(idx)}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Totals */}
        <Card>
          <CardContent className="pt-6 space-y-2">
            {canEdit && <DiscountField value={discount} onChange={setDiscount} currency={invoice.currency} />}
            <div className="flex justify-between text-sm"><span>Subtotal</span><span>{fmt(subtotal, invoice.currency)}</span></div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-sm text-success">
                <span>
                  {discountLabel(discount)}
                  {discount.reason && !canEdit && <span className="block text-xs text-muted-foreground">{discount.reason}</span>}
                </span>
                <span>−{fmt(discountAmount, invoice.currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm"><span>Tax ({invoice.tax_rate ?? 0}%)</span><span>{fmt(taxAmount, invoice.currency)}</span></div>
            <div className="flex items-baseline justify-between border-t pt-3 font-semibold"><span>Total</span><span className="font-wide text-2xl">{fmt(total, invoice.currency)}</span></div>
            {Number(invoice.amount_paid) > 0 && invoice.status !== "paid" && (
              <>
                <div className="flex justify-between text-sm"><span>Paid so far</span><span>{fmt(Number(invoice.amount_paid), invoice.currency)}</span></div>
                <div className="flex justify-between text-sm font-semibold"><span>Left to pay</span><span>{fmt(amountLeft(invoice.total, invoice.amount_paid), invoice.currency)}</span></div>
              </>
            )}
            {invoice.currency && invoice.fx_rate && Number(invoice.fx_rate) !== 1 && (
              <div className="flex justify-between text-xs text-muted-foreground pt-1">
                <span>Equivalent (rate {Number(invoice.fx_rate)})</span>
                <span>{fmt(total * Number(invoice.fx_rate))}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {canManage && (
          <InvoicePayments
            invoice={invoice}
            version={paymentsVersion}
            onChanged={(r) => {
              setPaymentsVersion((v) => v + 1);
              setInvoice({ ...invoice, ...r });
              // A void that un-pays the invoice shows in History.
              void loadHistory();
              pushToAccounting();
            }}
          />
        )}
        {paying && <RecordPaymentDialog invoice={invoice} onClose={() => setPaying(false)} onRecorded={markPaymentReceived} />}

        {/* Notes */}
        {(canEdit || invoice.notes) && (
          <Card>
            <CardContent className="pt-6">
              <Label htmlFor="f-notes">Notes</Label>
              {canEdit ? (
                <Textarea id="f-notes"
                  value={invoice.notes || ""}
                  onChange={(e) => setInvoice({ ...invoice, notes: e.target.value })}
                  placeholder="Optional notes"
                  className="mt-1"
                />
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">{invoice.notes}</p>
              )}
            </CardContent>
          </Card>
        )}

        {(canEdit || canManage) && (
          <div className="space-y-2">
            {isDirty && !saving && (
              <p className="text-center text-sm text-warning">You have unsaved changes</p>
            )}
            <Button onClick={handleSave} disabled={saving} className="w-full">
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        )}

        {canManage && history.length > 0 && (
          <Card>
            <CardHeader><CardTitle>History</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {history.map((e) => (
                <div key={e.id}>
                  <span className="font-medium">{e.kind === "receipt" ? "Receipt email" : `${e.from_status ?? "new"} → ${e.to_status}`}</span>
                  <span className="text-muted-foreground"> · {e.actor} · {new Date(e.created_at).toLocaleString()}</span>
                  {e.reason && <p className="text-muted-foreground">{e.reason}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <AlertDialog open={!!unpayTo} onOpenChange={(open) => !open && setUnpayTo(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Mark {invoice.invoice_number} as not paid?</AlertDialogTitle>
              <AlertDialogDescription>
                Say why. The reason is kept in the invoice history.
                {accounting && ` We'll also remove the payment in ${PROVIDER_LABEL[accounting.provider]}. Check the sync log to make sure it's gone, or the invoice may be marked paid again.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Label htmlFor="f-unpay-reason" className="sr-only">Reason</Label>
            <Textarea id="f-unpay-reason" value={unpayReason} onChange={(e) => setUnpayReason(e.target.value)} placeholder="For example: the bank transfer bounced" />
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it paid</AlertDialogCancel>
              <AlertDialogAction
                disabled={!unpayReason.trim()}
                onClick={() => {
                  const to = unpayTo;
                  setUnpayTo(null);
                  if (to) void changeStatus(to, unpayReason.trim()).then((ok) => ok && toast.success("Marked as not paid"));
                }}
              >
                Mark as not paid
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <InvoicePdfVersions
          invoice={invoice}
          clientName={clientName}
          items={items}
          workshop={workshop}
          currency={invoice.currency || "USD"}
          canGenerate={canManage}
        />
      </div>
    </DashboardLayout>
  );
}

/** The money headline: the total in wide figures, its status, and how much of it is paid as a meter (paid solid, the rest hatched). */
function InvoiceSummary({ total, paid, dueDate, currency, status }: { total: number; paid: number; dueDate: string | null; currency: string | null; status: ReactNode }) {
  const { format: fmt } = useCurrency();
  const paidPart = Math.min(Math.max(paid, 0), total);
  const left = Math.max(total - paidPart, 0);
  const pct = total > 0 ? Math.round((paidPart / total) * 100) : 0;
  return (
    <section aria-label="Invoice total" className="rounded-3xl bg-glow-panel px-5 py-5 text-glow-panel-foreground sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm">Total{dueDate && <> · due {formatDate(dueDate)}</>}</p>
        {status}
      </div>
      <p className="font-wide mt-2 break-words text-5xl leading-none sm:text-6xl">{fmt(total, currency ?? undefined)}</p>
      <div
        role="meter"
        aria-label="Paid so far"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${fmt(paidPart, currency ?? undefined)} paid of ${fmt(total, currency ?? undefined)}`}
        className="mt-6 h-3 overflow-hidden rounded-full bg-hatch"
      >
        <div className="h-full rounded-full bg-glow-panel-foreground" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
        <span>
          <span className="font-semibold tabular-nums">{fmt(paidPart, currency ?? undefined)}</span> paid
        </span>
        <span>
          <span className="font-semibold tabular-nums">{fmt(left, currency ?? undefined)}</span> to pay
        </span>
      </div>
    </section>
  );
}
