# Shop-floor workflow audit

Scope: from work approval to the quality check. That covers planning and assigning tasks, My day (task in hand, timer, photos, part requests, hand-off), task-to-task hand-offs, parts requests and stock, purchasing and PO approval, and the quality check.

Code read: `.claude/worktrees/audit` at `300affd` (current main). All paths below are relative to that checkout. I read the code only. Nothing was run and no database was touched.

Already fixed and not re-reported: the November "Rounds" items. These are reserved stage titles, the stage guard trigger, `start_quality_check`, QC pass closing open tasks, delete-last-task to QC, the My day timer, camera and part buttons, and realtime on `job_tasks`. The open auto-pause-at-closing PR is out of scope. Where a finding touches the timer, it is about something that PR does not cover.

Ranked by severity, then by how often staff will hit it.

---

## High

### 1. Stores stop seeing new parts requests once the workshop has made 200
- **Who / how:** Six months in, the workshop has logged its 201st parts request. A technician asks for a bearing. The Inventory tab badge says "Parts requests 1", but the Waiting list says "No parts waiting". The request never gets issued, and the job sits.
- **Evidence:** The list loads *all* requests, oldest first, capped at 200, and only then filters to open ones in the browser (`src/components/inventory/RequestsSection.tsx:53-57`, `:71`). The badge uses an exact server count of open requests (`src/pages/inventory/InventoryPortal.tsx:37`), so the two disagree.
- **Fix:** Filter on the server: open tab `.in("status", ["open","partial"])` ordered oldest first, and done tab `.in("status", [...])` newest first with paging. Do the same check on `PurchasesSection.tsx:72-76`, which caps at 200 newest across all statuses.
- **Effort:** S

### 2. Stock is stored in whole units, but the product sells metres, kilos and litres
- **Who / how:** Stores issues 2.5 L of hydraulic oil to a job. Stock and the job's parts cost both move by 3 L, while the request line records 2.5 issued. Adding 0.5 m of hose through **Adjust stock** fails with a database error. Stock drifts from the shelf with every fractional issue or receipt.
- **Evidence:**
  - `inventory_items.quantity` and `inventory_transactions.quantity` are `INTEGER` (`supabase/migrations/20260330015253_…sql:72,87`; `schema.sql:81,96`), and no later migration changes them.
  - `issue_parts` and `receive_purchase_order` write numeric quantities into those integer columns, which Postgres rounds silently (`supabase/migrations/20260929100000_projects_phase_d.sql:201-203, 471-478`). `stock_request_items.quantity_issued` is numeric (`:90`).
  - Every quantity input allows decimals (`ProjectParts.tsx:242`, `RequestsSection.tsx:234`, `PurchasesSection.tsx:463`, `StockSection.tsx` adjust dialog), and the guide offers units "pcs, m, kg, L" (`docs/user-guide.md:329`).
  - A second leak: **Adjust stock** is a read-then-write from the browser, using the quantity loaded when the list opened (`src/components/inventory/StockSection.tsx:303-309`). An issue made in between is overwritten.
- **Fix:** Migrate both columns to `numeric`, then regenerate types. Move the adjustment into an RPC that locks the row and applies a delta (or sets a counted value) on the server.
- **Effort:** M

### 3. Logged time can't be seen or corrected, and "Log time" double-counts a running timer
- **Who / how:**
  - A technician leaves the timer on overnight. My day says "Pause it and fix the hours on the project", but no screen lists or edits time entries. Ten-plus hours stay on the job, the P&L and Goals.
  - On the same day, the technician presses **Log time → 3 h** on the project page while the timer is running. Pausing then logs the timer's hours as well, so the job counts both.
  - A planner who uses **Log time** to fix someone else's hours logs them under the planner's own name.
