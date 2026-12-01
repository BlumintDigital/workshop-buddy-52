import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrency } from "@/hooks/useCurrency";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusPill } from "@/components/dashboard/StatusPill";
import { agreedTotal, downloadQuotePdf, loadQuotes, quoteLabel, type Quote } from "@/components/project/ProjectQuotes";
import { useAuth } from "@/hooks/useAuth";
import { formatDate } from "@/lib/format";
import { todayIso } from "@/lib/dashboardQueries";
import { declinedQuote, quoteExpired, quoteTotals } from "@/lib/quotes";

/**
 * Quotes and change requests as the client sees them: the ones waiting for a
 * decision first, with accept and decline, then what's already agreed.
 */
export default function ClientQuotes({ project, onDecided }: { project: { id: string; ref: string; status?: string }; onDecided: () => void }) {
  const { format: fmt, currency: base } = useCurrency();
  const { profile } = useAuth();
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [declining, setDeclining] = useState<Quote | null>(null);
  const [accepting, setAccepting] = useState<Quote | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => setQuotes(await loadQuotes(project.id)), [project.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (q: Quote, accept: boolean, note?: string) => {
    setBusy(q.id);
    const { error } = await supabase.rpc("decide_project_quote", { _quote_id: q.id, _accept: accept, _note: note ?? undefined });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(
      accept
        ? q.kind === "quote"
          ? "Quote accepted. The workshop will plan the work."
          : "Change accepted. The workshop will carry on."
        : "Declined. The workshop has been told.",
    );
    await load();
    onDecided();
  };

  const waiting = quotes.filter((q) => q.status === "sent");
  const past = quotes.filter((q) => q.status === "accepted" || q.status === "declined");
  if (waiting.length === 0 && past.length === 0) return null;
  const agreed = agreedTotal(quotes);
  const today = todayIso();
  const declined = project.status === "quote" ? declinedQuote(quotes) : null;

  return (
    <>
      {declined && (
        <Card>
          <CardContent className="pt-6 text-sm">
            You declined {quoteLabel(project.ref, declined)}. The workshop will be in touch about what happens next.
          </CardContent>
        </Card>
      )}
      {waiting.map((q) => (
        <Card key={q.id} className="border-warning/40">
          <CardHeader className="pb-2">
            <p className="font-mono text-xs text-muted-foreground">{quoteLabel(project.ref, q)}</p>
            <CardTitle className="text-lg">{q.kind === "quote" ? "Your quote is ready" : "A change needs your approval"}</CardTitle>
            {q.title && <p className="text-sm font-medium">{q.title}</p>}
            {q.reason && <p className="text-sm text-muted-foreground">{q.reason}</p>}
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y rounded-md border text-sm">
              {q.items.map((i, idx) => (
                <li key={i.id ?? idx} className="flex justify-between gap-3 px-3 py-2">
                  <span>
                    {i.description}
                    {i.quantity !== 1 && <span className="text-muted-foreground"> × {i.quantity}</span>}
                  </span>
                  <span className="tabular-nums">{fmt(i.quantity * i.unit_price, q.currency ?? base)}</span>
                </li>
              ))}
              <QuoteTotalRows quote={q} format={(n) => fmt(n, q.currency ?? base)} />
            </ul>
            {q.notes && <p className="whitespace-pre-line text-sm text-muted-foreground">{q.notes}</p>}
            <p className="text-xs text-muted-foreground">
              {q.schedule_impact_days ? `Adds about ${q.schedule_impact_days} day${Math.abs(q.schedule_impact_days) === 1 ? "" : "s"}. ` : ""}
              {q.valid_until ? `Valid until ${formatDate(q.valid_until)}.` : ""}
            </p>
            {quoteExpired(q.valid_until, today) && (
              <p className="text-sm font-medium text-destructive">This quote has expired. Ask the workshop for an updated quote.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {!quoteExpired(q.valid_until, today) && (
                <Button onClick={() => setAccepting(q)} disabled={busy === q.id}>
                  <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden />
                  Accept {q.kind === "quote" ? "quote" : "change"}
                </Button>
              )}
              <Button variant="outline" onClick={() => setDeclining(q)} disabled={busy === q.id}>
                <XCircle className="mr-1.5 h-4 w-4 text-destructive" aria-hidden />
                Decline
              </Button>
              <Button variant="ghost" onClick={() => void downloadQuotePdf(project.ref, q, profile?.company_name || profile?.full_name || "")}>
                <Download className="mr-1.5 h-4 w-4" aria-hidden />
                Download PDF
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {past.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Quotes and changes</CardTitle>
            {agreed > 0 && <p className="text-sm text-muted-foreground">Agreed so far: <span className="font-medium tabular-nums text-foreground">{fmt(agreed)}</span> before tax</p>}
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {past.map((q) => (
                <li key={q.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-muted-foreground">{quoteLabel(project.ref, q)}</span>
                    <span className="block truncate">{q.title || (q.kind === "quote" ? "Quote" : "Change request")}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums">{fmt(q.subtotal, q.currency ?? base)}</span>
                    <StatusPill tone={q.status === "accepted" ? "success" : "danger"}>{q.status === "accepted" ? "Accepted" : "Declined"}</StatusPill>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {accepting && (
        <AcceptQuoteDialog
          label={quoteLabel(project.ref, accepting)}
          quote={accepting}
          format={(n) => fmt(n, accepting.currency ?? base)}
          busy={busy === accepting.id}
          onClose={() => setAccepting(null)}
          onConfirm={() => {
            const q = accepting;
            setAccepting(null);
            void decide(q, true);
          }}
        />
      )}
      {declining && <DeclineQuote label={quoteLabel(project.ref, declining)} onClose={() => setDeclining(null)} onConfirm={(note) => { const q = declining; setDeclining(null); void decide(q, false, note); }} />}
    </>
  );
}

type TotalsQuote = Pick<Quote, "subtotal" | "tax_rate">;

/** Subtotal, tax and total rows, for the end of a list of quote lines. */
export function QuoteTotalRows({ quote, format }: { quote: TotalsQuote; format: (n: number) => string }) {
  const t = quoteTotals(quote.subtotal, quote.tax_rate);
  return (
    <>
      {t.taxAmount > 0 && (
        <>
          <li className="flex justify-between gap-3 px-3 py-2 text-muted-foreground">
            <span>Subtotal</span>
            <span className="tabular-nums">{format(t.subtotal)}</span>
          </li>
          <li className="flex justify-between gap-3 px-3 py-2 text-muted-foreground">
            <span>Tax ({quote.tax_rate}%)</span>
            <span className="tabular-nums">{format(t.taxAmount)}</span>
          </li>
        </>
      )}
      <li className="flex justify-between gap-3 px-3 py-2 font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{format(t.total)}</span>
      </li>
    </>
  );
}

/** Confirms an acceptance: the client sees every line and the total with tax before they commit. */
export function AcceptQuoteDialog({
  label,
  quote,
  format,
  busy,
  onClose,
  onConfirm,
}: {
  label: string;
  quote: TotalsQuote & { kind: string; items: Pick<Quote["items"][number], "description" | "quantity" | "unit_price">[] };
  format: (n: number) => string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const total = quoteTotals(quote.subtotal, quote.tax_rate).total;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Accept {label}?</DialogTitle>
          <DialogDescription>
            {quote.kind === "quote" ? "The workshop will plan the work." : "The workshop will carry on with the change."} You'll be invoiced {format(total)}.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-md border text-sm">
          {quote.items.map((i, idx) => (
            <li key={idx} className="flex justify-between gap-3 px-3 py-2">
              <span>
                {i.description}
                {i.quantity !== 1 && <span className="text-muted-foreground"> × {i.quantity}</span>}
              </span>
              <span className="tabular-nums">{format(i.quantity * i.unit_price)}</span>
            </li>
          ))}
          <QuoteTotalRows quote={quote} format={format} />
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Go back
          </Button>
          <Button onClick={onConfirm} disabled={busy}>
            Accept {format(total)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeclineQuote({ label, onClose, onConfirm }: { label: string; onClose: () => void; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Decline {label}?</DialogTitle>
          <DialogDescription>Telling the workshop why helps them send a better option.</DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="f-client-decline">Reason (optional)</Label>
          <Textarea id="f-client-decline" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Go back
          </Button>
          <Button variant="destructive" onClick={() => onConfirm(note.trim())}>
            Decline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
