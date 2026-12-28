# Night audit — changelog

This service's own log, newest first. One entry per working session, in the
same shape as the root `CHANGELOG.md` ("How to write an entry"): **Asked
for · Shipped · Found · Proved · Left open · Commits** — numbers you ran,
not numbers you remember. Work that spans several services, or the whole
project, still goes in the root `CHANGELOG.md`.

---

## 2026-12-28 · The restaurant's total after an audit is the bills' own (NA-17)

**Shipped:** `restaurantTakings` adds `app.pos_order_by_tax`: after discounts, with the service charge. The screen only.
**Proved:** "the reports tie" in `api/test/modules/pos/itemDiscount.test.ts`, with the night audit's own two files: 63 of 63.

## 2026-12-28 · The Night audit page shows what the last automatic run did (V-3, lane rest-47)

**Asked for:** the brief's V-3: as it does after a person's run.
**Shipped:** `lastAutomaticRun` on GET `/night-audit`; the green card on `NightAudit.tsx`, which shares its two lists with the card after a person's run. `leftForTheDesk` moved from `closeDay` to `automatic.ts`, unchanged. No migration.
**Proved:** `automatic.test.ts` and `automatic.test.tsx`, both seen failing on the old code; that it goes after a person's run was seen failing with that check taken out. Opened at 1280 and 375 after the once-a-minute sweep closed a day by itself.
**Left open:** the card has no restaurant's day and no drawers; they are on the Night audit report.

## 2026-12-28 · The bell shows when the automatic audit stopped (V-2, lane rest-47)

**Asked for:** the brief's V-2: a stopped audit and a released hold show the time they happened, not 09:00. Only those two.
**Shipped:** `automaticAuditStopped` gives `at` (`tried_at`); reservations' `holdAlerts` gives `releasedAt`; two lines in `routes/notifications.ts`.
**Proved:** `automatic.test.ts` and `holdsAndRequired.test.ts`, both seen failing on the old code. That the others keep 09:00 was seen failing with their time changed. Opened: both said "3 minutes ago", the others "about 6 hours ago".

## 2026-12-28 · The automatic steps say a time after midnight works best (V-1, lane rest-47)

**Asked for:** the brief's V-1: the settings window says so, and why. No hotel's time is changed.
**Shipped:** the hint under At in `AutomaticCard.tsx`. Words only.
**Found:** the brief's reason can be read the other way round. A guest due out is past their check-out time BEFORE midnight (`app.departure_is_late`, NA-14), and the screen says that.
**Proved:** `automatic.test.tsx`, seen failing on the old words. Opened at 1280 and 375.

## 2026-12-22 · The night audit's automatic steps, each a hotel's switch, all off (D22D-8, lane audit-timer, migration 348)

