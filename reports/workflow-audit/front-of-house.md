# Front-of-house workflow audit

Scope: reception and intake, evaluation, building and sending the quote, quote links, client approval or decline, appointments, and the client portal up to approval. Code read at `.claude/worktrees/audit` (main @ 300affd). Paths below are relative to that checkout. Nothing was run and no database was touched.

Items from "Shoplane improvements from Rounds.md" that were built in November (stage guards, reserved task titles, quote reminders, Today counts and so on) are not re-reported. One of them, quote reminders, is reported again because part of it is still broken (finding 5).

## Summary

| # | Finding | Severity | Effort |
|---|---|---|---|
| 1 | "Send to client" reaches nobody for most clients, then makes staff retype the email | High | M |
| 2 | Receptionists on the staff role can't see appointments, so "Log as a project" from a booking fails silently | High | S |
| 3 | Portal bookings can double-book, nobody is told, and "confirmed" means two different things | High | M |
| 4 | A declined quote leaves the project showing "Waiting for the client to decide", with no next step | High | S |
| 5 | Quote reminders send clients that reception registered to a portal they can't sign in to | Medium | S |
| 6 | Clients can accept expired quotes in the portal, with one tap and without seeing the lines | Medium | S |
| 7 | Quotes show no tax ("Approve £1,000" becomes a £1,200 invoice), and the guide promises a quote discount that doesn't exist | Medium | M |
| 8 | "Approve without a quote" leaves a sent quote live and its link still working | Medium | S |
| 9 | Portal requests have no "accepted, bring it in" step, and repair requests skip the quote by default | Medium | M |
| 10 | Intake details can't be corrected after the project is logged | Medium | S |
| 11 | No drop-off authorisation or spend limit is captured, and no client consent is recorded for approvals without a quote | Medium | M |
| 12 | Saving a quote isn't atomic: a failed save can leave a draft with no lines or duplicate lines | Low | S |
| 13 | Customers without an email can't be saved as clients, so returning one-off customers are typed in again | Low | M |
| 14 | A booking carries almost nothing into the intake form, and the link result is never checked | Low | S |
| 15 | Gaps against competitors: no quote PDF and no per-line approval | Low | L |

---

## High

### 1. "Send to client" reaches nobody for most clients, then makes staff retype the email
**Severity:** High · **Effort:** M

**Who it hurts.** A garage receptionist logs a new customer with "New client". The default creates the client with the portal switched off. Later a planner presses **Send to client** and sees "Sent to the client". The customer gets nothing: no email, and they can't sign in to see the in-app notice. The planner finds this out only when the customer phones. They then have to open **Share link** and retype the email address the workshop already holds. For one-off (walk-in) customers, "Send to client" notifies nobody at all, but the toast still says it was sent.

**Evidence**
- `send_project_quote` only writes an in-app notification, and only when `client_id` is set. It sends no email (`supabase/migrations/20261118100000_stage_integrity.sql:159-163`; `notify_users` is a plain insert, `20260927100000_projects_phase_b.sql:501-509`).
- Clients created at reception get no portal access and are banned from signing in (`src/components/project/IntakeForm.tsx:223`; `supabase/functions/create-client/index.ts:73,119-123`).
- The button reports success whoever the client is (`src/components/project/ProjectQuotes.tsx:186-196`).
- The quote-ready email template is only used when `notifyJobStatusChange(...,"quote")` is called (`src/lib/jobNotifications.ts:52-53`). Nothing calls it with "quote", because the quote send path never calls `notifyJobStatusChange`.
- The share dialog fills in the email only from `project.contact_email`, which is empty for registered clients (`IntakeForm.tsx:254`; `ShareQuoteDialog.tsx:51,82`). It then refuses to send until an email is typed (`ShareQuoteDialog.tsx:82`). The server would have used the client's address on file anyway (`supabase/functions/quote-link/index.ts:94-98`).
- Client emails sent from the browser by front-desk staff are refused unless the sender has the shipping permission (`supabase/functions/send-email/index.ts:213-219`). The failure is swallowed (`src/lib/email.ts:18-24`). So status emails such as "Approve without a quote" (`ProjectStageActions.tsx:48`) never go out when a receptionist presses the button.

**Fix.** Make "Send to client" one action that delivers the quote. Inside `send_project_quote` (or straight after it, through `quote-link`), email a quote link to the client's address on file, or to the walk-in contact. Return whether it was delivered and show that honestly ("Emailed to jo@…" or "No email on file: copy the link"). Pre-fill the share dialog with the client's email. Send client status emails from the server (a trigger or edge function), not from the browser.

