import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageBar } from "@/components/dashboard/PageBar";
import { StatusPill, type StatusTone } from "@/components/dashboard/StatusPill";
import { ListControls, type FilterOption } from "@/components/list/ListControls";
import { DataList, type Column } from "@/components/list/DataList";
import { ListPagination } from "@/components/list/ListPagination";
import { EmptyState } from "@/components/list/EmptyState";
import { useAuth } from "@/hooks/useAuth";
import { usePagination, PAGE_SIZE } from "@/hooks/usePagination";
import { useCurrency } from "@/hooks/useCurrency";
import { overdueInvoiceFilter, todayIso } from "@/lib/dashboardQueries";
import { isUnpaying, nextInvoiceStatuses } from "@/lib/invoiceStatus";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeature } from "@/hooks/useFeatureFlags";
import { useTodayData } from "@/hooks/useTodayData";
import { RecordPaymentDialog } from "@/components/invoices/RecordPayment";
import { notifyClientOfInvoice, notifyOutcomeMessage } from "@/lib/invoiceNotify";
import { amountLeft } from "@/lib/payments";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Invoice = {
  id: string;
  invoice_number: string | null;
  client_id: string | null;
  bill_to_name: string | null;
  status: string;
  total: number;
  amount_paid: number;
  currency: string | null;
  due_date: string | null;
  created_at: string;
};

/**
 * Quick moves offered in the list. Sending a draft goes through the invoice's Send button so the
 * client is told, and un-paying needs a reason, so both happen on the invoice page.
 */
const listMoves = (status: string) =>
  nextInvoiceStatuses(status).filter((s) => !(status === "draft" && s === "sent") && !isUnpaying(status, s));
const STATUS_LABEL: Record<string, string> = { draft: "Draft", sent: "Sent", paid: "Paid", overdue: "Overdue", cancelled: "Cancelled" };

/** Sent invoices past their due date count as overdue, matching the dashboard. */
function displayStatus(inv: Invoice): { label: string; tone: StatusTone } {
  if (inv.status === "overdue" || (inv.status === "sent" && inv.due_date && inv.due_date < todayIso())) {
    return { label: "Overdue", tone: "danger" };
  }
  if (Number(inv.amount_paid) > 0 && inv.status !== "paid" && inv.status !== "cancelled") return { label: "Part paid", tone: "warning" };
  const tone: Record<string, StatusTone> = { draft: "neutral", sent: "info", paid: "success", cancelled: "neutral" };
  return { label: STATUS_LABEL[inv.status] ?? inv.status, tone: tone[inv.status] ?? "neutral" };
}


/**
 * Awaiting, overdue and paid this month, from the Today figures (shared cache, so coming from Today costs
 * nothing). Each figure filters the list. Only for people with Billing.
 */