- **Evidence:**
  - The nudge's copy is at `src/pages/staff/StaffDashboard.tsx:324`.
  - The only time UI is an insert (`src/components/project/ProjectTasks.tsx:664-681`), offered to the assignee and to planners (`:256`).
  - A delete policy exists (`supabase/migrations/20260927100000_projects_phase_b.sql:411-413`), but nothing in `src` reads or deletes `time_entries` per task (grep). The insert policy forces `user_id = auth.uid()` (`:407-410`).
  - The de-duplication trigger only drops "Logged at handoff" rows (`20261118500000_task_timers.sql:158-172`). Manual entries are never checked against a running timer.
- **Fix:** Add a "Time" list on each task (who, when, hours, Timer/Manual) with delete or edit for the owner and managers, and show logged vs estimated hours per task. Hide or warn on **Log time** while a timer runs on that task. Let planners pick the person when logging.
- **Effort:** M

### 4. Cancelling or moving a project back leaves its tasks open and its timers running, with no way to pause
- **Who / how:**
  - A manager closes a project mid-job because the client pulled out. The technician's timer on it keeps running. My day drops the task, because only approved, in-progress and QC projects show, so the header shows a ticking clock with no task name and no Pause button. If the technician has no other task, the timer runs until the 24-hour cap and logs a day of labour against a cancelled job.
  - The technician's nav badge also keeps counting the cancelled task for good.
  - Deleting a task while it's being timed throws the running time away.
- **Evidence:**
  - `close_project` and `move_project_back` only change the stage. They don't touch `job_tasks` or `task_timers` (`20261118100000_stage_integrity.sql:506-532, 565-602`).
  - My day's `live` filter is at `StaffDashboard.tsx:100`. The header timer has no control (`:153,158, 330-343`). Pause only renders inside the task-in-hand card for the timed task (`:179, 414-418`).
  - The nav count has no stage filter (`src/hooks/useNavCounts.ts:37-40`).
  - `task_timers.task_id … ON DELETE CASCADE`, and the stop trigger fires only on UPDATE (`20261118500000_task_timers.sql:10, 144-149`).
- **Fix:**
  - In `close_project`, stop every timer on the job with `_stop_task_timer`. Give open tasks a `cancelled` status, or complete them with a note.
  - Add a Pause button to the header timer whatever task it's on.
  - Add a BEFORE DELETE trigger on `job_tasks` that stops timers first.
  - Filter the nav count the same way as My day.
- **Effort:** S–M

### 5. No shop-wide board: nobody can see who has what, or who is clocked on right now
- **Who / how:** At 10:00 the planner wants to know who is free, which team queues are piling up, and whether anyone is still clocked onto yesterday's job. Tasks are only visible one project at a time. There is no list of all open tasks across projects, no view of running timers, and nowhere to drag work between people. Staff planners don't even get the Today page.
- **Evidence:**
  - Tasks are read only by the project page, My day, My projects and the PDF/print paths (grep for `job_tasks` in `src`).
  - Team load counts only *assigned* open tasks, so unassigned team-queue work is invisible to the owner (`supabase/migrations/20261118300000_dashboard_today_v2.sql:83-88`). The card has no drill-in (`src/components/dashboard/TodayDashboard.tsx:189-210`).
  - `task_timers` is readable only by its owner (`20261118500000_task_timers.sql:23-24`).
  - Competitors make this the centre of the product: Tekmetric's job board, Shopmonkey's workflow board, ServiceM8's dispatch board and simPRO's schedule board all show the technician, status and clocked-on state per job.
- **Fix:** Add a "Workshop board" route for `planning` holders: columns per person and per team queue, task cards with project ref, due date, "on timer since 08:12" and "waiting for parts", and reassign from the card. Back it with one SECURITY DEFINER RPC that returns tasks plus `task_timers.started_at` for planners.
- **Effort:** L

---

## Medium