### 2. Receptionists on the staff role can't see appointments, so "Log as a project" from a booking fails silently
**Severity:** High · **Effort:** S

**Who it hurts.** A receptionist (staff role with the Reception permission) has a 9:00 drop-off booked by a portal client. Their "Today's bookings" list is empty. If a manager sends them the appointment link, it says "Appointment not found". If they open `/reception?appointment=<id>`, the form opens blank with no message. They retype the customer and the job, and the booking is never linked to the project, so it stays "pending".

**Evidence**
- Staff can only SELECT appointments for clients on projects they lead (`supabase/migrations/20260624222036_17b58750-44d4-4d80-b2c7-85bf5cdcedaf.sql:2-11`). No later migration changes this. Only admins and managers have full access (`20261010100000_rls_and_index_performance.sql:14-19`).
- Reception's appointment prefill returns early with no feedback when the row isn't visible (`src/pages/reception/Reception.tsx:76-82`).
- My day's bookings and the appointment page run under the same RLS (`src/pages/staff/StaffDashboard.tsx:87-92`; `src/pages/appointments/AppointmentDetail.tsx:50-56`).
- The Reception page itself never shows today's expected arrivals (`Reception.tsx:52-63`).

**Fix.** Add a policy letting holders of `reception` (and `planning`) read appointments, and let reception confirm or update them. Add a "Due in today" list to Reception's Log tab, with a **Receive** button on each row. If the prefill fetch returns nothing, show a toast.

### 3. Portal bookings can double-book, nobody is told, and "confirmed" means two different things
**Severity:** High · **Effort:** M

**Who it hurts.** Two clients each book Tuesday 10:00 in the portal. Both see the slot free and both get "Appointment booked". No one at the workshop is notified. The admin switch "New appointments (admin, when a client books)" does nothing. When an admin later sets one to Confirmed, the client isn't told. Meanwhile, an appointment an admin creates emails the client "Appointment confirmed" while it is saved as "pending".

**Evidence**
- The slot check reads `appointments` as the client (`src/pages/client/ClientAppointments.tsx:52-66`). Clients can only see their own rows (`supabase/migrations/20260330015253_…sql:206`), so other clients' bookings never show as taken. Nothing on the server stops a clash: the insert is a plain row (`ClientAppointments.tsx:71-77`).
- `notify_new_appointment` is stored by Settings, but no migration, trigger or function reads it (grep: only `AdminSettings.tsx`, `admin-api`, `delete-data`). The guide promises it (`docs/user-guide.md:214`).
- Changing the status from the admin list sends nothing (`src/pages/admin/AdminAppointments.tsx:174-178`).
- Admin-created appointments are inserted as `pending` but emailed as "Appointment confirmed" (`AdminAppointments.tsx:142-150`).
- The client sees the raw status and date (`ClientAppointments.tsx:215-218`).

**Fix.** Add a `book_appointment` RPC (security definer) that checks capacity per slot and inserts, plus an `available_slots(date)` RPC for the picker. Notify reception, admin and manager on a client booking, respecting `notify_new_appointment`. Email the client when the status becomes confirmed or cancelled. Use "Booking received" wording until it is confirmed.

### 4. A declined quote leaves the project showing "Waiting for the client to decide", with no next step
**Severity:** High · **Effort:** S

**Who it hurts.** A client declines a quote ("too expensive"). The project stays at "Quote sent". The next-step panel tells reception "Waiting for the client to decide on the quote" and offers only "Approve without a quote" or "Close". It never prompts for a revised quote or for arranging collection of the unrepaired machine. In the portal, the client's tracker still shows "Assessment" and their list still says "Quote sent". The machine sits on the shelf, and only the notification (which is easy to miss) records the decline.

**Evidence**
- On decline, `decide_project_quote` and `decide_quote_by_link` change the stage only for accepted quotes (`20261118100000_stage_integrity.sql:198-204, 248-253`).
- The panel text depends only on `stage === "quote"` (`src/components/project/ProjectStageActions.tsx:61-78`).
- In the client's list, the pill shows the internal label "Quote sent" (`src/lib/projects.ts:30`; `src/pages/client/ClientJobs.tsx:122`).

**Fix.** Work the state out on screen, without adding a new status. If the latest quote was declined, show "Client declined Q1: '<reason>'" with **New quote**, **Close and return item** (`close_project`, plus a collection shipment) and **Call client**. Show the client "You declined this quote. The workshop will be in touch." Add a "declined quotes with no follow-up" row to Needs attention.

