import { Suspense, lazy, useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { invoiceSchema } from "@/lib/schemas/invoice";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Trash2 } from "lucide-react";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { toast } from "sonner";
import { useCurrency } from "@/hooks/useCurrency";
import { useWorkshopDetails } from "@/hooks/useWorkshopDetails";
import { useWorkshopSettings } from "@/hooks/useWorkshopSettings";
import { DiscountField } from "@/components/invoices/DiscountField";
import { discountColumns, discountLabel, invoiceTotals, type InvoiceDiscount } from "@/lib/invoiceTotals";
import { Skeleton } from "@/components/ui/skeleton";

// The live preview pulls in the large PDF library, so the form renders first and the preview follows.
const InvoicePdfPreview = lazy(() => import("@/components/invoices/InvoicePdfPreview"));
import { friendlyErrorMessageSync } from "@/lib/friendlyError";
import { Link } from "react-router-dom";
import { loadQuotes } from "@/components/project/ProjectQuotes";
import { linesFromAgreedQuotes, type InvoiceDraftLines } from "@/lib/invoiceFromQuotes";
import { notifyClientOfInvoice, notifyOutcomeMessage } from "@/lib/invoiceNotify";
import { kickAccountingSync, loadInvoiceAccounting, PROVIDER_LABEL } from "@/lib/accounting";

interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
}