### 6. A requested part can be ordered twice, and the technician sees "Waiting for stores" while it's on a PO
- **Who / how:** Stores presses **Order** on a request line, which adds it to a draft PO. The line still says "To issue" and the **Order** button is still there. The next morning a colleague orders it again on another supplier's draft. Two units arrive. Meanwhile the technician's project page says "Waiting for stores" until the PO is approved *and* marked ordered.
- **Evidence:** `OrderDialog` inserts the PO line but leaves the request line alone (`src/components/inventory/RequestsSection.tsx:275-282`). The Order button shows while `status === "open"` (`:142-146`). The line only becomes `ordering` in `mark_purchase_ordered` (`20260929100000_projects_phase_d.sql:427-428`). `OrderDialog` also tags a reused draft PO with the first job only (`RequestsSection.tsx:265-268`).
- **Fix:** Show "On a draft PO (PO-…)" by checking for an existing `purchase_order_items.request_item_id`, and refuse a second order for the same line in the insert path or a unique partial index. Label the technician's view "Being ordered" from that point.
- **Effort:** S

### 7. Purchase orders can't be cancelled after approval, can be over-received, and can be self-approved
- **Who / how:**
  - The supplier can't supply an approved PO, so it sits in **Open** as "Approved, not ordered" or "On order" for good. Its lines show the parts as coming.
  - On a delivery, stores types 20 instead of 2. Stock and average cost jump with no warning.
  - A manager, or anyone holding both Inventory and Approve purchases, drafts a PO and approves it.
- **Evidence:**
  - `cancelled` exists in the CHECK and the UI labels, but no RPC or button ever sets it (`20260929100000_projects_phase_d.sql:245`; `PurchasesSection.tsx:41-49, 172-204`). RLS only allows updates on drafts (`:333-334`).
  - `receive_purchase_order` doesn't cap the received quantity at the ordered quantity (`:455-479`), and the input has no `max` (`PurchasesSection.tsx:463`).
  - `decide_purchase_order` and `can_approve_purchase` never compare the approver with `created_by` (`:349-357, 401`). Managers hold every permission (`has_permission`, `20261008100000_security_hardening.sql:187`).
- **Fix:** Add a `cancel_purchase_order(_po_id, _reason)` RPC for approved or ordered POs that puts linked request lines back to `open`. Refuse to receive more than the outstanding quantity unless the user ticks "over-delivery". Add an optional setting that blocks approving your own PO; admins could stay exempt.
- **Effort:** M

### 8. Ordered parts aren't kept for the job that ordered them, and the technician can't see where a part is
- **Who / how:**
  - A part ordered for job A arrives. Receiving puts it on the shelf as general stock and sets the line back to "To issue". Before stores gets round to issuing it, it is issued to job B.
  - The technician on A got "Ordered parts have arrived", which links to the Stock list, not to their job.
  - On My day, the task card shows nothing about the request: not "on order", not "ready to collect". The planner can't see that the task is blocked on parts.
  - A technician who asked for the wrong part can't cancel or edit the request.
- **Evidence:**
  - Receive returns the line to `open` and doesn't issue or reserve it (`20260929100000_projects_phase_d.sql:480-483`). The notification links `/inventory` (`:492`), which redirects non-stores staff to `/inventory/stock` (`src/pages/inventory/InventoryPortal.tsx:85`).
  - Stock shown to requesters is shelf quantity with no reservation (`ProjectParts.tsx:232`; `issue_parts` `:194-201`).
  - The My day card has no request state (`StaffDashboard.tsx:345-470`). Its request dialog just closes (`:283`).
  - Only stores can update requests (`:104-111`).
  - Tekmetric and Shopmonkey show "parts ordered / parts received" on the job card.
- **Fix:** On receipt, offer "Issue now to EDL-…" for lines with a `request_item_id`, or at least keep the received quantity reserved against that line. Show a parts chip on the task card ("2 on order · 1 ready"). Point the notification at `/projects/:id`. Let requesters cancel their own open lines.
- **Effort:** M