---

## Medium

### 5. Quote reminders send clients that reception registered to a portal they can't sign in to
**Severity:** Medium · **Effort:** S

**Who it hurts.** With quote reminders on, a client registered at the counter (portal off) gets "Your quote is waiting". The link opens `/projects/<id>`, which needs a login their account is banned from, so the reminder leads nowhere.

**Evidence**
- The reminder picks the portal link whenever `job.client_id` is set (`supabase/functions/automatic-reminders/index.ts:82-85`). It only gives a fresh `/q/` link when there is no client id (`:87-93`).
- Reception-made clients are banned (`create-client/index.ts:119-123`).
- `reception_clients` already exposes `portal` as `profiles.is_active` (`20261023100000_reception_all_clients.sql:12`).

**Fix.** Branch on `profiles.is_active`, not on `client_id`. Clients without a portal get a quote link, the same way walk-ins do.

### 6. Clients can accept expired quotes in the portal, with one tap and without seeing the lines
**Severity:** Medium · **Effort:** S

**Who it hurts.** A quote valid until 1 November is still open on 20 November. Parts prices have risen. On their home page the client sees "expired 1 Nov", but the **Accept quote** button still works. The workshop is now committed to an old price. The same client using the quote link is correctly told "This quote has expired". On the home page, Accept is a single tap that shows only the total (Decline gets a dialog), so a mis-tap commits the client to the work.

**Evidence**
- `decide_project_quote` never checks `valid_until` (`20261118100000_stage_integrity.sql:168-213`). The link path does (`:233`).
- The home page computes `expired` but still renders Accept (`src/pages/client/ClientDashboard.tsx:230,251`).
- In the project view, Accept has no confirm step (`src/components/project/ClientQuotes.tsx:83`).

**Fix.** In `decide_project_quote`, refuse acceptance after `valid_until` for client callers ("Ask the workshop for an updated quote"), and hide Accept on expired quotes. Make home-page Accept open the same confirm sheet that shows the lines and the total including tax.

### 7. Quotes show no tax ("Approve £1,000" becomes a £1,200 invoice), and the guide promises a quote discount that doesn't exist
**Severity:** Medium · **Effort:** M

**Who it hurts.** A walk-in customer approves by link a button reading "Approve £1,000.00" with "Total" beside it. When the invoice arrives, VAT makes it £1,200. The portal at least says "before tax". The link page and the quote email don't. Separately, staff following the guide look for a quote discount field and can't find one.

**Evidence**
- `project_quotes` has no tax or discount columns (`src/integrations/supabase/types.ts:1869-1891`). Invoices add tax (`src/lib/invoiceTotals.ts:29-34`).
- The link page labels the subtotal "Total" and the button "Approve {subtotal}" (`src/pages/QuoteApproval.tsx:149, 167`).
- The quote email shows the bare subtotal (`supabase/functions/quote-link/index.ts:114`).
- The guide says a quote can carry "optionally a discount (percentage or fixed, before tax, with a reason)" (`docs/user-guide.md:304`). The editor has no such field (`src/components/project/ProjectQuotes.tsx:321-328, 400-431`).

**Fix.** Show tax and the gross total on every quote surface, using the workshop's tax rate (a stored `tax_rate` on the quote at send time), and make the approve button show the gross amount. Either build the quote discount by reusing `DiscountField` and `invoiceTotals`, or remove the sentence from the guide.

### 8. "Approve without a quote" leaves a sent quote live and its link still working
**Severity:** Medium · **Effort:** S

**Who it hurts.** Reception sends Q1, the client agrees a different price by phone, and reception presses **Approve without a quote**. Q1 still says "Waiting for client". Its link and its portal Accept and Decline buttons still work. A week later the client declines Q1 from an old email. The project is now "in progress" with a declined quote and an agreed total of £0. The draft invoice made at QC then has no lines.

**Evidence**
- `approve_project_without_quote` changes the stage only. It doesn't withdraw open quotes or revoke links (`20261118100000_stage_integrity.sql:477-500`). Accepting a quote does withdraw the others (`:200, 249`).
- The panel offers "Approve without a quote" during the `quote` stage while a quote is sent (`ProjectStageActions.tsx:61-71`).

**Fix.** In `approve_project_without_quote`, withdraw sent or pending quotes and revoke their links. Or, when a quote is open, change the button to "Record acceptance of Q1".

