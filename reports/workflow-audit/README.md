# Shoplane workflow audit (30 November 2026)

Three reviews read the code on `main` (commit 300affd). They didn't run anything or touch any database. They found 44 issues: 15 high, 22 medium and 7 low. Each finding has a scenario, file:line evidence, a fix and an effort in its report:

- [front-of-house.md](front-of-house.md): reception, quotes, approval, appointments, client portal (15)
- [shop-floor.md](shop-floor.md): tasks, My day, time, parts, purchasing, quality check (15)
- [back-office.md](back-office.md): shipping, invoicing, payments, P&L, reminders (14)

Three high findings were checked by hand against the code and confirmed:
- the Shipping queue is limited to 300 shipments
- the parts requests list is limited to 200 requests
- the hand-over payment check picks a paid invoice first

The open timer auto-pause PR (#32) is not covered.

## Proposed fix order

Codes: FH = front of house, SF = shop floor, BO = back office.

### Batch 1: things silently going missing or wrong (mostly small, about 1 week)
| | Problem | Ref |
|---|---|---|
| 1 | A paid deposit lets an unpaid machine leave, even when hand-over is set to Block | BO1 |
| 2 | The Shipping queue stops showing new items after 300 shipments | BO2 |
| 3 | Stores stop seeing new parts requests after 200 | SF1 |
| 4 | "Client notified via email" shows when no email was sent; email is off by default | BO6 |
| 5 | Receptionists can't see appointments, so "Log as a project" opens a blank form | FH2 |
| 6 | A declined quote is a dead end ("Waiting for the client to decide") | FH4 |
| 7 | Saving an invoice can wipe its lines; saving a quote isn't all-or-nothing | BO13, FH12 |
| 8 | Invoices have no due date, so they never go overdue or get chased | BO7 |
| 9 | The payment confirmation email says "You have a new invoice" | BO12 |
| 10 | Passing the quality check silently closes work added during the check | SF11 |
| 11 | A requested part can be ordered twice | SF6 |
| 12 | Tasks on projects still being assessed are notified but hidden from My day | SF10 |

### Batch 2: telling the client, and loose ends (about 1 to 2 weeks)
| | Problem | Ref |
|---|---|---|
| 1 | "Send to client" only reaches portal users. It should email the client, with the share link built in | FH1 |
| 2 | Quote reminders point clients who were never given a login to the portal | FH5 |
| 3 | Bookings: double-booking, no new-booking alert, two meanings of "confirmed" | FH3 |
| 4 | Expired quotes can be accepted; "approve without quote" leaves the old quote live | FH6, FH8 |
| 5 | A project moved back or closed stays in Shipping and keeps chasing the client | BO5 |
| 6 | A cancelled or moved-back project leaves its tasks open and timers running | SF4 |

### Batch 3: getting the money right (about 2 to 3 weeks)
| | Problem | Ref |
|---|---|---|
| 1 | Walk-in customers can't be invoiced | BO3 |
| 2 | Take payment at the counter, recording amount, date, method and part payments | BO4, BO8 |
| 3 | Invoice status changes and deletions have no trail and don't follow through to accounting | BO9 |
| 4 | The P&L ignores discounts, extra lines and currency; old jobs' parts cost changes | BO10, SF12 |
| 5 | Tax: quotes show no tax; manual invoices start at 0%; the PDF lacks VAT number and how to pay | FH7, BO11 |
| 6 | Stock is stored in whole units but sold in m, kg and L | SF2 |
| 7 | The courier cost entered at hand-over is never billed | BO14 |

### Batch 4: time and purchasing (about 1 to 2 weeks)
| | Problem | Ref |
|---|---|---|
| 1 | Nowhere to see or correct logged time; "Log time" double-counts a running timer | SF3 |
| 2 | Purchase orders can't be cancelled, can be over-received, and can be approved by the person who raised them | SF7 |
| 3 | Ordered parts aren't kept for the job that ordered them | SF8 |
| 4 | My day and the project page disagree on Start; hand-off photos can fail silently | SF9, SF14 |

### Batch 5: bigger features competitors have (pick and choose)
| | Problem | Ref |
|---|---|---|
| 1 | No shop-wide board of who has what and who is clocked on | SF5 |
| 2 | The approved quote doesn't become the task list and parts list | SF13 |
| 3 | No quote PDF, and the client can't approve line by line | FH15 |
| 4 | The quality check is one button, with no checklist and no second pair of eyes | SF15 |
| 5 | Intake details can't be edited after logging; there's no drop-off authorisation or spend limit | FH10, FH11 |
| 6 | Portal requests have no "accepted, bring it in" step; customers without an email can't be saved; bookings carry little into intake | FH9, FH13, FH14 |

## Not checked
- the QuickBooks/Xero adapters and webhooks
- push notifications
- the 2FA check inside the inventory RPCs (noted but not assessed)
- anything at runtime or against real data

The competitor comparisons come from the reviewers' knowledge of those products, not fresh research.
