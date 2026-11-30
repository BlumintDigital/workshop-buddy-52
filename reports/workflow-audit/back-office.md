# Back-office workflow audit: from quality check to closed

Scope: shipping and hand-over, invoicing, recording payments, accounting sync, closing a project, reports and P&L, automatic reminders, and the admin settings that drive them. Code read at `.claude/worktrees/audit` (detached main, `300affd`). Paths below are relative to that checkout. Items already fixed from *Shoplane improvements from Rounds.md* (stage guards, atomic unpaid reason, Today counts, reminders) are not re-reported. Where a finding touches one of them, it covers a gap that remains.

Read-only review. Nothing was run against a database, so every claim below comes from reading the code.

## Summary

| # | Finding | Severity | Effort |
|---|---|---|---|
| 1 | A paid deposit lets an unpaid machine leave, even under Block | High | S |
| 2 | The Shipping queue stops showing new items after 300 shipments | High | S |
| 3 | Walk-in customers can't be invoiced, so their money is never recorded | High | M–L |
| 4 | Shipping staff can't take payment at the counter | High | M |
| 5 | A project moved back or closed stays in Shipping, and the client keeps getting chased | High | S–M |
| 6 | "Client notified via email" shows even when no email went, and email is off by default | High | S |
| 7 | Invoices have no payment terms, so most never become overdue or get chased | Medium | S |
| 8 | "Mark payment received" records no amount, date or method | Medium | M–L |
| 9 | Any invoice can be set to any status, or deleted, with no reversal trail or accounting follow-up | Medium | M |
| 10 | P&L "Charged" ignores invoice discounts, extra lines and currency | Medium | M |
| 11 | Manual invoices start at 0% tax; how-to-pay and the VAT number never reach the PDF | Medium | S–M |
| 12 | Payment confirmation emails the client "You have a new invoice" | Medium | S |
| 13 | Saving an invoice can wipe its lines | Medium | S |
| 14 | The courier cost entered at hand-over is never billed | Low | S–M |

---

## High

### 1. A paid deposit lets an unpaid machine leave, even under Block

- **Severity:** high
- **Who it hurts:** the owner, who loses money. A project has a 30% deposit invoice (paid) and a final invoice (sent, unpaid). The workshop has set hand-over to **Block**. Shipping opens Hand over and sees "Paid", with no reason box. The machine leaves while 70% is still owed.
- **Evidence:**
  - Only one invoice is checked, and a paid one is preferred: `ORDER BY (v.status = 'paid') DESC, v.created_at DESC LIMIT 1` (`supabase/migrations/20261118200000_handover_payment.sql:66-71`).
  - The Shipping badge uses the same rule (`supabase/migrations/20261004100000_billing_handoff.sql:103-107`; `src/lib/billing.ts:43`).
  - The app tells staff to raise extra invoices for "a deposit or a final balance" (`src/pages/invoices/InvoiceCreate.tsx:250`).
- **Fix:** treat the project as unpaid while any non-cancelled invoice isn't `paid`. Have `project_billing_status` return the outstanding amount and the number of open invoices, then show "£X still owed on 1 of 2 invoices".
- **Effort:** S

### 2. The Shipping queue stops showing new items after 300 shipments

- **Severity:** high
- **Who it hurts:** shipping staff and clients, because machines go missing. After about 300 hand-overs (roughly a year for a busy shop), a newly passed project never appears under **Ready**. Nobody tells the client, and the machine sits on the floor.
- **Evidence:**
  - The query loads every shipment, including shipped ones, oldest first, capped at 300: `.order("created_at", { ascending: true }).limit(300)` (`src/pages/shipping/ShippingPortal.tsx:42-46`).
  - The tabs are then filtered in the browser (`ShippingPortal.tsx:57-59`).
- **Fix:** query open shipments (`status <> 'shipped'`) with no cap, and load the Shipped tab on its own, newest first and paged.
- **Effort:** S

### 3. Walk-in customers can't be invoiced, so their money is never recorded