### 9. Portal requests have no "accepted, bring it in" step, and repair requests skip the quote by default
**Severity:** Medium · **Effort:** M

**Who it hurts.** A client sends "Request a repair: gearbox noise". Reception has two choices: **Decline**, or **Receive item**. Receive creates the project now, stamps it "received" and tells the client "We've received your item" while the gearbox is still at the client's site. So reception leaves the request pending, and the client sees "Waiting for the workshop" for days with no acknowledgement or drop-off date. When the item does arrive, **Receive item** pre-selects **Approved job**, so the project goes straight to planning with no price ever agreed.

**Evidence**
- The only actions on a request are Decline and Receive (`src/pages/reception/Reception.tsx:223-228`).
- `create_project` sets `received_at = now()` and notifies "We've received your item" (`20261016100000_assets_and_profiles.sql:336,347`).
- A "job" request maps to `intakeType: "approved"` (`Reception.tsx:110`), which creates the project at `pending` (`assets_and_profiles.sql:323`).
- The client sees only "pending" or "declined" (`src/pages/client/ClientJobs.tsx:33-36`).
- An "approved request" email template exists but is never used (`src/lib/email.ts:104`; grep finds no caller).
- The request form has no photo upload, and no asset picker unless it is opened from an asset page (`src/components/client/NewRequestDialog.tsx:50-58`).

**Fix.** Add **Accept and book drop-off** on a request: set the request to `accepted`, create a drop-off appointment linked to it, and email the client using `requestApprovedEmailHtml`. Receive then prefills from the appointment. Map "job" requests to **Quote** unless the client ticks "go ahead up to £X" (see finding 11). Let clients attach photos and pick one of their assets in the request dialog.

### 10. Intake details can't be corrected after the project is logged
**Severity:** Medium · **Effort:** S

**Who it hurts.** Reception mistypes a serial number, records the wrong mileage, or logs a walk-in without an email. The project page shows the Intake card read-only. **Edit** covers only title, description, priority, due date, hours, lead and client. The wrong serial is printed on the job card and stays on the record, and the walk-in's email has to be retyped in the share dialog every time a quote is shared.

**Evidence**
- The Intake card has no edit control (`src/components/project/IntakeDetails.tsx:26-77`).
- The edit form's fields are `title, description, priority, due_date, estimated_hours, assigned_staff_id, client_id` (`src/pages/jobs/JobDetail.tsx:268-275`).
- When an existing asset is picked, changes typed into the form for make, model or serial reach the project only, not the asset; only the meter reading updates the asset (`assets_and_profiles.sql:305-313`).

**Fix.** Add **Edit intake** for reception and planning: contact name, phone and email, make and model, serial, registration, reading, accessories and condition. Offer "also update the asset". Arrival photos stay locked.

### 11. No drop-off authorisation or spend limit is captured, and no client consent is recorded for approvals without a quote
**Severity:** Medium · **Effort:** M

**Who it hurts.** A customer drops off a van and says "do whatever it needs, up to £300". Reception picks **Approved job**. Nothing records who agreed, to what, or the £300 cap. A £900 bill then becomes a dispute, and the workshop has no signature, no terms acknowledged and no limit on file. The same applies to **Approve without a quote**, which saves only the stage change. Tekmetric, Shopmonkey and ServiceM8 all capture a customer signature or authorisation at check-in, and Jobber captures approval with a signature (competitor behaviour from vendor documentation, not re-checked in this audit).

**Evidence**
- The intake form has no authorisation, signature, terms or limit field (`src/components/project/IntakeForm.tsx:609-649`). `create_project` stores only `intake_type` (`assets_and_profiles.sql:315-337`).
- `approve_project_without_quote` takes no note or "agreed by" and adds no event beyond the generic status change (`20261118100000_stage_integrity.sql:477-500`).

**Fix.** Add an optional "Authorised up to" amount, plus "Agreed by / how (in person, phone, email)", at intake and on **Approve without a quote**. Store them on the job and show them on the job card. Add a printable or on-screen drop-off authorisation (terms plus a typed or drawn signature) that the client signs at the counter. Warn on the project when task value or parts exceed the authorised amount.

---

## Low

### 12. Saving a quote isn't atomic: a failed save can leave a draft with no lines or duplicate lines
**Severity:** Low · **Effort:** S

