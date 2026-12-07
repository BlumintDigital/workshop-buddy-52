import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCurrency } from "@/hooks/useCurrency";
import { Panel } from "@/components/dashboard/Panel";
import { loadQuotes } from "@/components/project/ProjectQuotes";
import { quoteTotals } from "@/lib/quotes";

type Money = { agreed: number; invoiced: number; paid: number; currency?: string; invoices: number };

/**
 * The project's money in the glow card: what the client agreed to (accepted quote and changes, including
 * tax, so it compares with invoice totals), what has been invoiced and what has been paid. Only for people who see
 * invoices; drafts and cancelled invoices don't count. Hidden until something is agreed or invoiced.
 */
export default function ProjectMoney({ projectId, refreshKey }: { projectId: string; refreshKey?: unknown }) {
  const { format } = useCurrency();
  const [money, setMoney] = useState<Money | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [quotes, { data: inv }] = await Promise.all([
        loadQuotes(projectId),
        supabase.from("invoices").select("total, amount_paid, currency").eq("job_id", projectId).not("status", "in", "(draft,cancelled)"),
      ]);
      if (!live) return;
      const rows = inv ?? [];
      setMoney({
        // Including tax, like the invoice totals beside it (the quotes card shows it before tax).
        agreed: quotes.filter((q) => q.status === "accepted").reduce((s, q) => s + quoteTotals(q.subtotal, q.tax_rate).total, 0),
        // shortcut: sums invoices in their own currency, assuming one currency per project; convert if mixed-currency projects appear.
        invoiced: rows.reduce((s, r) => s + Number(r.total), 0),
        paid: rows.reduce((s, r) => s + Number(r.amount_paid), 0),
        currency: rows[0]?.currency,
        invoices: rows.length,
      });
    })();
    return () => {
      live = false;
    };
  }, [projectId, refreshKey]);

  // Nothing agreed or invoiced yet: no card, rather than a card of blanks.
  if (!money || (money.agreed === 0 && money.invoices === 0)) return null;
  const tile = "flex min-h-[64px] flex-col justify-center rounded-2xl bg-white/45 px-3.5 py-2.5 dark:bg-white/5";
  return (
    <Panel title="Money" description="Agreed with the client, invoiced and paid, including tax" tone="glow" divided={false}>
      <div className="px-5 pb-5">
        <p className="text-xs">Agreed with client</p>
        <p className="font-wide text-4xl leading-tight">{money.agreed > 0 ? format(money.agreed) : "Nothing yet"}</p>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className={tile}>
            <span className="text-xs">Invoiced</span>
            <span className="font-wide text-xl">{money.invoices > 0 ? format(money.invoiced, money.currency) : "None"}</span>
          </div>
          <div className={tile}>
            <span className="text-xs">Paid</span>
            <span className="font-wide text-xl">{money.paid > 0 ? format(money.paid, money.currency) : "None"}</span>
          </div>
        </div>
      </div>
    </Panel>
  );
}