- **Severity:** high
- **Who it hurts:** reception, shipping and the owner. A walk-in pays £240 cash at collection. Shoplane has no way to invoice them or record the payment, so several things go wrong:
  - **Shipping:** under the default **Warn**, shipping must type a reason for "leaving before payment" (for example "paid cash"). That is saved as an *unpaid hand-over* event.
  - **Today:** "Finished projects with no invoice" lists the walk-in forever.
  - **P&L:** Paid shows £0.
  - **Accounting:** nothing reaches the accounting system.
- **Evidence:**
  - `invoices.client_id UUID NOT NULL` (`supabase/migrations/20260330015253_48319888-28fc-4f74-92a9-242d32658574.sql:96`), and the form requires a client UUID (`src/lib/schemas/invoice.ts:10`).
  - The auto-draft skips walk-ins: "Bill the customer outside the portal" (`20261004100000_billing_handoff.sql:55-60`).
  - The reason is required when there's no invoice (`20261118200000_handover_payment.sql:71,78-79`; `src/lib/billing.ts:41,47`).
  - The uninvoiced To-do never clears (`supabase/migrations/20261118300000_dashboard_today_v2.sql:28-30`; `src/lib/dashboardTodo.ts:79-90`).
- **Fix:** make `client_id` nullable on invoices, with bill-to name, email and address copied from the job's contact fields. Allow the auto-draft for walk-ins, and email the invoice or receipt to `contact_email` the same way quote links already do. Accounting then syncs a cash customer.
- **Effort:** M–L

### 4. Shipping staff can't take payment at the counter

- **Severity:** high
- **Who it hurts:** shipping staff and the paying client. A customer is standing at the counter with a card, and the invoice says "Invoiced, not paid":
  - **Block:** the dialog says "Confirm the payment on the invoice, or ask an admin", but gives no link or action. Shipping staff without the Billing permission can't open or change invoices, so the customer waits for a manager.
  - **Warn:** staff type "paid by card", which is logged as an unpaid hand-over, and the invoice stays unpaid. Overdue reminders then chase a customer who has already paid.
- **Evidence:**
  - Only billing roles can manage invoices (`20261004100000_billing_handoff.sql:13-16`).
  - The dead-end message is at `src/components/shipping/ShipmentDialogs.tsx:244-245`.
  - The dialog has no payment step (`ShipmentDialogs.tsx:189-229`).
  - Competitors (Tekmetric, Shopmonkey, ServiceM8) take card or pay-link payment at collection.