**Asked for:** the owner's D22D-8 ("Add all the options, but don't make it default right now. Don't break the current system."): the audit at a set time, unarrived bookings no-show or cancelled, overstays kept on one night, a paid guest due out checked out; no automatic check-in.
**Shipped:** migration 348 (the four switches on `hotels`, off; `night_audit_automatic`, `night_audit_auto_tries`, the hotel's "Automatic night audit" account, `app.night_audit_auto_hotels()`; both tables in the test hotel's classes and the full reset). `automatic.ts`: the settings routes, `answerDueOuts` (the desk's own `checkOutStay` and `amendBooking` through front desk's door, under savepoints, check-outs last), `cancelUnarrived` (reservations' `cancelBooking`), the timer `autoAuditHotel` / `runAutomaticAudits` (asked by guest messaging's once-a-minute sweep), and the bell's `automaticAuditStopped`. `nightAudit.ts`: the run's body is `closeDay`, the route and the timer both call it; with the switches off it is the same code path as before. The checklist leaves the `departures` blocker to the run when the due-out steps are on and says so. Web: `AutomaticCard` on Settings › Times and rules; the closed card's "Done automatically"; a refusal names each room left and why; the window says "cancelled" when the hotel chose it. The printed Night audit report gains "Done automatically" only on a day that has one. Outside this service, each one line or a pure move: front desk's check-out route body moved into `checkOutStay` (exported with `amendBooking`), finance's door exports `stayBills`, guest messaging's sweep asks the timer, `roleGate.ts` two rules, `routes/notifications.ts` the bell, admin's `ConsolePages.tsx` the card, reports' `nightAudit.ts` builder the section.
**Proved:** see the lane's report, `.local/lanes/audit-timer-report.md`: `api/test/modules/night-audit/automatic.test.ts` 12 of 12 failed on the old code and pass on the new; `src/modules/night-audit/automatic.test.tsx` 3 of 4 failed on the old code (the "switches off" one passed, as it should) and 4 of 4 pass.
**Money held (the coordinator, 22 December, RES-20's rule):** an arrival that never came with a guest's money held on its bill, on another room of its group or on the group's bill is never cancelled by the cancel option, nor marked no-show by the timer: it is left as it is and named under "Left for the desk" (`app.money_held`, migration 348; `leftForTheDesk` in the answer). A person's run with the no-show option marks it as it always did. Proved: two API tests (the cancel option with a booking's own advance and a group's; the timer) seen failing first, then passing.
**Left open:** the questions in the report (no "leave them" for unarrived bookings, since today's audit already marks no-shows; a late departure stops the check-out step at an evening audit; undoing an automatic cancel or check-out has no path of its own).

---

## 2026-12-11 · nightsToComePriced: the nights to come, each at its own price (release 42, lane FIN)

**Shipped (by lane FIN, the coordinator's ask):** `roomNight.ts` `nightsToComePriced(client, hotel, stay)` - `nightsToCome`'s own rule, each night with `app.night_rate` (313) and its GST by the slab (null without a rule; a null price stays null). `nightsToCome` is now its length: one rule, not two. Exported through the door for finance (the bill's charges to come, refunds).
**Commits:** branch r42/fin.

---

## 2026-12-11 · Each night charged its own kept price (lane STAY, release 42, D17-82, migration 313)

**Asked for:** the night audit charges each night its own kept price.
**Shipped:** `roomNightsDue` (the audit's run, check-in's first night and the printed bill's "tonight") reads `app.night_rate(stay, night)` - the night's kept price, else the stay's `agreed_rate`, so every booking from before 313 is charged as it was - and its GST by that figure's slab. New in `roomNight.ts`: `planNightPrices` / `keepNightPrices` (a stay changed: the uncharged nights priced again, by the audit's own CHARGED rule) and `stayNights` (the night-by-night view).
**Proved:** api `reservations/eachNight.test.ts`: the runs of 26-28 August posted ₹2,500 and ₹3,000 on nights kept at those prices.
**Commits:** branch r42/stay.

---

## 2026-12-04 · "Shift ended, drawer still open", and the Cash card for payment readers only

**Asked for:** the owner, 4 December (C, Q3).
**Shipped:** the "front-desk-drawer" blocker's drawers carry `shiftEnded` (finance's `SHIFT_ENDED`, migration 294) and its line reads "… · opened 07:33 · shift ended 09:00, drawer still open"; the Run card's Close for them line and the Cash card's row say it in red. `checklist.ts` sends `cash` only to a role with `payment` view (a group administrator as the owner); the screen also asks `can(role, "view", "payment")`.
**Proved:** API `drawerShifts.test.ts` (the blocker, the Cash row, `cash` absent for the Revenue Manager); web `nightAudit.test.tsx` (two new).
**Left open:** pictures A7-01/A7-02.

## 2026-12-04 · Cash at the front desk, and Close for them on a drawer left open

**Asked for:** the owner, 4 December (after Viman Nagar, see finance's CHANGELOG): the GM or the owner closes a drawer left open from the open-drawer blocker; a Cash section listing every front-desk drawer of the day, read only, the till kept apart.
**Shipped:** `blockersFor`'s "front-desk-drawer" carries `drawers` (id, who, opened). `checklist.ts` answers `cash` - finance's `drawersOfDay` through its front door. The screen: a **Cash at the front desk** card under the checks (each drawer, a Total row; a column with an uncounted drawer totals to a dash), and under the Run card's reason, for the GM and the owner (`approve` on a booking, the same three as `app.manages_hotel`), each open drawer with **Close for them** to `/h/:code/cashiering?drawer=<id>`. Manual A7.2, A7.3.
**Proved:** `nightAudit.test.tsx` (12, two new): the rows, the dash totals, the link for the GM and none for reception; API `cashOpens.test.ts`'s night audit case.
**Left open:** picture A7-01 does not show the Cash card.
**Commits:** see the master's merge.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Night audit is the Front office's last group, its own. Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.

## 2026-12-02 · What the close is doing, while it runs (UXF-30's checklist; lane L)

**Shipped.** `pages/NightAudit.tsx`: while the run is pending, under the button: Tonight's room charges, Arrivals who did not come, Allotment rooms back on sale, The restaurant's day, each with the kit's Spinner (static words; the green card says what each did).

**Proved.** `nightAudit.test.tsx` "lists what the close is doing": numbers in the lane's report.

## 2026-11-25 · The closed day's card readable, a missing count a dash (UXF-30, D27-400 wave 3, front desk lane)

**Shipped.** `pages/NightAudit.tsx`: the success card's figures at `text-base`, and `orDash` for rooms posted ("- rooms posted", not "0 rooms posted"). The stage checklist while it runs was not built (optional in the council's notes).

**Proved.** `nightAudit.test.tsx` 9 (the warning case now also proves the dash).

## 2026-11-06 · The Night audit list is checked again every time it opens (Shimla)

**Asked for:** the owner, 6 November: Shimla's Night audit "is not running because of an error, even though the drawer is closed".

**Found** (live, reading only):
- The GM opened Night audit at 19:39 IST with the front-desk drawer open, so Run was refused for that reason.
- The drawer was closed at 19:42. No Night audit request reached the server after that.
- The checklist (`["night-audit", code]`) was cached with `staleTime: Infinity`, like every query (App.tsx). So coming back to the screen showed the 19:39 answer.
- Nothing else stops 1 November: no due-outs, the room GST rule is set, no till orders, no bar stock, and no 16-hour hold on a catch-up day. There is no error in the API log.

**Shipped:** `"night-audit"` joins the keys re-checked on opening and on coming back to the tab (`src/lib/freshness.ts`). "night-audit-closed-days" and the rest keep their quiet.

**Proved:** `src/lib/freshness.test.ts` gains "re-checks the Night audit's list". It failed on the old code (1 failed of 5, exit 1) and passes on the new (5 of 5). `src/modules/night-audit` 9 of 9.

**Until it is live:** reload the Night audit screen (F5) after closing a drawer.

## 2026-11-07 · Allotments released at the night audit (D27-383 item 8, by the build-all helper)

**Shipped.** `nightAudit.ts`, before the run is marked completed: `select app.release_allotments(hotel, the day closing)` (migration 267) - every allotment night within its release days goes back on sale, the rooms nobody booked recorded once per night in `allotment_releases`, so a second run releases nothing. The answer gains `allotmentRoomsReleased`; the result line says "n allotment rooms back on sale" when there are any. **Decided under D27-396:** cancelling a night audit does not take a release back (the rooms may have been sold since). **Proved:** `api/test/modules/contracts/allotments.test.ts` closes a day at Pune with an allotment due and reads 2 released, then the same day again refused with one row kept; `db/tests/modules/contracts.sql` (allotments) runs the function twice on one day.

---

## 2026-11-02, later · After a cancel: Tally, and the daily reports (the owner's answers to D27-390's questions)

**Asked for:** moved bills stay as built; the daily report email sent again, marked Corrected; Tally warned on the cancel window and the export card; the check-in refusal kept; rooms left dirty.

**Shipped:** `CancelAudits.tsx` ends with the Tally sentence for the days the cancel reopens (`tallyDays` in `data/nightAudit.ts`, exported by `index.ts` with `listUndos` for the Accounting export). The email is guest messaging's (migration 256, its CHANGELOG). Manual A7.5 and A7.6; Figure A7-05 taken again.

**Proved:** see guest messaging's and accounting's entries.

---

## 2026-11-02 · Never a day that has not begun, 16 hours between audits, and cancelling an audit (the owner's D27-389, D27-390)

**Asked for:** after Amrapali closed 1 November at 23:36 and 2 November at 23:37, the owner: a second confirmation before the audit runs; at least 16 hours between audits, a warning system - the owner (and an Admin, the same) give a reason and go on, the GM is warned and gives a reason; and an owner/Admin cancel in the Admin section, recorded as a mistake: "edit the date or cancel and redo the day", both ways in a setting, any date by default; bills made on the wrong day moved back, recorded.

**Shipped**
- Migration 255 (`255_night_audit_guard_and_undo.sql`): `night_audit_runs.early_reason`/`early_by`, status `cancelled`; `group_settings.night_audit_undo` (`any_date` default, `one_at_a_time`); `night_audit_undos` (read-only to pms_app, audited); `app.undoes_night_audits`; `app.audit_undo_allows` and the five guards that ask it; `app.undo_night_audits` (the dry run and the cancel); the test hotel's classes and the full reset's steps know the new table.
- `nightAudit.ts`: a `not-begun` blocker (a business date ahead of the hotel's calendar, for everybody); `earlyAudit` and the run's 16 hours with `{ reason }`; the reason in Closed days; four routes for the cancel (dry run, cancel, setting, history). `checklist.ts`: `calendarDate`, `lastCompletedAt`, `early`, and Run refused with its sentence for anyone the 16 hours stop. `roomNight.ts`: `CHARGED` leaves out a cancelled audit's line and its reversal. `roleGate.ts`: `UNDO_DAY` (`role` view: the owner and an Admin).
- The screen: the window before Run shows the day, today at the hotel and the last audit, a tick box, and (inside 16 hours) the note or the GM's warning and "Why now"; Closed days shows "Under 16 hours" and Why early; a Cancelled audits card. `components/CancelAudits.tsx`, exported by `index.ts`, on the Admin property page.
- Manual A7.4 and A7.5 rewritten for the window and the cancel; Figure A7-05, the card.

**Proved**
- API: `guardAndUndo.test.ts` 11 - tomorrow refused for the owner; reception catches up two days in a row; reception refused today, the GM warned, the owner and an Admin asked a reason; the GM refused without one and the reason kept; reception and the GM refused the cancel, an Admin let in; the dry run's audits, charges, no-show and moves, nothing written; one-at-a-time refuses an older day; a standing tax invoice refuses; the cancel reverses both nights, books the no-show again and holds its room, moves the charge and the closed drawer, keeps the record and an audit line; the day run again charges the night again (3 lines, ₹2,000 standing); pms_app setting the flag cannot move a closed drawer. The whole folder 59 of 59.
- Pune starts sixty days back in `nightAudit.test.ts` and `corrections.test.ts`: it is provisioned on today and those files close day after day, which the new rule refuses (14 failures first, then none).
- The API folders that close days or read the guard (businessDate, roleGate, accounting, front-desk, admin, reports, guest-messaging's reports, channel-manager's availability): 775 of 775 in 57 files. Database: 1,892 assertions; all 255 migrations re-runnable. Web: night audit, admin, the manual, boundaries, primary action, migration numbers: 171 of 171. Types 0 and 0.
- Fail-first, from saved copies: the `not-begun` blocker taken out and `CHARGED` without its undo lines - exactly two tests failed ("refuses tomorrow…", "charges the night again…"); both files restored, hashes equal.
- On screen, on the local demo in this copy's own database (`fidato_na`, API 8812, web 5192): the window's three facts, Close off until ticked; 31 Oct and 1 Nov caught up with no reason; the owner asked "Why now", the GM shown the Warning, Close off until a reason, the day closed and "Under 16 hours" with the reason in Closed days; then "3 November has not begun at the hotel: it is 2 November there." on the card. The Admin card: dry run, cancel back to 2 Nov - the run cancelled with its reason, both room nights reversed, a charge dated 3 Nov moved to 2 Nov; 2 Nov closed again charged 2 rooms. Figure A7-05 taken there.

**Left open** - for the owner: see the helper's report (bills moved to the chosen day whatever day they were made on; what a cancel does to emails and exports already sent).

---

## 2026-10-16 · The night audit opens at its time; rooms in number order (the owner's D27-338)

**Asked for:** "the night audit needs to be locked till 16:00, so till this time no one can do the night audit for that day" - a per-hotel time, 16:00 to begin; nobody before it; a day already behind always closes. And, checked first: Mathura's rooms (1A ... 11B) listed 10A, 10B, 11A, 11B, 1A ... - number order in the lists.

**Shipped**
- Migration 228: `hotels.night_audit_opens_at` (16:00) and the collation `app.room_order` (ICU numeric).
- `nightAudit.ts` `blockersFor`: a "not-yet" blocker when the business date is the hotel's today (or ahead) and its clock is before the time - so the checklist's Run is grey with "The night audit for 16 Oct opens at 16:00, by the hotel's clock." and the run refuses the same. A day behind is never locked.
- The setting: Settings → Times and rules (`inventory/components/FrontDeskCard.tsx`, `PATCH /front-desk`), the owner's and an admin's (the GM still saves the hours; the time is sent only when changed); `isOwnerOrAdmin` through the admin service's front door.
- Room order: 16 lists in the API order by `number collate app.room_order` (housekeeping, the rooms list, the night audit and its report, the till's charge-to-room list, guest requests, wake-up calls, key cards, loyalty, equipment, room setup's ties); the website's own sorts (`front-desk/data/stays.ts`, `StayView.tsx`) are number-aware.
- Manual A7.3 (the new refusal, D27-338 in "Why") and A17 (the setting; Figures A17-35, A17-36 retaken), rebuilt.

**Proved**
- Web types 0, API types 0. API: `opensAt` 5 (locked at 23:59, the run refused and nothing written, a day behind not locked, open at 00:00, the GM refused the time but saves the hours, an admin sets 17:30, 25:00 refused), `roomOrder` 1 (1A, 2A, 9, 10, 10A, 11B), `nightAudit` 23, `roomRemove` 4, `roomLimits` 3. Web: inventory, night-audit, front-desk - 29 files, 146 tests.
- The lock taken out and the rooms list back on text order: 2 failed; restored.
- On screen: Times and rules shows "Night audit opens 16:00" and its field (the first picture showed a dash: the local API predated the change - restarted, 228 applied locally).

## 2026-10-12 · Run hidden from roles that may not run it; the Arrivals check reworded (D27-305 (3), (4))

**Asked for:** the owner's D27-305, through the master: hide "Run night audit" from the Revenue Manager and the Viewer with the right the server checks; say a retention posts only if the booking has cancellation terms.
**Shipped:** `pages/NightAudit.tsx`: Run is drawn only for `can(role, "create", "invoice")`, roleGate's `CLOSE_DAY`; the card and its reasons stay for everybody. `api/.../checklist.ts`: "An arrival left unchecked at roll-over becomes a no-show. A retention posts against it only if the booking has cancellation terms."
**Proved:** `nightAudit.test.tsx` 8/8; its two new cases (revenue_manager, read_only) seen failing with the check forced true. Opened on the local demo (this copy's API on the master's `fidato`): the Revenue Manager sees the card and no Run; Reception sees Run; the new Arrivals words.
**Left open:** the manual's A7 (on `manual-rest`) says Run "is never hidden" - to change at the book merge.

## 2026-10-01 · A day use is charged at check-in, never by the run (D27-225); ORIGIN on the front door

The booking and bill lane, `fix/fees-dayuse-1oct`, the master's approved plan. `roomNight.ts`: `POSTS_TONIGHT` is `CHARGEABLE` plus "never a day use" - the run's SQL is the same; a NAMED stay (the check-in) is read by `CHARGEABLE`, so a day-use stay's day is charged at its check-in. `RoomNight.day_use`; `roomNightWords` says "Room N · day use"; the room join also matches a hold that starts and ends the same day (015's day-use hold), which only a day use has. `nightAudit.ts`: `ORIGIN` exported through `index.ts` for finance's postings route (a corrected fee keeps its section, D27-223).

## 2026-10-01 · The nights still to come, by the run's own rule (FIN-24)

The booking and bill lane, `fix/review-1oct`, from the master's pre-launch review. `roomNight.ts`: the "a room line already pays for this night" test is one expression, `CHARGED(night)`, which `POSTS_TONIGHT` now uses for tonight - the same SQL, written once - and a new `nightsToCome(client, hotel, stay)` uses for each night from today to departure, for finance's Bill tab. Exported through `index.ts`. The run's figures, order and conditions are unchanged: `nightAudit.test.ts` 23 and `corrections.test.ts` 20 passed after it.

## 2026-09-30 · One night's room charge in one place: `roomNight.ts` (D27-204)

**Asked for:** the owner's D27-204 - the first night's room charge is posted at check-in, the audit posts each later night and never the first one twice - by the booking and bill lane (`fix/booking-bill-30sep`), with the master's yes on these exact hunks; this service has no lane.
**Shipped:** `api/src/modules/night-audit/roomNight.ts`, new: `POSTS_TONIGHT`, the run's read of the stays to charge (`roomNightsDue`) and the insert (`postRoomNight`), MOVED from `nightAudit.ts` as they stood. `nightAudit.ts` re-exports `POSTS_TONIGHT` for the checklist and calls the two functions; `index.ts` exports them, and `roomNightWords`, for the front desk's check-in and finance's bill route. **No figure, order or condition of the run changed:** the read gains two read-only columns (`gst`, `tax`, by `app.gst_rate_or_null`) and an optional one-stay filter the run does not pass; the insert takes its `source_type` as a parameter and the run passes `night_audit`.
**Kept as they are (the owner, D27-205):** a night somebody reversed is not charged again by the run; the run's record counts what the run posted.
**Proved:** `nightAudit.test.ts` 23 passed and `corrections.test.ts` 20 passed, one file at a time, before the move and after it. The front desk's `firstNight.test.ts` runs the audit twice through the route: the night check-in posted is not posted again (the run posts 1 room of 5, the one checked in while there was no GST rule), and the next night posts night 2 for all five.
**The checklist's line** under "Room charges to post" said "(a walk-in's whole stay is charged at check-in)"; with the master's yes it says "(the first night is charged at check-in)" (`checklist.ts`, that one sentence).
**Commits:** e7564506, 700fd4d0.

---

## 2026-09-29 · The folio lane: one correction for Closed days and Change rate; a room line's slab per night (NA-12, D27-162)

**Asked for:** the owner's D27-162: Change rate corrects charged nights through the Closed days correction; the slab-on-the-whole-amount bug fixed. Branch `folio/edit-29sep` (from cp6 ca02e37, round F's `fix/leftovers-28sep` merged in), copy `.claude\worktrees\nervous-spence-42dcae`, database `fidato_s31`, API 8871, web 5271.
**Shipped:** `correctClosedCharge` on the server's front door (`index.ts`): the correction route's body, moved unchanged, so finance's Change rate corrects a closed night through the same correction row, reversal and right charge. The fix: a room line's slab asked on its price a night (`POSTING_NIGHTS`), not the whole line (DEFECTS NA-12).
**Proved:** tsc clean; the server loads with the new import. API `corrections.test.ts` 20 passed (3 new: the slab per night, Edit sent to Closed days, Change rate through the correction for the GM and not reception); with the per-night division taken out, the two slab cases failed (18% for 5%). The new cases run last: first, they moved two older cases' count of the day's corrections (1 → 3, 6 → 8).
**Commits:** 271d93d, 5e606c3, e64a39e.

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149), part B: the screen guarded by its menu entry

**Shipped:** `routes.tsx`: `RequireAccess` (resource `report`), as round B guarded the reports: the server refuses its reads to a role without `report` (D27-141). On screen, Housekeeping: "This page is not part of your role". Web night-audit tests passed.

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149): "Room charges to post" counts what the run posts (QA NA-5)

**Asked for:** QA NA-5: the checklist said 6, the run posted 0. Branch `fix/leftovers-28sep`, copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:** the run's stay predicate is one exported text, `POSTS_TONIGHT` (`nightAudit.ts`), used by the run and by the checklist's count, which also leaves out complimentary rooms (the run skips them) and stays due out today (the run is refused until they leave). The card's sentence says what is and is not counted. NA-11.
**Proved:** `api/test/modules/night-audit/nightAudit.test.ts` 23 passed; the walk-in test now asserts the count drops by one once the whole stay is posted, and failed with `checklist.ts` put back ("expected 1 to be +0"). On screen (fidato_s30, 26 Aug): 0 to post, with two in-house stays already charged for both nights at check-in.

---

## 2026-09-28 · Fix round C: the audit asks first; the restaurant's struck dishes in its figures

**Asked for:** the owner's D27-116/117 through the master: QA NA-1 (Run night audit on one click); D27-119's reason "in the day's report" - the owner chose the night audit as well (fix round C, answer 4). Branch `fix/restaurant-audit-28sep` from cp6 `631ce1f`.
**Shipped:** the confirm on Run (`pages/NightAudit.tsx`); `restaurant.struck` in the run's result (`nightAudit.ts`, through `../pos/index.ts`). Nothing the audit posts, marks or moves changed.
**Proved:** see DEFECTS NA-10. **Left open:** nothing of this round. **Commits:** on the branch.

---

## 2026-09-25/26 · Correcting a closed day's other charges (D24-13, D25-5 to D25-11)

**Asked for:** the master's lane brief of 25 September: D24-13, left open on
the 24th - Closed days corrected only a closed day's room and no-show charges.
Extend 134's correction (same table, same exception, same panel), not a second
mechanism; update the desk's Reverse; prove the Night Audit and Manager reports
for that day move by exactly the correction. Branch
`night-audit/other-charges-25sep`, from cp6 `fb7b2e2`; cp6 `59b5776` merged
before the checks.

**The owner's answers** (`docs/briefs/decisions-2026-09-25.md`, D25-5 to
D25-11, each the recommended answer): every charge, never a payment, refund or
discount (D25-5); a restaurant bill on a room is corrected on the room bill
only, the restaurant's own bill, day end and sales stay as rung (D25-6); drinks
whose VAT bill stands are refused, "Cancel the VAT bill instead." (D25-7); the
same limits as a room charge (D25-8); a charge that is not the room keeps the
tax it was charged at (D25-9); a corrected restaurant bill stays under "POS to
PMS Posting" (D25-10); the desk's Reverse words (D25-11).

