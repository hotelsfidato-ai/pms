# Changelog — reports

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits — and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`.

---

## 2026-12-28 · Lane bill-items-47 (2): other charges in the reports (353)

A charge added to a restaurant bill is under the category **Other charges**, by its name, in Item sales (sold and given
free), the Manager report's Category lines and NC bills' items: the same words in all three, so a category here is still
its figure there. The GSTR-1's HSN/SAC summary takes a charge, and a packing charge, by the food's code (REP-25). The
rest reads the bill's totals and needed nothing. Proved in `api/test/modules/pos/itemDiscount.test.ts`.

## 2026-12-28 · Lane bill-items-47 (3): the items given free, in Item sales

**Asked for:** the owner, 28 December: "NC Items also should be included in itemised sale".
**Shipped:** a third section, Items given free (NC), by outlet, category and item: quantity and value at menu prices, and a total; By group, the categories only; on the screen, the print, the PDF, Excel, CSV and the emailed file, which are one document. Never in Quantity, Gross, Discount, Net or % share (D27-394), and the note says so. Outlet, Bill type, Taken by, Kitchen and the time of day narrow it (its time is when the bill was given free, `nc_at`); Till does not, as nobody took a payment, and with a Till picked the note says that. Taken by offers whoever took an NC order too. No migration. Manual A11 (Figure A11-42 taken again), built.
**Found:** `ncAndItemSales.test.ts` "runs a window across midnight" failed when its two bills were paid either side of a minute: it read the first bill's minute. It reads the last one's now.
**Proved:** `ncAndItemSales.test.ts` 24/24, three of them new (the section's total is the NC bills' own from the database, and the sales total is the paid bills' alone). Opened at 1280 and 375 pixels, by item and by group, and the PDF read.
**Commits:** branch `worktree-agent-ab463f82fbb46b978`.

## 2026-12-28 · Lane bill-items-47: an item's own discount in the reports (353)

Item sales puts an item's own discount on that item and shares only the bill's own over the lines, by what each has
left. The Night audit report's POS Summary has a figure under Item Discount (a dash until now); Order Discount is the
bills' own, so the two are the old column. The Manager report, the GST registers, Bill history and Close restaurant day
read `app.pos_order_by_tax` and needed no change: `pos/itemDiscount.test.ts` ties them to the paisa. The whole story:
`src/modules/pos/CHANGELOG.md`.

## 2026-12-22 · Every file of a report or a list is in the activity log (lane audit-low, migration 352)

`listFiles.ts`, `group.ts`, `documents.ts` (GSTR-1) and `ReportShell`'s CSV write one line each through
`api/src/filesTaken.ts` or `src/lib/listCsv.ts`; `POST /:code/exports/noted` is the browser's. Never a row, nor the
search. A new list with `holds` or a `right` is covered by having it. The whole story: `src/modules/admin/CHANGELOG.md`.

## 2026-12-19, afternoon · The other reports name the Owner too (D19-2, REP-24)

**Asked for:** the owner's "yes to both as recommended" (D19-2): the other reports get the Item sales name change, for release 46, each checked on screen first.
**Shipped:** six files, one pattern, `coalesce(<the old name>, app.colleague_name(id, hotel))`: `builders/barStock.ts` (asked by, decided by), `builders/pettyCash.ts` (recorded by; the join to `app.hotel_people` is gone), `builders/stock.ts` (recorded by, broken by, counted by twice), `builders/ncBills.ts` (asked by, given by), `builders/voids.ts` (done by, asked by), `emails.ts` (a schedule's changed by). No migration; no screen, column or wording changed, so no manual change. `reports.ts` "posted by" was already done on 15 December (my list of this morning was wrong on that one).
**Found:** my first version put backticks inside SQL comments in the template strings, which ends the string; the API did not compile (MEMORY 519). Caught on the first test run, before any commit. Broken by cannot be set to the Owner from the Stores screen (the Owner is not on the hotel's people list), so that one is proved by the test only. On Petty cash the two date boxes show no "From" and "To" labels, unlike Voids and Bar stock; not changed, not asked.
**Proved** (19 December, main folder, 2 workers): the six test files on the OLD code: 90 passed, the 6 new Owner tests failed, each reading a dash or another name where the Owner's belongs. On the new code: 96 passed of 96 (`reports/ncAndItemSales`, `reports/voidsReport`, `reports/stockReports`, `reports/emailReports`, `finance/pettyCash`, `stores/barStock`). API typecheck exit 0; oxlint 0 errors (the warnings in this module are old). On the screen as Test GM at 5EL, 1 to 25 August, with the Owner's acts staged through the local API as the Owner: NC bills "Given / approved by Group Owner"; Voids "Done by Group Owner"; Petty cash "Recorded by Group Owner"; Wastage and breakage "Recorded by Group Owner" on both rows; Count differences "Counted by Group Owner" in both tables; Bar stock "Decided by Group Owner" on the GM's ask and "Asked by Group Owner" on the Owner's. Pictures: `.local/shots/d19-2/`. Scheduled reports: the screen lists a schedule but does not show who changed it (no screen reads `changedBy`), so there is nothing to see there; through the local API as the GM the Owner's schedule read `changedBy: "Group Owner"`, and the staged schedule was deleted afterwards. The built-in browser pane and Chrome were both out of reach, so the screens were opened in a headless Chromium (Playwright's, already on this PC) signed in as the dev GM. Full gates NOT run (release 46's run will carry it).
**Left open:** `api/src/modules/finance/cashier.ts` still names drawer holders through `app.hotel_people` (REP-22's note; the finance lane's file, not in D19-2). Staged rows stay in the local demo at 5EL until it is reloaded: bills 20260825-2 (NC) and 20260825-3 (closed unpaid), a ₹60 paid-out, items "D19-2 Rice", "D19-2 Plates" and "D19-2 Lager", supplier "D19-2 Wines", two rejected bar asks.

## 2026-12-19 · Item sales offers the Owner's till to a GM (REP-23, MEMORY 518)

**Asked for:** "fix the item sales fault now": a GM's Till and Taken by lists on Item sales did not offer the Owner.
**Shipped:** `builders/itemSales.ts`: the two pick lists read `coalesce(s.full_name, app.colleague_name(id, hotel))` in place of an inner join to `staff` (one helper, `whoIn`, for both). Nothing else in the report changed; no screen or wording changed, so no manual change.
**Found:** the same join to `staff` (or to `app.hotel_people`) for a person's name is in `builders/barStock.ts` (asked by, decided by), `pettyCash.ts` (recorded by), `stock.ts` (moved by, broken by, counted by), `ncBills.ts` and `voids.ts` (asked, given), `reports.ts` line 276 (posted by) and `emails.ts` line 348 (changed by). Where the Owner did the thing, a GM probably reads a blank or a dash there. NOT checked on a screen and NOT changed: the owner decides.
**Proved** (19 December, main folder, 2 workers): `ncAndItemSales.test.ts` on the old code: 19 passed, the new test failed (the GM's Till list held only "NCITEM Manager"); on the new code 20 passed of 20. API typecheck exit 0; oxlint 0 errors (one old warning, line 131). On the screen as Test GM at 5EL, 1 to 25 August: Taken by and Till both offer "Group Owner"; picking it in Till lists the Owner's one bill (Paneer Tikka, ₹320.00) and the heading reads "Till Group Owner". Full gates NOT run.
**Left open:** the names in the other reports (Found). A test bill "M518 Test" (20260825-1, UPI, ₹320 before tax) stays in the local demo at 5EL until the demo is reloaded.

## 2026-12-15 · The Owner's own takings by name (D15-9)

**Asked for:** the owner's D15-9: the Owner's takings under the Owner's name on Business activity's Collection and on Cashier shift, not "Not on record".
**Shipped:** both name lookups read `coalesce(s.full_name, app.colleague_name(id, hotel))` in place of the join to `app.hotel_people`: `builders/businessActivity.ts` (Collection) and `reports.ts` (`/reports/cashier-shift`). `app.colleague_name` (096) names a group administrator; `app.hotel_people` (149) lists only people rostered at the hotel, and the Owner is rostered at none, so a GM or the Accountant read the Owner's money as "Not on record". No migration.
**Found:** `api/src/modules/finance/cashier.ts` names drawer holders the same way (`coalesce(s.full_name, hp.full_name)`, eight places); if the Owner holds a drawer, a colleague reads "-" for them there. Not changed (not in D15-9). REP-22.
**Proved** (15 December, this copy, 2 workers): API (dbq, `with-test-db.sh`) reports/businessActivity + reports/reports: 36 passed of 36 (businessActivity: the GM reads the same Collection names as the Owner, "Group Owner" among them; reports: the Accountant reads the Owner's receipt as "Group Owner"). Typechecks exit 0. Not run on the old code.


## 2026-12-14 · Item sales by till and by time of day (release 45, lane item-sales-filters)

**Asked for:** filter Item sales by time of day and by till, on the screen, the email and the files.
**Shipped:** `till`, `timeFrom`, `timeTo` in `itemSalesQuery` (one path for all three routes), `builders/itemSales.ts` (bill's `settled_by`; `app.hotel_clock(settled_at)` between the two times, wrapping past midnight), the Till and Time of day facts in the heading, `choices.till`, Item sales' three boxes (`pages/Voids.tsx`), manual A11.4.
**Found:** the POS records no terminal or till on a sale (pos_orders has outlet, opened_by, settled_by, settled_at). Till here is the cashier who took the payment; a real terminal would need a column (migration 339).
**Left open:** whether Till should mean the cashier or a new terminal column; picture A11-42 is stale.
**Commits:** branch worktree-agent-a4eb001715b6a9049.

---

## 2026-12-11 · The booked nights' forecast at each night's own price (release 42, lane FIN)

**Shipped:** `figures.ts` `stay_nights`: a night's rent is `app.night_rate(r.id, night)` (313), not the stay's one `agreed_rate`, so `booked_nights` (tonight and the nights booked ahead) prices a dearer Saturday as booked. One line. Reports was claimed by lane r44/gst when this was made; the master merges.
**Commits:** branch r42/fin.

---

## 2026-12-11 · A company's opening bills on the City ledger (release 42, lane FIN item 3, migration 316)

**Shipped (by lane FIN, the brief's ask):** `builders/cityLedger.ts` - `cityLedgerMoves` gains `opening` (standing `company_opening_bills`, a debit on the old bill's date, kind 'opening'); `bill` is text so an opening bill's uuid and a transfer's id share it; TDS on an opening bill carries its id. The City ledger, the Statement ("Opening bill from before Fidato: <ref>") and Money owed by age (a payment matched to an opening bill settles it) read them. `builders/manager.ts`: the City Ledger's Opening Balance counts them (`sent`). Nothing else in reports changed; no revenue or tax report reads the table.
**Commits:** branch r42/fin.

---

---
## 2026-12-11 · Release 44, lane REP3: preparations are not purchases; room amenities and the outside laundry as files

**Asked for:** the master, release 44 lane REP3 (follow-ups of lanes STORE2 and LAUNDRY).

**Shipped:**
- **Input tax credit** (`builders/gst.ts`) and **Supplier spend** (`builders/stock.ts`) leave out a receipt whose store document is a preparation (`kind = 'prep'`, migration 326). It was made in the hotel, bought from nobody; it showed as a delivery from "Not named" and was counted among the deliveries that recorded no GST.
- **`room-amenities`** list export (`listExports.ts`, `listFiles.ts` OWN_READERS): read by housekeeping's AMENITY_GIVERS (owner, admin, GM, hotel manager, housekeeping, Inventory Manager). Room amenities (`housekeeping/pages/RoomAmenities.tsx`) now asks it instead of the Store's `export` on `stock`, so housekeeping, who gives them, can take the file.
- **`laundry-outside-report`** list export, read by the laundry's LINEN_ROLES (owner, admin, GM, hotel manager, housekeeping); PDF and Excel buttons beside the From-To of "Sent, back and billed" (`laundry/pages/outside/OutsidePending.tsx`), the rows as the table shows them, nothing billed a dash.

**Decided under D27-396:**
- Neither new export asks the reports' download right (`holds`), though each carries rupees (the amenities' cost, the laundry's bill): the rule given was "whoever reads the screen", and both screens already show those figures to exactly those people.
- The laundry file carries the rows, not the Total line: every list export sends its rows only.

**Proved:** `api/test/modules/reports/preparationsNotPurchases.test.ts` (a property of its own, RPP: a delivery with GST and a preparation the same day; both reports show the delivery alone); `api/test/listFiles.test.ts` (each list held equal to its route's, reception refused in words, housekeeping given both).

**Left open:** nothing of this lane.

## 2026-12-11 · Release 44, lane GST: restaurant bills in the GST sales register (REP-21), Item sales in depth

**Asked for:** the owner, 11 December, "build all based on your recommendations" (`.local/r44/QUEUE.md`, GST 1 and 2; item sales from pan-old-soft `screens-02-restaurant.md` gap 2, HotelMate's item summary).

**Shipped:**
- **GST sales register** (`/reports/gst-sales`): `restaurant`, one row per restaurant bill settled at the outlet, beside the invoices (`reports.ts`). Number, business date, the customer's name if typed, B2C, the property's state as place of supply, the SAC when its dishes carry one code, taxable, CGST, SGST and total (taxable + GST). The screen shows them under "Restaurant bills paid at the outlet" with their own total, inside the grand total; the CSV and the files gain a Document column (tax invoice, credit note, restaurant bill). REP-21 fixed.
- **Item sales** (`builders/itemSales.ts`, `pages/Voids.tsx` ItemSalesPage): Quantity, Gross, Discount, Net, % share; pickers for Outlet, Bill type (Dine-in, Parcel, Room service), Taken by and Kitchen, drawn from the report's own `choices`; By group (categories only) or Detailed (every item, where it opens); any From and To; the facts line and every file name the choices. New report params `outlet`, `billType`, `takenBy`, `kitchen`, `mode`, checked by `itemSalesQuery` (documents.ts) for the screen, the email and the file routes; `ReportDoc.choices` (api and web `document.ts`); `DocumentReport`'s `controls` may be drawn from the document; `WindowReport` takes `extra` and `more`.

**Decided under D27-396:**
- Restaurant rows are the same bills GSTR-1 counts (`builders/gst.ts`): settled, payment not to a room or a function (those are on the folio's invoice, posSales' rule), NC and void left out. Indian GST: a restaurant bill is a tax invoice of its own series (CGST Rules r.46; B2C, s.31), intra-state, so CGST + SGST, never IGST (IGST Act s.12(2)/(3), supplied where the restaurant is). Alcohol's VAT is not GST and is left out (Art. 366(12A)).
- Each bill's CGST is half of each rate's tax rounded to the paisa, SGST the rest, as `BillSlip.tsx` prints it. The Manager report halves the day's total, so CGST or SGST alone can differ by a paisa a bill; their sum ties exactly, and that is what the test proves and the screen says.
- Total on a restaurant row = taxable + GST: round-off and tips are not part of the GST supply.
- Bill types as Business activity names them: Parcel is takeaway and delivery.
- Taken by = the bill's waiter (`pos_orders.waiter_id`, "who took the order"); where none was named, whoever added the dish (`pos_order_lines.added_by`).
- Kitchen = the KOT kind the line went on (`kot_kind_id`); a line on no KOT (a packing charge) is out when a kitchen is picked.
- Discount per item = the bill's discount (app.pos_order_by_tax, the Manager report's) shared over its lines by value, unrounded until printed, so an outlet's discount ties to the Manager report's to the paisa. Net is before service charge and GST.
- Item sales opens Detailed, as before, so existing schedules and files are unchanged; the old "Amount" column is now "Gross".

**For the CA:** (1) a split bill part-paid to a room is in neither the register's restaurant rows nor excluded from the room's invoice by this report: it follows GSTR-1's existing rule (whole-bill payment method); whether its room part is invoiced twice is a POS/finance question. (2) Whether restaurant bills need a GSTR-1 Table 13 series apart from the hotel's invoices (already counted there) and e-invoicing over ₹5 crore remain the CA's (r44 "Not built").

- Kitchen, for a line stamped with no KOT kind (bills from before 211, and the demo's), is the kind its dish prints on now (`app.pos_kot_kind_for`, POS's own function).

**Proved:** `npx tsc -b --force` exit 0. Web: `vitest run src/modules/reports` 15 files, 80 tests, exit 0 (new `itemSalesFilters.test.tsx`; `gstSalesType.test.tsx` gains the restaurant rows). API: `ncAndItemSales.test.ts` (14, 6 new: register rows, NC left out, the tie with the Manager report; item sales discount tie, the four filters, group view, refusals on screen and file, the filtered CSV), `receivablesAndGst`, `reportFiles`, `reportColumns`: 46 passed, exit 0; the whole `test/modules/reports` folder with the file tests: 17 of 18 files passed, the 18th (`receivablesAndGst`) timed out connecting to Postgres under load; run alone, 16 of 16 passed, exit 0. On the demo (r44gst, three bills settled by card and UPI, one 10% off): the register lists DH-001 to DH-003, GST ₹180.70 = the Manager report's CGST + SGST ₹180.70; Item sales' discount ₹70 = the Manager report's Discount. Seen in the browser pane: both screens, Kitchen and Bill type picked, By group.

**Left open:** time-of-day and session (Morning/Evening) filters, terminal filter (no terminal recorded per bill).

## 2026-12-11 · Release 42, lane REP: Business activity, and a chosen day on the one-day reports

**Asked for:** the owner, 11 December, "start building the P1 items" (pan-old-soft builds 9 and 11; `.local/r42/P1-LANES.md`, lane REP items 1 and 2).

**Shipped:**
- **Business activity** (`/reports/business-activity`, `pages/BusinessActivity.tsx`; server `builders/businessActivity.ts`, key `business-activity`). Three tabs over any From and To, a column per day or per month and a Total: Business (Rooms, Other charges (front office), each outlet's Dine-in, Parcel and Room service with its total, Total business without tax), Settlement (Front office by way, Restaurant by way, Money taken by way across both), Collection (Money taken by the person who took it, way by way). Read rule: `setting` view (owner, Admin, GM) on the screen's read (roleGate `BUSINESS_ACTIVITY`) and on its files (reportFiles `SETTING_REPORTS`). New params `by` and `per` on the report question (api and web `document.ts`, `documents.ts` readQuery, `DocumentReport` fileQuery, `reportFiles.ts`).
- `builders/manager.ts`: its POS read lifted into `posRows(client, hotel, from, to)`, each row also carrying the order's kind and a tender's taker. The Manager report adds across both, so its figures are unchanged (reports.test.ts and managerPastDay.test.ts pass as before). `EXTRA_KINDS`, `PAY_METHODS`, `POS_METHODS` exported.
- **Night audit report**: an As on day up to the business date, as the Manager report has.
- **Guest ledger, GST sales register, Cashier shift, Form III register**: a From and a To (`usePeriod` in `Compliance.tsx`), up to the business date, each opening where it did; a From after the To is refused in words and asks nothing. Their PDF and Excel carry the days chosen.

**Decided under D27-396:**
- Business is without tax, as the Manager report's Revenue Summary, because that is the figure the brief says to agree with; tax is on the Manager report.
- Parcel = `takeaway` and `delivery`; Dine-in = `dine_in`; Room service = `room_service` (pos_orders.order_type).
- Money taken = the front office's payments (net of refunds, no City ledger transfer) + the till's cash, card and UPI. A restaurant bill posted to a room or function is paid at the front office, and the owner's allowance is not money, so neither is counted twice.
- Collection: the front office's receipt by `posted_by` (the Cashier shift's rule), the till's tender by `taken_by`; nobody named is "Not on record".
- Day-wise for at most 62 days; longer turns month-wise and says so in the first footnote, rather than refusing.
- No time of day on From and To: every figure here is by business date. HotelMate's "with time" is not built.
- The Night audit report's "any closed day" allows the business date itself (it opened there before), up to it and no later.
- Cashier shift and Form III got From and To too: they are this module's one-day and period registers, at no extra cost.

**Found:** A11-06's arrows looked for "VAR %" and "CHECKIN BY", which the report spells "Var %" and "Checkin By": the picture could not be retaken since October. Fixed in `shots/a11.mjs`.

**Proved:** api `businessActivity.test.ts` (4: Total = Manager PTD and the day's column = Today for Rooms, Other charges, each outlet, the whole, front-office and restaurant payments; Collection = Settlement's Money taken; 62-day fallback; a bad tab refused 400; the hotel manager refused 403 on the read and the .csv, the owner's .xlsx 200), with `reports.test.ts` and `managerPastDay.test.ts`: 36 passed. Web `chosenDays.test.tsx` (6). Wider runs: api `test/modules/reports` + `roleGate.test.ts` + `reportFiles.test.ts`: 15 files passed (203 tests), `emailReports` and `stockReports` failed only to connect (ETIMEDOUT on 55432, six helpers on the PC) and passed rerun alone (24 tests, exit 0); web `src/modules/reports`, `src/modules/admin`, `accountMenu`, `navigation`, `boundaries`, `manual`, `permissions`: 342 tests, the 3 failures were `navigation.test.ts`'s menu lists and sentence case - the label is now "Business activity" and the two Front office lists name it (37 passed on the rerun). `npx tsc -b --force`: exit 0, no output. Opened on my servers (8951/5351) as the owner: Business day-wise December, Settlement and Collection month-wise from August, Guest ledger, Night audit report on 25 Aug 2026.

**Left open:** the demo has no settled restaurant bills, so the restaurant lines read 0 on screen (the API test sees the outlet's own figures agree). Collection shows only "Not on record" on the demo, whose payments carry no `posted_by`.

---

## 2026-12-07 · The Day use report (lane DU, migration 301)

**Asked for:** the owner's D7-1: a Day use report in the same shape and download as the others.

**Shipped:** `builders/dayUse.ts` (`dayUseReport`, `hoursStayed`), key `day-use` (api and web `document.ts`, `build.ts` BUILDERS and ABOUT as a window), `GET /:code/reports/day-use` under REPORTS (the no-show report's rule, roleGate), the shared PDF/.xlsx/.csv route (REPORT_EXPORTERS). Columns: Date, Room, Guest, Source, Booked ("11:00–17:00", the booking's expected check-in/out), In, Out (the audit trail's check-in/out, printed in the hotel's time), Hours stayed (two places, a number so Excel adds it), Amount (the typed day price before tax; complimentary 0; none "-"). The total line counts the day uses and adds the hours (only those checked out) and the amounts. Cancelled, void and no-show left out. Screen: `DayUsePage`, the From-To `WindowReport`; menu Front office after No show; All reports card. Choices under D27-396: decimal hours rather than "5 h 40 min" in the report; amount before tax.

**Proved:** see front-desk's CHANGELOG of today: api `feesAndDayUse.test.ts` (the report's row and totals; ÷60,000 put back fails it), `reportFiles.test.ts` (15); web `reports.test.tsx`, `manual.test.ts`. Opened on my own servers; .xlsx and .pdf 200.

**Left open:** a picture for A11's Day use section.

---

## 2026-12-03 · The petty cash book (lane PC)

**Asked for:** the owner, 3 December: petty cash's credit, and expenses with proof - a book per cash point.
**Shipped:** `builders/pettyCash.ts` is the book: All cash points (opening, in, out, closing), then per cash point every Cash in and expense in date order with who gave it or its category, who recorded it, its approval, Photo Yes/No (Yes links to `/reports/petty-cash?photo=desk|till.<id>`, which opens it over the report), the running balance, opening and closing; By category kept. A book starts at its first Cash in that says who gave it; before it the balance is a dash, and a note says so. Fact: Expenses without a photo. `Ledgers.tsx` PettyCashPage opens the photo.
**Proved:** `src/modules/reports/pettyCash.test.tsx` (3); API `pettyCash.test.ts`.
**Left open:** picture A11-27 is stale (the retake after every lane).

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Scheduled reports: Add a schedule in the `primary` slot. The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

---

## 2026-12-03 · Phone fit: the star on All reports (lane R32)

**Asked for:** the owner, 2 December: "The mobile version is not translating."
**Found:** the star beside each report was a 32px target under a finger.
**Shipped:** `pages/Index.tsx`: `pointer-coarse:p-3.5 pointer-coarse:-m-3.5` makes it 44px with the layout unchanged (the Overlays close button's pattern).
**Proved:** opened at 375x812; every Reports page measured at 375 and 768: no sideways scroll; report tables scroll inside their own frame.
**Left open:** the report tables' column headings with a definition (Term) are 17px tall; they are text, left as they are.

## 2026-12-02 · Running columns are not added up; the cash reconciliation's start and its slips whole (lane F2)

**Shipped:** (13) a column may say `sum: false` (both type copies); a search's "Shown" row leaves it "-". Set on Cash reconciliation's Not yet banked, the supplier statement's and the company statement's Balance. (14) Not yet banked starts on the first day whose every close kept its float - a day mixing a close from before the release with one after left every later day a dash. (16) Deposit slips shows each slip that banks any day of the window whole: its full amount and every day, those outside the window marked "(outside this report)"; By day's Deposited stays each day's own. Manual A11.6 and A11's search paragraph.
**Proved:** api `reportView.test.ts` (13), api `cashDeposits.test.ts` (14, 16), each failed before its fix.
**Left open:** the "Left open" of lane C's entry (the Shown total) is closed by this.
**Commits:** branch dec02/audit-fixes.

---

## 2026-12-02 · The cash reconciliation report (lane C)

**Asked for:** the owner, 2 December: "a reconciliation report which shows the sum of the cash and the deposits".
**Shipped:** key `cash-reconciliation` (both copies of the type), builder `api/src/modules/reports/builders/cashReconciliation.ts`, `build.ts` (a window, the 1st of the month to the as-on date; closed days only). By day: cash taken (each close's expected cash less opening, change from the safe and expenses, plus to the safe - so the desk's cash receipts less cash refunds handed back, and the restaurant's cash bills, tips and dues collected), paid out (expenses that count), cash to deposit (`app.cash_to_deposit`), deposited (reversals netted) with its slips (one slip: a link to it on Cash deposits), difference (to deposit less deposited, the screen's sign), not yet banked running from the first day a close kept its float, the day's explanation. By cash point. Deposit slips: each standing slip once, the days it banks. A null prints "-". Read by who reads Cash deposits: roleGate `CASH_RECONCILIATION` (`approve` on `invoice` + the Viewer); the file route asks `approve` on `invoice` of the exporters; menu entry under Money (search), card in All reports › Money owed; screen `CashReconciliationPage` (`pages/Ledgers.tsx`).
**Proved:** `api/test/modules/finance/cashDeposits.test.ts` (the figures on a seeded week; reception and the hotel manager refused; the Viewer reads, not downloads); `src/modules/reports/cashReconciliation.test.tsx`.
**Left open:** under a search, lane R's "Shown" row adds up the Not yet banked column too, which is a running figure (view.ts sums every money column). Two outlets of one name would share a row (the points are joined by name, as `app.cash_to_deposit` names them). Picture A11-01 may show the new card; a picture of the report is to be taken.
**Touches the master's:** `api/src/roleGate.ts`, `api/src/routes/reportFiles.ts`.
**Commits:** branch dec02/cash-deposits.

---

## 2026-12-02 · Print through the Fidato Printer app (lane W)

**Shipped:** every report's Print (ReportShell) calls `src/lib/printPage.ts`: silent on the A4 printer in the Fidato Printer app 1.2.0, the browser's print screen elsewhere, as before. **Proved:** `src/lib/printPage.test.tsx`. **Commits:** branch dec02/print-a4.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Every report in the Reports place's groups (Front office, Statistics, Money, Tax, Restaurant, Store and equipment), listed there; Store reports stays off the menu. The Dashboard stays first in Home. Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.
## 2026-12-02 · New booking on the Dashboard (lane Q)

**Asked for:** the owner, 2 December: a New booking button, the main action, on the Dashboard.

**Shipped:** `pages/Dashboard.tsx`: reservations' `NewBookingButton` at the top right, beside the Property box, booking at the property the Dashboard shows; the N key. For `reservation: create` only.

**Proved:** `dashboard.test.tsx` unchanged (lane Q's report).

---

---

## 2026-12-02 · A hidden hotel does nothing on its own (release 27, lane T)

See `src/modules/admin/CHANGELOG.md`, 2026-12-02.

- The scheduled report emails (`emails.ts`, `runScheduledReports`) now acts only for an open hotel: each query asks `app.hotel_is_open(hotel_id)` (migration 285), so a hotel hidden with `is_active = false` sends and pushes nothing. Proved in `api/test/modules/admin/trainingHotel.test.ts`.

## 2026-12-02 · NC bills' items, links to the bill, search and sort on the server, a better Excel, a queue for files (lane R)

**Asked for:** the owner on NC bills: "bill history should be linked", "convert the report in excel", an
itemised column and a list of every item given free, and "the front end is just a show" — the weighed decision
(`.local/dec02/reports-decision.md`, B): search, sort and totals made by the reports service, files queued.

**Shipped:**
- `builders/ncBills.ts`: an **Items** column after Section (`2 × Paneer Tikka, 1 × Water`; live lines only, as
  `app.pos_order_by_tax` counts them; a size in brackets as Item sales names it) and a section **Items given free,
  by item** (item, category, quantity, value at menu prices before GST, most valuable first, a total). Footnotes.
- `ReportRow.links` (both type copies): column key → app path. NC bills and Voids link the bill number to
  `/pos/<code>/bill-history?order=<id>`; Bill history (pos) opens that bill. `ReportView` draws a router link
  only where `mayReach` lets this person go; the .xlsx a hyperlink to `CORS_ORIGIN[0]` + path; PDF/CSV text.
- `view.ts`: `readView` + `applyView` (`q` search over text cells, bands kept only with a row, builder totals
  replaced by one **Shown** total of money/rupees/count; `sort=key:asc|desc` within each band, nulls last).
  Applied by every report route, the group routes and the .pdf/.xlsx/.csv routes. The screen: a search box
  (300 ms) and sortable headings (▲/▼, `aria-sort`) in `DocumentReport`/`ReportView`, kept in the address;
  the downloads ask the same. Email still sends the whole report.
- `reportRender.ts`: column widths fitted (8–60), a one-table report's header frozen with an auto-filter; a
  several-table report keeps sheet 1 as printed and adds a sheet per table, each frozen and filtered (Excel
  allows one of each per sheet). `inTurn`: two files at a time, the rest in order, 503 after a minute; used by
  the report, group and list file routes.

**Proved:** see the lane report (tests, the screen at 5181).

**Left open:** the Shown total uses only a column's own unit (Manager report rows with another unit print "-").

---

## 2026-12-02 · Fits a small monitor: less bulk, clearer headings (lane U)

**Asked for:** the owner, 2 December, on the hotel's 1280-1366 PC: "its size is big ... the menus are too big and the
headings are not very clear" (lane U, the small-monitor step).

**Shipped** (the step itself is in `src/styles/theme.css`, the shared core; the master's root entry has it whole)
- A report's column names on screen read in their own case, 12px bold, grey-600 (`SCREEN_TH` in `ReportView.tsx`,
  used by `ReportView` and `ReportShell`'s `ReportHead`); on paper `print:` keeps the small capitals, 0.08em,
  grey-500, as before.

**Proved** web `npx tsc --noEmit -p .` clean; `npx vitest run --maxWorkers=2` on the 88 test files that import a touched file (the ui kit, the app shell, this service's flows, manual.test.ts): 88 files, 566 tests passed. Measured in headless Chrome at 1280x720, 1366x768, 1440x900 and 1920x1080 (lane U report): at 1280 the top bar 56->49, nav rows 36->32, title 28->24, table rows 63-67->60; at 1920 unchanged.

**Left open** pictures: every manual picture of this service's screens is stale (the master's one full retake).

**Commits** on the lane U branch.

---

## 2026-11-29 · The Manager report for any day (Amrapali, via the owner; D27-396)

**Asked for:** "Need day wise manager report to download."

**Shipped:** `pages/ManagerReport.tsx` has an As on date (opens on the business date, max the business date), as
Money owed by age has; the screen, PDF, Excel, CSV and Email ask for that day through DocumentReport's own query. No
server change: `managerReport(asOn)` already built Today, PTD (its month) and YTD (its 1 April) from the date asked.
Manual A11.3.

**Proved:** `api/test/modules/reports/managerPastDay.test.ts` (1, new): the latest past day with room revenue - its
Room Charges Today, PTD and YTD equal `dailyFigures` for that day, its month to it and its financial year to it; "As
on Date" is that day; the CSV's file name carries it. It passes on cp6's server too (the server was already right; it
is the cover the brief asked for). `src/modules/reports/managerReportDay.test.tsx` (1, new): opens on the business
date with max the business date, a day chosen is asked for and its PDF is `manager.pdf?asOn=<day>`; with the page
taken back to cp6 it failed (no As on box).

---

## 2026-11-16 · Arrivals, All bookings and Walk-ins as files need the download right (the owner, 16 November)

**Asked for:** "yes to arrivals and bookings needing download right" (the recommendation: whole guest lists as files
are for those who download reports; Housekeeping and Guest requests stay open).

**Shipped:** `listExports.ts` marks `arrivals`, `upcoming-arrivals` and `all-bookings` `holds: "guests"`; the front
desk still sees and searches them, but PDF and Excel are greyed with the sentence the other guest lists give. Manual
A1.3, A2 (All bookings) and A11.2. Then Walk-ins, asked the same day ("yes walk-ins too"): `walk-ins` too, and manual A2.

**Proved:** `api/test/listFiles.test.ts` (16): the front desk refused all four, the GM given them; "makes a PDF" now
as the GM.

---

## 2026-11-16 · NC bills, Item sales, and Bar stock over any days (the owner, 16 November)

**Asked for:** "Date wise NC order list, approval comment. Also date wise bar stock report. Also itemised sale report:
currently we are getting sale as per category; we need the sale of each item sold."

**Shipped:**
- **NC bills** (`builders/ncBills.ts`, `/reports/nc-bills`): every bill given free over From-To, by outlet and day -
  bill, table, section, value at menu prices (D27-394), reason, who asked (the `pos_requests` row), who gave or
  approved it, when, and the approval comment (the approval's `decision_note`, 076). Totals by outlet and day.
- **Item sales** (`builders/itemSales.ts`, `/reports/item-sales`): each item sold over From-To, by outlet and menu
  category - a variation is its own line, "Paneer Tikka (Half)" - with quantity and amount. Paid bills only, price x
  quantity before discount and GST: exactly what the Manager report's "Category -" lines add, so they agree.
- **Bar stock over From-To** (`builders/barStock.ts`, span `window`; the owner, asked again the same day: "make bar
  stock a date range report"). Opening is before From, the moves are the range's, Closing is at To; Counted and Morning
  difference are To's; the asks, dishes, struck drinks and bills are the range's; a range adds "Sold at the counter, day
  by day". From = To is the one-day report exactly as before - the screen opens on the business date, the night audit's
  email stays the one day (`p.from ?? p.asOn`, as City ledger), and a scheduled Bar stock may now be last week or the
  month so far. A From after To reads as To alone.
- Both new reports: the Voids report's rule (roleGate `REPORTS`; the file route's default downloaders); in All reports
  and Find a screen; `pages/Voids.tsx` is now the shared From-To page for the three. No migration.

**Found:** Bar stock's "Sold, by dish" read every stock movement made by a sent line, so a kitchen dish's butter and
paneer were listed among the bar's dishes. It now reads the bar counter's and store's only.

**Proved:** `api/test/modules/reports/ncAndItemSales.test.ts` (6): a waiter's asked NC with the GM's comment, a GM's
own NC with none, Item sales up by exactly the paid Paneer Tikka and not the NC ones, a category's total equal to the
Manager report's for the day, a waiter refused both (screen and file). `src/modules/reports/voids.test.tsx` (+3): the
same readers as Voids, both in All reports. All three seen on the local demo (5EL, 1-11 Oct). `api/test/modules/stores/barStock.test.ts` (+1): over a range,
From and To, the range's figures, the day-by-day list; the day before holds none of it; one day has none.
emailReports and reportFiles (28) still green.

---

## 2026-11-12 · PDF and Excel on the remaining lists (D27-383 item 1, second part)

Branch `worktree-agent-a838d2e3d1d5f61a7`, copy `.claude\worktrees\agent-a838d2e3d1d5f61a7`, on cp6 at `8129a130`. No migration.

**Asked for.** The ~45 lists the first part left open, the same way (a column list, one `ExportButtons`, one
`LIST_SCREENS` line); the Guest ledger's and Cashier shift's CSV to ask the files' download right; the Equipment
register through the registry with its own export right; picture A8-46 retaken; tests that see the new refusals.

**Shipped** (each: PDF and Excel of what the screen shows, its filters as words on the file).
- Front office: Booking sources, Cancellation terms, CRS bookings, Online check-in (details waiting; ID and visa
  numbers masked by kind `id`), Cash deposits (the deposits log), Night audit's closed days.
- Housekeeping and guest services: Work orders (open or closed), Minibar (the fortnight's records), Checklists (each
  room's record), Guest requests (the team chosen), Wake-up calls, Lost property.
- Guests: Guest 360 (a search's guests), Possible same person (the pairs), Guest messages, Reviews, Guest feedback,
  Loyalty (in house), Leads (read so far; the file says when more wait), Marketing (both tables, two keys).
- Restaurant: Table bookings, Menu (dishes by section), Charges to rooms.
- Store and purchasing: Store (the shelf, place and tile), Kitchen stock (the day sheet, which is also Inventory's
  Restaurant tab), Purchasing (Restaurant and hotel), Equipment register (CSV kept, renamed CSV beside them).
- Laundry dockets and price list, Spa diary and treatments, Banquet diary.
- Rates (the fortnight's base prices, a day a column), Revenue outlook (ninety nights).
- Administration: People, Users, Sign-ins (one person's), Audit log and Activity (the page shown), Properties.
- `listExports.ts`: `right` on a screen (an export right of its own, asked INSTEAD of the reports'), its sentence
  built from the matrix (`forWhom`); `listFiles.ts`: `OWN_READERS` - a screen whose read rule is `own` is asked the
  role list its own GET route asks (the gate lets an `own` rule through for everybody). They are copies, because a
  service is reached only through its front door; the test holds each equal to its original.
- `ReportShell` takes `csvRefusal`; the Guest ledger and Cashier shift pass `exportRefusal(...)`: their CSV is greyed
  for a role without the reports' download right, with the sentence as its title (the files' sentence is beside it).
- Equipment register: the page's own "Exporting it is for ..." line went: ExportButtons says it once.
- `finance/deposits.ts`: `SEE` exported, for the test only.

**Decided under D27-396** (for the owner to review).
- **A service with an `export` right of its own in the matrix, whose list carries its costs or takings, asks that
  right** instead of the reports': the Store (`stock`: owner, Admin, GM, Inventory Manager, accountant), Purchasing,
  Laundry dockets, the Spa diary, the Equipment register (as the master decided). People, Users and Sign-ins ask
  `export` on `user`, which the matrix gives the owner alone: the staff's own emails and phones. Because: the
  matrix already says who takes each service's data out; a second rule would disagree with it.
- **Money**: Cash deposits, Minibar, Night audit's closed days, Charges to rooms, Marketing, Contracts (credit
  limits), the Audit log. **Guests' details**: Guest messages, Guest 360, Possible same person, Reviews, Guest
  feedback, Loyalty (points worth a rupee each), Leads, Online check-in, Table bookings (an outside diner's phone),
  Activity. Open to whoever opens them: a guest's name and room without their contact (Requests, Wake-up calls, CRS
  bookings), prices and terms (Booking sources' commission %, Menu, Rates, Cancellation terms, Laundry prices, Spa
  treatments, a banquet's agreed price - as the first part treated a room rate), quantities (Kitchen stock), and
  Work orders WITHOUT their repair costs (those stay on the order; a cost column would make it a list of money).
- **A list read a page at a time** (Audit log, Activity, Leads) saves the page shown, and says which entries.
- **Not added, and why**: Cashiering (the open drawer being counted, not a list; its record is the Cashier shift
  report, which has PDF and Excel); Rooming list (already PDF, Excel and CSV of its own, D27-383 item 8); Bar stock
  and Inventory's Bar tab (the Bar stock report is the same sheet, with PDF and Excel; Inventory links to it);
  Supplier dues (the Supplier dues report has PDF and Excel). The first part's table called the Rooming list "none":
  it was not.
- **The Form III register's CSV keeps passport numbers whole** (the master, D27-396): it is the FRRO filing extract.
  Its PDF and Excel stay masked. The manual's A11.2 says so.
- The Guest ledger's and Cashier shift's CSV are made in the browser from rows the person already reads: the
  greyed button is the rule as asked, not a server guard (there is no CSV route to guard).

**Found.** Excel refuses `:` in a sheet's name: "Marketing: campaigns" answered 500. Titles changed; a test holds
every title to Excel's rule.

**Proved.** `api/test/listFiles.test.ts` 15/15 (exit 0): every screen names a real read rule and every `own` one
has its role list; each copy equals its original; refused by the read rule (front desk: Marketing; housekeeping:
Cash deposits, Audit log, Guest messages, by the own lists), by the download right (front desk: Minibar, Guest
messages, Closed days, Table bookings), by a screen's own right (front desk: Equipment, with the sentence;
housekeeping: Store); given (front desk Wake-up calls, housekeeping Work orders and Lost property; GM Equipment).
`listExport.test.tsx` 5/5: reception's Guest ledger CSV greyed with the sentence; the Equipment right named.
In the browser (5194, my own database): as the GM every new screen's PDF/Excel answered 200 with a file (Excel
pressed on each, PDF on Marketing, Menu, Store, Equipment, Rates); Leads greyed (not connected); Users greyed "for
the owner. Ask them."; as the owner People, Users, Sign-ins 200; Guest 360 searched "an": 50 shown = 50 sent, the
toast "Excel saved 5EL-guest-360-2026-11-12.xlsx"; as reception the Guest ledger's PDF, Excel and CSV greyed and the
Equipment register's with "Exporting the equipment register is for the owner, an administrator, the general manager
or the accountant. Ask one of them." Laundry, spa and banquet were switched on in my database to see theirs.

**Manual.** A line under each screen in A1, A2, A4, A6, A7, A8, A9, A10, A13, A14, A15, A16, A17; A11.2's list and
its "Who may"; A8-46 retaken (six bills settled in my database: the demo has none closed); A9-37's callout and its
mark now name CSV. **A9-37's picture is not retaken**: it needs the chapter's run from the first equipment item to
the waiting request (A9-30 onwards), on an empty register; left for the next full `a9` run.

**Left open.** A9-37's picture (above). The CSV on the Guest ledger and Cashier shift is a browser rule (above).

---

## 2026-11-12 · PDF and Excel on the list screens (D27-383 item 1)

Branch `worktree-agent-ab4eb6e6859f2b2b3`, copy `.claude\worktrees\agent-ab4eb6e6859f2b2b3`, cp6 merged at `92a4b9fe`.

**Asked for.** The owner's approved list (D27-383, `.local/hms-audit.html` Step 2), item 1, built under D27-396:
"Excel and PDF on All bookings, Guests, Folios, Invoices, Payments, Arrivals, In house, Company accounts,
Housekeeping and the rest. PDF and Excel for the GST register, Form III, Guest ledger and Cashier shift." One
shared way; a list exports exactly what it shows (filters, search, sort, period, every row); the hotel, the
screen, who and when on the file; the screen's own permission, plus the reports' download right for money and
guests' details; an ID number never whole; never another hotel's rows; a dash never 0; numbers as numbers.

**The plan: every list screen and report, and whether it exports** (on cp6 `92a4b9fe`, before this work).

| Screen | Before | Now |
|---|---|---|
| Reports built on the server (Manager, Night audit, City ledger, No show, Monthly occupancy/statistics, Yearly statistics, Lodging tax, Voids, Petty cash, Store reports x9, Bar stock, FLR registers, Supplier dues/TDS/statement, Money owed by age, Statement of account, Commission, GSTR-1, Input tax credit, GST on advances, Group reports) | PDF, Excel, CSV | unchanged |
| GST sales register, Form III register, Guest ledger, Cashier shift | CSV only | **PDF, Excel** + CSV |
| Accounting export (day book, Tally) | CSV, Excel, XML | unchanged |
| Backfilled records | CSV | unchanged |
| Bill history | CSV labelled "Download to Excel" | **PDF, Excel**, CSV (renamed) |
| Equipment register | CSV ("Export", its own right) | not added (left open) |
| Arrivals, Upcoming arrivals, In house, Due out, Walk-ins, All bookings | none | **PDF, Excel** |
| Groups, Waitlist | none | **PDF, Excel** |
| Folios, Invoices (Issued), Payments, Company accounts | none | **PDF, Excel** |
| Guests, Companies and agents, Form III | none | **PDF, Excel** |
| Housekeeping | none | **PDF, Excel** |
| Rooming list, Booking sources, Cashiering, Cash deposits, Work orders, Minibar, Checklists, Guest requests, Wake-up calls, Lost property, Guest messages, Guest 360, Possible same person, Reviews, Guest feedback, Loyalty, Leads, Marketing lists, Online check-in, CRS bookings, Contracts, Table bookings, Menu, Charges to rooms, Store, Inventory, Bar stock, Kitchen stock, Purchasing, Supplier dues, Laundry dockets and price list, Spa diary and treatments, Banquet diary, Night audit runs, Rates, Cancellation terms, Revenue outlook, People, Users, Audit log, Activity, Sign-ins, Properties | none | none yet (left open) |
| Not lists: Dashboard, Rooms, Calendar, New booking, Tables, Till, Terminal, Kitchen, Close restaurant day, Settings, Setup, Console, System health, Integrations, Channel manager | - | - |

**Shipped.**
- `api/src/modules/reports/listExports.ts` (pure; the website imports it too): `LIST_SCREENS`, each screen's
  title, the READ_RULES key of the route its rows come from, and `holds` ("money" or "guests");
  `exportRefusal` (the one sentence the button and the server both say); `maskId`, `namesAnId`.
- `api/src/modules/reports/listFiles.ts`: `POST /api/hotels/:code/exports/<screen>.(pdf|xlsx)`. The body is the
  screen's columns, rows and filters as words; the hotel, the title, who and when are the server's. Not rostered
  at the hotel: "No such property." (404). The screen's read rule (`allows`), then `holds` asks `export` on
  `report` (REPORT_EXPORTERS). Drawn by `reportRender.ts` as one section; facts = the filters, Rows, Currency INR.
- `reportRender.ts`: a cell kind `rupees` (both copies of the report contract): Excel's format carries the ₹ with
  Indian grouping; the PDF prints it as money. `ReportDoc.report` widened by "list".
- `src/lib/api.ts` `downloadFile(path, body?)`: a body POSTs it as JSON (no new export, so the mock is unchanged).
- Web: `ExportButtons` (`src/modules/reports/components`, through `@/modules/reports`) and
  `data/listExport.ts`; `StayTable` takes `exportAs` (its own search goes on the file); `ReportShell` takes `files`.
- The screens in the table above marked **PDF, Excel**.

**Decided under D27-396.**
- Money = a list that carries balances, receipts, revenue or tax: In house and Due out (each guest's balance),
  Groups (the host's balance), Folios, Invoices, Payments, Company accounts, Companies and agents, Bill history,
  Guest ledger, Cashier shift, GST sales register. Guests' details = Guests, Form III, Waitlist (phones), Form III
  register. Arrivals, Upcoming, Walk-ins, All bookings (a rate is a price, not money owed) and Housekeeping are
  open to whoever opens them. The stricter reading, because a file leaves the system.
- An ID number keeps its last four characters (XXXX4567), every type: stricter than the screens, which show a
  passport whole. The server masks a column of kind "id" and any column whose heading names an ID number.
- **The Form III register's CSV still carries passports whole**, as the FRRO filing needs; its new PDF and
  Excel are masked. **For the owner:** keep the full CSV for filing, or mask it too?
- The PDF prints amounts without ₹ and says "Currency INR" at the top, as the reports and vouchers do: its
  built-in fonts cannot draw ₹ and a font file would be a new dependency. Excel shows ₹. Two decimals in files.
- Not recorded: a report's download is not recorded either.
- Bill history's CSV button was "Download to Excel" for a .csv: now "CSV", beside the real PDF and Excel.

**Proved.** `api/test/listFiles.test.ts` 9/9 (front desk refused Guests, Folios, Form III register with the
sentence; housekeeping refused Folios by its read rule; another hotel's GM 404; the file holds exactly the two
rows sent, 1500.5 a number, "-" for none, the passport XXXX4567). `src/modules/reports/listExport.test.tsx`
(a searched Arrivals sends only its rows and the search; reception's Folios buttons disabled with the reason).
Seen in the browser: All bookings searched "an" sent 180 rows = "180 of 180", the PDF with hotel, title,
filters, Rows 180, Currency INR, footer "Printed ... Test GM", 8 pages; Reception on In house and Guest ledger:
buttons greyed with the sentence; Housekeeping enabled for reception.

**Left open.** The ~45 lists marked "none yet" above (each is a column list and one `ExportButtons`, plus a
LIST_SCREENS line); Equipment register (its own `export` on `equipment` differs from `holds`); the
Guest ledger's and Cashier shift's client CSV are still open to anyone who may read them, unlike the new files.

---

## 2026-11-07 · Group reports: several properties in one report (D27-383 item 6)

Branch `worktree-agent-a06c4473ec734a6e0`, copy `.claude\worktrees\agent-a06c4473ec734a6e0`, on cp6 at `9f4f1532`.
The rate change across properties, the same item's second half, is in the inventory CHANGELOG.

**Asked for.** The owner's approved list (D27-383, `.local/hms-audit.html` Step 2), item 6, built under D27-396:
the main reports (Manager report, Monthly statistics, Money owed by age, room revenue and occupancy, the
restaurant's sales) for a chosen set of the properties a person may open, each property's line and a group
total, as screen, PDF and Excel; never a property's figures to somebody who may not open it; a total of like
with like only; a missing figure a dash and the total saying it is incomplete.

**Shipped.**
- `api/src/modules/reports/group.ts`: `GET /api/group/reports/:key?hotels=&asOn=|month=|from=` and the same as
  `.pdf`, `.xlsx`, `.csv` (the shared renderer). Five keys: `manager`, `monthly-statistics`, `room-revenue`,
  `dues-by-age`, `restaurant-sales`. Mounted at `/api` (no hotel in the address); roleGate `own`.
- **A property's line is its own report's.** Manager report, Money owed by age and Restaurant sales are read off
  the property's own document (`buildReport`, the row by its label); Monthly statistics and Room revenue and
  occupancy from the same `dailyFigures` + `figuresRow` (now exported from `builders/statistics.ts`, with `GRID`).
- **Who.** At every property named, the person's role there (a group administrator: the owner) must pass the
  one-property report's own read rule (`READ_RULES["GET /api/hotels/:code/reports/<key>"]`, `allows`): money owed
  is `invoice` view (D27-147), the rest `report`. A file asks `report` export too. One property that fails, and
  NOTHING comes back: the refusal names it. A property not worked at and one that does not exist read the same.
  A test hotel is refused (D27-296 (11)).
- `src/modules/reports/pages/GroupReports.tsx` at `/group-reports`, menu "Group reports" under Across properties
  (`nav.ts`; shown only to a role that reads reports at more than one real property: `groupHotels.ts`
  `hotelsWhere`, which the inventory's Group rate change uses too, through the front door). The report, its
  date, month or days, and the properties as ticks; drawn by `ReportView` inside `ReportShell`, which takes two
  new props: `heading` (the page's own) and `group` (never marked as a test hotel's).

**Decided under D27-396** (for the owner to review):
- **The total adds like with like:** money only over properties in one currency (a "Total, INR" each where there
  are two); tax only within one GST state (the GSTIN's first two digits, else the state): across states the
  total's Tax is a dash and a footnote names the states, because GST is filed per GSTIN - each property's line
  keeps its own; counts added; occupancy, ADR and RevPAR worked out again from the totals, never averaged.
  Because: adding INR to another currency, or one state's GST to another's, is a figure nobody files.
- **A figure missing at one property:** that figure's total is a dash, the row reads "Total - incomplete" and a
  footnote names who has none. Because: a partial sum looks like the whole group's (the stricter reading).
- **No date asked:** the earliest business date of the properties chosen. Because: no property is reported past
  its own day.
- **Nothing owed at a property is ₹0.00 on its line**, not a dash: its own report says nobody owed anything.
- **The Manager report's group form is its headline figures** (Today, PTD, YTD each: rooms, occupancy, ADR,
  RevPAR, room and extra charges, POS and total revenue, tax, payments), not its 70 lines a property: each
  property's own report keeps every line. Restaurant sales is the Manager report's POS Summary, every outlet.
- **No Email button** on a group report: the email routes are one property's (item 5). Added when asked.

**Frozen files touched:** `api/src/roleGate.ts` (four `own` rules: the two group report routes, the rate change's
GET and POST). The reports `document.ts` (both copies) widens `report` by `` `group-${string}` ``.

**Found, and fixed before merging.** A figure was read off the row whose `label` cell matched, and Money owed by age's
first column is `account`: every property owed money would have printed ₹0.00 (a nought defaulted). `off()` now reads
the section's own first column, and a Total owed not found is a dash; nought only where the property's own report has
no account. Found by reading, not by a failing test; the test on a property that is owed (GRP, 1,000 in 31-60 days,
equal bucket for bucket to its own report) was written after the fix.

**Proved.** `api/test/modules/reports/groupReports.test.ts`, 15 tests, through `.local/dbq.sh` + with-test-db.sh: with
`inventory/groupRates.test.ts` and `roleGate.test.ts` 3 files, 103 tests, exit 0 (15:18, 7 Nov; 14 of these then), and
after the fix above the two files again, 24 tests, exit 0 (15:40). It sees each refusal:
a GM at 5EL naming AGR (403, the sentence, no sections), a code that does not exist (the same words), the revenue
manager asking money owed (D27-147), a housekeeping role at one of two properties (named), a Viewer's download, an
empty `hotels`, an unknown key and `toString`. 5EL's Manager report line equals its own Manager report's Sold Room,
Room Charges, ADR and Tax on all three periods, its Monthly statistics line equals its own Total row cell for cell,
and the total adds Maharashtra's tax and dashes it across Maharashtra and Uttar Pradesh. `lineUp` alone: a figure
missing ("Total - incomplete: B has no Tax."), a rate missing an input, two currencies, two GST states. Both tsc clean.
**On screen** (API 8810, web 5190, own database `fidato_group` with Shimla and Agra from `docs/manual/shots/a16-group.sql`):
as the Owner, all five reports for three properties (the Manager report's three periods, Tax dashed in the Total with
the MH, UP, HP note; the occupancy chart; Money owed ₹0.00 a line), the PDF of the Manager report (landscape, one page,
every column); as the revenue manager (5EL and Shimla) only those two offered, Money owed by age "You read this report
at no property"; as a GM at one property, not in the menu and "This page is not part of your role"; at 375 px, no
sideways page.

Web: `npx vitest run` 237 files, 1580 tests, exit 0 (18:00), with `src/modules/reports/groupReports.test.ts` (5: who is
offered which properties, the two menu entries for the owner of two, a revenue manager over two, a Viewer, and not for
somebody at one) and `manual.test.ts`. Pictures A16-18 (the Manager report for three), A16-19 (Restaurant sales: four
figures a period, so the Tax column and its dashed totals are on the page) and A16-20 (the rate change) taken on
CDP 9411 after loading `docs/manual/shots/a16-group.sql`; manual built.
API, the full suite through dbq (17:32-18:40, beside the web suite): 253 files, 3,219 tests, 3 failed - the channel
manager's `suAvailability.test.ts` "a year" pair (timed out at 20 s) and `testHotels.test.ts`'s voucher text (empty) -
none in a file this work touches; the two files alone: 87 tests, exit 0. They failed under load only.

**Left open.** Nothing of this item.

## 2026-11-07 · Email any report, and reports on a schedule (D27-383 item 5)

Branch `worktree-agent-a0bf00ca95f207bdb`, copy `.claude\worktrees\agent-a0bf00ca95f207bdb`, on cp6 at `c12c58af`.

**Asked for.** The owner's approved list (D27-383, `.local/hms-audit.html` Step 2), item 5, built under D27-396:
an Email button on every report that makes a PDF or Excel (as on screen, typed or picked addresses, a note;
whoever may open the report; each send recorded), and scheduled reports per hotel (report, period, daily /
weekly / monthly, file, recipients; after that day's night audit in the daily emails' send; pause, edit, delete;
last send and result; a failed send on Connection health). Through the one sending path, never a second.

**Shipped.**
- `api/src/modules/reports/emails.ts`: `GET|POST /:code/reports/:key/email`, `GET|POST /:code/report-schedules`,
  `PUT|DELETE /:code/report-schedules/:id`, and `runScheduledReports`. Sends through `sending.ts` (kind
  `report`), one email and one `messages_sent` row per address: who (`sent_by`), what (`about_id`
  `<key>?<the report's file query>`, or `<schedule>/<day>/<address>`), to whom, when, sent or failed.