function MoneySummary({ onFilter }: { onFilter: (status: string) => void }) {
  const { format } = useCurrency();
  const today = useTodayData({ appointmentsEnabled: useFeature("appointments") });
  if (today.isError) return null;
  if (!today.data) return <Skeleton className="h-[148px] rounded-3xl" aria-label="Loading money summary" />;
  const f = today.data.figures;
  const month = new Date().toLocaleDateString(undefined, { month: "long" });
  const tiles = [
    { status: "sent", label: "Awaiting payment", value: f.awaitingPayment, danger: false },
    { status: "overdue", label: "Overdue", value: f.overdueAmount, danger: f.overdueAmount > 0 },
    { status: "paid", label: `Paid in ${month}`, value: f.revenueMonth, danger: false },
  ];
  return (
    <section aria-label="Money summary" className="rounded-3xl bg-glow-panel p-2 text-glow-panel-foreground">
      <ul className="grid grid-cols-3 gap-1 sm:gap-2">
        {tiles.map((t, i) => (
          <li key={t.status} className="min-w-0">
            <button
              type="button"
              onClick={() => onFilter(t.status)}
              className={cn(
                "flex h-full w-full flex-col items-start gap-1 rounded-2xl px-2.5 py-3 text-left sm:px-4 sm:py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                i === 0 ? "tile-glow" : "hover:bg-white/45 dark:hover:bg-white/5",
              )}
            >
              <span className="text-xs sm:text-sm">{t.label}</span>
              <span className={cn("font-wide mt-auto text-lg [overflow-wrap:anywhere] leading-tight sm:text-[34px]", t.danger && "text-destructive")}>
                {t.value > 0 || t.status !== "overdue" ? format(t.value) : "None"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AdminInvoices() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [clientNames, setClientNames] = useState<Record<string, string>>({});
  const [searchParams, setSearchParams] = useSearchParams();
  // Links such as the Today "drafts to send" alert open the list already filtered.
  const [filter, setFilter] = useState(() => searchParams.get("status") ?? "all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [deleting, setDeleting] = useState<Invoice | null>(null);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [sending, setSending] = useState<Invoice | null>(null);
  const [sendingBusy, setSendingBusy] = useState(false);
  const { page, setPage, reset } = usePagination();
  const { role } = useAuth();
  const { currency: baseCurrency, format: fmt } = useCurrency();
  const { has } = usePermissions();

  const fetchInvoices = async (currentPage: number, currentFilter: string, currentSearch: string) => {
    setIsLoading(true);
    let query = supabase.from("invoices").select("*", { count: "exact" }).order("created_at", { ascending: false });
    if (currentFilter === "overdue") query = query.or(overdueInvoiceFilter());
    else if (currentFilter !== "all") query = query.eq("status", currentFilter);
    if (currentSearch.trim()) query = query.ilike("invoice_number", `%${currentSearch.trim()}%`);
    const { data, count, error } = await query.range(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE - 1);

    if (error) toast.error("Couldn't load invoices. Reload the page to try again.");
    setTotalCount(count ?? 0);
    const rows = (data || []) as Invoice[];
    const clientIds = [...new Set(rows.map((i) => i.client_id).filter(Boolean))] as string[];
    if (clientIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("id, full_name, company_name").in("id", clientIds);
      const map: Record<string, string> = {};
      (profiles || []).forEach((p: any) => {
        map[p.id] = p.company_name || p.full_name || "Unknown";
      });
      setClientNames(map);
    }
    setInvoices(rows);
    setIsLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      reset();
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    fetchInvoices(page, filter, debouncedSearch);
  }, [page, filter, debouncedSearch]);

  const refresh = () => fetchInvoices(page, filter, debouncedSearch);

  const handleDelete = async (inv: Invoice) => {
    // The lines go with the invoice. Only drafts can be deleted; otherwise nothing comes back.
    const { data: gone, error } = await supabase.from("invoices").delete().eq("id", inv.id).select("id");
    setDeleting(null);
    if (error || !gone?.length) {
      toast.error(error ? error.message : "Only a draft can be deleted. Cancel this invoice instead.");
      return;
    }
    toast.success(`Deleted ${inv.invoice_number ?? "invoice"}`);
    refresh();
  };

  const handleSendDraft = async (inv: Invoice) => {
    setSendingBusy(true);
    const { error } = await supabase.rpc("set_invoice_status", { _invoice_id: inv.id, _status: "sent" });
    if (error) {
      setSendingBusy(false);
      toast.error(error.message);
      return;
    }
    const outcome = await notifyClientOfInvoice(inv.id);
    setSendingBusy(false);
    setSending(null);
    toast.success(`${inv.invoice_number ?? "Invoice"} marked as sent. ${notifyOutcomeMessage(outcome)}`);
    refresh();
  };

  const handleStatusChange = async (inv: Invoice, status: string) => {
    const { error } = await supabase.rpc("set_invoice_status", { _invoice_id: inv.id, _status: status });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${inv.invoice_number ?? "Invoice"} marked as ${STATUS_LABEL[status].toLowerCase()}`);
    refresh();
  };

  const handleFilterChange = (v: string) => {
    setFilter(v);
    setSearchParams(v === "all" ? {} : { status: v }, { replace: true });
    reset();
  };

  const clearFilters = () => {
    setFilter("all");
    setSearchParams({}, { replace: true });
    setSearch("");
    setDebouncedSearch("");
    reset();
  };

  const filters: FilterOption[] = [
    { value: "all", label: "All" },
    { value: "draft", label: "Drafts" },
    { value: "sent", label: "Sent" },
    { value: "overdue", label: "Overdue" },
    { value: "paid", label: "Paid" },
  ];

  const columns: Column<Invoice>[] = [
    { key: "number", header: "Invoice", cell: (inv) => inv.invoice_number || "Draft" },
    { key: "client", header: "Client", cell: (inv) => (inv.client_id ? clientNames[inv.client_id] ?? "—" : inv.bill_to_name ?? "—"), hideBelow: "md" },
    {
      key: "status",
      header: "Status",
      cell: (inv) => {
        const s = displayStatus(inv);
        return <StatusPill tone={s.tone}>{s.label}</StatusPill>;
      },
    },
    { key: "total", header: "Total", cell: (inv) => fmt(Number(inv.total), inv.currency || undefined), align: "right" },
    { key: "due", header: "Due", cell: (inv) => formatDate(inv.due_date), hideBelow: "md" },
    { key: "created", header: "Created", cell: (inv) => formatDate(inv.created_at), hideBelow: "lg" },
  ];

  const hasQuery = filter !== "all" || debouncedSearch.trim() !== "";

  return (
    <DashboardLayout>
      <div className="min-w-0 max-w-full space-y-4">
        <PageBar
          title="Invoices"
          subtitle={isLoading ? "Loading…" : `${totalCount} ${totalCount === 1 ? "invoice" : "invoices"}`}
          actions={
            <Button asChild size="lg" className="px-5">
              <Link to="/invoices/new">
                <Plus />
                New invoice
              </Link>
            </Button>
          }
        />

        {has("billing") && (
          <MoneySummary onFilter={handleFilterChange} />
        )}

        <ListControls
          filters={filters}
          filter={filter}
          onFilterChange={handleFilterChange}
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by invoice number"
        />

        <DataList
          rows={invoices}
          columns={columns}
          isLoading={isLoading}
          getRowKey={(inv) => inv.id}
          getRowHref={(inv) => `/invoices/${inv.id}`}
          mobile={{
            title: (inv) => (
              <>
                {inv.invoice_number || "Draft"} · <span className="tabular-nums">{fmt(Number(inv.total), inv.currency || undefined)}</span>
              </>
            ),
            trailing: (inv) => {
              const s = displayStatus(inv);
              return <StatusPill tone={s.tone}>{s.label}</StatusPill>;
            },
            meta: (inv) =>
              [inv.client_id ? clientNames[inv.client_id] : inv.bill_to_name, inv.due_date && `Due ${formatDate(inv.due_date)}`].filter(Boolean).join(" · "),
          }}
          actions={(inv) => (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Actions for ${inv.invoice_number ?? "invoice"}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {inv.status === "draft" && (
                  <>
                    <DropdownMenuItem className="min-h-[40px] font-medium" onClick={() => setSending(inv)}>
                      Send invoice
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                {has("billing") &&
                  inv.status !== "draft" &&
                  inv.status !== "cancelled" &&
                  amountLeft(inv.total, inv.amount_paid) > 0 && (
                    <>
                      <DropdownMenuItem className="min-h-[40px] font-medium" onClick={() => setPaying(inv)}>
                        Record payment
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Mark as</DropdownMenuLabel>
                {listMoves(inv.status).map((s) => (
                  <DropdownMenuItem key={s} className="min-h-[40px]" onClick={() => handleStatusChange(inv, s)}>
                    {STATUS_LABEL[s]}
                  </DropdownMenuItem>
                ))}
                {listMoves(inv.status).length === 0 && (
                  <DropdownMenuItem asChild className="min-h-[40px]">
                    <Link to={`/invoices/${inv.id}`}>Open invoice</Link>
                  </DropdownMenuItem>
                )}
                {role === "admin" && inv.status === "draft" && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="min-h-[40px] text-destructive focus:text-destructive" onClick={() => setDeleting(inv)}>
                      Delete invoice
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          empty={
            hasQuery ? (
              <EmptyState
                title="No invoices match"
                description="Try another filter or clear the search."
                action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                title="No invoices yet"
                description="Create one from scratch, or from a completed project."
                action={
                  <Button asChild>
                    <Link to="/invoices/new">
                      <Plus />
                      New invoice
                    </Link>
                  </Button>
                }
              />
            )
          }
        />

        <ListPagination page={page} pageSize={PAGE_SIZE} total={totalCount} onPageChange={setPage} noun="invoices" />
      </div>

      <AlertDialog open={!!sending} onOpenChange={(open) => !open && !sendingBusy && setSending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send {sending?.invoice_number ?? "this invoice"}?</AlertDialogTitle>
            <AlertDialogDescription>
              The invoice will be marked as sent and the client will be notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sendingBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={sendingBusy} onClick={() => sending && void handleSendDraft(sending)}>
              {sendingBusy ? "Sending…" : "Send invoice"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {paying && (
        <RecordPaymentDialog
          invoice={{
            id: paying.id,
            invoice_number: paying.invoice_number ?? "Invoice",
            total: Number(paying.total),
            amount_paid: Number(paying.amount_paid),
            currency: paying.currency || baseCurrency,
            status: paying.status,
          }}
          onClose={() => setPaying(null)}
          onRecorded={(res) => {
            setPaying(null);
            toast.success(
              res.status === "paid"
                ? `${paying.invoice_number ?? "Invoice"} marked as paid`
                : `Payment recorded on ${paying.invoice_number ?? "invoice"}`,
            );
            refresh();
          }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.invoice_number ?? "this invoice"}?</AlertDialogTitle>
            <AlertDialogDescription>The invoice and its line items are removed permanently. This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep invoice</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleting && handleDelete(deleting)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete invoice
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