### 9. My day and the project page disagree on Start, and a paused second task can't be resumed
- **Who / how:**
  - A technician presses **Start** on the project page. The task goes to "In progress", but no timer starts, so My day shows it as "Paused" and the morning's time is never captured.
  - Another technician pauses job A to do a quick job B. B is now the task in hand. A sits under "My other tasks" with only a **Hand off** button and no Resume. The project page offers no Start for in-progress tasks either, so A's remaining time can't be timed until B is handed off.
  - **Take it** on a team task says "is yours" even when a colleague took it a second earlier.
- **Evidence:**
  - Project-page Start is a plain status update (`src/components/project/ProjectTasks.tsx:230-235`). My day uses `start_task_timer` (`StaffDashboard.tsx:121-128`).
  - Rows in "My other tasks" show Start only when `pending`, otherwise Hand off (`StaffDashboard.tsx:191-201`).
  - Take it filters `.is("assigned_to", null)` but doesn't check that a row changed (`:140-146`). An update that matches no rows returns no error.
- **Fix:**
  - Make every Start call `start_task_timer`.
  - Show Resume for any of my in-progress tasks that has no timer.
  - Use `.select("id")` on the claim and say "Someone else took it" when it returns no row.
- **Effort:** S

### 10. Tasks on projects still being assessed are notified but never shown on My day
- **Who / how:** The planner adds "Strip and assess gearbox" while the project is still Evaluating, so the quote can be written. The technician gets "New task for you" and the nav badge goes up, but My day says "No tasks assigned to you". Diagnostic time, often billable, can't be timed from the phone.
- **Evidence:** Tasks can be added at any stage (`ProjectTasks.tsx:161`, and the `TaskDialog` insert at `:400`). The notification is at `:403-411`. My day keeps only `pending`, `in_progress` and `review` projects (`StaffDashboard.tsx:100`), and the badge counts everything (`useNavCounts.ts:37-40`).
- **Fix:** Show tasks on `received` and `evaluation` projects on My day with an "Assessment" tag, or stop "Add task" before approval and say why. Keep the badge and My day on the same filter.
- **Effort:** S

### 11. Work added during the quality check is silently closed by Pass
- **Who / how:** At QC, the inspector spots a missing grease nipple. The planner adds a task "Fit grease nipple" instead of sending the job back. The project stays in Quality check, and the next **Pass** marks the new task "Handed off" with no hand-off, no person and no time. The client gets a machine with the fault.
- **Evidence:**
  - `handoff_task` only moves `pending` and `in_progress` projects (`20261118100000_stage_integrity.sql:333`), and nothing moves a `review` project back when a task is added.
  - `quality_check` pass completes every open task (`:389`), and the confirm text is generic: "Any task still open is closed" (`src/components/project/ProjectStageActions.tsx:129`). The pass button shows regardless of open tasks (`:92-105`).
- **Fix:** When open tasks exist, list them in the Pass dialog and require a tick ("Close 1 open task without doing it"). Better still, have the server refuse Pass while non-reserved tasks are open, and offer "Send back" instead. Optionally, have a task insert on a `review` project move it back to `in_progress`.
- **Effort:** S

### 12. Parts cost on a finished job changes whenever new stock arrives
- **Who / how:** A job finished in March used 4 bearings at £10. In May a delivery at £16 lifts the average cost. The March job's "Parts cost so far", Usage by project and the P&L report all now value those bearings at about £13, so a closed job's profit changes after the fact.
- **Evidence:** `inventory_transactions` has no cost column (`schema.sql:90-97`). Project parts, usage and P&L all multiply by today's `inventory_items.unit_cost` (`src/components/project/ProjectParts.tsx:57,63`; `src/components/inventory/UsageSection.tsx:45`; `20261001100000_projects_phase_g.sql:94-96`). Receipts re-average that field (`20260929100000_projects_phase_d.sql:471-474`).
- **Fix:** Add `unit_cost` to `inventory_transactions`, set it in `issue_parts`, `return_parts` and `receive_purchase_order`, backfill from the current cost, and sum the stored cost everywhere.
- **Effort:** M