- Who emails: the report screen's own role-gate read rule (`READ_RULES` of `GET .../reports/<key>`), asked by
  the route, so an email is no way round the screen. Who schedules: owner, Admin, GM (`room_config` edit;
  `app.manages_hotel`, and a restrictive delete policy).
- `build.ts`: `ABOUT` (each report's title, the span of its question, whether it is of one supplier or account)
  and `periodOf`; a report key without a line does not compile. `documents.ts`: `readQuery`, the screen route's
  own checks, reused by the email.
- Migration 263 "scheduled reports" (268 in the helper's copy, renumbered at the merge): `report_schedules` (forced row security, shared policy name, audited on
  what people change, refused in a test hotel, class `never`), `app.report_schedules_due` (a definer: each
  completed audit of the last two days x each schedule not paused, saved before it, whose day it is x each
  address, not sent, under three tries, not a day already refused).
- The sweep: guest-messaging's `runReportEmails` calls `runScheduledReports` after the daily emails, same pass.
- Web: `components/EmailReport.tsx` in `ReportShell`'s new `email` slot (`DocumentReport` passes the same
  question its files are asked); `pages/ScheduledReports.tsx` in Settings, Messages (`reports.settings.ts`);
  `data/emails.ts`.
- `deploy/n8n/pms-send-crs.json`, Read the message: the `report` email. `roleGate.ts` and `testHotels.ts`: the
  new routes (a test hotel's email or schedule is refused 409).
- Manual: A11.2 (Email, picture A11-39), A7.6 (Reports on a schedule, A7-06, A7-07), A17 (named); built.

**Decided under D27-396** (the owner reviews later):
1. *An emailed report goes as on screen, even with a day still open*, and the email says which day the night
   audit has not closed, because every report screen opens on the business date (manual A11.2: "a report
   opened at noon is the day so far"); refusing would make the button useless on most reports. The "no open
   day" rule is the schedules'.
2. *A schedule never sends a period with a day not closed*: its period is worked out from the day the audit
   closed (always closed), a report of a whole month may only go for last month, Yearly statistics and the two
   statements (of one supplier, of one account) cannot be scheduled; the sweep asks again before it builds and
   refuses, writing the reason on the schedule, not on Connection health.
3. *Each scheduled report is its own email*, in the same sweep as the daily ones, not inside the daily email:
   that email's words are "daily reports - <date>", wrong for a week or a month.
4. *A report as on one day* (Manager, Night audit, Closing stock, Money owed by age...) *scheduled for a week or a
   month is as on the period's last day*; a report over days covers them all; the City ledger with zero
   balances left out, as its screen opens.
5. *Weekly on a day = after the night audit of that day*; *monthly dates 1 to 28*, so every month has it.
6. *The size limit is 9 MB of file*: n8n takes 16 MB a request (`N8N_PAYLOAD_SIZE_MAX`), base64 adds a third
   (the ID photos' figure, `routes/idPhotos.ts`). Refused with the size and the reason, never cut.
7. *The hotel's report recipients* = every address its daily report emails and schedules go to.
8. *A cancelled day run again does not send its scheduled reports twice* (the Corrected resend, D27-390, is the
   daily emails' only).
9. *Built as the person who saved the schedule while they run the hotel*, else whoever runs it, as the daily ones.

**Found.** Moving the screen route's checks into `readQuery` through a shell one-liner lost the backslash of
`\d` in the month and year patterns, so every `?month=` was refused; the existing reports tests caught it (17
failed) and it is fixed in its own commit. A lesson for MEMORY: write code with the Write or Edit tool, never
through `node -e` inside a shell string.

**Proved.** `api/test/modules/reports/emailReports.test.ts` 13/13 alone, seeing each refusal: not allowed to
open the report (revenue manager, City ledger: 403 and its sentence), a bad address, nobody to send to, a
paused schedule, a period holding a day not closed (the sweep: nothing sent, the reason on the row, not tried
again), a file over the limit, a receiver that refuses (502, written failed, on Connection health, tried
again). `workflows.test.ts` 35/35 (the `report` email: subject, note as text, facts table, open day, by
schedule). `db/tests/modules/reports.sql` (new): `db/tests/run.sh` all 1910 assertions, "scheduled reports"
18/0, exit 0. API `npm test` (after the fix below): 3080 of 3080 tests, 242 of 243 files, exit 1 - the one,
`inventory/unpriced.test.ts`, timed out in its 30 s setup under load and passes alone (exit 0). Web `npx vitest run` 1540 of 1541, exit 1: the one is `migrationNumbers.test.ts`, the gap 257-267
in this copy (268, now 263, is mine; the others are other helpers'), which the master's merge closes. Opened: the Email dialog on the Manager report (sent to a
stand-in receiver on this PC: two emails, PDF, note, open day), Scheduled reports (empty, added, paused); an
audit row for 6 Nov in this copy's database made the sweep send the three schedules (Manager as on 01/11,
Monthly statistics October 2026, the paused one not).

**Left open.**
- **The owner's n8n paste** (until then a `report` email is refused by n8n, shown as failed):
  `deploy/n8n/OWNER-STEPS.md` part 7. Where: the owner's PC, then the CRS's n8n in the browser - open
  `D:\fidato pms\.local\n8n\paste-7nov\read-the-message.js` (the master copies it from this copy's
  `.local\n8n\paste-7nov\`), Ctrl+A, Ctrl+C; workflow "PMS send · email and WhatsApp (CRS)", Read the message,
  Ctrl+A, Ctrl+V; check FROM, REPLY_TO, VOUCHER_TEMPLATE, OWN_TEMPLATE_READY; Save.
- Migration 268 (now 263) was one of 266-268, also given to the after-check-in helper (it has 266): the master renumbers at
  merge. It redefines `app.test_hotel_classes()` from 255's list; merge it with any later list.
- Who sent what is in `messages_sent`; no screen lists the report emails yet.

---

## 2026-11-06 · Money owed by age, statements, commission, GSTR-1, input tax credit, GST on advances (D27-383 items 2-4)

**Asked for.** The owner's approved list (D27-383, `.local/hms-audit.html` Step 2), items 2, 3 and 4, built
under D27-396 ("build all of them and I will take a look at it"). Reports and files only: nothing here
changes a bill, an invoice number or a payment.

**Shipped.** Six reports, each a `ReportDoc` (screen, Print, PDF, Excel, CSV through the shared renderer):

| Report | Key, screen | Read by |
|---|---|---|
| Money owed by age | `dues-by-age`, `/reports/dues-by-age` (`DuesByAgePage`) | Company accounts' readers: `invoice` view (roleGate MONEY_REPORT, D27-145) |
| Statement of account | `company-statement`, `/reports/company-statement?account=` (`CompanyStatementPage`) | the same |
| Commission owed | `commission`, `/reports/commission` (`CommissionPage`) | `commission` view: owner, Admin, GM, revenue manager, accountant, Viewer |
| GSTR-1 | `gstr-1`, `/reports/gstr-1` (`Gstr1Page`), and the file `GET /:code/reports/gstr-1.json?month=` | the GST sales register's (`report`); the file `report` export |
| Input tax credit | `input-tax-credit`, `/reports/input-tax-credit` | the supplier dues' four (`invoice` approve, D27-370) |
| GST on advances | `gst-advances`, `/reports/gst-advances` | `invoice` view (money taken, D27-147) |

- `builders/cityLedger.ts`: `duesByAge` and `companyStatement` read **the City ledger's own `cityLedgerMoves`**
  (which now also carries each line's booking, guest, method, reference and note for the statement; the
  summary adds up the same five columns as before). Total owed = the City ledger's Closing Balance; the
  statement's Closing balance = its Closing Balance for the account. A test holds both.
- `builders/commission.ts`, `builders/gst.ts` (GSTR-1 data, its ReportDoc and its JSON from ONE `gstr1Data`,
  so the screen and the file cannot differ; ITC; advances).
- Menu entries (search only) in `nav.ts`, cards in All reports (Money owed; Statutory), routes. Finance's
  Company accounts: a **Statement** link per account and a **Money owed by age** link (finance's
  `pages/Billing.tsx`). Finance's server door now exports `sacOf` (one line) so the HSN/SAC rule is not copied.
- ReportParams gains `account` (both copies of the type; documents.ts and the file route pass it).

**Decided under D27-396** (the owner reviews later; each the safest, simplest reading):

1. *Payments set against bills first in, first out.* A company payment names the account, never a bill, so
   oldest first is the only allocation the records allow. Age = days since the bill was sent ("Bill to
   company"), not since its due date; the company's credit days are shown beside it.
2. *A credit note does not move what an account owes.* The City ledger counts the bill sent to the account,
   not the invoice; a credit note cancels the invoice. Counting it would make Money owed and the statement
   disagree with the City ledger and Company accounts (D27-127, one figure for a company). The statement lists
   each credit note on the account's bills in its own section, not in the balance.
3. *"Paid ahead"* (payments beyond the bills) is shown below zero, so the total is the City ledger's.
4. *The statement names the account as the City ledger does* (its name), the list being the City ledger's own
   accounts.
5. *Commission:* D17-84 (the site's figure, else the % stamped on the booking, else "-"). **No setting or
   contract names the amount it is on, so room revenue before GST** (the stay's live room charges, the Manager
   report's Room Charges), discounts not taken off. A booking counts **in the window it checked out in, whole**.
   Only bookings from an OTA or travel-agent source, a travel-agent company, or with a rate or figure on record.
6. *The Manager report's Outstanding Commission stays "-"* (D17-75: until commission paid is recorded; D27-259:
   no payouts). Not re-decided.
7. *GSTR-1 B2C small includes the restaurant's bills paid at the outlet* (posSales' rule, by
   `app.pos_order_by_tax`): they are B2C supplies, and leaving them out understates the return. A B2C credit
   note is netted in B2C small (CDNUR is for B2C large and exports only). B2C large is always empty for a hotel
   (place of supply = the property, IGST Act s.12(3)); the ₹1,00,000 limit (Notification 12/2024-CT) is named.
8. *Each invoice's rate-wise lines are read from its folio as they stood when it was issued* (posted by then, not
   reversed by then), and checked against its stored totals; **a mismatch, an imported "tax" line, a line with
   no HSN/SAC or a GSTIN that is not the property's refuses the file**, with the reasons, and lists them on the
   screen. A file that does not match the invoices is worse than none.
9. *Table 13:* tax invoices and credit notes as two rows of the one series they share; a credit-noted invoice
   is not "cancelled"; restaurant bills: settled and NC issued, voided cancelled, closed-unpaid not a bill.
10. *Advances (Table 11) are their own report, not in the JSON* - the task's list for the file did not name them,
    and putting tax on deposits into a return is the CA's call.
11. *An advance* = money taken on a bill (not "Bill to company") before its first tax invoice; reported in the
    month received when no invoice is issued by that month's end (11A), adjusted in the invoice's month (11B);
    a refund before an invoice is "Given back". Treated as including its tax. Rate: the room rule at the
    booking's rate; not known (a function, a group's master, a free room) → **18%, CGST Rule 50 proviso**.
12. *ITC* from the Store's deliveries (`stock_movements` receipts; purchase orders land there), as marked; bar
    bills carry no GST. CGST/SGST vs IGST from the supplier's GSTIN on its record (name match), else a dash.

**Law followed** (checked 6 November 2026): GSTR-1 JSON of the GST Returns Offline Tool **3.2.2** (keys
`b2b`, `b2cl`, `b2cs`, `cdnr`, `cdnur`, `hsn.hsn_b2b` / `hsn.hsn_b2c`, `doc_issue`; Table 12 split B2B/B2C
and Table 13 mandatory from the May 2025 period, GSTN advisory of 1 May 2025; GSTN publishes no schema, so the
shape is the tool's as documented by Tally's and community notes). CGST Act s.13(2) (time of supply of
services); Notification 66/2017-CT (no GST on advances for goods only); CGST Rule 50 (receipt voucher, 18%
where the rate is not determinable), Rule 51 (refund voucher); s.16 and s.17(5) for ITC; Notification
12/2024-CT (B2CL ₹1,00,000).

**For the CA (the `.local/ca-lawyer-questions.md` list, kept here because this helper may not edit `.local`):**
- CA-1 Commission's basis: room revenue before GST, discounts not taken off? Or the booking amount the site
  quotes (incl. GST, or after discount)? The site's GST on its commission (RCM or ITC) and TCS (s.52) / TDS
  (194-O) are not in the report.
- CA-2 Credit notes share the tax invoice series (`app.next_invoice_number`): acceptable for Table 13, or a
  series of their own (a finance change)?
- CA-3 Is a credit-noted invoice "cancelled" in Table 13?
- CA-4 Advances: is a pre-arrival deposit an advance for GST (s.13(2)) in every case? How to report a refund
  of an advance (Table 11B or an amendment)? Should Table 11 go in the JSON file?
- CA-5 The HSN `desc` is left empty in the file for the offline tool's HSN master to fill: acceptable?
- CA-6 ITC: confirm against GSTR-2B; blocked credits (s.17(5)) - rooms at ₹7,500 or less and restaurant
  service at 5% are without ITC since 22 September 2025, food and beverages blocked.
- CA-7 Owner's allowance bills (D27-366) are counted as restaurant sales in B2C small, as the day book counts them.

**Found.** REP-21 (DEFECTS.md): the GST sales register lists only tax invoices, so the restaurant's bills paid
at the outlet are in no GST report but the new GSTR-1. Not changed here.

**Proved.** `api/test/modules/reports/receivablesAndGst.test.ts`, 16 tests, its own property RGT: ageing by
hand (500 / 1,500; paid ahead -200) equal to the City ledger's closing; the statement's running balance
1,000 → 3,000 → 3,500 → 2,000 and its credit note listed, not counted; commission 300 + 123.45 + 50, one dash;
GSTR-1 B2B by rate, 9B, B2C small netted, HSN apart, the JSON's keys and values, Table 13 counts; the file
refused for an invoice that no longer adds up; ITC split CGST/SGST and a dash; advances 11A in July, 11B in
August. Refusals: the revenue manager on money owed (screen and file), reception and the hotel manager on
commission, reception on the GSTR-1 file, the hotel manager on ITC (screen and file). **Three guards broken
and seen to fail:** first-in-first-out reversed (ageing test red), the commission read opened to `report`
(refusal test red), the GSTR-1 add-up check disabled (file test red); all put back.
Gates, run here on 6 November: `npx tsc -b --force` exit 0, no output; `cd api && npx tsc --noEmit` exit 0;
`npx vitest run` exit 0 (231 files, 1,540 tests, the manual guard included); the API files this work touches
(`npm test -- modules/reports modules/finance modules/accounting modules/purchasing reportFiles reportColumns
reportCsv testHotels suAvailability`) exit 0, 51 files, 450 tests. The full `cd api && npm test` was stopped
at 32 of 242 files (about a file a minute on the shared PC): `roleGate.test.ts` and this file had passed in it;
`admin/testHotels` (a voucher PDF's text) and `channel-manager/suAvailability` (154 s) failed in it under load
and pass alone. The master's full run after merging is the proof.

**Left open.** The owner reviews the twelve decisions above; the CA answers CA-1 to CA-7. Not done: commission
on cancellation charges; a statement for several hotels at once (item 6 of the list); emailing a statement.

**Frozen files touched** (the master's): `api/src/roleGate.ts` (7 read rules), `api/src/routes/reportFiles.ts`
(the lists for the new money, dues and commission reports; the `account` parameter).

---

## 2026-11-02 · The Manager report with a year in it (D27-387, the load test)

**Found.** `figures.ts`'s NIGHTS left `bd` to the planner, which folded `app.business_date` into booked_nights and asked it once per night of the window: 2,042 times, 1.7 s of the report's 2.4 s at a hotel with a year of stays, growing as the financial year fills. `app.sellable_rooms` was asked twice a day for available and blocked.

**Shipped.** `bd as materialized`, asked once; `sellable_rooms` once a day through a lateral, and not before the property traded, as before. Everything built on dailyFigures gains: Manager, the statistics reports, the Dashboard.

**Proved.** Release 17 and this code side by side on one database with three years at 5EL and LT001: 72 reports (Manager, Daily, Monthly and Yearly statistics; 3 hotels; 6 dates) byte for byte the same, 0 differ. Manager at 5EL 3.6 s to 0.9 s; the 72 together 72.4 s to 45.4 s. The 78 report tests pass. No test guards the speed itself.

**Left open.** At a hotel with a busy restaurant the report stays about 2 s: `app.pos_order_by_tax` is asked once per bill of the financial year (0.7 s at 21,000 bills) and the categories read 0.4 s. It resets each April. A version of that function over many bills at once would take a migration.

---

## 2026-10-29 · Consumption: NC bills at MRP (D27-373)

**Asked for** The owner: NC bills valued at MRP in the stock, never in sales or tax.
**Shipped** The Consumption report's last section, "Given free (NC), at MRP" (`builders/stock.ts`, from the POS door's `noChargeAtMrp`): outlet, dish, quantity, MRP, value; a dish with no MRP a dash, left out of the total and counted in the note. The root `CHANGELOG.md` has the whole piece.
**Proved** `api/test/modules/pos/dishMrp.test.ts`: the section by hand (270, two lacking) and the Day book's restaurant sales the paid bill alone.
**Left open** Whether the MRP should be the bill's day's rather than today's (the owner's question).

## 2026-10-28 · The GST sales register's B2B / B2C Type (the owner's D27-372)

**Shipped:** `GET /reports/gst-sales` returns `type` per row: **B2B** when the
invoice carries a recipient GSTIN, else **B2C**; a credit note takes its
invoice's (joined on `credits_id`). The screen has a **Type** column after
GSTIN; the CSV a "Type" column after "Recipient GSTIN". Print (the PDF) is the
screen. Issued invoices untouched.

**Proved:** API `guestCompany.test.ts`: a GSTIN invoice B2B, its credit note
B2B, an invoice with no GSTIN B2C - both failed with `type` removed. Screen:
`gstSalesType.test.tsx` 1/1, failed with the cell removed.

**Left open:** the credit note copies its invoice's GSTIN at issue, so "its
invoice's type" and "its own" cannot differ today; the join keeps it right if
that ever changes. Picture A11-15 to retake.

---

## 2026-10-27 · The Petty cash report (the owner's D27-370), a helper's lane

**Shipped** `api/src/modules/reports/builders/pettyCash.ts`, key `petty-cash` (screen, PDF, Excel and CSV from one document): every expense from the restaurant's tins and the front desk's drawers, by day (date, where, category, what for, amount, recorded by, approval, photo; a total per day and in all) and by category (expenses, Counted, Waiting for a yes, Refused). Totals count what the drawer counts, `app.cash_expense_counts` (D27-242). From the 1st of the month to the business date, or the days chosen (`PettyCashPage` in `pages/Ledgers.tsx`). Read as Cashier shift is: roleGate `MONEY_REPORT`, the file route's `MONEY_REPORTS`, the menu's `seesMoney` - not the revenue manager. All reports lists it under Money owed. Manual A11.6, picture plan A11-25.

**Proved** `api/test/modules/finance/pettyCash.test.ts` (rows, totals, refused to the revenue manager on screen and as a file), `src/modules/reports/pettyCash.test.tsx`.

---
## 2026-10-28 · The Voids report (the owner's D27-370)

Branch `worktree-agent-a2db7e340a555ebc7`, copy `.claude\worktrees\agent-a2db7e340a555ebc7`, on cp6 at `dc06985a`.
**Asked for:** one report of every voided paid bill, order closed unpaid and struck dish, per outlet and day: what, how much, who, when, why; on screen, as a PDF and Excel; who reads it not decided.
**Shipped:** `api/src/modules/reports/builders/voids.ts` (key `voids`, over `from` to `asOn`; one query over `pos_orders` void and abandoned and `pos_order_lines` voided, names through `app.hotel_people`, the waiter who asked from `pos_requests`; a Totals section by outlet and day with each outlet's total and the total of all outlets, by kind, then every one listed), the key in `document.ts` (both copies) and `build.ts`, the rule in `roleGate.ts` (`REPORTS`), `pages/Voids.tsx` (From and To), its menu entry (search only), route and a card in All reports; manual A11.4 (Voids), the tables in A11.1, A11.2 and A11.10, the plan of picture A11-25 (to be taken), `manual.html` rebuilt; `MODULE.md`. No migration; no change to the till.
**Found:** an order closed unpaid records the reason only (`pos_orders.abandoned_reason`): not who closed it, not when. The report prints "-" for both and says so; nothing was added (a question for the owner). A dish struck before the kitchen had it may have no reason. A voided bill's and an unpaid order's amount has GST; a struck dish's (the till's own `value`, as Close restaurant day shows it) does not, so the three are never added. `OF` in `to_char` gives "+00" in a UTC session, which JavaScript cannot read: the moment is sent as UTC with a Z (the Night audit report's "Entered On" uses `OF`; not touched).
**Proved:** `api/test/modules/reports/voidsReport.test.ts`, 10 of 10 (each kind made through the till's routes, the rows and totals read back, the refusal of a waiter on the screen's route and the PDF's, the three files, an empty range); `src/modules/reports/voids.test.tsx`, 3 of 3. Each guard failed when its code was taken out and passed when put back: the rule given to `TILL_READ` (the waiter's refusal failed); `'abandoned'` misspelt (3 failed); `l.voided and` removed (2 failed); `'void'` misspelt (3 failed); the menu entry's `canSee: () => true` (2 failed).
**Left open:** the questions in the report to the master (who reads it; who and when of an order closed unpaid; NC bills; strikes before the kitchen; GST; the front desk). Picture A11-25 is to be taken.

---
## 2026-10-28 · Supplier dues report (the owner's D27-370; the purchasing helper)

**Shipped:** `supplier-dues` in `REPORT_KEYS` (both copies of the type), its builder `api/src/modules/reports/builders/supplierDues.ts` (owed on the as-on date, a band per supplier, its bills with days overdue and its total, the total owed; the payments made from `from` to the as-on date with how, reference and who recorded it), `build.ts`; the screen `SupplierDuesPage` (`pages/Ledgers.tsx`, owed on the business date, paid from the 1st of its month), its route, its menu entry (search only) and its card in All reports under Money owed. Read by the owner, an Admin, the GM and the accountant: roleGate `SUPPLIER_DUES` (`approve` on `invoice`), and `routes/reportFiles.ts` asks the same for the PDF, .xlsx and CSV. **Proved:** `api/test/modules/purchasing/supplierDues.test.ts` (the rows, the hotel manager and the Inventory Manager refused on screen and as a file). **Touches the master's:** `api/src/roleGate.ts`, `api/src/routes/reportFiles.ts`.

## 2026-10-26 · The Dashboard's chart row (the owner's D27-217 to D27-219 and D27-365; the render of 30 September)

Branch `worktree-agent-a011853c140d93183`, copy `.claude\worktrees\agent-a011853c140d93183`.
**Asked for:** charts 1 to 4 of `docs/briefs/dashboard-charts.md`, with the owner's seven answers all as recommended: (1) the new words "Occupancy by day", "Revenue" with "Without tax", "Last 14 days"; (2) a half-strength blue for nights ahead, one new colour; (3) a night with no room sold leaves a gap in the Average rate line; (4) Revenue leads with the month so far, today a row under it; (5) navy and grey split bars; (6) the chart shows the calendar month; (7) under 1440 px Occupancy takes its own row.
**Shipped:** `pages/Dashboard.tsx`. A new row under Occupancy and the three figures: **Occupancy by day** (Recharts, the one chart that needs axes; no animation; a bar a night, `info` so far and `info-ahead` after the business date, weekend wash, today's number in a navy pill and today's share written above its bar, a key only when both blues are drawn, a tooltip and the arrow keys for every other night) beside **Revenue** (the Manager report's Revenue Summary without tax: the month so far, a navy-and-grey split bar of room, extras and each restaurant, each part's share and amount, then Today and Year so far). **Last 14 days** is a row in each of Average rate, RevPAR and Room revenue (plain SVG, a gap where the report holds no figure, the end dot navy; on a phone each figure is a block of three level columns). **Collected today** has a split bar under its methods (desktop: inside the third line of the levelled columns; phone: a row of its own). One more read: the Monthly statistics report for the business date's month, and the month before while the 14 days cross a month start; no server change. `src/styles/theme.css`: `--color-info-ahead: #95b6d8`. `DESIGN.md`: the colour and a "Charts" section (the rules of § 7 of the brief). Manual: chapter A1.2 and the plans of pictures A1-2 and A1-3; `manual.html` rebuilt.
**Answer 7 was already in the build:** the 2 October build (D27-243) had put Occupancy on its own row under 1440 (REP-16, fixed 3 October); this work keeps it and puts the chart row at 8 + 4 columns from 1440 and 7 + 5 from 1280, one under the other below that.
**Found:**
- `xl:col-span-7 min-[1440px]:col-span-8` together left the chart at 7 columns on a 1440 screen: Tailwind put the theme's `xl` after the arbitrary `min-[1440px]`. Seen on screen (7 + 5 at 1440). Both are arbitrary now (`min-[1280px]` and `min-[1440px]`). Use one kind of breakpoint when two must stack.
- The bar's `background` in Recharts 3.10 is the bar's own width, not the night's band, so a weekend wash drawn from it was a sliver. The band is the plot area's width over the nights (`usePlotArea`).
- The brief's gap rule has a second case the render did not draw: a night with a single sold night between two unsold ones. The render's line drops it; this one draws it as a dot (a zero-length stroke, round cap).
- REP-20 (new, open): at 640 to about 690 wide the three figure tiles still break "Month so far" / "Year so far" onto two lines. Not caused by this work.
**Proved:** `src/modules/reports/dashboard.test.tsx`, 26 of 26 (12 new, "D27-365"): the gap (seen failing first: with the gap removed three of them failed), the month leading Revenue, the shares and the bar's label, the split bar under Collected today, the two month reads, the failed read, and the classes that make the layout switch at 1280 and 1440. In the browser pane on the local demo (5 Elements, 11 October), API on 8787, 1440 / 1366 / 1280 / 1024 / 800 / 768 / 700 / 640 / 390 / 375 wide: no sideways scroll; text on the type ladder (12, 14, 16, 20, 24); "Last 14 days", "Month so far" and "Year so far" at one top in the three tiles from 700 up and in each phone block; Occupancy beside the tiles only at 1440; chart 747px + Revenue 367px at 1440 (8 + 4), 609 + 431 at 1366 and 559 + 396 at 1280 (7 + 5); the Average rate line broke at 5 and 6 October ("No rooms were sold"); the keyboard moved the tooltip night by night; the spark tooltip read a day and a gap. The pane showed pictures too small to judge by eye (its width was about 150 px), so the look was judged from measured rectangles, not from a picture.
**Left open:** the questions in the report to the master (the fourth and later colours of a split bar; a second restaurant; "Nights ahead" and "Occupancy by day" both show the coming nights; the pictures to retake are A1-2 and A1-3). `.claude/skills/fidato-design` is not in the repository (untracked), so its chart rules are not added; the text to add is DESIGN.md's "Charts".

---

## 2026-10-14 · The Dashboard's Arrivals tile leaves out a voided booking (the owner's D27-326 (1))

`pages/Dashboard.tsx`: today's arrivals filtered `!== "cancelled"`, so a voided booking (the API's `void`, not in `StayStatus`) was counted - as checked in, not being `due-in`. It asks front desk's `isCancelledOrVoid` now (front desk's FD-33). `dashboard.test.tsx` "D27-326 (1)": the tile with a voided arrival added read "8" for 7 on the old code; the same as without it after (14 of 14 in the file).

## 2026-10-14 · No decision codes in the stock reports' cost note (the owner's D27-319 (1))

`api/src/modules/reports/builders/stock.ts`, `COST_NOTE` (the footnote of the stock reports, on screen and in their files): "... at its running average at the moment (D27-238, D27-242)." ends at "the moment." **Proved:** no test asserted the old words; `test/modules/reports/stockReports.test.ts` re-run in the session's API run (front desk's entry).

## 2026-10-14 · A refund is money out, in every report (D27-315 Part B; finance's Lane B)

**Asked for:** the lane brief: before a refund exists, every report agrees on what the `refund` category means - one sign, money out.
**Shipped:** a refund line is positive (it takes a credit back to ₹0) and is counted with the payments. `builders/manager.ts`: Payment by way is net of refunds by the way they went back; Settlement by Guest is net of refunds; a refund is no longer a "posted" bucket nor in Charge Posted to Guest Ledger (the footnote says so). `builders/nightAudit.ts`: Receipt - Detail lists a refund negative under its way with "Refund: why (reference)"; the summaries by user and way are therefore net; Daily Sales never counts a refund (Adjustment stays 0); Checked Out's column is named "Refund". `figures.ts`: receipts net of refunds. `reports.ts`: the cashier report counts a refund negative for whoever gave it; the account ledger's credit includes refunds, its debit never.
**Proved:** `api/test/modules/finance/refunds.test.ts` - after ₹19,000 cash, ₹2,000 UPI and ₹3,000 transfer given back, the Manager report, the Night audit report's summary by way and the cashier report each move by exactly -19,000 / -2,000 / -3,000; Settlement by Guest -24,000; Guest Ledger closing +24,000; the bill leaves the Folios list.
**Left open:** no refund line existed anywhere before this (nothing posted the category), so no past figure changes - unless the live database holds `refund` lines from an import; not checked (a read on live is the master's to ask for).

## 2026-10-14 · The Dashboard reads only its day's bookings (the owner's D27-316 (1); front desk's entry has the whole session)

**Shipped:** `pages/Dashboard.tsx` - today's work reads the day's board (`fetchStays(code, date, date, true)`), keyed by the date, instead of every booking; the one-day board (front desk's `getStayView`) reads its day too (REP-19).
**Measured** (`fidato_d316`): the board and today's work 11.7-12.4 s → 0.40-0.58 s; the figures equal from both reads on 8, 9, 10 October and 20 September.
**Proved:** `dashboard.test.tsx` "asks for the day's board, never every booking" failed on the old page (3 reads of every booking) and passes. On screen: 16 arrivals (1 to come), Due out 5 · 3 left · ₹11,705, In house 13.

## 2026-10-12 · The statistics follow the hotel's two switches (D27-307 (1))

Branch `worktree-agent-a47b6fc0afff69b37` (from cp6 9c55050e), copy `.claude\worktrees\agent-a47b6fc0afff69b37`.
**Asked for:** the owner's D27-307 (1): Monthly occupancy, Monthly statistics and Yearly statistics follow "A complimentary room counts as sold" and "A day use counts as half a room sold" through the shared figure, as the Manager report does; Night Sold and Complimentary stay separate columns; the footnote follows the switches.
**Shipped:** `figures.ts`: the switches are read by `soldRule()` (moved out of `dailyFigures()`, which still makes `sold` from it; no second definition). `builders/statistics.ts`: Occ %, ADR and the occupancy chart divide by `dailyFigures().sold` instead of adding paying and complimentary themselves; Night Sold (paying) and Complimentary print as before; the first footnote of all three reports now says how the switches stand, e.g. "Occupancy and ADR count rooms sold as this hotel's switches say (Settings, Front desk rules): a complimentary room counts as sold; a day use is not counted." Rev Par is unchanged (room charges over available rooms).
**Proved:** `api/test/modules/reports/statisticsSwitches.test.ts` (2 tests: the figures, the footnote), seen failing on the old code first: switch off read occupancy 50 and ADR 1,500 where 25 and 3,000 were due, and the footnote was fixed text; the defaults' figures passed on the old code too (the numbers do not move at the defaults). New code, through `.local/dbq.sh` + with-test-db.sh on 213 migrations: `test/modules/reports` + `test/reportFiles` 7 files, 64 tests, all pass. `bash scripts/gates.sh d27-307-stats quick`: web types 0, api types 0, strip 0; web tests 7 failed of 1,235, every one a 10-23 s timeout in another service's screen (accounting, connections health, CRS, finance bill controls, leads, reputation, new booking) - those 7 files alone: 47 of 47 pass. No web file changed.
**On screen** (a scratch copy of the demo, `fidato_sws`, dropped after; API 8831, web 5331; owner): 5EL, 9 Oct 2026 (13 paying, 1 complimentary, 2 day uses, 17 rooms). Defaults: Monthly statistics 9 Fri Occ 82.35%, ADR ₹3,473.49, the bar 82.35 - as before. Complimentary switched off on Front desk rules: 76.47%, ₹3,740.68, both bars 76.47, October 13.47% on Monthly and Yearly, every footnote "does not count as sold". Complimentary on and day use half on: 88.24%, ₹3,241.93, both bars 88.24, October 13.85%; the Manager report as on 9 Oct read the same (Sold Room 15, 88.24%, ₹3,241.93). Night Sold stayed 13 and Complimentary 1 throughout.
**Left open:** `src/lib/glossary.ts` (core) still says "A complimentary room counts as sold" for occupancy and ADR whatever the switch says; the switch's own description on Front desk rules says "On, as the owner's eZee reports count it." while it is off (front desk's). The manual's lines (chapters A11, A17, B3 on `manual-rest`) are listed for the master.

---

## 2026-10-12 · The figures of another property, and one rounding (D27-308 (1a), (1c)) - the admin helper's

**Asked for:** the owner's D27-308: another property's page reads its own business date, not the selected property's; month RevPAR worked out one way everywhere (₹559 in All properties' panel, ₹560 in the row).
**Shipped:** `data/statistics.ts`: `getPeriodStatistics(code)` and `getTodaySnapshot(code)` send no date unless given one, so the route answers on that property's own day and month (REP-17); callers that pass dates (All properties, revenue management's pace) are unchanged. `api/src/modules/reports/statistics.ts`: `/statistics/period` returns `adr` and `revpar` exact, not rounded to the paisa, so a screen rounds once (REP-18).
**Proved:** the web half in admin's `propertiesD27308.test.tsx` (failed first: `?date=2026-08-25` asked). `api/test/modules/reports/periodRates.test.ts` (new): against the old route it failed, "expected 3884.54 to be 3884.5426114649676" (run on the helper's scratch copy of the demo), and passes against the new one. On screen: 5EL's month on All properties came back `revpar: 598.712…`, printed ₹599.
**Left open:** All properties shows ₹0 RevPAR (row and panel) for a property with rooms and nothing sold, where the property page now shows a dash - a question for the owner (the master's report).

## 2026-10-05 · The City ledger's moves are the report's own again (D27-279 (6))

The credit limit counts the whole group now, through `app.company_owes` (migration 203), so `cityLedgerMoves` left the front door and is the report's own. Its comment names 203 as its twin: one meaning written twice, kept together.

## 2026-10-04 · The City ledger's moves, opened for the credit limit (D27-275 part 5)

`builders/cityLedger.ts`: the transfers, payments and moves the report sums are `cityLedgerMoves(hotel, to)` now, exported from the front door, so finance's credit limit sums one company's moves rather than a second calculation. The report's query is otherwise unchanged. **Proved:** the report's own tests in the API run of this session.

## 2026-10-03 · The Dashboard as sketched: today's work leads; All properties for the owner (D27-243) - the design lane's

Branch `design/dashboard-2oct` (from cp6 8c2860a7; 2493407c and 76f38f2a merged in), copy `.claude\worktrees\competent-leakey-110512`. Reports co-claimed BY FILE with the stock lane (the master's Q1, option B): Dashboard.tsx, AllProperties.tsx, Statistics builder, DEFECTS.md, dueOut.ts and its test, one line each in nav.ts, routes.tsx, the api index.ts and roleGate.ts. Screens read-only on the master's API (8787, `fidato`) from web 5391.
**Asked for:** the owner's D27-243: build the sketch of 2 October (`.local\screenshots\2026-10-02-dashboard-sketch\`): today's four tiles lead and open their lists, replacing Today's run and the small counts; colours by what staff must do; "ARR" on screens; Nights ahead on the Dashboard and the month's chart on Monthly statistics; Occupancy on its own row under 1440 px (REP-16); the Due out tile shows what departing guests still owe, to whoever sees money; "All properties" for the owner, replacing the table at the Dashboard's foot; last year only where there was one, saying how many; the business-date-behind line on the front desk's rule. Real figures only.
**Shipped:**
- `pages/Dashboard.tsx`: `WorkTile` (Arrivals, Due out, In house, Needs cleaning; `data-state` now/due/done/none: orange act now - someone leaving owes; yellow due today; green done; white nothing to do). Counts from the stays list and the Rooms board's counts, as Today's run counted them. "Average rate (ARR)". `NightsAhead`: tonight + 13 from GET /statistics/daily, the Calendar footer's rounding, a dash for a night with no figures, tonight navy, weekends washed, each opens the Calendar; on a phone it scrolls inside its card. Occupancy `min-[1440px]:col-span-5`. The house keeps its strip ("18 rooms · 9 empty · 1 out of service"). `CardTitle` puts its note under the heading on a phone. Today's run, `CountTile` and `EveryHotel` removed.
- `GET /api/hotels/:code/due-out` (`api/src/modules/reports/dueOut.ts`): who leaves on the business date and has not, how many owe on their own bills (the night audit's half-rupee rule), how much (finance's `folioBalance`). roleGate `MONEY_REPORT` (`invoice`, D27-147: not the revenue manager); the web asks only when `can(role, "view", "invoice")` (`data/dueOut.ts`).
- Monthly statistics carries the month's occupancy chart: `occupancyChart()` in `builders/statistics.ts`, shared with Monthly occupancy.
- `pages/AllProperties.tsx`, `/all-properties`, Across properties, for who may add a property (`can(role, "create", "hotel")`): the group in navy (today, month so far, month last year; "Last year: n of m properties"), "Needs you" (business date behind first, on the front desk's rule - `daysBehind()` now exported from `BusinessDateBehind.tsx`, its own words - then each property's bell notices that ask for action), a row per property (a card on a phone).
- Core, approved by the master: the glossary's `adr` term reads "Average rate (ARR)" (its (i) matched the label).
**Found:** (1) The app keeps one query cache for every test in a file, so a read made by an earlier render is never asked again: the due-out and nights tests render the page alone with a fresh client. (2) "Needs cleaning" needs 156px of label where a phone tile has 134: its arrow ran 8px past the tile until it moved to the tile's edge. (3) On the master's API (cp6) the new route answers 404, so the tile shows its fallback, "3 still to leave", until this merges; read from the open bills, it will then say "3 owe ₹11,495" (rooms 204, 201, 202) in orange.
**Proved:** web `dashboard.test.tsx` 9 (all failed on the old Dashboard first; the business-date line failed before its code), `reports.test.tsx` 5 (the own-day test moved to All properties), with reports, the shell, navigation, the front desk's banner test, primaryAction and boundaries: 11 files, 84 tests. API through `.local/dbq.sh` + with-test-db.sh: 3 files, 106 tests on 186 migrations (`dueOut.test.ts` 3, failed first; reports 31; roleGate 72). Both tsc clean. REP-16 measured (DEFECTS.md).
**On screen** (`.local\screenshots\2026-10-02-dashboard-build\`): owner at 1280 (tiles level, Occupancy 966px on its own row, figure tiles 314px, every row 21px), 1366 (343px), 1440 (211px beside Occupancy, amounts on one top), 375 (no size off the ladder, nothing sideways, labels whole, notes on two lines, 4 nights whole and a fifth peeking); All properties at 1280 and 375 (its figures equal the Dashboard's; "Last year: 0 of 1 properties"; the business-date line first). GM and reception: the Dashboard's tiles; All properties not in their menu, and its address refuses them.
**Left open:** "Needs you" colours every bell notice that asks for action orange; a notice that is due today rather than late (an arrival still to come) is orange too until the bell says which is which. The reports MODULE.md does not yet describe the tiles and All properties (left for the stock lane's merge to settle first).

---

## 2026-10-02 · The Store's reports on migration 180: costs at their moment, GST, expiry, departments, breakage (D27-242)

Branch `reports/stock-3a-2oct`, after merging cp6 f6eee640 (8a1d3964) and
7a074245.

**Asked for:** the master: wire the stores lane's 180 - `stock_movement_costs`,
`food_cost_basis` 'before_gst' (the owner's D27-242), outlet sales, crockery,
department as free text; and swap the Store's copy of the menu for this
service's exports.

**Shipped:** `builders/stock.ts` values every movement with
`app.stock_movement_costs` (the weighted average of deliveries is gone).
Closing stock adds "Near expiry" (30 days, or past, while still held).
Movement by day adds Broken. Consumption adds till sales and the food cost
per outlet, both before GST, to readers holding `report` only, and "Per
department" ("(not said)" last). Wastage and breakage are two sections; a
breakage names who broke it. Count differences read `stock_count_lines`, with
"Last counted". Dead stock counts a breakage as out. Supplier spend adds GST
and GST claimable. `STOCK_REPORT_LINKS` joins `mayReadStockReports` and
`STOCK_REPORTS_PATH` in `@/modules/reports` for the Store's Reports menu. The
Store's own files are back as cp6 has them: the master swaps its copy at
merge (their word of 2 Oct, after 2a8f924b had swapped it; that commit's
stores half can be cherry-picked).

**Found:** the test run sat in the DB queue behind another lane and loaded
the new builder, so it never ran red against the old one. The old builder has
none of the sections the new test asserts (`expiry`, `departments`,
`breakage`, `last`), so it could not have passed.

**Proved:** stockReports 11; tsc 0 (api and web); strip-check 193; web
reports, stores, navigation, src/test (11 files, 64) and primaryAction.

**Left open:** nothing of the 180 wiring.

---

## 2026-10-02 · The Store and equipment reports (phase 3A; D27-238, D27-240)

Branch `reports/stock-3a-2oct` (from cp6 3336a219), copy
`.claudeworktreeslaughing-jepsen-2b2ea7`, database `fidato_s41`, API 8891, web 5291.

**Asked for:** phase 3A of docs/STOCK-AND-EQUIPMENT-PLAN.md, planned first;
the owner's answers D27-240 (R-1 readers, R-2 costs as recorded, R-3 dead
means nothing went out, R-4 days of cover at the last 7 days' use).

**Shipped:** nine builders (`builders/stock.ts`, `builders/equipment.ts`)
and their keys, routes, read rules (`STORE_REPORTS`), downloads
(`reportFiles.ts` `STORE_EXPORTERS`, the master's T-2), pages
(`pages/Store.tsx`), menu entries and the "Store and equipment" group in
All reports.

**Found:** two labels too long for the sidebar and an order taken by the
accounting export (navigation.test caught both; renamed "Closing stock" and
"Supplier spend", orders 150-230).

**Proved:** see the root report of 2 Oct to the master: stockReports.test
(9) failed first and passes; roleGate, reportFiles, reports; web reports,
navigation, src/test and primaryAction; screens.

**Then (resumed, 2 Oct):** `STOCK_REPORTS_PATH` ("/reports/store", a "Store
reports" page with the nine, open to the Inventory Manager, who cannot open All
reports) and `mayReadStockReports(role)` exported from `@/modules/reports` for the
Store page's button (storeReports.test failed first, passes). Proved after the
commit: stockReports 9, roleGate 70, reportFiles 15, reports 31 (API, one file at
a time); tsc 0; web reports and navigation. The earlier "no tests" failure was a
crashed worker under memory pressure (the same crash hit web runs that day; the
file passes alone). Screens on fidato_s41 at 179 with a few items received,
issued, wasted and counted through the Store's own API: all nine as the Owner,
figures checked by hand; Store reports as the Inventory Manager, All reports
refused to them.

**Left open:** the stores lane's columns (their 183, not on cp6 yet; marked
STORES LANE in the builders).

---

## 2026-10-02 · The City ledger counts what companies paid (the owner's D27-239) - the cash lane's

**Asked for:** the master, with the owner's answer: Opening, Credit and Closing
in the City ledger from recorded company payments; Opening counts all history.
**Shipped:** `cityLedger.ts`: Opening is everything sent less everything paid
before the period, Credit is finance's `company_payments` by the day received,
Closing is Opening + Debit - Credit. `manager.ts`'s City Ledger section:
Opening Balance and Closing Balance (today), Payment Received (today, month,
year). `reports.test.ts`'s City ledger case follows the new Closing.
**Proved:** finance's `companyPayments.test.ts` (ledger and Manager lines);
`test/modules/reports`: 3 files, 33 tests, passed.
**Left open:** Outstanding Commission stays "not held".

---

## 2026-09-29 · A night not charged yet at a property with no room GST rule: its tax unknown, not a 500 (D27-173) - the leads lane's

**Asked for:** the master, after the leads lane found it: `NIGHTS`' booked
nights priced their tax with `app.gst_rate`, which raises where a property has
no room GST rule (a new one has none, D22-9, and it can take bookings). Every
reader of `NIGHTS` - the Dashboard, the Manager report, Statistics, the Night
audit report, the accounting day book, marketing's numbers - answered
"Something went wrong" for such a property.
**Shipped:** `figures.ts`: booked nights' tax through `app.gst_rate_or_null`;
the rent unchanged. A day's room tax is null when any night that day has an
unknown tax (not the others' sum); `DayFigures.roomTax` and `StayNight.tax` are
`number | null`; `sumDays` carries the null. Dashes, never 0: the Manager report
(room tax and everything it adds into: SGST, CGST, total tax, revenue with tax,
transfer to the guest ledger), Statistics (tax), the Night audit report (the
stay's tax and rent with tax, Room Sales' tax, the tax and sales totals).
Posting a charge still refuses without a rule: night-audit and front-desk
operations untouched.
**Proved:** `api/test/modules/reports/nightsNoRoomRule.test.ts`: a new property,
a future booking, no room rule: `dailyFigures` answers 2,500 a night with a null
tax and `sumDays` a null; with a 12% rule, 300 a night. Run results: the leads
lane's CHANGELOG.
**Left open:** nothing here.
## 2026-09-28 · Fix round F (QA leftovers, D27-149), part B: the owner's answers to RP-1 and RP-2 (D27-151, D27-152)

**Shipped:** `DocumentReport.tsx`: the Manager report is read afresh each time it opens (staleTime 0, refetch on mount), as the Dashboard's copy is - kept for the session it showed a booking voided since as still sold (D27-151; the Calendar and rate screens follow in part D). `builders/manager.ts`: under the City ledger, "Opening, Payment received and Closing need a company's payment, which this system does not record yet." (D27-152; the dashes stay, D17-74).

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149): the Manager report's two ledger figures, its complimentary rows, the cashier's name, the lodging tax line

**Asked for:** QA RP-3 to RP-6 (`docs/qa/qa-2026-09-28.md`). Branch `fix/leftovers-28sep`, copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:**
- RP-3: a footnote under the Manager report saying why "Transfer Charges to Guest Ledger" (the day's revenue with tax, each night on its night, tonight at the booking's rate until posted) and "Charge Posted to Guest Ledger" (what was posted to the bills that day, a stay posted on arrival counted whole, refunds in) differ. No figure changed. Checked for 25 Aug on fidato_s30: ₹25,557.79 against ₹35,940.73, the gap being the multi-night room lines posted on the 25th (₹28,899.60 over six lines).
- RP-4: the Cashier shift names the clerk through `app.hotel_people` (149), so the Accountant sees "Test Reception", not "not on record" (REP-14).
- RP-5: "Complimentary Room | Complimentary Day Use" is two rows, counts each (and "Complimentary Room" now finds its glossary term).
- RP-6: All reports says "CGST and SGST at each slab's rate" (was "at 2.5% each, split by tax slab": the sheet is by day, not by slab).
- The Cashier shift's note lost its long dash.
**Proved:** `api/test/modules/reports/reports.test.ts` 31 passed; the new RP-4 test failed with `reports.ts` put back ("expected null to be 'RPTEST clerk'"). Web `src/modules/reports` tests passed. On screen: the Manager report's two rows and the footnote, the Cashier shift as Test Accountant ("Test Reception · UPI · 1 · ₹10"), All reports' Lodging tax line.
**Left open:** RP-1 (four occupancy definitions) and RP-2 (City ledger dashes are D17-74) are with the master as questions; nothing changed for either.

---

## 2026-09-27 · Form III at the desk (D27-25) - the guests lane's

The guests lane (`guests/form-iii-27sep`) changed this service's files for
Form III, written in full in the guests changelog of the same day: `/reports/c-form` reads the guests service's `app.form_iii` (147) and is "Form III register": the screen shows arrival, departure and the portal numbers, and the download every Form III field in the form's order (`reports.ts`, `pages/Compliance.tsx`, `data/reportData.ts`, `nav.ts`, `pages/Index.tsx`).

---

## 2026-09-27 · The Night audit report's restaurant lines name their outlet and order (D27-1)

**Asked for:** D27-1 - Misc. Charges joined `pos_orders.id = fp.source_id`,
but a till line's source is its TICKET, so Outlet and Order were never filled.
The owner (27 September): an outside till's line shows its outlet only.
**Shipped:** `builders/nightAudit.ts` reads the outlet from `pos_tickets` and
the hotel's own till's order by the ticket's number (`split_part(ticket_ref,
'/', 1)`, the order number, "/rate" on a split bill). **Proved:**
`till.test.ts` "names its outlet and order on the Night audit report" and
`pos.test.ts` "names the outlet on the Night audit report's charge, and no
order" - both null on cp6's builder. On screen: "Outlet: Fidato Restaurant,
Order 20260825-2". The six checks: the POS changelog's entry of the same day.
**Left open:** nothing here.

---

## 2026-09-26 · The C-Form report for the check-in roles only (D25-38)

**Asked for / Shipped:** the compliance lane (in full in the front desk's
changelog, 26 September). `GET /reports/c-form` asks the role (roleGate
`READ_RULES`: owner, admin, GM, hotel manager, reception); its menu entry
(`canSee`), route guard (`RequireAccess`) and the All reports list and starred
list (`mayReach`) no longer offer it to anybody else. **Proved:** the role
gate's D25-38 tests (housekeeping, kitchen, chef, till operator, accountant and
viewer refused in the gate's words; reception, hotel manager, owner answered),
seen failing with the rule taken out; `guestIdReaders.test.ts`.

---

## 2026-09-24 · Lodging tax without alcohol (D22-45); no invented GST rate in its heading (D22-9); the outlets' sales counted once (ACC-11)

Done from the finance session (the owner's list for 24 September), in this
service's files because the figures live here.

**Shipped:**
- `builders/lodgingTax.ts`: the sheet reads the bill's GST lines only
  (`tax_scheme = 'gst'`), so Other Bills carries no alcohol and no VAT; a
  footnote says so (REP-12, D22-45).
- `figures.ts` `Property.cgstRate`/`sgstRate` are null where a hotel has no
  rate (D22-9: new hotels have none), and the heading reads "CGST @-", never
  "0%" - and then, the owner's D24-23, no rate at all: "CGST", "SGST"
  (REP-13 fixed; `Property.cgstRate`/`sgstRate` removed, nothing else read
  them).
- `figures.ts` `posSales` leaves out a bill settled to a room, which the
  room's folio already carries: the day book, its only reader, counted it
  twice (accounting's ACC-11, fixed with the owner's yes).

**Proved:** `api/test/modules/reports/lodgingTaxAlcohol.test.ts` (Other
Bills ₹1,050 not ₹1,600; the heading "CGST @-"), failing with the filter
taken out; `accounting/dayBook.test.ts` for ACC-11. On screen: Lodging tax,
August 2026, Other Bills ₹0.00 on a bill with a room and ₹550 of whisky and
VAT (₹126.00 when a laundry line was on it too).

---

## 2026-09-21 · The Dashboard, easier to read (the master, for the owner)

**Asked for:** the owner — "fix the UI/UX in the dashboard, make it more
readable", with the design system, the taste skill and the impeccable skill.
The Dashboard (`/`) only; a polish pass, not a redesign.

**Shipped** (`pages/Dashboard.tsx`; every figure is the one it was)
- **The month and the year under a figure are a label and a value** in two
  columns, set off by one hairline, not a sentence in grey: "Month so far
  ₹4,09,690" became "Month so far" on the left and ₹4,09,690 on the right. The
  money collected today is broken down the same way, one row per way of
  paying, instead of packed behind middle dots.
- **A section's note sits under its heading** — the design system's own
  `Section` replaces the page's one-off header, whose note floated at the far
  right of the line and whose heading was a size smaller than every other
  section heading in the app.
- **Two by two, not three and an orphan.** The four lead tiles and the four
  money tiles sat three to a row between 768 and 1280 pixels wide, leaving the
  fourth alone; they are now two by two there, and one to a row on a phone,
  where two across wrapped "Month so far" away from its number.
- **The six counts line up.** A count sits at the foot of its tile and its
  chevron beside it, so "Needs cleaning" running to two lines no longer drops
  its number below the others' — and the label gets the chevron's width back.
- **A dash reads as absent**: the rule's dash keeps its size but takes the
  secondary grey, so it is not read as a figure.
- **The page line wraps between its parts**, with the dot at the end of a
  line, never the start of one.
- **A read that fails says so** ("Today's figures did not load", with Try
  again). It printed the same dashes as "not held yet" and nothing else — a
  server fault read as a business with no figures. "Nothing taken yet today"
  also showed while the figures were still loading; it no longer does.

**Proved:** `npx tsc -b --force` clean; `vitest run src/modules/reports
src/App.test.tsx` 43 passed, then 44 with the new test; the new test — the
Manager report's read failing with a 500 — seen to fail with the error line
taken out, and pass with it back. Looked at on the demo data at 1440, 1024 and
390 pixels wide: no sideways scroll at 390. The design detector found nothing.

**The finishing pass, the same evening** (the owner chose "finish it" over
another round of looks)
- **Found: the table of every property read every row on the date of the
  hotel in view.** `buildRows` used `BUSINESS_DATE` and the period that goes
  with it for each property, so with one hotel a day behind another its
  arrivals due, rooms to clean and month so far were the other hotel's day.
  Each row now reads its own hotel's business date and its own month. Only
  an owner of more than one hotel sees this table, which is why the demo
  never showed it.
- That table says when its figures failed to load, instead of drawing an
  empty table, which reads as a group with no hotels.
- A tile's focus ring follows the tile's own corner, two pixels out; the
  arrow beside a property's name shows on keyboard focus too, and is hidden
  from screen readers.
- **Proved:** 45 passed (`vitest run src/modules/reports src/App.test.tsx`);
  the new test (two hotels, 25 August and 2 September) seen to fail with the
  old date put back and pass with the fix; in the running app, the manager
  report forced to answer 500 shows "Today's figures did not load" with Try
  again, and Tab from RevPAR lands on the Arrivals tile with its ring drawn.

**Left open**
- The City ledger tile's note ("A balance waits on their payments being
  recorded") is hard to follow; its words are the owner's to change, not mine.
- Not touched: the tile idea itself (icon, label, big figure). Changing it
  would be a redesign, which was not asked for.

## 2026-09-18 · The owner's answers on what the reports print (D17-93 to D17-99)

**Asked for:** the seven questions this service left with the owner, answered
through the master. Six needed nothing; one was a change.

**Shipped**
- **D17-93 · available room-nights start at the property's first trading day.**
  `firstTradingDay()` in `figures.ts`, beside the other shared definitions: the
  earliest arrival or the earliest day anything was posted, whichever came
  first. `dailyFigures()` counts nothing available before it, so the Manager
  report, Monthly and Yearly statistics and the occupancy chart all say the same
  thing about a year. A property that has never traded is not held back by it.
  Every report that prints an available figure now says which day it counted
  from: *"Available rooms are counted from 02/08/2026, the day this property
  first traded."*
- **D17-97 · Cancellation Sales prints "-"** on the Night audit's Daily Sales.
  Nothing in this system charges a cancellation fee, so there is nothing to
  count — and the total still adds up the rows that do.
- **D17-99 · the lodging tax sheet says the accountant confirms it** before
  anything is filed from it. On the report, not only in a note here.
- REP-11 closed as answered (D17-94, leave the not-yet-arrived booking); the
  meal plan stays as Rate Type (D17-95), Extra Charges stay as the desk posts
  them (D17-96), Block Room keeps this system's count (D17-98).

**Proved** — in `D:\fidato-reports`
- API reports tests 37/37, with `businessDate` alongside: 37 green together.
- **Four deliberate breaks, each failing its own test** and then restored:
  counting the house before the property traded (2 tests, including the YTD
  window one), Block Room back to zero, Cancellation Sales back to zeros, and
  the accountant's sentence removed.
- A test of mine was wrong first: it counted blocked nights from the first
  trading day while the report counts them over its own YTD window, and another
  fixture in the same run posts in March. The report was right; the test now
  measures the window the report was asked for.
- The year on screen: January to July show nothing, August counts from the 2nd
  (516 room-nights, not 533), and the footnote names 02/08/2026.

**Found**
- **Block Room would have counted every night before go-live as a room held
  back.** It was the room count times the days, less what was available - and
  once available started at the first trading day, a YTD from 1 April against a
  property that opened on 2 August read 2,238 blocked room-nights instead of 18.
  Caught by reading the consequence of the change before committing it, not by a
  test. Block Room is now counted day by day in `figures.ts`, beside available,
  and is nil before the property traded.
- The REP-2 window test compared the YTD room-nights against the database's raw
  `sellable_rooms` sum, which is no longer the definition. It counts from the
  later of the window and the first trading day now, so it still fails on a year
  that starts on the wrong 1 April — which is what it is for.

**Left open** — nothing on this service. The bills and vouchers (D17-63/64) wait
on the owner saving CRS voucher FH-2026-00002 into the reports folder.

---

## 2026-09-17 · Every report in the owner's layout (D17-62)

**Asked for:** all eight reports in `docs/REPORTS-SPEC.md` laid out like the
owner's eZee exports in `D:\reports fidato\` - Night Audit, Manager report with
its five missing sections, City Ledger, No Show, Monthly Occupancy, Monthly and
Yearly Statistics, Lodging Tax - with the master building the shared PDF, .xlsx,
CSV and the report layout, and the long dash out of this folder.

**The owner's answers first.** Their PDFs cannot be matched figure by figure:
the demo holds August's room-charge total (₹4,19,578.76 against the export's
₹4,19,578.77) and nothing else of that day - different guests and rooms, no
restaurant bills, every payment in cash, no advance deposits. Asked, the owner
said: *"it's the demo - what I need you to follow is the LAYOUT, but use MY
BRANDING"*. Then, in two rounds (recorded by the master as D17-70 to D17-78):
room charges are reported on the night they pay for; a complimentary room counts
as sold; the card split is a request to Finance; the City ledger counts bills
transferred to a company and claims no balance it cannot know; Outstanding
Commission is "-"; "Folio No." prints the booking reference; dates print
25/08/2026; the printed Night audit lives in All reports.

**Shipped** - branch `reports/ezee-layout`, copy `D:\fidato-reports`
- **One document per report.** `api/src/modules/reports/document.ts` (the
  contract agreed with the master), `build.ts`'s `buildReport()` at the front
  door, a route per report in `documents.ts`, and `components/ReportView.tsx`
  which draws any of them: bands, spanning headings, totals ruled off, negatives
  in red, "-" for a figure this system does not hold, and the chart.
- **One derivation.** `figures.ts` holds the nights as one piece of SQL:
  a posting that says "· N nights" is split evenly over those nights (the paise
  to the last), a night not posted yet from the business date on counts at the
  booking's rate, a complimentary room is sold. `dailyFigures()` adds them up by
  date; `stayNights()` reads them room by room. The Dashboard, the property page
  and every report read these.
- **The eight**: Monthly statistics, Monthly occupancy (the bar chart with its
  value labels), Yearly statistics, No show, City ledger (with eZee's "Ignore
  zero balance account" switch), the **Manager report** with all thirteen
  sections including the five that were missing - Advance Deposit Ledger, POS
  Summary, POS Payment Summary, Revenue Summary and the eZee Room Summary rows -
  the **Night audit report**, four pages and thirteen sections, which this
  system has never had, and **Lodging tax** from the invoices.
- **The files.** PDF, Excel and CSV buttons on every report screen, fetched
  through the master's `downloadFile`, disabled until the report has loaded, and
  the server's own sentence shown when one is refused.
- The long dash is gone from what a person reads in this folder.

**Found**
- **REP-8, mine:** the reports tests posted ₹2,734.50 into the demo property and
  left it there, so the API suite went red on `businessDate.test.ts`, which
  reads that calibrated total. Found by the master, not by me. Every posting is
  now reversed in `afterAll` and the teardown measures the property's payments
  back to where they were; what cannot be undone (a settled restaurant bill, an
  invoice) is counted instead.
- **A bill transferred to the city ledger counted as money received.** It is a
  payment posting and nobody has paid it: out of Receipt, out of Total Payment,
  out of the cashier shift; it is Charges Raised.
- **A label in a date column printed as a dash** ("Total" through `dateShort`).
  Found by ReportView's own new test.
- **Not mine, told to the master:** `npm run strip-check` was red on cp6 -
  `su/client.ts` and `su/token.ts` use constructor parameter properties, which
  the server cannot load. The next deploy would not have started.

**Proved** - every number below was run in `D:\fidato-reports` on the tree that
was committed, and judged by its exit code (MEMORY 274, 285)
- **The gates, on the finished branch:** web `npx tsc -b --force` clean ·
  `npx vitest run` **362 passed, 41 files**, exit 0 · api `npx tsc --noEmit`
  clean · `npm run strip-check` 86 files · `cd api && npm test` **958 passed, 1
  failed** · `bash db/tests/run.sh` **787 assertions passed** · `npm run build`
  clean, "no test sign-in in dist" · `npm run lane -- reports` all inside the
  lane (the files it lists outside are cp6's own commits this branch carries
  through the merge).
- **The one failing API test was the master's**, not this service's:
  `test/reportFiles.test.ts` asserted that a report "not built yet" cannot be
  downloaded, and after this work there is no key in `REPORT_KEYS` that is not in
  `BUILT_KEYS`. Told to the master with the fix; they had already made it.
- API reports tests 34/34, with `businessDate` alongside them: 34 green together.
- **Eleven deliberate breaks, each seen to fail its own test**, each restored:
  the night split, booked-ahead nights, comps counted as sold, an unknown report
  key, the no-show day, city-ledger transfers only, a transfer counted as a
  receipt, the guest ledger's settlement, POS tax, the discount inside extras,
  the deposit collected today, and the teardown's own measurement.
- On screen at 25 Aug 2026, every report opened and read: Monthly statistics
  (533 available room-nights), Monthly occupancy, Yearly statistics, No show
  (empty, with its date), City ledger, Manager report (all thirteen sections),
  Night audit report, Lodging tax. A PDF downloaded from the Monthly statistics
  screen: `GET /reports/monthly-statistics.pdf` → 200.

**Left open**
- The owner's PDFs are matched in LAYOUT, not in figures: the demo is not that
  day. Whether the demo should one day be rebuilt from the exports is the
  owner's call.
- Finance's "Company accounts" screen still shows balances by booking source
  (`/reports/balances-by-source`); the owner has since decided it moves to the
  transfers (D17-86) - the master has the Finance chat.
- Credit and debit cards print as one "Card" row until Finance records them
  apart (D17-73).
- Service charges, tips, item discounts and Expense are not recorded anywhere in
  this system, and print "-".

**Commits:** `b418833` (the three statistics reports) · `2b95465` (No show, City
ledger) · `2996129` (the Manager report) · `8fd1cc3` (dates as 25/08/2026) ·
`3800355` (the Night audit report, and the money the tests left in 5EL put back)
· `73626fb` (Lodging tax, the PDF/Excel/CSV buttons, the long dash) · `1d4ed60`
(two report cards whose words the new figures had outdated) · `11f89ce` and
`76102fe`, the two merges of cp6 this branch carries.

---

## 2026-09-16 · Round 1: the typed-in dates, the heading, the STATISTICS block

**Asked for:** round 1 for reports (`HANDOVER.md` § 3.0g), in order — REP-1
and REP-2, the typed-in dates, derived from the business date and proved with
a date in a different month and a different financial year; then REP-3, the
STATISTICS block through `money()` and `percent()`, and the footer timestamp
labelled "Printed". Not to change how rooms, in-house guests or ADR are
counted. To bring the owner the wording for "Owed by guests" rather than
change it.

**Shipped** — branch `reports/typed-dates`, copy `D:\fidato-reports`
- REP-1 · `data/statistics.ts` `monthOf(date)`; `pages/Statistics.tsx` asks
  for and prints the business date's month and year, with the month in the
  query key. `data/reportData.ts`: the monthly and yearly ranges have no
  default; No show, City ledger and Lodging tax default to `PTD_FROM`, not
  "2026-08-01". `api/.../statistics.ts`: the yearly grid defaults to the
  business date's year, not 2026.
- REP-2 · `api/.../manager.ts` `financialYearStart(asOn)` replaces
  `FY_START = "2026-04-01"`; the unread web copy in `data/managerReport.ts`
  is gone.
- REP-4 (found writing REP-2's test) · the server's default PTD start is the
  first of the report's own month, not the business date's.
- REP-3 · `pages/Index.tsx` is headed "All reports".
- REP-5 · the Manager report's Statistics rows carry `unit` from the server
  and print through `money()` and `percent(n, 2)`; `components/ReportShell.tsx`
  labels its stamp "Printed".
- Tests: four in `api/test/modules/reports/reports.test.ts`, two in
  `data/statistics.test.ts`.
- `DEFECTS.md` (REP-1 to REP-5 fixed; REP-6 open, REP-7 mine) and `MODULE.md`
  (data, server dates, open items, tests, three requests to the master).

**Found**
- **REP-6, open, the owner's** — "Owed by guests" is Folios' Net position:
  on the lane's data Outstanding ₹63,440 − Overpaid ₹784 = ₹62,656, shown as
  "Owed by guests ₹62,656 · Every guest bill still open". Brought to the owner
  with wording; nothing changed.
- REP-4, above, fixed.
- REP-7, mine — a deliberate break that did not apply (CRLF), caught by
  counting the break runs, re-run and seen to fail.
- For the master, not this service's: a fresh lane database from
  `DB=… ./db/migrate.sh --with-dev-identities` has no demo — dev identities
  error ("expected 3 staff with dev uids, found 0") and the script still
  prints a green tick after it; `load-demo` then fails on `undefined.id`
  because the demo staff come from `db/tests/suite.sql`. What worked here is
  the API harness's order: migrations → `harness.sql` + `suite.sql` →
  `dev-identities.sql` → `load-demo` with `SUPER_DATABASE_URL` on the lane's
  database. And in a lane copy whose `node_modules` is a junction, Vite
  refuses the Inter font (403 on `/@fs/D:/fidato pms/node_modules/…`), so
  lane screens render in the fallback font.
- `app.current_fin_year()` (017) reads the wall clock, not the business date —
  finance's invoice series, not changed; noted for whoever holds finance.

**Proved** — run in `D:\fidato-reports` on 16 September
- Deliberate breaks, each seen to fail with its own message, each restored:
  the 1 April 2026 literal (3 API tests; YTD room-nights as on 10 May 2027
  were 6,891 instead of 680); PTD from the business date's month (1 API test,
  "period start for 2027-02-10: expected '2026-08-01'"); `?? 2026` for the
  yearly grid (1 API test, months '2026-01'… instead of '2027-01'…); the
  units removed (1 API test); August put back in `monthOf` (2 web tests).
- On screen, the lane's API and web against `fidato_reports`, with 5EL's
  business date moved in that database and put back to 25 Aug 2026:
  at 10 May 2027 Monthly statistics "May 2027" (1–31 May), Monthly occupancy
  "May 2027", Yearly statistics "2027", Manager report "PTD from 1 May 2027 ·
  YTD from 1 Apr 2027" with 680 YTD room-nights; at 10 Feb 2027 Monthly
  statistics "February 2027" (1–28 Feb) and Manager report "YTD from 1 Apr
  2026" carrying ₹4,19,579 of August's room charges; at 25 Aug 2026 the
  Statistics block reads 29.41% · 30.63% · 5.27%, ₹5,505 · ₹3,179 · ₹3,179,
  ₹1,619 · ₹974 · ₹168 — the Dashboard tiles' figures exactly — and the
  footer "Printed 16/09/2026, 06:36:00 pm"; All reports' heading, menu entry
  and tab all "All reports". Console after a mark: no application errors;
  the only failures were the font 403s above. Every API call 200.
- Gates, by exit code: `npx tsc -b --force` 0 · `cd api && npx tsc --noEmit`
  0 · `npm run strip-check` 0 (69 files) · `npx vitest run` 0, 214 passed in
  20 files · `cd api && npm test` 0, 374 passed in 29 files · `bash
  db/tests/run.sh` 0, all 622 assertions · `npm run build` 0, "no test
  sign-in in dist" · `npm run lane -- reports` 0, all inside the lane.
- To start the previews, `D:\fidato pms\.claude\launch.json` — the master's
  checkout — carried two extra entries for a few minutes; restored, and
  its SHA-256 checked identical to before, with that checkout clean.

**Left open**
- REP-6, the owner's wording; then the `guestLedger` glossary line (master).
- A month chooser on the monthly reports was not built: the owner was asked
  earlier on 16 September and has not answered; the pages show the business
  date's month.
- Not in round 1, recorded in `MODULE.md` open items: "Stage 9" in the City
  ledger note; occupancy printed with a local `${n}%` on Monthly and Yearly
  statistics and the Dashboard; Room Summary counts ungrouped; ADR and RevPAR
  `₹0` on a day with nothing sold (ADR is the master's); Monthly occupancy's
  note about a fortnight describes August 2026.
- Three requests to the master in `MODULE.md`: a `monthYear()` in
  `format.ts`, the glossary header's `FY_START` line, and the `guestLedger`
  line after REP-6.
- Not merged, not deployed — the master merges.

**Commits:** the commit on `reports/typed-dates` that adds this entry.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner's request of 15 September — the code split into one
folder per hotel service, so one agent can be given one service and several
can work at once (`docs/SERVICE-FOLDERS-PLAN.md`). For this folder: its brief.

**Shipped**
- Step 3 (`e9dd6b1`): `nav.ts` — the Dashboard and twelve report entries,
  ten of them search-only; `routes.tsx`; `index.ts`; a first
  `MODULE.md`; and `api/src/modules/reports/index.ts`, which mounts
  `statistics.ts`, `reports.ts` and `manager.ts`.
- Step 4 (`295c176`): moved in — `components/ReportShell.tsx` (from
  `src/components/reports/`); `data/` managerReport, reportData, statistics
  (from `src/data/repositories/`); pages Compliance, Index, Ledgers,
  ManagerReport, Statistics (from `src/pages/reports/`) and Dashboard (from
  `src/pages/`). The door gained `getCityLedger` for finance's Billing and the
  statistics reads for admin's property page.
- `e754c49`: the data files take the business date from the core.
- This brief: `MODULE.md` rewritten from the code — thirteen screens, 13
  endpoints, what it reads, the rules; this file; `DEFECTS.md` with three new
  entries and eleven root entries indexed.

**Found** (while writing the brief, by reading the code)
- REP-1 · Monthly occupancy and Monthly statistics always show August 2026;
  Yearly statistics always 2026.
- REP-2 · the year to date always starts on 1 April 2026.
- REP-3 · All reports is headed "Reports".

**Proved** — run in this worktree on 15 September, on the commit that adds
this file
- `npx tsc -b`: clean.
- `npx vitest run src/test/boundaries.test.ts`: 4 passed. With
  `src/modules/crs/MODULE.md` taken away it failed naming that file; put back,
  it passed.
- `npx vitest run`: 204 passed in 15 files, with placeholder
  `VITE_FIREBASE_*` values supplied. Without them 31 tests in
  `src/App.test.tsx` fail here — this worktree has no `.env` (gitignored) —
  and the same 31 failed with the brief-only folders taken out. Every run also
  reports 2 unhandled rejections from `src/lib/outbox.ts` under jsdom.
- Every line under "Before the move" below, and in `DEFECTS.md`, was matched
  against the root files' headings by a script: all exact.
- Not run for this entry: the server's gates and `db/tests/run.sh` — nothing
  here touches the server or the database.

**Left open**
- REP-1, REP-2, REP-3 — not fixed.
- The server code is still in `api/src/routes/reports.ts`, `statistics.ts`
  and `manager.ts`; moving it is step 5, in progress elsewhere.
- `api/test/reports.test.ts` and the report tests in `src/App.test.tsx` have
  not moved (step 7).
- Staff-first phase 2 (reports in the owner's layout) — ask first
  (`HANDOVER.md` § 3.4).

**Commits:** `e9dd6b1` · `295c176` · `e754c49`, and the commit that added
this file.

---

## Before the move — entries in the root CHANGELOG.md

- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (step 3) · A menu for each person, and the search it depends on
- 2026-09-15 · An audit, a front-end pass, a usability critique, one vocabulary, and this handover
- 2026-09-14 · The walk-in bug, n8n webhooks, the stay panel, test sign-ins, and staff-first phase 1

Before 8 September the root file has no entries: `git log` and
`PROGRESS.md` (stage 10, "Group dashboard and reports") are the record.