**Shipped:**
- `db/migrations/139_closed_day_other_charges.sql` - one column,
  `closed_day_corrections.origin`: where the charge first came from, carried
  through a correction of a correction. Nothing else in 134 changes.
- `api/src/modules/night-audit/nightAudit.ts` - `CORRECTABLE` is every standing
  charge but payment, refund, discount and tax lines (the reports' own list);
  the day's list names each line's kind (room, no-show, restaurant, or its
  category) and the VAT bill standing on a drinks line; the correction refuses
  a standing VAT bill before any write, keeps `origin`, and gives the right
  charge its tax scheme (a drink's VAT stays VAT).
- `api/src/modules/reports/builders/manager.ts` (reports', approved by the
  master) - a correction whose origin is the till stays in the POS bucket.
- `api/src/modules/finance/postings.ts` (finance's) - the Reverse's two
  sentences (D25-11).
- `components/CorrectDay.tsx`, `data/nightAudit.ts` - the panel lists every
  charge by its kind, refuses a drinks line with a VAT bill on sight, and says
  "The tax stays at the rate it was charged at." for a charge that is not the
  room.

**Proved:** the six checks on the merged tree (`ee68680`, cp6 `59b5776` in),
26 September 21:03-21:59, each exit 0: web types; api types; web tests 71
files, 662 tests; api tests 94 files, 1468 tests (139 migrations); database
tests, all 1154 assertions; the replay, all 139 migrations re-runnable.
`corrections.test.ts` 17 tests; each new rule was broken on purpose and a
test failed without it (four runs: the Manager bucket, the Reverse words, the
VAT bill refusal and the VAT scheme - 5 failed; the origin carried through a
second correction - 1 failed; "every charge" - 5 failed; the refund kept out -
2 failed). `nightAudit.test.tsx` 6 tests; the new one fails without the panel
change. On the screen (fidato_s8, 5EL, 25 Aug closed through the audit route
after the desk and till had done their day): the panel at 1280 and 390, the
drinks line refused with its VAT bill, the restaurant food corrected 1,660 →
1,460 and the minibar taken off through the screen, the desk's Reverse on the
closed day's drinks line. The Night Audit and Manager reports for 25 Aug moved
by exactly -550 net, -27.50 tax (-577.50), nothing else; POS to PMS Posting
-210, Food 0. Screens and both reports' PDFs, before and after, in
`.local/screenshots/2026-09-25-closed-day-others/`.

**Found:**
- The Manager report's Revenue summary counts the restaurant from its own bills
  (`pos_orders`), so a corrected restaurant bill moves it only by the other
  charges: D25-6's answer, as the owner was told when asked.
- The Night Audit report's Misc. Charges joins `pos_orders.id` to a till line's
  `source_id`, which is the TICKET's id (till.ts, pos.ts), so its Outlet and
  Order columns are never filled for a restaurant line. Read in the code, not
  fixed (reports' file).
- An outside till voiding a ticket whose line was corrected on Closed days
  would hit 021's one-reversal index and answer 500 (pos.ts void has no
  "already reversed" check). Read in the code, not reproduced.
- NA-7: mine, a `grep -r` through the copy's node_modules junction.

**Left open:** the three found above.

**Commits:** see the branch.

## 2026-09-24 · Correcting a closed day (D22-18), and a walk-in charged twice (NA-5)

**Asked for:** the master's lane brief of 24 September: D22-18, the owner's "a
GM screen; a reason is required, and the old and new figures are both kept",
built to the plan in `docs/briefs/closed-day-correction-plan.md` once the owner
answered its eight questions; and the three questions the menu heading picker
left (POS). Branch `night-audit/finish-24sep`, from cp6 `c4a6c75`.

**The owner's answers**, all in `docs/briefs/decisions-2026-09-24.md`:
D24-1 to D24-8 (the plan's eight, each the recommended answer), D24-9 (the
desk's Reverse says where to go), D24-10 to D24-12 (the menu picker, all as
built), D24-13 (the desk's Reverse on a closed day's minibar or laundry: said,
fixed later) and D24-14 (NA-5, below: fix the audit now).

**Shipped:**
- `db/migrations/134_closed_day_corrections.sql` (134: cp6 took
  130-133 after this branch left it) - `closed_day_corrections`, append-only,
  hotel-isolated; written only by the owner, an administrator or the GM there,
  or a group administrator (`app.corrects_closed_days`), and the row names who
  really did it. 012's `app.reject_closed_business_date`, same signature, with
  one exception: a line naming a correction of the same property and day,
  posted by someone who may correct it. Every other door refused as before, in
  the same words. Re-runnable (the posting is referenced by its own id: 014
  re-adds `(hotel_id, id)` on every run and a dependent stopped it halfway).
- `api/src/modules/night-audit/nightAudit.ts` - `GET days/:date/charges`,
  `POST days/:date/corrections` (every refusal before the first write; the
  reversal and the right charge on the closed day; a room charge's GST worked
  out again by `app.gst_rate` for its new amount, a no-show charge keeps its
  rate); `GET /runs` adds `corrections` and `correctedRevenue`, which moves only
  for the room charges the AUDIT posted (a walk-in's line never was in its
  figure - found on the screen, where it would have read "₹0 → -₹500").
  NA-5: the audit's "already charged tonight?" reads the nights a line pays for.
- `api/src/roleGate.ts` - the corrections route on `reservation` · approve.
- `api/src/modules/finance/postings.ts` (finance's) - the desk's Reverse on a
  closed day's line: NA-6, D24-9, D24-13.
- `api/src/modules/reports/index.ts` (reports') - `POSTING_NIGHTS` exported,
  so the audit reads a line's nights the way the reports do.
- `api/scripts/reset-property.ts` - clears `closed_day_corrections` before the
  bill lines, its append-only guard lifted with the others
  (`resetOrder.test.ts` named it).
- `src/modules/night-audit/` - `components/CorrectDay.tsx` (the panel),
  `data/nightAudit.ts` (two calls), `pages/NightAudit.tsx` (Correct or
  Corrections on each day, "Corrected", old → new, the rule under the heading).

**Found:**
- NA-5 (fixed, D24-14) and NA-6 (fixed): `DEFECTS.md`.
- A copy's own dev server never reloaded: `vite.config.ts` ignored
  `**/.claude/worktrees/**`, which is every file in a copy. Already fixed on
  cp6 (`9dfdd3f`) after this branch left it.
- The folio shows the night audit's line as "room · <a staff uuid>" where the
  desk's line shows a name (finance's FolioPanel; seen, not touched).
- The printed Night audit report's Room Charges and Checked Out columns overlap
  (reports' PDF; seen in the saved PDFs, not touched).
- **Two mistakes of mine, caught by the whole API suite** (for the root
  MEMORY): the correction test's booking outlives the file (it sits on a closed
  day) and its reference ended in `Date.now()`; `app.next_reference` takes the
  largest number a reference at the property ends in, so every later booking at
  Pune became `FH-PUN-2609-1790239558818` and two booking-reference tests
  failed. And a release dirties the room (074): my two new stays left two more
  of Pune's ten rooms dirty, and the identity and guest tests found no clean,
  free room. Both tests now leave the room released and clean.

**Proved** (in this copy). The six checks, on this branch with cp6 `a733ca4`
merged in, exactly the tree the master merges: web `tsc` exit 0; API `tsc`
exit 0; web suite 629/629 in 68 files, exit 0; API suite 1433/1433 in 90
files on 134 migrations, exit 0; `db/tests/run.sh` all 1131 assertions,
exit 0; `db/tests/rerun.sh` all 134 migrations re-runnable, exit 0.
- `db/tests/modules/night-audit.sql` - 14 new checks. Each guard was switched
  off in turn and its check failed: the line's role test, its day, its
  property, the whole exception, who writes a correction, the name it keeps,
  append-only, the reason, the administrator.
- `api/test/modules/night-audit/corrections.test.ts` - 12 tests: the GM's
  correction leaves the old line, puts the reversal and the right charge on the
  closed day, and moves the Night Audit report's Room Charges, its tax and its
  Daily Sales and the Manager report's Room Charges by exactly -500 (and -25
  tax); Closed days old → new; reception 403; no reason, a line already
  corrected, a laundry line, a day not closed, a day older than last month, an
  invoiced bill each refused writing nothing; a checked-out guest's charge
  taken off (D24-8), and a correction of a correction still moves the audit's
  figure; the desk's two Reverse sentences. Seen failing with the invoice,
  month, closed-day and desk checks removed, and with the roleGate row removed
  (roleGate's own test named the route).
- `nightAudit.test.ts` - "does not charge a night a walk-in's whole-stay line
  already paid for": `expected '2' to be '1'` with the old condition.
- `nightAudit.test.tsx` - 2 new: reception sees Corrections and no Correct, and
  old → new; the GM's Save waits for a reason, an invoiced bill's line is off,
  an older day's Correct is off, and the figure is sent. Seen failing with each
  rule removed.
- **The screen, opened** at 5EL in `fidato_s4`: 25 and 26 August closed with
  the real Run button as the GM; the correction saved with a real click; the
  26 August reports saved before and after as PDFs and pictures in
  `.local/screenshots/2026-09-24-night-audit/`. Every figure for the day moved
  by exactly the correction, -₹3,373.66 (Night Audit report Room Charges
  ₹14,063.04 → ₹10,689.38; Manager report today ₹16,920.04 → ₹13,546.38, month
  so far ₹4,26,610.28 → ₹4,23,236.62). A day-use charge on 25 August moved
  Day Use Sales and Total Sales by exactly -₹300, and left the audit's ₹0.

**Left open:**
- A closed day's minibar, laundry or restaurant line cannot be corrected
  anywhere (D24-13).
- Live bills were not looked at for NA-5's double charges (D24-14: the GM takes
  them off on Closed days; an invoiced bill needs a credit note).
- A no-show who arrived: only the charge comes off here (D24-7); the booking is
  the front desk's, not asked yet.

**Commits** (on `night-audit/finish-24sep`): `a0ce93d` the work; `3df72f0` and
`7d911f3` cp6 merged in (`9dfdd3f`, then `a733ca4`); `c900afb` and `de424c8`
the migration renumbered to 133, then 134, and who may correct written out
rather than read from `app.manages_hotel` (which the admin lane's 133 widened);
and this entry.

---

## 2026-09-17 · D17-12 and D17-13: a second press shows the record; the closed days are listed

**Asked for:** the master chat, relaying the owner's answers of 17 September
(`docs/briefs/decisions-2026-09-17.md`). **D17-12** (NA-3): a day already closed
is not run again — a second press, at the same moment or later, changes nothing
and shows the record that was made; any correction to a closed day's record
needs the GM. **D17-13** (NA-1): a history of closed days on the Night audit
screen — who ran it, rooms posted, revenue, no-shows. And: `nightAudit.test.tsx`
waited one second for "Run night audit" and failed on a busy machine.

**Shipped** — on `night-audit/closed-days-d17`
- `api/src/modules/night-audit/nightAudit.ts` — `POST /run` takes the advisory
  lock 006 described; a day already closed answers 409 with `alreadyClosed` and
  the `record`; the day is required (400 without it); a day the property is not
  on is refused; `run_by` is written. `GET /runs` lists completed days with who
  ran each, through `app.colleague_name`. One reader, `closedDays`, serves both.
- **`db/migrations/100_closed_day_record_needs_gm.sql`** — a completed run is
  corrected only by the property's owner or GM, or a group administrator.
  Re-runnable, writes no rows. **Renumbered 100 by the master at merge (099 went to POS).**
- `src/modules/night-audit/pages/NightAudit.tsx` — the **Closed days** card
  (day · ran by · closed · rooms posted · room revenue · no-shows; a dash where
  the record holds nothing; loading, failed and empty states from `DataTable`),
  and the record card shown when Run meets a day already closed.
  `data/nightAudit.ts` — `listClosedDays`, `ClosedDay`.
- Tests: API "a stale screen" (five) and "the closed days"; database
  `db/tests/modules/night-audit.sql` (new, 11 assertions); web
  `nightAudit.test.tsx` (three), with 10-second waits inside a 30-second test.
- `DEFECTS.md` — NA-1 and NA-3 fixed, NA-4 new. `MODULE.md` — the endpoints,
  what the screen reads, the table and 100.

**Found**
- **`run_by` has existed since 006 and nothing wrote it**, so "who ran it" needed
  no migration — and every day closed before today shows a dash.
- **NA-4:** the shared test setup's `StubApiError` drops the refusal body, so no
  web test can see a payload; the real class keeps it (checked in the built
  bundle). Worked around in this service's test; the stub is the master's.
- My first race test fired two requests side by side and they did not overlap
  (one came back refused on the OLD code) — it would have passed or failed by
  timing. It now holds the run table until both presses are seen waiting.
- My first round of new API tests used three-night stays and pushed Pune out of
  clean rooms, breaking "lets a manager waive it". One-night stays now.
- A `timeout 580` around `npm test` killed the harness before its cleanup on a
  loaded machine and left `fidato_test_4380` behind (created 14:11:50, unused);
  dropped. Long suites run in the background without a timeout now.

**Proved**
- **Seen to fail first.** API, against the old server: 5 failed — the stale
  test (no record), no day (200, closed a day), a day the property is not on
  (200), the race (**both presses 200**) and the closed days (no `ranBy`).
  Database, without 099: a clerk's four corrections all went through (6 of 11
  failed). Web, against the old page and data: all 3 failed.
- **The screen, opened** on this copy's own API (8797) and web (5197), database
  `fidato_night_audit`, signed in as the Owner, Pune. Two tabs on the Night
  audit screen, both "closing Wednesday, 16 September 2026". Tab 1: Run → "is
  closed", and Closed days read `16 Sep 2026 · Group Owner · 17 Sep 2026, 3:15
  PM · 0 · ₹0 · 0`. Tab 2, still saying the 16th: Run → "16 September was
  already closed. Reload to see today. Nothing was run again. The record that
  was made: Ran by Group Owner · closed 17 Sep 2026, 3:15 PM · rooms posted 0 ·
  room revenue ₹0 · no-shows 0", and its list refreshed. Database afterwards:
  one run at Pune, `run_by` owner@fidato.in, business date 17 September. Console:
  only the 409 of the refused press. At 375px: the list is one card per day,
  no sideways scroll, nothing outside the viewport.
- **Gates, on the tree committed:** `npx tsc -b --force` exit 0 · `npx vitest
  run` 28 files, 271 passed, exit 0 · `cd api; npx tsc --noEmit` exit 0 ·
  `cd api; npm test` 39 files, 760 passed, exit 0 · `bash db/tests/run.sh` all
  747 assertions, "closed day record" 11/11, exit 0 · `bash db/tests/rerun.sh`
  all 99 migrations re-runnable, with a property between passes, exit 0 ·
  `npm run build` exit 0, "no test sign-in in dist".
- **Two red runs on the way, both read before they were believed.** The first
  full web run: 2 front-desk tests killed at vitest's 5 s under load; both files
  passed alone (14/14). The second full API run: `isolation.test.ts` lost its
  Postgres connection and `padTotal.test.ts`'s setup passed 30 s, with 85 node
  processes on the machine; the next run, on a quiet database, was the green
  one quoted above.

**Left open**
- `GET /:code/night-audit/can-run` still has no caller; not decided.
- No screen corrects a closed day's record; the database allows only the GM.

## 2026-09-16 · NA-2 fixed: a stale close is refused — and NA-3 found

**Asked for:** the master chat, relaying the owner's decision of 16 September:
fix NA-2 by refusing a stale close. The Run button sends the business date the
screen says it is closing; `POST /run` refuses when that day is already closed,
says so ("25 August was already closed. Reload to see today.") and changes
nothing. Do not change what the audit posts, marks or moves. Commit the
stale-screen test. The next deploy waits on this fix.

**Shipped** (`91f7bb7`)
- `api/src/modules/night-audit/nightAudit.ts` — `POST /run` reads
  `{ businessDate }`. A day with a completed run is refused (409) before the
  first write; a date that is not a date is a 400; no date is answered as
  before. The header and the unreachable "already closed" branch's comment say
  what now catches a second press.
- `src/modules/night-audit/data/nightAudit.ts`, `pages/NightAudit.tsx` — Run
  sends the day the heading names.
- Tests: `api/test/modules/night-audit/nightAudit.test.ts` "a stale screen"
  (two) and `src/modules/night-audit/nightAudit.test.tsx` (new, the first web
  test in this folder). A test that never sent a request is renamed to what it
  checks.
- `DEFECTS.md` — NA-2 fixed; NA-3 new. `MODULE.md` — the run's body and
  answers.

**Found**
- **NA-3:** two presses of Run for the same day at the same moment charge
  correctly and move the date once, but leave the day's record at 0 rooms and
  ₹0 and tell one person "0 rooms posted". Proved on a scratch database. Not
  fixed — the owner decides; the recommendation is in `DEFECTS.md`.
- The claim I made in round 1 was a file in `.claims/`, which no other copy
  could see (root `MEMORY.md` 281); it was never committed. Removed, and the
  service claimed with `npm run claim`.

**Proved**
- Each new test run against the code before the change and seen to fail: the
  API stale-screen test got 200 and the old code closed the next day
  (`2026-09-22`, 1 no-show, 1 room posted); the bad-date test did not get a
  400; the web test failed with "Run sent no date".
- Gates, in `D:\fidato-night-audit` at `91f7bb7`: `npx tsc -b --force` exit 0 ·
  `npx vitest run` 24 files, 237 passed, exit 0 · `cd api; npx tsc --noEmit`
  exit 0 · `cd api; npm test` 34 files, 425 passed, exit 0 · `npm run build`
  exit 0, "no test sign-in in dist" · `npm run lane -- night-audit` exit 0.
  Not run: `db/tests/run.sh` — no migration or SQL function changed.

**Left open**
- **The screen, in the browser, not yet opened** at the time of this entry —
  this session's preview reads the master's folder, and the check needs this
  copy's own servers.
- NA-3, the owner's. NA-1's history screen, the owner's.
- A caller that sends no date still closes the server's day. None does today.

**Commits:** `91f7bb7`, and the commit that adds this entry.

---

## 2026-09-16 · NA-1 investigated, read-only — and NA-2 found

**Asked for:** the owner started the night-audit chat with its brief
(`docs/briefs/night-audit.md`): claim the service, then NA-1 as an
investigation only — dead code or a missing button? — and write down which
sources the screen reads. Change nothing the audit posts, marks or moves.

**Shipped** — documentation only; no code, no migration.
- `DEFECTS.md` — NA-1's answer, and **NA-2**, new.
- `MODULE.md` — "What the screen reads, and from where"; the endpoint table
  says which routes write and which date each one uses; the claim now points
  at `.claims/`.
- `.claims/night-audit.md` — made first, deleted when this session stops.

**Found**
- **NA-1:** neither uncalled route writes anything. All three routes were born
  in `2a8076e` (29 August), and no screen has ever called either GET. `runs` is
  a history screen that was scored built on its endpoint alone (`PROGRESS.md`,
  Stage 5, unit 9). `can-run` duplicates the checklist's `canRun`, except that
  it answers for the server's date. Recommendation to the owner: keep `runs`
  and build the history; keep `can-run` until NA-2 is decided.
- **NA-2:** a Night audit screen that did not see the day close keeps offering
  to close it, and Run closes the NEXT day — the next night's room charges,
  the next day's arrivals marked no-show and their rooms released — provided
  nobody is due out that day. `POST /run` takes no date, and its "already
  closed, here is what that run did" branch can never be reached.
- **Production, read-only:** 5 Elements closed 9 and 10 September in the same
  minute (10 Sep, 16:01 IST, 0 rooms posted), and nothing since. Its business
  date is 11 September; the 17 postings dated 11 September were made between
  10 and 16 September. Nobody in house, no confirmed arrival pending, no desk
  drawer open.
- **Not this service's:** `DB=… ./db/migrate.sh --with-dev-identities` on a new
  lane database printed `ERROR: dev-identities: expected 3 staff with dev uids,
  found 0` and then a green "✓ local sign-in accounts linked", and exited 0.
  Reported to the owner for the master.
- The result card never shows `retentionCharged` or `noShowsWithoutTerms`,
  which the run returns (in `MODULE.md`; a change a person would see, so the
  owner's).

**Proved**
- NA-2, with a throwaway test in `api/test/modules/night-audit/` run once
  through `npm test` (the harness's scratch database, dropped afterwards), then
  deleted: 1 passed, exit 0. The figures are in `DEFECTS.md`. Afterwards
  `git status` showed only the claim, and no `fidato_test_*` database was left.
- The production figures: two `psql` reads over ssh with
  `default_transaction_read_only=on`. Nothing was written.
- Gates, run in `D:\fidato-night-audit` at `07e7f30` plus these Markdown
  changes: `npx vitest run` — 19 files, 212 passed, exit 0;
  `cd api; npm test -- night-audit` — 15 passed, exit 0;
  `npm run lane -- night-audit` — "All inside the night-audit lane", exit 0.
  Not run, because nothing they check changed: `tsc`, the full API suite,
  `db/tests/run.sh`, the build.

**Left open** — NA-1 and NA-2 wait on the owner. Nothing is fixed.

**Commits:** on `night-audit/na-1-investigation`, not merged.

## 2026-09-15 · moved into its own folder

**Asked for:** the owner, 15 September — one folder per hotel service, so
one agent can be given one service and several can work at once
(`docs/SERVICE-FOLDERS-PLAN.md`).

**Shipped**
- Step 3 (`e9dd6b1`): the menu entry in `nav.ts`, the screen address in
  `routes.tsx`, the front door `index.ts` and a stub `MODULE.md`; on the
  server, `api/src/modules/night-audit/index.ts`, at first mounting
  `api/src/routes/nightAudit.ts`.
- Step 4a (`23cd2e4`): the night audit's calls were cut out of `billing.ts`
  into their own `nightAudit.ts`, in place.
- Step 4 (`66a685c`), moved into this folder:
  - page — `NightAudit.tsx` (from `src/pages/`)
  - data — `nightAudit.ts` (from `src/data/repositories/`)
- Step 5, the server (`489271d`): `nightAudit.ts` moved to
  `api/src/modules/night-audit/`, and the pre-flight checklist came out of
  the old `billing.ts` into `checklist.ts`; `nightAudit.test.ts` had moved to
  `api/test/modules/night-audit/` in `3424882`.
- This brief (`MODULE.md`), this log and `DEFECTS.md`, written from the code
  at `c804aa2`.

**Found**
- Writing the brief: `GET /:code/night-audit/can-run` and
  `GET /:code/night-audit/runs` have no screen calling them (the API tests
  and `api/scripts/capture-demo.ts` do). The stale "THE NIGHT AUDIT DOES NOT
  RUN" header stayed behind in finance's `billing.ts` (finance's FIN-1).

**Proved**
- The move commits report web types clean and 204 web tests.
- For the brief, at `c804aa2`: `npx vitest run src/test/boundaries.test.ts`
  — 4 passed, exit code 0. The whole web suite in this worktree, which has
  no copy of the untracked root `.env`: 173 of 204, exit code 1 (19 failures
  in `src/App.test.tsx`, 10 in front desk's, 2 in reports'); with
  `VITE_ALLOW_DEV_AUTH=1` and `VITE_DEMO_MODE=1` set, 200 of 204 (the 4 left
  in `src/App.test.tsx`, not investigated). This change is Markdown only.

**Left open**
- The two endpoints with no screen.

**Commits:** `e9dd6b1`, `23cd2e4`, `66a685c`, `3424882`, `489271d`, and the
commit that adds this file.

---

## Before the move — entries in the root CHANGELOG.md

Read them there. Date · title:

- 2026-09-15 (plan) · One folder per service
- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (step 3) · A menu for each person, and the search it depends on

Before 8 September the root file records nothing: `git log` and
`PROGRESS.md` are the record for that time (the root file's own note).