### 13. The approved quote doesn't become the work plan or the parts list
- **Who / how:** The client approves a quote with 6 lines: 3 labour and 3 parts. The planner retypes the labour lines as tasks with estimated hours, and someone retypes the parts as a stores request. Nothing links them, so "quoted 4 h, took 7 h" or "quoted part never ordered" can't be seen.
- **Evidence:** Quote lines are free text with no type, stock item or hours (`supabase/migrations/20260928100000_projects_phase_c.sql:84-91`). Task and request creation start empty (`ProjectTasks.tsx:370-377`; `ProjectParts.tsx:177`). In Tekmetric, Shopmonkey and simPRO, the estimate's labour and parts lines become the work order and the parts to order.
- **Fix:** Give quote lines an optional kind (labour or part), plus hours or a stock item. On approval, offer "Create tasks and request parts from this quote" with checkboxes, and keep `quote_item_id` on tasks and request lines for quoted-vs-actual.
- **Effort:** L

---

## Low

### 14. Hand-off photos can vanish without a word, and photos end up in two places
- **Who / how:** A technician hands off with 3 photos on a weak signal. The hand-off succeeds and says "Handed off", but two uploads failed with no message. The QC inspector opens **Files** to see the work and finds nothing, because hand-off photos are only inside each task's detail. Photos taken with **Add photo** on My day go to Files without the task, so they never appear on the task.
- **Evidence:** Upload errors are skipped and the metadata insert isn't checked (`src/components/project/ProjectTasks.tsx:556-571`). The Files panel lists `work, shared, client, delivery` but not `handoff` (`src/pages/jobs/JobDetail.tsx:507`). My day uploads with no `task_id` (`StaffDashboard.tsx:375`; `src/lib/attachments.ts:7-20`).
- **Fix:** Count failures and toast "2 photos didn't upload, add them from the task". Include `handoff` in Files with the task name as a caption, and pass `task_id` from My day.
- **Effort:** S

### 15. The quality check is a single button
- **Who / how:** The inspector presses **Pass** with no checklist, no required photo and an optional note. Nothing stops the technician who did the work from passing it, since managers and anyone with Quality hold the permission. If a machine comes back, there's no record of what was checked.
- **Evidence:** Pass needs only the `quality` permission and the `review` stage. The note is optional (`20261118100000_stage_integrity.sql:380-398`; `ProjectStageActions.tsx:125-136`). Field-service tools (ServiceM8 forms, simPRO checklists) and the vehicle DVI tools attach a per-job-type checklist and photos to sign-off.
- **Fix:** Add a per-workshop QC checklist template that must be ticked on Pass, with an optional "photo required" setting. Record the checklist on the project event, and warn if the passer did any of the tasks.
- **Effort:** M

---

## Not checked
- The open PR that auto-pauses timers at closing time (excluded as asked). Finding 4's orphaned-timer case still applies to cancelled projects during the day.
- Anything at runtime: no app, tests or database queries were run, and RLS behaviour is read from migrations only. The silent-success claims in 9 rely on PostgREST returning no error for zero-row updates.
- Whether production data has hit the 200-request cap (finding 1), or holds fractional stock (finding 2).
- 2FA and security aspects of the inventory and purchasing RPCs, for example `issue_parts` and `receive_purchase_order` not calling `assert_verified_session`. Noted, not assessed.
- Shipping, invoicing, the client portal and reception (other audit areas).
- `StaffSchedule`, appointments, Goals and the Reports labour costing beyond the parts-cost point.
- Supplier PO output: whether a PO can be printed, PDFed or emailed to the supplier.
- Low-stock notifications and the reorder flow beyond reading `StockSection` filters.
- Mobile layout and accessibility of My day beyond reading the JSX.