export default function InvoiceCreate() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const jobId = searchParams.get("jobId");
  const { currency: baseCurrency, enabled: enabledCurrencies, format: fmt } = useCurrency();

  const [clientId, setClientId] = useState("");
  const [clientName, setClientName] = useState("");
  // A walk-in project (no portal account) is billed to its contact.
  const [walkIn, setWalkIn] = useState<{ name: string; email: string } | null>(null);
  const [clients, setClients] = useState<{ id: string; full_name: string }[]>([]);
  const [notes, setNotes] = useState("");
  const [taxRate, setTaxRate] = useState(0);
  // Start at the workshop's default tax rate until someone changes it here.
  const { data: settings } = useWorkshopSettings();
  const [taxTouched, setTaxTouched] = useState(false);
  useEffect(() => {
    if (!taxTouched && settings?.default_tax_rate != null) setTaxRate(Number(settings.default_tax_rate));
  }, [settings?.default_tax_rate, taxTouched]);
  const [discount, setDiscount] = useState<InvoiceDiscount>({ type: null, value: 0, reason: "" });
  const [dueDate, setDueDate] = useState("");
  const [items, setItems] = useState<LineItem[]>([{ description: "", quantity: 1, unit_price: 0 }]);
  const [saving, setSaving] = useState<false | "draft" | "send">(false);
  const [currency, setCurrency] = useState<string>(baseCurrency);
  const [fxRate, setFxRate] = useState<number>(1);
  const [fxLoading, setFxLoading] = useState(false);
  const [fxFetchedAt, setFxFetchedAt] = useState<string | null>(null);
  // What the client agreed (accepted quote + changes), and invoices the project already has.
  const [agreed, setAgreed] = useState<InvoiceDraftLines | null>(null);
  const [existing, setExisting] = useState<{ id: string; invoice_number: string; status: string }[]>([]);

  // Keep currency aligned with the workshop's base until the user picks one
  const [userPickedCurrency, setUserPickedCurrency] = useState(false);
  useEffect(() => {
    if (!userPickedCurrency) setCurrency(baseCurrency);
  }, [baseCurrency, userPickedCurrency]);

  // Auto-fetch FX rate whenever an invoice currency differs from base
  useEffect(() => {
    if (!currency || !baseCurrency) return;
    if (currency === baseCurrency) {
      setFxRate(1);
      setFxFetchedAt(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setFxLoading(true);
      try {
        const res = await fetch(`https://open.er-api.com/v6/latest/${currency}`);
        const json = await res.json();
        const rate = json?.rates?.[baseCurrency];
        if (!cancelled && typeof rate === "number" && rate > 0) {
          setFxRate(Number(rate.toFixed(6)));
          setFxFetchedAt(json?.time_last_update_utc || new Date().toISOString());
        } else if (!cancelled) {
          toast.error(`Couldn't fetch live rate for ${currency} → ${baseCurrency}. Enter manually.`);
        }
      } catch {
        if (!cancelled) toast.error("Live FX lookup failed. Enter rate manually.");
      } finally {
        if (!cancelled) setFxLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [currency, baseCurrency]);

  const { workshop } = useWorkshopDetails();

  useEffect(() => {
    const load = async () => {

      // Load clients list
      const { data: roles } = await supabase.from("user_roles").select("user_id").eq("role", "client");
      if (roles?.length) {
        const { data: profiles } = await supabase.from("profiles").select("id, full_name").in("id", roles.map((r) => r.user_id));
        setClients(profiles?.map((p) => ({ id: p.id, full_name: p.full_name || "Unknown" })) || []);
      }

      if (jobId) {
        const { data: job } = await supabase.from("jobs").select("*").eq("id", jobId).single();
        if (job) {
          if (job.client_id) {
            setClientId(job.client_id);
            const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", job.client_id).single();
            setClientName(profile?.full_name || "");
          } else {
            setWalkIn({ name: job.contact_name ?? "", email: job.contact_email ?? "" });
          }
          // Start from what the client agreed, so prices aren't typed twice.
          const [fromQuotes, { data: invoices }] = await Promise.all([
            loadQuotes(jobId).then(linesFromAgreedQuotes),
            supabase.from("invoices").select("id, invoice_number, status").eq("job_id", jobId).neq("status", "cancelled"),
          ]);
          setExisting(invoices ?? []);
          setAgreed(fromQuotes);
          if (fromQuotes) {
            setItems(fromQuotes.lines);
            if (fromQuotes.currency && enabledCurrencies.includes(fromQuotes.currency)) {
              setUserPickedCurrency(true);
              setCurrency(fromQuotes.currency);
            }
          } else {
            setItems([{ description: job.title, quantity: 1, unit_price: 0 }]);
          }
        }
      }
    };
    load();
    // enabledCurrencies only guards the quote's currency; don't reload when it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  const lineTotal = items.filter((i) => i.description.trim()).reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
  const { subtotal, discountAmount, taxAmount, total } = invoiceTotals(lineTotal, taxRate, discount);
  const variance = agreed ? Math.round((lineTotal - agreed.agreed) * 100) / 100 : 0;

  const addItem = () => setItems([...items, { description: "", quantity: 1, unit_price: 0 }]);
  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));
  const updateItem = (idx: number, field: keyof LineItem, value: string | number) => {
    setItems(items.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  // "Save and send" saves the draft, then sends it exactly as Send to client on the invoice page does.
  const handleSave = async (send = false) => {
    const validation = invoiceSchema.safeParse({
      client_id: walkIn ? null : clientId,
      bill_to_name: walkIn ? walkIn.name : undefined,
      bill_to_email: walkIn ? walkIn.email : undefined,
      due_date: dueDate || undefined,
      tax_rate: taxRate,
      items: items.map((i) => ({ ...i, quantity: Number(i.quantity), unit_price: Number(i.unit_price) })),
    });
    if (!validation.success) {
      toast.error(validation.error.issues[0]?.message ?? "Please fix form errors");
      return;
    }
    if (discount.type === "percent" && discount.value > 100) {
      toast.error("A percentage discount can't be more than 100%");
      return;
    }

    setSaving(send ? "send" : "draft");
    const invoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const { data: inv, error } = await supabase
      .from("invoices")
      .insert({
        invoice_number: invoiceNumber,
        client_id: walkIn ? null : clientId,
        bill_to_name: walkIn ? walkIn.name.trim() : null,
        bill_to_email: walkIn ? walkIn.email.trim() || null : null,
        job_id: jobId || null,
        status: "draft",
        subtotal,
        tax_rate: taxRate,
        tax_amount: taxAmount,
        total,
        ...discountColumns(subtotal, discount),
        due_date: dueDate || null,
        notes: notes || null,
        currency,
        fx_rate: currency === baseCurrency ? 1 : (fxRate > 0 ? fxRate : 1),
      } as any)
      .select("id")
      .single();

    if (error || !inv) {
      toast.error(friendlyErrorMessageSync(error, "Couldn't save invoice. Please review the fields and try again."));
      setSaving(false);
      return;
    }

    const invoiceItems = items
      .filter((i) => i.description.trim())
      .map((i) => ({
        invoice_id: inv.id,
        description: i.description,
        quantity: i.quantity,
        unit_price: i.unit_price,
        total: i.quantity * i.unit_price,
      }));

    if (invoiceItems.length) {
      const { error: itemsErr } = await supabase.from("invoice_items").insert(invoiceItems);
      if (itemsErr) {
        toast.error(friendlyErrorMessageSync(itemsErr, "Invoice saved, but line items failed to save."));
        setSaving(false);
        return;
      }
    }

    if (send && clientId && !walkIn) {
      await sendNewInvoice(inv.id, invoiceNumber);
    } else {
      toast.success("Invoice created as draft");
    }
    setSaving(false);
    navigate(-1);
  };

  // Mirrors sendInvoiceToClient on the invoice page: the server marks it sent (and fills the due date),
  // then the client is told in the app and by email, unless the connected accounting system emails it.
  const sendNewInvoice = async (id: string, number: string) => {
    const { error } = await supabase.rpc("set_invoice_status", { _invoice_id: id, _status: "sent", _reason: null });
    if (error) {
      toast.error(friendlyErrorMessageSync(error, "Invoice saved as a draft, but it couldn't be sent. Send it from the invoice page."));
      return;
    }
    const accounting = await loadInvoiceAccounting(id);
    if (accounting) kickAccountingSync();
    const viaBooks = accounting?.send_from === "provider";
    const result = await notifyClientOfInvoice(
      { id, client_id: clientId, invoice_number: number, total, currency },
      `Invoice ${number}`,
      `Total: ${fmt(total, currency)} — view and pay online.`,
      viaBooks,
    );
    const later = viaBooks && accounting ? ` ${PROVIDER_LABEL[accounting.provider]} will email it once the invoice syncs.` : "";
    const msg = notifyOutcomeMessage(result, later);
    toast[msg.tone](`Invoice ${number} sent. ${msg.text}`);
  };

  // Build a synthetic invoice for the live preview
  const previewInvoice = {
    invoice_number: "INV-PREVIEW",
    status: "draft",
    due_date: dueDate || null,
    tax_rate: taxRate,
    notes: notes || null,
    currency,
    fx_rate: fxRate,
    subtotal,
    tax_amount: taxAmount,
    total,
    ...discountColumns(subtotal, discount),
    created_at: new Date().toISOString(),
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="pt-1">
          <h1 className="font-wide text-[32px] leading-none sm:text-[40px] lg:text-[44px]">Create Invoice</h1>
          <p className="mt-2 text-sm text-muted-foreground">New draft invoice{jobId ? " linked to a project" : ""}</p>
        </div>

        {jobId && existing.length > 0 && (
          <div role="alert" className="rounded-2xl bg-warning-soft px-4 py-3 text-sm text-foreground">
            This project already has {existing.length === 1 ? "an invoice" : `${existing.length} invoices`}:{" "}
            {existing.map((inv, i) => (
              <span key={inv.id}>
                {i > 0 && ", "}
                <Link to={`/invoices/${inv.id}`} className="font-medium underline underline-offset-2">{inv.invoice_number}</Link> ({inv.status})
              </span>
            ))}
            . Only continue if this is a separate bill, such as a deposit or a final balance.
          </div>
        )}
        {jobId && agreed && (
          <p className="rounded-2xl bg-info-soft px-4 py-3 text-sm text-foreground">
            Filled from the accepted quote{agreed.changeCount ? ` and ${agreed.changeCount} approved change${agreed.changeCount > 1 ? "s" : ""}` : ""}: {fmt(agreed.agreed, currency)} agreed before any discount and tax.
          </p>
        )}
        {jobId && !agreed && (
          <p className="rounded-2xl bg-card px-4 py-3 text-sm text-muted-foreground">This project has no accepted quote yet, so add the lines yourself.</p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Form column */}
          <div className="lg:col-span-7 space-y-6">
            <Card>
              <CardHeader><CardTitle>Invoice details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {walkIn ? (
                    <div className="space-y-2">
                      <div>
                        <Label htmlFor="f-bill-name">Walk-in customer</Label>
                        <Input id="f-bill-name" value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} maxLength={200} />
                      </div>
                      <div>
                        <Label htmlFor="f-bill-email">Their email (optional)</Label>
                        <Input id="f-bill-email" type="email" value={walkIn.email} onChange={(e) => setWalkIn({ ...walkIn, email: e.target.value })} />
                      </div>
                    </div>
                  ) : (
                  <div>
                    <Label htmlFor="f-client">Client</Label>
                    {clients.length === 0 ? (
                      <p className="mt-1 text-sm text-muted-foreground">No clients yet — add a client account first.</p>
                    ) : (
                      <Select
                        value={clientId}
                        onValueChange={(v) => {
                          setClientId(v);
                          setClientName(clients.find((c) => c.id === v)?.full_name || "");
                        }}
                      >
                        <SelectTrigger id="f-client"><SelectValue placeholder="Select client" /></SelectTrigger>
                        <SelectContent>
                          {clients.map((c) => (
                            <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                  )}
                  <div>
                    <Label htmlFor="f-due-date">Due Date</Label>
                    <DatePickerInput id="f-due-date" value={dueDate} onChange={setDueDate} />
                    {!dueDate && <p className="text-xs text-muted-foreground mt-1">Left empty, it's set from your payment terms when you send it.</p>}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="f-tax-rate">Tax Rate (%)</Label>
                    <Input id="f-tax-rate" type="number" min={0} step={0.5} value={taxRate} onChange={(e) => { setTaxTouched(true); setTaxRate(Number(e.target.value)); }} />
                  </div>
                  <div>
                    <Label htmlFor="f-currency">Currency</Label>
                    <Select
                      value={currency}
                      onValueChange={(v) => { setUserPickedCurrency(true); setCurrency(v); }}
                    >
                      <SelectTrigger id="f-currency"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {enabledCurrencies.map((c) => (
                          <SelectItem key={c} value={c}>{c}{c === baseCurrency ? " (base)" : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {currency !== baseCurrency && (
                    <div>
                      <Label htmlFor="f-exchange-rate-to">Exchange rate to {baseCurrency}</Label>
                      <Input id="f-exchange-rate-to"
                        type="number"
                        min={0}
                        step="0.0001"
                        value={fxRate}
                        onChange={(e) => setFxRate(Number(e.target.value))}
                        placeholder={fxLoading ? "Fetching…" : "e.g. 0.00062"}
                        disabled={fxLoading}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        {fxLoading
                          ? "Fetching live rate…"
                          : <>1 {currency} = {fxRate || 0} {baseCurrency}{fxFetchedAt ? " · live rate" : " · manual"}</>}
                      </p>
                    </div>
                  )}
                </div>
                <div>
                  <Label htmlFor="f-notes">Notes</Label>
                  <Textarea id="f-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" />
                </div>
                <DiscountField value={discount} onChange={setDiscount} currency={currency} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Line items</CardTitle>
                <Button variant="outline" size="sm" onClick={addItem}><Plus className="mr-2 h-4 w-4" />Add Item</Button>
              </CardHeader>
              <CardContent className="p-0">
                {/* min-w keeps columns readable on phones — the wrapper scrolls horizontally */}
                <Table className="min-w-[560px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Description</TableHead>
                      <TableHead className="w-24">Qty</TableHead>
                      <TableHead className="w-32">Unit Price</TableHead>
                      <TableHead className="w-28 text-right">Total</TableHead>
                      <TableHead className="w-12"><span className="sr-only">Remove</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item, idx) => (
                      <TableRow key={idx}>
                        <TableCell>
                          <Input aria-label={`Line ${idx + 1} description`} value={item.description} onChange={(e) => updateItem(idx, "description", e.target.value)} placeholder="Item description" />
                        </TableCell>
                        <TableCell>
                          <Input aria-label={`Line ${idx + 1} quantity`} type="number" min={1} value={item.quantity} onChange={(e) => updateItem(idx, "quantity", Number(e.target.value))} />
                        </TableCell>
                        <TableCell>
                          <Input aria-label={`Line ${idx + 1} unit price`} type="number" min={0} step={0.01} value={item.unit_price} onChange={(e) => updateItem(idx, "unit_price", Number(e.target.value))} />
                        </TableCell>
                        <TableCell className="text-right font-medium">{fmt(item.quantity * item.unit_price, currency)}</TableCell>
                        <TableCell>
                          {items.length > 1 && (
                            <Button variant="ghost" size="icon" aria-label={`Remove line ${idx + 1}`} onClick={() => removeItem(idx)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <section aria-label="Invoice totals" className="space-y-2 rounded-3xl bg-glow-panel p-6 text-glow-panel-foreground [--muted-foreground:var(--glow-panel-foreground)] [--border:var(--glow-panel-foreground)_/_0.15]">
                <div className="flex justify-between text-sm"><span>Subtotal</span><span>{fmt(subtotal, currency)}</span></div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-sm"><span>{discountLabel(discount)}</span><span>−{fmt(discountAmount, currency)}</span></div>
                )}
                <div className="flex justify-between text-sm"><span>Tax ({taxRate}%)</span><span>{fmt(taxAmount, currency)}</span></div>
                <div className="flex items-baseline justify-between gap-3 border-t pt-3 font-semibold"><span>Total</span><span className="font-wide break-all text-right text-4xl leading-none">{fmt(total, currency)}</span></div>
                {agreed && (
                  <p className={variance === 0 ? "text-xs font-medium" : "rounded-xl bg-warning-soft px-3 py-2 text-xs font-medium text-warning"}>
                    {variance === 0
                      ? "Lines match the agreed price."
                      : `Lines are ${fmt(Math.abs(variance), currency)} ${variance > 0 ? "more" : "less"} than the agreed ${fmt(agreed.agreed, currency)}. Check before sending.`}
                  </p>
                )}
                {currency !== baseCurrency && (
                  <div className="flex justify-between text-xs text-muted-foreground pt-1">
                    <span>Equivalent in {baseCurrency}</span>
                    <span>{fmt(total * (fxRate > 0 ? fxRate : 1), baseCurrency)}</span>
                  </div>
                )}
            </section>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button size="lg" variant={walkIn ? "default" : "outline"} onClick={() => void handleSave()} disabled={!!saving} className="sm:flex-1">
                {saving === "draft" ? "Saving…" : "Save as draft"}
              </Button>
              {!walkIn && (
                <Button size="lg" onClick={() => void handleSave(true)} disabled={!!saving} className="sm:flex-1">
                  {saving === "send" ? "Sending…" : "Save and send"}
                </Button>
              )}
            </div>
          </div>

          {/* Live preview column */}
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-20">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle>Live preview</CardTitle>
                  <span className="text-xs text-muted-foreground">Updates as you type</span>
                </CardHeader>
                <CardContent>
                  <Suspense fallback={<Skeleton className="h-[820px] w-full" />}>
                    <InvoicePdfPreview
                      invoice={previewInvoice}
                      clientName={walkIn ? walkIn.name : clientName}
                      items={items}
                      workshop={workshop}
                      currency={currency}
                      height={820}
                    />
                  </Suspense>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