**Who it hurts.** Reception edits a draft on a flaky connection. The header saves, the old lines are deleted, and the insert of the new lines fails. The draft now has no lines, and the toast shows only a raw error. If instead the delete fails (its error isn't checked), the insert duplicates every line.

**Evidence.** `src/components/project/ProjectQuotes.tsx:330-349`: update, then delete with no error check, then insert.

**Fix.** Add a `save_project_quote(_quote_id, _fields, _lines)` RPC that does it in one transaction.

### 13. Customers without an email can't be saved as clients, so returning one-off customers are typed in again
**Severity:** Low · **Effort:** M

**Who it hurts.** Many garage walk-ins give a name and phone only. "New client" requires an email ("No email? Choose One-off"). One-off customers aren't searchable in the client picker, so on the next visit reception retypes them. The only exception is when they pick the saved asset by registration.

**Evidence**
- Email is required (`IntakeForm.tsx:208`) because every client is an auth user (`create-client/index.ts:75-80, 88-92`).
- The picker lists registered clients only (`IntakeForm.tsx:364-379`). One-off contact details live only on the job (`IntakeForm.tsx:252-254`) or on the asset's `owner_*` fields.

**Fix.** Let the reception picker also search recent one-off contacts (distinct `jobs.contact_*` and `assets.owner_*`), or allow phone-only clients as profile rows with no auth user.

### 14. A booking carries almost nothing into the intake form, and the link result is never checked
**Severity:** Low · **Effort:** S

**Who it hurts.** A client books an "Inspection" for their excavator. At drop-off, the intake form is prefilled only with the title. The client could give no machine and no description when booking, and the booking has no asset. If linking the booking to the project fails, the booking stays "pending" and nobody knows.

**Evidence**
- The booking form has a title and type only (`src/pages/client/ClientAppointments.tsx:71-77, 128-139`). `appointments` has no `asset_id` (`20260330015253_…sql:50-63`).
- The prefill passes only client, title and description (`Reception.tsx:87`).
- `link_appointment_to_project` is awaited without an error check (`IntakeForm.tsx:275`).

**Fix.** Add an optional asset and "what's it for" to the booking. Carry `asset_id` into the prefill. Check the link result and warn on failure.

### 15. Gaps against competitors: no quote PDF and no per-line approval
**Severity:** Low · **Effort:** L

**Who it hurts.** A fleet client's buyer needs a PDF estimate to raise a purchase order, but Shoplane can print only a job card and a label. Approval is all or nothing: a client who wants the brakes but not the tyres must decline the whole quote and wait for a new one. Tekmetric, Shopmonkey and Jobber let customers approve individual jobs or optional lines (vendor documentation, not re-checked here).

**Evidence**
- Print kinds are `job-card`, `project-label` and `asset-label` only (`src/components/print/PrintMenu.tsx:14-17`; `src/pages/PrintPage.tsx:72-114`).
- The unused quote email template promises "download a PDF copy" (`src/lib/email.ts:41-51`).
- Decisions are per quote (`decide_project_quote(_quote_id, _accept, …)`, `20261118100000_stage_integrity.sql:168`), and quote items have no optional or approved flag (`ProjectQuotes.tsx:36`).

**Fix.** Add a quote PDF that reuses the `invoicePdf.tsx` layout. Later, add `optional boolean` and `approved boolean` to `project_quote_items`, let the client tick optional lines, and set `subtotal` to the approved lines. The Rounds report's "inspection photos tied to approvable quote lines" (Later) builds on this.

---

## Not checked

- Nothing was run: no app, no e2e tests, and no queries against any database (local or production). All findings come from reading the code.
- Whether production RLS matches the migrations. In particular, I did not confirm that no policy was hand-added to `appointments` outside migrations (finding 2).
- The internals of `ShipmentPanel`, `ProjectConversation` and `ProjectFiles`, beyond how the portal uses them.
- The `lookup` (DVLA/MOT) edge function and the industry profiles in `src/lib/industry.ts` beyond their intake labels. The marine and plant and fleet intake variants were not compared field by field.
- The calendar pages (`AdminCalendar`, `ManagerCalendar`, `StaffSchedule`) beyond their link into Reception.
- `quote_link_view` and `create_quote_link` beyond expiry and recipient logic; for example, token rate limiting on the public `view` and `decide` actions.
- Whether `project_quotes.subtotal` is kept in step with the items by a trigger (assumed).
- The demo, seed and import paths for requests and appointments.
- Competitor behaviour was not re-researched for this audit. The statements about Tekmetric, Shopmonkey, ServiceM8, simPRO and Jobber come from their published product documentation as I know it and should be spot-checked before they're used externally.