- **Fix:** add a "Take payment" step to Hand over. Call a `record_handover_payment(job, amount, method, ref)` RPC that shipping is allowed to call; it marks the open invoice paid (see #8) in the same transaction as `mark_shipped`. Later, offer the invoice's pay link as a QR code.
- **Effort:** M

### 5. A project moved back or closed stays in Shipping, and the client keeps getting chased

- **Severity:** high
- **Who it hurts:** clients and shipping. QC passes, then a fault is found, and a manager moves the project back to In progress. Its shipment row stays at Ready or Waiting for client:
  - **Client:** the panel still says "Your item is ready". They can book a collection, and the 3-day collection reminder emails "still waiting for you" while the machine is in pieces.
  - **Shipping:** pressing Hand over fails with "no longer ready". The same happens after **Close project** on a Ready-to-ship job, and the auto-drafted invoice stays in "drafts to send".
- **Evidence:**
  - Shipment rows are only ever inserted (`supabase/migrations/20260930100000_projects_phase_e.sql:53-59`). `move_project_back` and `close_project` don't touch shipments or invoices (`supabase/migrations/20261118100000_stage_integrity.sql:506-531,565-600`).
  - `choose_handover` doesn't check the job's stage (`20260930100000_projects_phase_e.sql:107-114`), and neither does the reminder query (`supabase/functions/automatic-reminders/index.ts:113-117`).
  - Hand over hits a dead end at `20261118200000_handover_payment.sql:85-88`.
- **Fix:** when a job leaves `completed` for anything other than `shipped`, delete the shipment (or mark it withdrawn) and tell shipping. When closing, cancel the untouched auto-draft invoice. Join `jobs.status = 'completed'` in the queue, `choose_handover` and the reminders.
- **Effort:** S–M

### 6. "Client notified via email" shows even when no email went, and email is off by default

- **Severity:** high
- **Who it hurts:** billing and the owner, who think invoices went out. A new workshop sends its first invoices and each time sees "Client notified via in-app, email". Email notifications are off by default, so no email was sent. The Automatic reminders switches also show as on while sending nothing. Clients only find invoices if they happen to log in.
- **Evidence:**
  - `sendEmail` swallows every error and never reports a skip (`src/lib/email.ts:18-24`). The caller counts it as sent (`src/pages/invoices/InvoiceDetail.tsx:252-264,281`).
  - send-email returns `ok, skipped: "email_notifications_disabled"` (`supabase/functions/send-email/index.ts:253-260`). The column defaults to false (`supabase/migrations/20260331085350_96eeabb1-48a7-4c9d-97cb-f2c4c47bd6f3.sql:2`; `src/pages/admin/AdminSettings.tsx:60`).
  - Reminders return early with the same skip (`supabase/functions/automatic-reminders/index.ts:51-53`), and the settings card gives no warning (`src/components/settings/AutomaticReminders.tsx:84-98`). Missing Vault secrets also make the cron do nothing silently (`supabase/migrations/20261118400000_automatic_reminders.sql:242-250`).
  - Onboarding has no email or "get paid" step (`src/hooks/useAdminOnboarding.ts:51-92`).
  - When `send_from = provider`, the toast claims "email from QuickBooks" before the sync has run (`InvoiceDetail.tsx:283`).
- **Fix:**
  - Make `sendEmail` return `{sent | skipped | failed}` and say "Email is off. Turn it on in Settings > Email" in the toast.
  - Show a banner on the reminders card when email is off or the cron isn't configured.
  - Add "Set up email and payments" to onboarding.
- **Effort:** S

## Medium

### 7. Invoices have no payment terms, so most never become overdue or get chased

- **Severity:** medium
- **Who it hurts:** the owner's cash flow. Every auto-drafted invoice has no due date, and the "Send to client" button doesn't ask for one. As a result:
  - The invoice never counts as overdue, never shows on Today or the Overdue tab, and is never chased by the overdue reminder.
  - A machine released on account under Warn has an invoice that can sit unpaid indefinitely without anyone noticing.
- **Evidence:**
  - The auto-draft insert sets no `due_date` (`20261004100000_billing_handoff.sql:69-75`), and it's optional in the form (`src/lib/schemas/invoice.ts:11-16`).
  - Overdue needs `due_date < today` (`20261118300000_dashboard_today_v2.sql:172`; `src/pages/admin/AdminInvoices.tsx:54`), and so do the reminders (`automatic-reminders/index.ts:99-102`).
  - No `payment_terms` setting exists anywhere in `src` or the migrations.
  - Jobber and ServiceM8 apply default net-terms.
- **Fix:** add a workshop **Payment terms (days)** setting (default 14 or 30). Set `due_date` on the auto-draft and, when it's empty, on Send.
- **Effort:** S

### 8. "Mark payment received" records no amount, date or method

- **Severity:** medium
- **Who it hurts:** billing and the accountant. A client pays £500 of £800 by bank transfer last Friday. Billing can only flip the whole invoice to Paid, dated now, or leave it unpaid:
  - The Revenue trend books it in the wrong month.
  - QuickBooks gets a payment for the full total.
  - There's no record of cash versus card versus transfer for banking.
- **Evidence:**
  - Payment is a single status flip with `paid_at = new Date()` (`src/pages/invoices/InvoiceDetail.tsx:328-336,549`; `src/pages/admin/AdminInvoices.tsx:128-131`). No payments table exists in the migrations.
  - Accounting posts `inv.total` (`supabase/functions/_shared/accounting/engine.ts:146-150`).
  - Revenue is grouped by `paid_at` (`src/hooks/useTodayData.ts:80`).
  - Rounds' ledger was planned for "Later" and hasn't been built.
- **Fix:** add a Record payment dialog (amount, date, method, reference) that writes an append-only `invoice_payments` row. Derive `paid` and `paid_at` with a trigger, show part-paid, and send each payment to accounting.
- **Effort:** M–L

### 9. Any invoice can be set to any status, or deleted, with no reversal trail or accounting follow-up

- **Severity:** medium
- **Who it hurts:** billing and the accountant. Examples:
  - A manager picks **Mark as > Draft** on a paid invoice. It drops out of revenue, `paid_at` stays set, and QuickBooks still shows it paid. Within about 30 minutes, reconcile marks it paid again with no explanation.
  - **Mark as > Sent** from the list emails nobody.
  - An admin deletes a synced invoice. It stays open in Xero forever.
- **Evidence:**
  - Every status is offered (`src/pages/admin/AdminInvoices.tsx:222-226,128-137`; `src/pages/invoices/InvoiceDetail.tsx:545-578`, where paid → overdue or cancelled is allowed).
  - Delete works at any status (`InvoiceDetail.tsx:203-216,458-480`).
  - The sync trigger fires on UPDATE only, so a delete is never voided remotely (`supabase/migrations/20261006100000_accounting_integrations.sql:152-153`).
  - Reconcile re-pays the invoice (`engine.ts:210-235`).
  - simPRO and Xero use void or credit notes instead.
- **Fix:** add a `set_invoice_status` RPC that allows only forward moves. Un-paying needs a reason and an event, and the reversal is sent to the provider. Replace Delete with Void (or a credit note) once an invoice has been sent.
- **Effort:** M

### 10. P&L "Charged" ignores invoice discounts, extra lines and currency

- **Severity:** medium
- **Who it hurts:** the owner, who sees the wrong profit. Examples:
  - A £2,000 quote is invoiced with a 10% goodwill discount plus £150 of extra parts. P&L still shows Charged £2,000 and the profit that goes with it.
  - A €1,000 quote is added to pounds as 1,000.
  - Filtering "November" shows projects *received* in November, not work billed in November.
- **Evidence:**
  - `charged = sum(q.subtotal) FILTER (WHERE q.status = 'accepted')` (`supabase/migrations/20261001100000_projects_phase_g.sql:74-78`), and profit and outcome use it (`:177-185`).
  - The date scope uses `received_at` (`:69-70`).
  - The column hint and the guide both promise "Accepted quotes, less discounts" (`src/pages/reports/ReportsPage.tsx:60`; `docs/user-guide.md:235`), but quotes have no discount column (`src/integrations/supabase/types.ts`, `project_quotes` Row).
- **Fix:** once invoiced, charged = sum of non-cancelled invoices, excluding tax, after discount, in base currency. Before that, use quotes converted at the quote's currency. Add a "Finished in" date mode.
- **Effort:** M

### 11. Manual invoices start at 0% tax; how-to-pay and the VAT number never reach the PDF

- **Severity:** medium
- **Who it hurts:** billing and the client. Examples:
  - A VAT-registered garage raises a manual invoice. Tax starts at 0% rather than the 20% set in Settings, so it under-charges unless someone notices.
  - Bank details must be pasted into every invoice, and the auto-draft has none.
  - The PDF the client downloads has no payment instructions, no pay link, no VAT registration number and no client address.
  - Invoice numbers are random (`INV-20261130-7F3A`), not sequential.
- **Evidence:**
  - `useState(0)` for the tax rate, while `default_tax_rate` is only read by the trigger (`src/pages/invoices/InvoiceCreate.tsx:45`; `20261004100000_billing_handoff.sql:63`).
  - `payment_instructions` exists only per invoice (`supabase/migrations/20260629163115_1124b42f-bc00-4829-9e86-7ef74bd869c4.sql:3`).
  - The PDF body has no such fields (`src/lib/invoicePdf.tsx:105-185`), and no VAT-number column exists.
  - Numbering: `InvoiceCreate.tsx:165`; `billing_handoff.sql:71`.
- **Fix:**
  - Default tax from Settings.
  - Add workshop-level payment instructions, a default pay link and a VAT number, and print them on the PDF.
  - Use a sequential number counter, as `project_ref_counters` already does for projects.
- **Effort:** S–M

### 12. Payment confirmation emails the client "You have a new invoice"

- **Severity:** medium
- **Who it hurts:** clients, who think they owe more. A client pays and staff press Confirm payment received. The client gets an email titled "Payment received" whose body says "You have a new invoice… settle payment".
- **Evidence:** the payment path reuses `invoiceSentEmailHtml` (`src/pages/invoices/InvoiceDetail.tsx:338-348`), whose headline is "You have a new invoice" (`src/lib/email.ts:91-101`).
- **Fix:** add a `paymentReceivedEmailHtml` receipt (amount, date, "nothing more to pay") and attach or link the paid PDF.
- **Effort:** S

### 13. Saving an invoice can wipe its lines

- **Severity:** medium
- **Who it hurts:** billing. On a flaky connection, Save deletes every line and then the insert fails. No error is shown ("Invoice saved"), and the invoice keeps its total with no lines. If it's already sent, the accounting sync then fails with "The invoice has no lines to send".
- **Evidence:**
  - Delete-then-insert with neither result checked (`src/pages/invoices/InvoiceDetail.tsx:184-197`).
  - Save is also offered on sent invoices, where `canManage` is true (`:753-762`).
  - The sync error is at `supabase/functions/_shared/accounting/engine.ts:79`.
- **Fix:** add a `save_invoice(id, header, lines)` RPC that replaces the lines in one transaction and recomputes totals on the server.
- **Effort:** S

## Low

### 14. The courier cost entered at hand-over is never billed

- **Severity:** low
- **Who it hurts:** the owner. Shipping enters a £45 DPD cost when marking a machine shipped. P&L counts it as a cost, but the invoice was drafted at QC and is often already sent, so the client is never charged and the workshop absorbs the delivery.
- **Evidence:**
  - The cost field is in the hand-over dialog (`src/components/shipping/ShipmentDialogs.tsx:309-312`) and is stored by `mark_shipped` (`20261118200000_handover_payment.sql:100`).
  - It's counted only as a cost (`20261001100000_projects_phase_g.sql:136,166-168`), and the draft is made earlier (`20261004100000_billing_handoff.sql:53`).
- **Fix:** when the client chooses delivery, ask for the delivery charge and add it as a line on the draft invoice. If the invoice is already sent, notify billing ("add £45 delivery to INV-…").
- **Effort:** S–M

---

## Not checked

- Anything at runtime. No app, database or edge function was run, and the RLS outcomes above come from reading policies, not from testing them.
- QuickBooks and Xero adapter details (`_shared/accounting/quickbooks.ts`, `xero.ts`): field mapping, tax codes, token refresh, webhook signature checks.
- `accounting-webhook`, `accounting-callback` and the IntegrationsPanel UI.
- InvoicePdfVersions storage and retention, and whether a stored PDF goes stale after edits.
- Multi-currency FX beyond P&L (the live rate comes from `open.er-api.com` in the browser).
- Team performance, TrendCharts and saved-report sharing in Reports.
- Client portal pages other than invoices and shipment (`ClientDashboard`, `ClientJobs`).
- Push notifications (`send-push`), and quiet hours for workshops outside the UK time zone.
- The `handover_payment` admin setting UI (`HandoverPaymentSetting.tsx`) and how the guide covers Block (`docs/user-guide.md` §5.6 doesn't mention it).
- Backup, restore and reset with invoices and the accounting tables.
- Tests: no e2e spec was checked for deposits, walk-in hand-over or the 300-row queue.
