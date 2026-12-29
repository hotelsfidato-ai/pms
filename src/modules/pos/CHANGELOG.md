# Changelog — the restaurant (POS)

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits — and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`.

---

## 2026-12-30 · A charge with no tax, chosen each time (migration 354)

**Asked for:** the owner, 30 December: "need to add additional charges in bill, but tax should not be applied on that ... an option ... it's their discretion" (service charge, one day liquor permit).
**Shipped:** `POST .../charges` takes `taxed` and `agreed`; Add a charge has two usual names to tap, No tax (first) or GST, and the guest's yes for a service charge, which prints "(voluntary)". `tax_scheme = 'none'` for a charge only, at 0, on the bill and on a room's bill. No bill discount, coupon, owner's allowance % or percentage service charge is on it (`app.pos_order_discountable`). The till shows "Not taxed" apart from Taxable; Item sales gives it no discount; the invoice names it apart; GSTR-1 says the month's sum. A till from before 354 sends no choice and is taxed as before. Decisions D30D-1 to 3. Manual A8.7, built.
**Proved:** 6,000 practice bills, 65,644 lines of figures, identical before and after 354 applied twice. 68 server tests in the seven files it touches; `itemDiscount.test.tsx` 14/14; the database's own refusals in `pos.sql`. Opened at 1280 and 375 pixels, the paper bill and a room's invoice too; one bill worked out by hand (₹1,265.21).
**Left open:** the phone app prints a "CGST 0%" row for such a charge; its totals are the server's. An invoice's lines are read from the bill as it is now, so a charge put on the room AFTER its invoice shows on that invoice's lines (not its total): older than this, 0 of 132 live invoices, for its own lane.
**Commits:** `release/r48`.

## 2026-12-28 · Lane bill-items-47 (2): a charge that is not a dish (migration 353)

**Asked for:** the owner, 28 December: "Need to some additional charges in the total billing like Service Charges etc. Please add option in the billing".
**Shipped:** `POST .../till/orders/:id/charges` {name, amount} (roleGate TILL) and **More, Add a charge** on the Till, the Tables panel and the Terminal: what it is for and its rupees, a line of the bill, taxed as the restaurant's food, never on a KOT or in the Kitchen, taken off with its X while the bill is open. "Service charge" in any spelling of its spaces and capitals is refused, by the route and by the table: that one is voluntary and has its own line. In Item sales, the Manager report and NC bills it is under Other charges. MODULE.md, "A charge that is not a dish". Manual A8.7 (Figure A8-61), A8.8, A11, built.
**Found:** a packing charge could stop the GSTR-1 file (REP-25), fixed as a charge would have done the same. On a phone, a short price left a dish's buttons on two lines (POS-42).
**Proved:** `itemDiscount.test.ts` 25/25 (seven new) and `itemDiscount.test.tsx` 12/12; the database's own refusals in `db/tests/modules/pos.sql`; every existing bill the same to the paisa with the finished 353 (the lane's report). Opened at 1280 and 375 pixels: the Till, the Tables panel, the Terminal, the bill paper, the Kitchen, Item sales.
**Left open:** on a phone the Terminal's More menu is wider than the screen for a waiter (the reason under Coupon is cut at the edge); it was before this lane, and the menu is a shared component.
**Commits:** branch `worktree-agent-ab463f82fbb46b978`.

## 2026-12-28 · Lane bill-items-47 (1): a discount on one item of a bill (migration 353)

**Asked for:** the owner, 28 December: "Need to apply discount on specific item in the bill"; then: for the Owner, an Admin and the General Manager only, everybody else asks and the GM decides, at every hotel, no switch.
**Shipped:** `POST .../lines/:lineId/discount` and `/discount/clear` (roleGate DISCOUNT); a discount request may name a line. The sum is in `app.pos_order_by_tax` and nowhere else (MODULE.md, "A discount on one item"). Screens: **More, Discount on one item** (or **Ask for a discount on one item**) on the Till, the Tables panel and the Terminal; the discount and its reason under the item; "Item discounts" on the Till and on the bill paper, food and liquor papers each their own. Reports: Item sales puts it on that item; the Night audit report's Item Discount column, a dash until now, has its figure; Profit per dish sells at the price after it. Manual A8.7 (Figure A8-60), A8.6, A8.8, A11, built.
**Found:** on a phone the Till's bill ran off the right edge of the screen (four 44px buttons beside a dish's name): the buttons now go under the name. The Night audit report's Item Discount was missed in the first design and found by the manual's own words.
**Proved:** see the lane's report (`.local/lanes/bill-items-47-report.md`). 6,006 bills on the demo, every split by tax and rate, total, paper and day summary read before and after 353: 65,677 lines, identical to the paisa. The same bills with item discounts put on 4,761 of them at random: every total is its parts, no tax group below zero, no paper apart from its bill.
**Left open:** the night audit's own snapshot (`night-audit/nightAudit.ts`) reads the restaurant from its lines and ignores every discount and the service charge; it did before this lane.
**Commits:** branch `worktree-agent-ab463f82fbb46b978`.

## 2026-12-14 · Lane till-tender-card-machine: a payment changed to card names its card machine (POS-41)

**Asked for:** the master: lanes FIN2's and card-machine-picker's "Left open" here, the Till's own "Change how it was paid" (`ModeChange`, `tenderChanges.ts`) to take the card machine and be refused with the hotel's switch on, the same as the desk's Settle, finance's Change how it was paid and the batch settle.
**Shipped:** `POST …/orders/:id/tenders/change` takes `cardMachineId` on each change to card, checked by finance's `cardMachineFor` before anything is written (with the switch on and none named, refused in its words: "Say which card machine took this payment. This hotel asks for it on every card payment."), and kept on the tender's `card_machine_id`; a change away from card still drops it. Web: `changePaymentMode`'s change carries `cardMachineId`; the dialog shows finance's `CardMachineField` once a payment is changed to card, one machine for every part changed to card. No migration. Manual A8 ("Changing how a paid bill was paid"), built; Figure A8-42 unchanged (the demo has no machine, so no picker shows). MODULE.md, DEFECTS.md POS-41.
**Proved:** API on a scratch database: `finance/cardMachines.test.ts` (new: a UPI tender changed to card with the switch on is refused without a machine and with a switched-off one, nothing written, no change kept; with a machine, kept on the tender) and `pos/sentToTheGm.test.ts`: 18/18. Web: `noCharge.test.tsx` (new: the picker appears on a change to card, only machines switched on, the change sends `cardMachineId`), `batchBills.test.tsx`, `manual.test.ts`, `boundaries.test.ts`: 21/21. `npx tsc -b --force` and the API's `npx tsc --noEmit` exit 0. Guards seen failing with the fault put back: the server's refusal (200 where 409 was expected), the server keeping the machine (`m: null`), and the dialog's pass-through (the request without `cardMachineId`); restored, green.
**Left open:** `pos_tender_changes` (237) records from and to, not the machine; the tender carries it, which is what the reconciliation reads.
**Commits:** branch `worktree-agent-a1d87161acfbef554`.

## 2026-12-14 · Lane card-machine-picker (finance's lane, pos screens only): the card machine at Unsettled bills and the owner's allowance

**Asked for:** the master: lane FIN2's "Left open" here, the card machine picker on Tables' Unsettled bills and in the owner's allowance dialog.
**Shipped:** finance's `CardMachineField` above Unsettled bills' Settle buttons (every ticked bill settled by card names the one machine; `settleOrder`'s `cardMachineId`) and in the allowance dialog when there is a rest to pay (`settleToAllowance`'s `rest.cardMachineId`). The server already took both (`till.ts`, 330). Finance's CHANGELOG has the whole lane (FIN-42).
**Left open:** the Till's "Change how it was paid" (`ModeChange`) names no machine on a tender changed to card.
**Commits:** branch `worktree-agent-a01cf6dc667a23016`.

## 2026-12-14 · Lane dec14-followups: "The guest's page" is nobody's name in a list (D14-26, migration 335)

**Asked for:** the owner's D14-26: hide `@service.invalid` accounts from staff lists.
**Shipped:** `app.hotel_people` (149, through which the till's waiter list, Cashier's hand-over and the housekeepers are read) answers `is_active` false for a service account (`app.is_service_account`), so every picker that reads active people leaves "The guest's page" out, and a bill it opened still names it. People, the directory and a property's team: admin's CHANGELOG. Manual A8.10, built.
**Proved:** pos.sql "room dining" (the account not active in `app.hotel_people`), failing with 149's body put back; `roomDining.test.ts` "its account is nobody's name in a list of people" (waiters, housekeepers, People, the directory, the property's team). Numbers: online-checkin's CHANGELOG, this lane's entry.
**Left open:** Bill history's waiter filter no longer offers "The guest's page" (it is a picker); a filter for "ordered by the guest" is not asked for.
**Commits:** branch `worktree-agent-a556feb759c356a9d`.

---

## 2026-12-14 · Lane room-service: room service from the guest's page, straight to the kitchen (D14-7, migration 333)

**Asked for:** the owner's D14-7 through the master: room service from the guest's own page, priced, straight to the kitchen ticket and the room's bill; off until a hotel switches it on and picks the outlet; hours only if the outlet has them; no spending limit; the POS's own order, KOT and charge-to-room paths, no second one; the guest sees sent / being prepared / delivered / cancelled with the reason and cancels only before the kitchen accepts; the staff side shows it came from the guest's page.
**Shipped**
- **Migration 333** `pos_outlets.guest_room_service` (off; one outlet a hotel, a partial unique index). `app.guest_page_account(_make)`: the hotel's guest's-page service account ("The guest's page", `pos` role, `guest-page.<hotel id>@service.invalid`, no login), made at switch-on by somebody at the hotel. `app.guest_dining_outlet` now the switched-on outlet (still: checked in, POS on, not closed for a while, day not closed) and only on the standard price list (POS-40). `app.guest_room_service_as` (both hashes): the account, only for a stay that may order now. `app.guest_food_orders_mine` reads the state from the POS order; `app.guest_food_order_cancel` strikes every dish "Cancelled by the guest from their page" and closes the bill unpaid while every dish is still "sent". No new table.
- **till.ts**: the batch route's body is `ringRound`, shared; `sendGuestOrder` (front door) rings a stored guest order with it, inside the door's transaction, as the account, throwing on any refusal. `guestOrderRound` rings at the switched-on outlet, not "REST". `readOrder` says `fromGuestPage`. `POST /:code/till/setup/room-service` (TILL_SETUP; refuses a Home delivery outlet); `GET /:code/till/setup` carries `roomService`; the account is not counted as a waiter.
- **Screens**: Restaurant setup's "Room service from the guest's page" card (a switch; "Whose menu and kitchen" with more than one restaurant). The Terminal's order reads "ordered by the guest from their page". The guest's "Order to your room" (online-checkin) follows each order and offers "Cancel order" until Start.
- **Manual**: A8.8 (the Terminal) and A8.10 (Restaurant setup, Figure A8-59), built.
**Proved** (this copy, 14 December): web and API typechecks clean (`npx tsc -b --force`, `npx tsc --noEmit` in api/, both exit 0; `npm run strip-check` 301 files); web `roomDining.test.tsx`, `tillSetup.test.tsx`, `guestOrders.test.tsx`, `wave3.test.tsx` 26/26; API `roomDining.test.ts` 10/10 and `roleGate.test.ts` 80/80; `db/tests/run.sh` from zero, all 2343 assertions, "room dining" 27/0. The rollback test: the account made the bar (223), so addOneLine refuses a kitchen dish after the basket was stored, and neither the basket nor a bill is kept.
**Left open:** see the questions in the lane's report (when it is charged; the account in people lists; legacy waiting orders).
**Commits:** this lane's branch.

## 2026-12-11 · Release 44, lane FIN2 (finance's lane, pos data only): a card tender names its card machine (migration 330)

**Asked for:** the master: the card machine on the restaurant's card tender, and the settle screen's picker once lane POS2 was merged.
**Shipped:** `pos_order_tenders.card_machine_id` (migration 330, card only). `till.ts` settle: `cardMachineId` on a one-way card settle, on each card tender of Part, and on the allowance's rest; checked by finance's `cardMachineFor` before anything is written (off by default; with the hotel's switch on, a card with no machine is refused in words). `tenderChanges.ts`: a tender changed away from card drops its machine. Web: `settleOrder(..., cardMachineId)`, `TenderInput.cardMachineId`; the Till's and the Terminal's settle and the Part panel show finance's `CardMachineField`.
**Left open:** Unsettled bills' batch settle and the allowance dialog have no picker.
**Commits:** see the master's merge.

## 2026-12-11 · Release 44, lane POS2: settle ticked bills together, a duplicate says why, a Home delivery price (migrations 328, 329)

**Asked for:** the release 44 queue's "After POS" item (`.local/r44/QUEUE.md`): tick several bills to settle or
print together; reprint reasons from a hotel list with a Duplicate prints report; price lists per area (a second
price for Home delivery, picked by the area or outlet; a blank price refused, never zero). HotelMate gaps 3 and 4
(`.local/pan-old-soft-r1/screens-02-restaurant.md`) and rate cards (`01-restaurant-kot.md` item 4). The owner's 6
December choice stands: the Peshwa price is the dish's one price; the second list is Home delivery only.

**Shipped**
- **Tables, Unsettled bills** (`components/UnsettledBills.tsx`): every open bill (tables and parcels) with its
  number and amount, All open total, ticks and the ticked total; Settle by Cash / Card / UPI, with one optional
  reference for card or UPI. Each bill goes through the Till's own settle route, one after another.
- **A duplicate says why (328)**: `pos_outlets.reprint_reasons` (seeded Guest asked, Printer jam, Lost copy; the
  same on every outlet; never empty), `pos_bill_prints.reason` (only on a duplicate). `bill-print` and
  `bill-print/here` refuse a duplicate without a listed reason and send the list back; `useBillPrint` asks it as
  one button per reason (the tap that prints opens the tab). The bill page (`/bill/<id>,<id>?reason=`) shows
  several bills and asks the reason when none came. Restaurant setup, "Printing a paid bill again"
  (`POST till/setup/reprint-reasons`).
- **Bill history**: a tick per bill and one for the page; Print N bills (reason once, each to the bill printer, or
  all together on the device); the **Duplicate prints** report under the bills (`GET till/reprints?from&to`, by
  the day printed): bill, when, table, total, by, why, where; CSV.
- **Home delivery price (329)**: `pos_menu_items.delivery_price`, `pos_item_variations.delivery_price` (first type
  only), both above 0 or null; `pos_sections.price_list` and `pos_outlets.price_list` ('standard' default /
  'home_delivery'). `addOneLine` takes the table's area's list, else the outlet's (a bill on no table); on Home
  delivery it rings the delivery price and refuses a dish or choice with none in words. Menu: a Delivery chip per
  dish and a Delivery column on the variations form, shown once any list is Home delivery
  (`POST till/menu/items/:id/delivery-price`; the menu read says `homeDelivery`). Restaurant setup: a Menu price /
  Home delivery price switch on each section's card and "Price lists" for a bill on no table. The order pad on
  Tables shows the area's list (`lib/pricing.ts` `onPriceList`); a dish with none shows "no Home delivery price".

- **Dish profit and 327's parcel-only recipe lines** (the master's follow-up, after lane STORE2's merge):
  `dishProfit.ts` counts a parcel-only line (a box) only on sales of parcel and delivery bills (`order_type`
  takeaway / delivery, as 327's stock trigger); the menu's cost is the dish at a table without it; a dish sold
  both ways is two rows of the period's sales, the parcel one named "(parcel)". Test in `restaurantExtras.test.ts`.
- Tables: the negative letter-spacing (`tracking-[-0.02em]`) taken off the tile labels (the owner's rule, app-wide).

**Decided under D27-396**
- Ticked bills are settled one by one through the existing settle, not in one all-or-nothing transaction: because
  every check of a single settle then holds per bill, and one bill refused for its own reason (a function's bill, a
  missing UPI reference) must not keep the night's other bills open. The screen names each refused bill.
- The reprint reasons live on every outlet row and Restaurant setup writes them all: a hotel list without a new
  table or a `hotels` column (which test hotels copy). Seeded words are not prices, so seeding them breaks no rule.
- A duplicate printed before 328 has no reason: a dash in the report, never a made-up one.
- An area picks its list; the outlet's list is only for a bill on no table (not a default the areas follow), so
  switching the outlet never silently re-prices the room.
- The list follows the table, not the order's channel (Dine in / Delivery): lines already rung keep their price and
  the channel can change after.
- A Home delivery price of 0 is refused (a blank is "none"), as the MRP is; a later variation type adds its own
  price on either list.
- The Duplicate prints file is a CSV, not the reports' PDF/Excel: their registry (`api/src/modules/reports/listExports.ts`)
  is the reports lane's, running now.

**Proved**: `api/test/modules/pos/priceListsReprints.test.ts` (new), `kotSection.test.ts` (the duplicate refused
bare and with an unlisted reason, nothing waiting, then printed with its reason); `src/modules/pos/batchBills.test.tsx`
(new: batch settle with a refusal, batch print with one reason, the pad's list); `db/tests/modules/pos.sql` "pos r44".
Seen in the browser on r44pos2: the setup sections, the Delivery chip, B2 (Bar, Home delivery) ringing Paneer Tikka
at ₹340 with the rest "no Home delivery price", two bills settled by card from Unsettled bills, the reason dialog for
two ticked bills, the two-bill page with BILL · DUPLICATE and its reason box, and the Duplicate prints list.

**Left open**
- The Till and the Terminal pick dishes at the menu price on screen; the server rings the area's list, so on a
  Home delivery table their bill shows the delivery price after the dish is added. Only Tables' pad shows it before.
- The menu import has no Home delivery column (`MENU_SPEC` is the master's file).
- A test hotel copies dishes without their delivery prices only if its copy lists columns (not checked).
- "Print the N bills here" on the bill page was seen, not pressed (the browser pane's print dialog); its server
  calls are the single page's, proved in the API test.

## 2026-12-11 · Release 42, lane POS: a KOT confirmed as printed, the STOP slip, payment references, Bill history paged (migration 317, Fidato Printer 1.4.0)

**Asked for:** the owner, 11 December, "start building the P1 items, go with your recommendations" - the
pan-old-soft report's P1 items 2 (KOT print confirmation), 7 (STOP slip), the UPI reference at settlement, and 10
(the bill register without the 500-row cap). Brief: `.local/r42/P1-LANES.md`, Lane POS.

**Shipped**
- **Fidato Printer 1.4.0** (`printer/`): after each slip it asks the printer with ESC/POS real-time status
  (DLE EOT 1, 2, 4, read back through the spooler's ReadPrinter for up to 4 s). Paper out, cover open, offline,
  an error, or no answer: not printed - the job is taken out of Windows' queue and the page is told why. The
  Windows-driver way answers `confirmed: false`. `readStatus`/`parseSent` in `escpos.js`.
- **The server counts a KOT printed only when the station says so** (317): `pos_kot_prints.outcome` claimed /
  printed / sent / failed (+ reason). The claim route takes `confirms`, then the `outcome`; a failed slip, or a
  claim unanswered for two minutes, is due again. Reprints and STOP slips the same (`pos_kot_reprints.outcome`;
  failed puts `printed_at` back to null). A page from before 317 claims without `confirms`: "sent", as before.
- **Tables, the Till, the Terminal and the Kitchen say it in words** (`KotStatus`): "Not printed at Kitchen PC:
  2 slips (Kitchen). The printer is out of paper. They print by themselves once the printer is ready." (red);
  "Sent, not confirmed: this printer cannot say it printed" (grey) when its last slip could not be confirmed.
  The KOT section's last 20 say "not printed" / "sent, not confirmed" per slip.
- **STOP slip** (317's trigger `pos_order_lines_stop_slip`): a sent dish struck - the cross or one fewer - puts
  a job on its kind's station's waiting list naming the line; the station prints the KOT's head, STOP - TAKEN OFF
  in big letters, only that dish and its reason (`DocketSlip` `stop`), confirmed like a KOT.
- **Card or UPI reference** at the settle on the Till, the Terminal, each card/UPI part of Part - pay two ways,
  and the owner's allowance. **Restaurant setup > Payment references: "A reference is compulsory for UPI and
  bank"** (`hotels.payment_reference_required`, off by default; route `POST till/setup/payment-reference`,
  TILL_SETUP). On, a UPI tender without one is refused in words.
- **Bill history**: pages of 100 with Previous / Next and "Bills 1 to 100 of N" (no 500 end; `offset`, `matched`);
  From time and To time (when the bill was settled, the hotel's clock); the **settlement register** - a total per
  way of payment over every paid bill matched; each bill's references under Paid by and in a Reference column of
  the files; the files hold every bill matched ("Get all N bills for the files" past one page).

**Decided under D27-396**
- No answer from a printer that has NEVER answered on this computer is "sent, not confirmed", not "failed":
  because a driver that hides the printer's answer would otherwise print the same KOT every 30 seconds for ever.
  Once a printer has answered, no answer is "not printed". Kept per printer name in the app's settings.
- A failed slip is retried at every station ask (30 s, or at once when an order moves), oldest first, with no cap:
  because the printer being fixed is what ends it, and a cap would leave a KOT unprinted silently.
- A claim unanswered for two minutes counts as not printed: because the station's page died mid-print.
- STOP slips go through `pos_kot_reprints` (225's queue) with `stop_line_id`, not a new table: because it is the
  same ask, claim and paper as a reprint. Only when a computer prints the kind: no station, nothing waits.
- The restaurant has no bank tender, so the switch covers UPI at the till; a card's approval is asked but never
  compulsory. The column is named for the hotel, so the desk's payments (lane FIN) may read it later.
- The settlement register is the totals block on Bill history, paid bills only (a void gave the money back, an NC
  took none); not a second screen.
- The files past one page are gathered on a tap (500 at a time) rather than on every search: because a year of
  bills is a heavy read to make for a list nobody downloads.

**Found:** a `sed '0,/1.3.0/s//1.4.0/'` on `printer/package-lock.json` changed a dependency's version (es-errors)
instead of the app's - reverted; the lockfile's own version was already stale (1.2.0) and is left so.

**Proved:** see the lane report: `api/test/modules/pos/kotConfirmed.test.ts`, `src/modules/pos/KotStation.test.tsx`
(4 new), `printer/escpos.test.mjs` (9 new, the status bytes as the ESC/POS manual gives them), `db/tests/modules/pos.sql`
("pos confirmed"). Seen in the browser on r42pos: the switch, the UPI refusal and the stored reference, Bill history's
pages, times and register, the red "Not printed at Kitchen PC" line on Tables.

**Left open**
- **Not tried on a real receipt printer**: no printer on this PC. Whether ReadPrinter returns the DLE EOT answer
  through the Tenax's Windows driver is unknown until the owner installs 1.4.0; if it never answers, its slips
  show "sent, not confirmed" (safe), and the next step would be a direct USB/serial or port-9100 read.
- The owner installs 1.4.0: `.local/printer-dist/Fidato-Printer-Setup.exe` in this copy (with `latest.yml`; built there because `printer/dist` failed twice with EPERM renaming `win-unpacked.tmp`), and copies both to the server's downloads.
- The STOP slip of a strike made while the station was off prints when it is back, like a KOT; a reprint of an
  earlier day's STOP is not limited to the business date (as 225's reprints are not).
- Manual: A8.4, A8.7, Bill history and the Fidato Printer section rewritten; A8-46 retaken. A8-15 (the Till) not
  retaken: it is one step of the chapter's chained run with the virtual printers on 5199.

---

## 2026-12-06 · Fidato Printer 1.3.0: slips straight to the printer, as long as they are

**Asked for:** the owner, testing a Tenax receipt printer on two computers: "the website is working properly, but
the app is giving me the blank" - every KOT and bill printed the whole length of the paper chosen in the driver,
and the bill's right edge was cut off.

**Shipped**
- `printer/escpos.js`: a slip as ESC/POS (a raster picture at 8 dots a mm, blank rows dropped, a cut) and RAW
  sending through Windows' spooler (PowerShell + winspool, no new dependency).
- `printer/picture.js`: the slip photographed in an off-screen window 72 mm wide (48 on 58 mm paper), with the
  PMS's own styles and fonts.
- `printer/main.js`: KOTs and restaurant bills print that way; tray "Print slips through Windows (old way)" for a
  printer without ESC/POS; a page with no slip found prints the old way.
- `src/modules/pos/lib/printRoll.ts`: marks the slip (`data-fidato-slip`) while it prints, so the bill page's
  Print here is found too (the KOT station's slip is found without it).

**Found:** MEMORY 501. Electron's silent print ignores the paper size on Windows; "Shortest slip" never reached the
paper in the app.

**Proved:** `printer/escpos.test.mjs` (4), `printRoll.test.ts` (5), routing (3); a harness rendered a KOT, a bill
page and a no-slip page with the local site's styles (576 dots wide, KOT 424 rows, bill 1,072). The RAW path
compiled and answered a missing printer with its Windows error. Not printed on a real Tenax here: no receipt
printer on this PC.

**Left open:** the owner installs 1.3.0 on the two computers and prints a test KOT and bill; the bill page's
Print here needs the website change (next release). The server's auto-update copy is the owner's step.

---

## 2026-12-06 · Bulk delete on the Menu (migration 300, release 38)

**Asked for:** the owner, 6 December: some dishes went in with wrong prices; tick dishes, a section or all, and delete them.
**Shipped:** `POST /:code/till/menu/items/delete { ids, dryRun }` (till.ts; `menu: edit`, as every menu write, roleGate.ts). One transaction; a dry run (the default, as the import's) does it all and rolls back. A dish nothing points at is deleted with its variations and add-on links (cascade); one a bill or KOT line names is only taken off (is_active false, as Take off): each delete is tried in a savepoint and the line's foreign key refusal (23503) decides. A dish with a recipe line or bar pour (which would cascade away) or named in a guest's in-room order basket is taken off without trying. Another hotel's ids are not found. Migration 300 gives pms_app DELETE on `pos_menu_items` again (028 had taken it; orders and lines stay undeletable); the delete is audited by `pos_menu_items_audit`. `Menu.tsx`: a tick on each dish and each section, Select all, "Delete N dishes", a dialog with the server's split and one sentence on importing afterwards, a toast with what happened. Manual A8.11; shot A8-56 written, not shot.
**Found:** the menu import does not skip a dish that exists: it UPDATES it (price, tax) and sets `is_active = true`. So a dish only taken off comes back on the menu at the corrected file's price, and a deleted one is created fresh. The dialog says so.
**Proved:** API `test/modules/pos/menuBulkDelete.test.ts` 4/4 (run twice, leaves nothing; the waiter's 403 refused and changed nothing), `test/roleGate.test.ts` 80/80; web `menuBulkDelete.test.tsx` 1 with `customAddons`, `ownerDecisions`, `numberedAddons` (47/47), `migrationNumbers`, `manual` (3/3); `db/tests/run.sh` all 2129 assertions, `pos menu delete` 7/0; both tsc clean. The screen opened at 1280x720 as the Kitchen Manager on 5EL: Select all, "Delete 22 dishes", the dialog said 1 for good and 21 only taken off with their names; Cancel; the menu unchanged (the question is a dry run).
**Left open:** the A8-56 picture (the master's shoot).

---

## 2026-12-04 · The hotel's legal name over the GSTIN on the restaurant bill (migration 296)

**Asked for:** the owner, 4 December: each hotel its own entity; a document that carries the hotel's GSTIN as seller names it by its legal name (the master's brief, point 4).
**Shipped:** `readOrder` (till.ts) answers `hotelLegalName`; `BillSlip` prints it on its own line over "GSTIN ..." when the hotel has both; nothing otherwise, never on a test hotel's bill. Set in Settings › Property (admin).
**Found:** the order's header says the hotel's details "travel WITH the order", but they are read live from `hotels` at every print (name, GSTIN, FSSAI): a reprint shows today's. Not changed here.
**Proved:** web `billFssai.test.tsx` (3, one new).
**Commits:** see the master's merge.

## 2026-12-03 · Petty cash: money in and the proof at Close restaurant day (lane PC)

**Asked for:** the owner, 3 December: petty cash's credit, and every expense with proof.
**Shipped:** `till.ts` day-end movements: a Cash in needs who gave it (`source`, 290), the photo may come in the same request (finance's `movementInput`/`storePhoto`), and an expense is refused without its photo where the hotel's switch is on; the day's read carries `source` and `photoRequired`. `DayEnd.tsx`: Cash in's Who gave it and slip photo, the expense's photo in one request, Record waits for the photo where required.
**Proved:** `src/modules/pos/pettyCash.test.tsx`; API `test/modules/finance/pettyCash.test.ts` (both cash points).
**Left open:** nothing.

---

## 2026-12-03 · Phone fit: Close restaurant day's three steps (lane R32)

**Asked for:** the owner, 2 December: "The mobile version is not translating."
**Found:** at 375px the three step buttons read "Ove... What ..." - the number, the name and the hint did not fit a third of a phone.
**Shipped:** `pages/DayEnd.tsx` `Steps`: below 640px the number circle and the hint are hidden; the names stand alone. Tablet and desktop (the Terminal's sizes) unchanged.
**Proved:** `pettyCash`, `readStates`, `wave3` tests pass; the page opened at 375x812 (`.local/shots/day-end-*.png` in the lane copy).
**Left open:** nothing.

## 2026-12-02 · Fidato Printer 1.2.0: the desk's A4 documents print in the app (lane W)

**Asked for:** the owner, 2 December: "The printer app is not picking up the printer and it opens in the browser ... when the app is connected, it just needs to work."
**Found:** the app's `setWindowOpenHandler` sent every new window - each desk document opens in a new tab - to the computer's browser, which showed Chrome's print screen; and it had one printer and one 80 mm print call.
**Shipped:** `printer/` 1.2.0: a new window for a PMS address opens inside the app (same preload, contextIsolation, sandbox; guards on every page through `web-contents-created`; `printer/routing.js`, tested by `printer/routing.test.mjs`); two printers in the tray, **Receipt printer (KOTs and restaurant bills)** (the 1.x `printer` setting, kept) and **A4 printer (bills, invoices, registration cards)**; `window.fidatoPrinter.printPage()` prints the calling page silently on A4 to the A4 printer, the "not printed" notice on failure. `print(heightMm, widthMm)` unchanged. The `fidatoPrinter` type moved to `src/lib/printPage.ts`. Built with `npm run dist`; the installer, blockmap and `latest.yml` for the owner to upload.
**Proved:** `node --check printer/main.js`; `printer/routing.test.mjs` (3); the app run from source (Electron 44.9.3 from this PC's cache) against this copy's site in its PDF mode, over its debugging port: the bridge offers `print,printPage`; `window.open` of the registration card opened a second window **inside the app** (`about:blank` refused); the card drew there, its Print wrote one A4 page (595 x 842 pt) through `printPage`. `electron-builder` 26.15.3 built `Fidato-Printer-Setup.exe` (112,008,946 bytes), its blockmap and `latest.yml` (version 1.2.0, sha512 matches the exe) - into a folder on C:, because twice on D: Windows refused the rename of `win-unpacked.tmp` (EPERM) while D: was at 6,900% busy; nothing downloaded (the Electron zip came from the cache of 27 October).
**Left open:** the upload to `/var/www/fidato-downloads` (the owner's); a real silent A4 print on a real printer (none here; the PDF mode prints exactly the page the printer would get).
**Commits:** branch dec02/print-a4.

---

## 2026-12-02 · Bill history opens `?order=` (reports lane R)

**Shipped:** `pages/BillHistory.tsx` opens the bill named by `?order=<id>` on arrival, so a bill number clicked
in the NC bills or Voids report lands on that bill (the owner, 2 December). One line; nothing else changed.

---

## 2026-12-02 · Fits a small monitor: less bulk, clearer headings (lane U)

**Asked for:** the owner, 2 December, on the hotel's 1280-1366 PC: "its size is big ... the menus are too big and the
headings are not very clear" (lane U, the small-monitor step).

**Shipped** (the step itself is in `src/styles/theme.css`, the shared core; the master's root entry has it whole)
- The Till's "Promotions", the order header's and the dish dialog's group headings:
  12px, 600, grey-600, in their own case. The Terminal's root carries `data-roomy`, so the small-monitor step never
  shrinks its thumb-size buttons. KOTs and bills untouched.

**Proved** web `npx tsc --noEmit -p .` clean; `npx vitest run --maxWorkers=2` on the 88 test files that import a touched file (the ui kit, the app shell, this service's flows, manual.test.ts): 88 files, 566 tests passed. Measured in headless Chrome at 1280x720, 1366x768, 1440x900 and 1920x1080 (lane U report): at 1280 the top bar 56->49, nav rows 36->32, title 28->24, table rows 63-67->60; at 1920 unchanged.

**Left open** pictures: every manual picture of this service's screens is stale (the master's one full retake).

**Commits** on the lane U branch.

---

## 2026-12-02 · A dish going on flashes once on the Terminal (MOT-05); Approvals counts in the menu (UXO-31); lane L

**Asked for.** The owner, 2 December: "fix all pending stuff"; lane L item 6 (Waves 1-3 left MOT-05's pulse).

**Shipped.** `lib/addPulse.ts` (`useAddPulse`, `pulse`): when a bill line is new or its quantity rises on the same order, the phone's running-total bar and that line (`data-line`) flash once, orange-50 to white with a 1.02 swell, 300ms, through the browser's Web Animations; under prefers-reduced-motion the colour only. Not on the first read of an order, another order, or a strike. `pages/Terminal.tsx` wires it (two refs).
- UXO-31's last part, in the core: `components/app/Sidebar.tsx` puts the count of requests this person may decide
  (pending, `mayDecide`) on Approvals' entry, from the page's own query key (`["approvals", code, "pending"]`); no
  timer of its own - `NotificationBell` invalidates it after each of its half-minute reads, and a decision does too.

**Proved.** `addPulse.test.tsx`, `components/app/approvalsBadge.test.tsx`: numbers in the lane's report.

**Not built (the owner's).** Undo on a strike and on Clear: new money and permission rules (wave 3's reasons stand).

## 2026-11-29 · Cigarettes on the Liquor bill (Amrapali, via the owner; D27-396)

**Asked for:** "In food & liquor separate bills, cigarette should be added in liquor bill." Built on the master's
recommendation under D27-396 (build all, don't ask): a tick per menu section, alcohol always on the liquor bill.

**Shipped**
- Migration 279: `pos_menu_categories.on_liquor_bill` (off by default); `app.pos_line_on_liquor_bill(line)` - a VAT
  line, a line in an Alcohol or ticked section, or an add-on under such a dish (a typed line with no dish: food);
  `app.pos_order_parts(order)` - `app.pos_order_by_tax`'s groups cut into food and liquor by each part's share of the
  group's net (discount, service charge and tax alike), liquor rounded and food the rest, so the parts add up to each
  group to the paisa and a group wholly on one paper is that paper's whole (the VAT bill is unchanged).
- The order: each line's `onLiquorBill`; `parts.food` / `parts.liquor` (net, discount, service, taxable, tax and the
  tax lines by scheme and rate) replace `schemes`.
- `POST /:code/till/menu/categories/:id/liquor-bill` `{ on }` (MENU, as the section's tax heading); the menu read
  carries `onLiquorBill`. Menu screen: under a section's name, "Prints on the liquor bill (for example cigarettes).
  Alcohol always does." (ticked and greyed on an Alcohol section).
- BillSlip: `hasFoodAndLiquor` and `partOf` read the line flag and `parts`; the Liquor bill may carry CGST/SGST beside
  its VAT, still names the VAT bill and has no round off; the Food bill keeps the round off. The Separate bills button
  shows when both papers have lines.

**Proved**
- `api/test/modules/pos/separateBills.test.ts` 5 passed (3 new): food, a whisky under VAT, cigarettes in a ticked Bar
  section and a cola in an unticked one, both at 28% so they share a group; 10% off and a 5% service charge: every
  part figure adds up to the bill's, to the paisa; the cigarettes and their GST at 28% on the liquor part, the cola on
  food; the round off all the food's; paid, the VAT bill equals the VAT lines' taxable + VAT and the liquor part's VAT;
  unticked, the cigarettes go back to food; the tick refused to a waiter (403) and for "yes" (409). With till.ts and
  279 taken back to cp6, all 5 failed.
- `src/modules/pos/separateBills.test.tsx` 3 passed (1 new): the two slips with cigarettes - CGST 14% 37.80 and SGST
  14% 37.80 beside VAT 10% 54.00 on Liquor, 939.60; the cola's CGST on Food, round off 0.20, 1,060.40. With BillSlip
  taken back, 2 failed.
- `db/tests/rerun.sh`: all 279 migrations re-runnable; `db/tests/run.sh`: all 2119 assertions passed. API
  `test/modules/pos test/modules/reports`: 57 files, 485 passed. `npx vitest run src/modules/pos src/modules/reports`:
  55 files, 327 passed. Both type checks clean.

**Left open:** the GM at Amrapali ticks Cigarettes on the Menu after the release. Pictures: the Menu's (A8-34 and
others) have no tick.

---

## 2026-11-25 · Wave 3, the restaurant, kitchen and approvals (D27-400, the council's plan)

**Asked for:** the owner's "go with the council" and "build everything, don't ask" (D27-400), lane wave 3
(`.local/w3-pos.md`): UXO-33, UXO-12, UXO-13, VIS-07, UXO-17, UXO-35, UXO-31, UXO-14, UXO-24, UXO-34 (safe half), and
the master's Wave 2 addition: Undo on the message for strike, Taken and Clear. No migration.

**Shipped**
- Tables (UXO-33): the tile's two actions say **Print** and **Bill** under the printer and the eye (the house's stacked
  button, 10px corners), the joined tile's too; their aria-labels are unchanged.
- Labels in sight (UXO-12): the Till's and the Terminal's table box is "Table, or where it goes"; the Till's room box is
  "Room" and 144px wide, not 96; the Terminal's room is "Room" and its tip "Tip for the staff" (was an aria-label and
  "Tip ₹").
- Enter opens the order (UXO-13): the table box and its button are a `<form>` on the Till and the Terminal.
- VIS-07: the kit's `Button` has `xl` - 64px (the Terminal's own thumb height, not the brief's 56: the Terminal's rule
  is 64), a 20px label, the kit's grey when disabled. The Terminal's Open the order, Send to the kitchen and Charge to
  the room use it; the two hand-made orange copies are gone.
- UXO-14: the pad's search, Restaurant/Bar and section chips are one hook, `components/MenuFilter.tsx`
  (`useMenuFilter`), used by the pad, the Till (which had none) and the Terminal (which had only "Find a dish"; it now
  finds by short code too, and is "Search the menu").
- UXO-17: on the pad, the dishes already sent and the KOTs sent fold into "6 dishes already sent" (`<details>`), closed
  below 1024px, open on a wide screen where they are a column of their own. Read once as the pad opens.
- UXO-35: the Terminal's Change outlet asks "Unlock this terminal from <outlet>?" (Unlock it) and is 44px tall.
- UXO-24: `GET /till/day-end` adds `orders: [{id, orderNo}]` to the `open_orders` blocker; Finalize shows each as
  "Open 20260825-9 on the Till" (`/pos/:code/till?order=`), and the uncleared-tables blocker "Clear them on Tables".
- UXO-31 (Approvals, `src/pages/Approvals.tsx`, core): Refuse with no note says so under the note (Field's error), the
  server's refusal shows in red under the buttons (was a message in the corner); Refuse sits after a spacer, at the
  other end of the row; the empty state names "a void, NC or discount from the restaurant".
- UXO-34, the safe half (Q13): the dish dialog's − and + are named "One fewer" and "One more". No add on pick.
- Undo on Taken: `POST /till/orders/:id/taken {lineIds, undo: true}` puts the dishes back to Ready - only those
  still served, on a bill still open; the same route and gate (TILL). The Terminal's Taken and Tables' "2 ready" show
  "Paneer Tikka taken" / "Taken at AC7" with Undo for ten seconds.

**Decided (the safest small option, for the owner to see)**
- No Undo on a strike: a pending dish is struck, not removed (the audit trail of add-and-cancel is the point), and a
  sent dish's strike is a manager's with a reason and writes the kitchen's wastage - its reverse is a new money and
  permission rule. Tapping the dish again re-adds a pending one.
- No Undo on Clear: `app.pos_clear_is_final` (migration 047) refuses un-clearing by design ("a settled bill is cleared,
  not reopened"); undoing it would be a new rule and a migration. A mistaken Clear only frees a paid table.
- No count badge on the Approvals menu entry: the sidebar has no badge support (council: skip if absent).

**Proved**
- Web: `wave3.test.tsx` 9/9 (the tile's words; labels; Enter submits on the Till and the Terminal; the xl button;
  Change outlet asks and only Unlock it unlocks; chips and search on both; Taken's Undo posts `undo: true` on the
  Terminal and on Tables; the pad folded on a phone and open on a wide screen; the Day end's two links).
  `variationTypes.test.tsx` (the named quantity buttons; a pick does not add), `Button.test.tsx` (xl 64px, 20px, grey),
  `purchasing.test.tsx` (Approvals: Refuse with no note is shown at the note, nothing sent). Updated for the new
  words: `customAddons.test.tsx`, `oneMore.test.tsx` ("… already sent"), `restaurantFixes.test.tsx` (the Room box by
  its label). Run together: `src/modules/pos`, `src/modules/stores`, `housekeeping.test.tsx`, `purchasing.test.tsx`,
  `Button.test.tsx` - 51 files, 343 tests passed; `src/test`, `src/components`, `src/pages`, `src/modules/housekeeping`
  184 of 185, the one `manual.test.ts` (manual.html is the master's to build). `tsc -p tsconfig.app.json` clean.
- API: `kitchenTwo.test.ts` "a mistaken Taken is undone" (refused before it is taken; served back to ready; refused on a
  closed bill, the dish stays served) and `till.test.ts`'s day end (the open bill by id): 92/92 with both files; the
  API's `tsc --noEmit` clean.

**Left open**
- Pictures to retake (manual CHANGELOG): A8-01, A8-15, A8-26, A8-31, A8-33, the pad's, A12-03.
- The Floor's Clear and a strike keep no Undo (above).

---

## 2026-11-25 · Wave 2, the Till, the Terminal, Tables and Restaurant setup (D27-400, the council's plan)

**Asked for:** the owner's "go with the council" and "build everything, don't ask" (D27-400), lane POS wave 2:
UXO-04 + UXO-16, UXO-02, UXO-32, UXO-09, UXO-19, UXO-15 (`.local/w2-pos.md`), and Wave 1's open point: the pay
buttons at a hotel on automatic round-off. Migration 278.

**Shipped**
- Till (UXO-04): Send, the function charge, the room, the tip, Cash/Card/UPI and Cash given stay in sight; Discount,
  Round off, the service charge, Separate bills, Part, Move, Join, then NC, the owner's allowance and Close unpaid (last,
  red) are behind the kit's `Menu` "More"; a greyed row says why. A ticked Separate bills is said under the bill.
- Terminal (UXO-16, UXO-15): the same More (service charge, Coupon, Separate bills, Part, Move, Join, NC, Close unpaid);
  Charge to a room and the tip share one row. Part - pay two ways is the Till's exported `SplitPanel`; no discount and
  no allowance on the Terminal (Q7). `TableShift` is now the hook `useTableShift`, for both menus.
- Tables (UXO-02): the eye opens the Till's exported `OrderPanel` in a Drawer over the floor; once the bill is finished
  the sheet offers `Clear <table>`. `OrderPanel` now owns its strike, one fewer and one more (was the Till page's);
  Customise only where the page passes it (the Till).
- Tables (UXO-32): Close early for `can(role, "edit", "room_config")` only (the server's own rule; `mayReach(SETUP)`
  would have shown it to the kitchen manager, whom the server refuses), set apart from New parcel. **The server let every
  waiter close the restaurant** (`TILL`): `POST /till/outlet/:outlet/closed` is now `OUTLET_CLOSE`, `room_config` edit -
  the owner, an Admin, the GM (Restaurant setup's three). The hotel manager loses it too: the safest small reading.
- Reasons (UXO-09, 278): `pos_outlets.reasons text[]`, empty by default, at most 20 (a check), each up to 60 letters
  (the route); `POST /till/setup/reasons` (TILL_SETUP); the setup read and every order carry them (the restaurant's,
  REST). Restaurant setup has a Reasons card, one per line. `AskDialog`'s field takes `presets`: chips over the box,
  one tap fills it, the box stays to type in. Offered on: a sent dish taken off or sent to the GM, one fewer of it,
  Close unpaid, NC (and sent to the GM), a paid bill's void (its first question). Both Till and Terminal.
- Bill printing (UXO-19): where the KOT section (already read by every restaurant screen) says no bill printer, the tab
  opens in the tap and is pointed at the bill when the server answers; a printer hotel opens none. A tab refused
  anyway is offered as "Open the bill", whose own tap opens it.
- Round-off (Wave 1's open point): the order carries `autoRoundOff` (`hotels.pos_round_off = 'automatic'`);
  `toPay(method, payable, autoRound)` and the Part panel's bill round card and UPI to the rupee there, as the settle does.
- Kit: `Menu` takes an optional `className` for its trigger (full width in the till's column). Nothing else changes.

**Proved**
- `api/test/modules/pos/wave2Pos.test.ts` (3): a waiter refused Close early and Reopen (403), the owner both - failed
  with 200 before the gate; reasons empty, refused for a waiter, a non-list, 21, 61 letters, trimmed and de-duplicated,
  on the order; `autoRoundOff` on the order and a card settle taking `Math.round(gross)`.
- `src/modules/pos/wave2.test.tsx` (10): the Till's visible buttons and More's order; card/UPI at ₹725.00 on automatic
  round-off (Till, Terminal, `toPay`); the Terminal's More without Discount or allowance and a cash + card split; a
  reason tapped is the reason sent, none set is as before, the GM's list saved trimmed; Tables settles in the sheet and
  Clears there; Close early for the GM, not a waiter, the bar or the kitchen manager. `KotStation.test.tsx`: the tab opens in the tap with no
  bill printer, none opens with one, a refused tab is offered. Fail-first: toPay without the round, Close early for
  all, no pre-opened tab, no chips - each failed its test; restored.
- Updated to the More menu, not weakened: `noCharge`, `restaurantExtras`, `restaurantFixes`, `tableShift`,
  `functionOrders` (Part greyed with its reason), `KotStation` (the print cases now wait for the KOT section).

**Left open**
- Pictures: A8-01 and A8-40 (Tables' header), A8-15 and A8-26 (the Till's open bill) show the old buttons.
- The reasons have no words: the GM types them (the master's note, the owner away).
- The hotel manager can no longer Close early; if the owner wants them to, a grant names them.

---
## 2026-11-25 · Wave 2, the Kitchen and room-service orders (D27-400, the council's plan)

**Asked for:** PAT-13 + UXO-07 (the Kitchen moves a dish at once; a mistaken Ready undone), UXO-20 + PAT-18
(a chime and a tab count for new tickets and room-service orders, one sound, on/off per device).

**Shipped**
- Kitchen: Start and Ready move the dish on the tap (setQueryData on `["kitchen", hotel]`); a refusal re-reads
  the board, which puts it back, and the error stays until closed. Ready's message carries Undo for 10 s,
  which moves the dish back to preparing.
- Server: `POST /kitchen/lines/:id/:to` moves only a dish that is sent, preparing or ready - a dish the waiter has
  taken (served) is refused ("not with the kitchen"); before, anything not pending moved.
- Kitchen: a new Ordered dish chimes; the tab reads "(n) Kitchen · …" for the dishes nobody has started;
  Chime on/off in the header (this device, `pms.chime`).
- Terminal: `useGuestOrderAlert` (one line) - a new room-service order chimes and the tab counts the waiting
  orders, whatever is open; the list polls in the background too. The switch sits beside the list's heading.

**Proved:** web `kitchenTwo.test.tsx` 5 (two new: moves before the server answers + Undo; a refusal puts it
back); API `kitchenTwo.test.ts` 4 (new: ready back to preparing reaches the board; a taken dish is refused);
`restaurantFixes`, `kitchenTimings`, `roleGate` pass.

**Left open:** the 2-second ring highlight on a new ticket (UXO-20) - skipped, the animation rule is under
300 ms; the Undo on strike, Taken and Clear (UXO-08) is the restaurant lane's to wire - the toast takes an
action now. Pictures A8-10, A8-11, A8-12 do not show the Chime switch.

---

## 2026-11-25 · Wave 1, the Till, the Terminal and Close restaurant day (D27-400, the council's plan)

**Asked for:** the owner's "go with the council" (D27-400), lane POS: UXO-01, UXO-03, UXO-05 + MOT-05, UXO-06,
VIS-15, UXO-10, UXO-11, UXO-25, UXO-26 (`.local/wave1-pos.md`). No migration, no server change.

**Shipped**
- Terminal (UXO-01): `Print the bill` under Send to the kitchen on an open order; a settle no longer clears the order -
  the paid bill stays with Print the bill and Next order. `bill.dialog` is mounted once, at the top.
- Till and Terminal (UXO-03): Cash, Card and UPI show what they take (`toPay`: cash to the rupee as the server's NA-2
  settle, card and UPI to the paisa); `components/CashGiven.tsx` under them: Cash given, then "Change due ₹X" or
  "Still to take ₹X", the tip out of the same notes. Display only: nothing new is sent.
- Terminal (UXO-05): the Till's `applyOrder` - add, dish dialog, note, Customise, −/+, Taken, strike put the server's
  order straight on screen; only the list and the folio refetch. The settle too.
- Terminal (UXO-06): `useLiveOrders(hotelId)`; the 30-second poll stays. (VIS-15) the phone bar shows "-" with no order.
- Till (UXO-10): `ml-4` on the strike, apart from +. (UXO-11) `pointer-coarse:text-[16px]` on the Till's table, room
  and tip boxes and the Terminal's find, room and tip boxes (and Cash given).
- Close restaurant day (UXO-25): the typed note counts live in `DayEndPage`, keyed to the property and the day;
  (UXO-26) Close asks through `AskDialog` with Counted, kept and to deposit; a refusal is read in the box.

**Proved**
- `src/modules/pos/payAndPrint.test.tsx` (11): the change and `toPay`; the Terminal's live channel, dash, amounts and
  change, print before and after payment, one journey a dish; the Till's amounts and change after a tip, the strike's
  gap; the drawer count across Finalize and back; the close asks and sends nothing before yes.
- `functionOrders.test.tsx` and `restaurantExtras.test.tsx` updated to the buttons' new names.

**Left open**
- MOT-05's pulse on the running-total bar: not built (the council: UXO-05 is the root fix).
- Cash given is not sent as the tender's `tendered`; the Finalize tab does not warn of a typed, unsaved count.
- A hotel on automatic round-off settles card and UPI to the rupee too, but the screen does not know the setting, so
  their buttons show the paise.

## 2026-11-25 · Food and liquor on separate bills (the owner, 25 November)

**Asked for:** "Few guests want separate bill for liquor & food. So need such option at the time of billing."

**Shipped** (migration 276 `separate food and liquor bills`)
- `pos_orders.separate_bills`; `POST /till/orders/:id/separate-bills {on}`, the till's people (TILL), open bills only.
- The order carries `separateBills` and `schemes`: each tax scheme's net, discount share, service charge share,
  taxable and tax, summed from `app.pos_order_by_tax` - the split every bill already reads.
- `BillPaper` prints one slip, or Bill · Food (GST lines, CGST/SGST, the round off) and Bill · Liquor (VAT lines, one
  VAT line, its VAT bill once paid) on one roll with a tear line. The Liquor total is its VAT bill's to the paisa; the
  Food bill takes the round off, so the two GRAND TOTALs add up to `payable`. The bill page, the bill printer and Bill
  history all print it. One sale, one payment, one bill number, unchanged tax and reports.
- The button on the Till and the Terminal, only on a bill with both food and VAT lines: "Separate bills for food and
  liquor", then "Food and liquor on separate bills ✓".
- Recorded recommendations (D27-396, build all): one order and one payment, not two orders; the choice is made on an
  open bill and a duplicate after payment keeps it; the two slips on one roll with a tear line, not a cut.

**Proved**
- `api/test/modules/pos/separateBills.test.ts` (2): the parts add up with a 10% discount; refused: "yes", a
  housekeeper (403), a paid bill; the paid bill keeps it and the Liquor total equals its VAT bill's.
- `src/modules/pos/separateBills.test.tsx` (2), `billVat.test.tsx` still green.
- Opened on the copy (8790/5180), test hotel 5ELT with alcohol on and a Bar section: Till and Terminal button on and
  off; the bill page printed ₹604.80 food + ₹594.00 liquor = ₹1,198.80; paid by card, the Liquor bill names
  VAT/5ELT/2026-27/0001. Picture: `.local/screens/separate-bills-food-liquor.jpg`.

**Left open**
- 5ELT (local test hotel) keeps alcohol on, a Bar section with Whisky 30 ml and two practice bills.
- Release: migration 276 rides the next release.

---

## 2026-11-16 · The KOT says where the table is (the owner, 16 November)

**Asked for:** "Section must get printed on KOT ... only table numbers are getting printed; it's creating confusion
whether the order is for Restaurant or Bar, as in both sections table numbers are the same."

**Shipped:** the docket route (`till.ts`, `GET /till/orders/:id/kot/:no`) carries `section`, the name of the order's
table's section (`pos_tables` → `pos_sections`, 047); `DocketSlip` prints the outlet and the section under the KOT
number, bold, 16 px at Normal - "RESTAURANT · A/C", "RESTAURANT · BAR" - and the outlet alone for an order on no table
of the floor (a room, a parcel, a free-text table). Like the allergy, no design setting hides it (recorded as the
recommendation, under D27-396). The KOT design's preview shows it. No migration.

**Proved:** `api/test/modules/pos/kotWhere.test.ts` (an A/C table's docket says A/C, a Bar table's Bar, a free-text
table none; 2 tests) and `src/modules/pos/kotWhere.test.tsx` (3); the real-hotel KOT snapshot
(`testHotel.real-kot.html`) taken again with the one new line. Seen in Restaurant setup's KOT preview on the local demo.

**Left open:** the manual's Figure A8-09 (two printed slips) predates the line; it needs the chapter's printing run
(virtual printers on 5199) to be taken again.

---

## 2026-11-13 · The UPI QR code on an open bill (D27-396 wave 4)

`BillSlip` prints finance's `UpiQr` under the GRAND TOTAL of an open bill when the hotel has a UPI ID: the guest pays
the hotel's own UPI with any app, and the Till records it as UPI when it arrives. Never on a paid, void, NC, test or
sample bill. `readOrder` carries `upi` (migration 275, `app.hotel_upi`); the bill printer (`KotStation`) loads `qrcode`
before it prints. It fits the 80 mm slip. Decisions and tests: finance's `CHANGELOG.md`, same day.

---

## 2026-11-12 · The allergy on the KOT, and "1 dish working" (D27-396)

A room-service order's in-house guest's allergy prints boxed on every KOT slip (`DocketSlip`, no design setting hides
it) and in red on its Kitchen screen tickets; the docket and the board read it from guests' `inHouseAllergies`. The
Kitchen screen says "1 dish working". Tests `kitchenAllergy.test.tsx`, `api/test/modules/pos/kotAllergy.test.ts`, each
seen failing without its fix. Decided under D27-396: room-service orders only, because a dine-in order has no room
until Charge to room. The whole session is in the root `CHANGELOG.md`.

---

## 2026-11-06 · Outside table bookings, a voluntary service charge and tips, coupons, profit per dish (D27-383 item 9, built under D27-396)

**Asked for.** Item 9 of the owner's approved HMS-audit list: table booking for outside diners; service charge and tips; coupons; profit per dish. The owner (D27-396, 6 November): build all, no questions; undecided points take the safest, simplest choice, written here.

**Shipped.**
- **Outside diners** (migration 259): `table_bookings.reservation_id` may be empty for somebody not staying, who then has `diner_name` and `diner_phone`; `section_id` (an area), `arrived_at`, `order_id`; statuses `arrived`, `seated`, `no_show`. The staff INSERT only an outside diner's booking (a policy); a hotel guest's is still the guest's own function's. `tableBookings.ts`: `POST /table-bookings` (confirmed as taken), `/:id/arrive`, `/:id/seat {tableId}` (opens the table's bill through till.ts's new `openOrderFor`, the same function `POST /till/orders` now calls, with the party as covers and the diner's name and phone), `/:id/no-show` (only once its time has come), `/:id/cancel {reason?}`; `GET ?date=`. The guest's page maps arrived/seated/no-show to "confirmed" (`app.guest_table_bookings_mine`), so its four words stand. Table moves hold a table booked by anybody, arrived too ("is booked for 20:30"). Screen: `pages/TableBookings.tsx` - New booking, a Day picker, Seat / Arrived / No-show / Cancel booking.
- **Voluntary service charge** (260): `pos_outlets.service_charge_pct` (Restaurant setup, `POST /till/setup/service-charge`, null by default, 0-20%); `pos_orders.service_charge_pct`, ticked per open bill by `POST /till/orders/:id/service-charge {on, agreed: true}` at the restaurant's rate of that moment. `app.pos_order_by_tax` (same signature) adds it to each GST group's taxable after the discount, shared as the discount is, so the tax, the payable, a room's postings, the day book (`posSales`), the Manager report and the Night audit report take it in; `app.pos_order_service_charge(order)`. A trigger refuses a rate not the restaurant's and any change once the bill is not open.
- **Tips** (260): `pos_orders.tip`, `tip_method`, written by the settle (`tip` with cash, card or UPI only), outside the tenders; `app.pos_expected_cash` adds cash tips. `serviceAndTips` (front door) for Close restaurant day and the night audit.
- **Coupons** (261): `pos_promotions.is_coupon`, `valid_from`, `valid_to`, `max_uses`, `min_bill`; `app.pos_coupon_uses` (every bill carrying it but one closed unpaid); a trigger refuses, and locks the coupon so two tills cannot take its last use. The promotion route checks the same in sentences first; the settle re-checks the least bill. Menu: "A coupon the guest brings" on Add a promotion; the Till's Discount has Coupon code; the Terminal has Coupon.
- **Profit per dish**: `dishProfit.ts`, `GET /till/dish-profit?from&to` (owner, Admin, GM); the Menu's third tab, `components/DishProfitTab.tsx`.
- Every new money line: the Till, the Terminal, `BillSlip` (the paper), Bill history (list and file), Close restaurant day (Service charge and tips; Cash tips in The sum), the Night audit screen and its report (Charges and Tips columns, filled at last).
- Manual A8: outside diners, the service charge and tips, coupons, the Terminal's row, the drawer, Restaurant setup, promotions and coupons, Profit per dish; pictures A8-50 to A8-55 new. Built.

**Decided under D27-396.**
- The service charge is per restaurant (the REST outlet, as the packing charge), off by default, at most 20%; ticked only with `agreed: true` - the cashier confirms the guest's yes (CCPA guidelines of 4 July 2022; upheld by the Delhi High Court, March 2025). GST: part of the value of supply (CGST Act s.15), so taxed with the food at each GST rate in proportion. **None on alcohol under VAT** - the stricter reading: the VAT bill is a separate document (D22-44) and the states' VAT on a service charge differs. For the CA.
- The service charge is on the dishes after the discount or coupon.
- A tip only with a bill paid one way in cash, card or UPI (never a room, a function, a split or the owner's allowance), never more than the bill (a typo guard), never changed once paid. A voided bill's cash tip leaves the tin with it (expected cash counts paid bills only). Tally and the day book have no tip ledger: the tip is the staff's, not the hotel's sale. For the CA.
- A coupon is a promotion: applied by the GM, the owner or an Admin only, as D27-352 decided for promotions; a waiter's Coupon button is disabled with the reason. One line in roleGate if the owner wants waiters to type coupons themselves (the risk: a known code on a bill a guest paid in full in cash).
- A coupon's dates are business dates; its use is the bill (`promotion_id`); a bill closed unpaid gives the use back, a voided or NC one keeps it. Its limits are set when it is made (to change, switch it off and make another, as a code is never changed).
- An outside diner's booking needs a phone, a party of 1-20 (more is a banquet), a day from today; confirmed as taken, never "requested"; a no-show only once its time has come; an arrived booking is never a no-show.
- Profit per dish: today's average cost (`app.stock_unit_cost`), the dish's and its size's recipe lines; sides and add-ons left out (their own lines); sales at the price sold before the bill's discount; paid bills only. Owner, Admin, GM only (costs are not the kitchen's, D27-141).

**Proved.**
- `api/test/modules/pos/restaurantExtras.test.ts` 16/16 - every refusal named: no name, a bad phone, a party of 0, a past day, a bad time, another restaurant's table, the housekeeper (403); arrived twice; no-show when arrived and before its time; seat with no table and on a busy table; a guest's request seated before it is answered; no rate set, a rate over 20%, the waiter on setup (403), no agreement; a rate not the restaurant's and a paid bill's change (database); a tip with a room, a split, of 0, over the bill, a paid bill's tip (database); a coupon without its dates, ending before it starts, 0 uses, worth more than its least bill; a waiter (403); its limit (route and database); before, after, unknown, under its least bill, and at the settle after a strike; profit per dish for a waiter (403), bad dates.
- `src/modules/pos/restaurantExtras.test.tsx` 9/9; `billHistory.test.tsx` changed for the file's two new columns. Fail-first: the Till's service charge put on without asking fails its test; restored.
- db: `db/tests/modules/pos.sql` "pos service charge" 10, "pos tip" 5, "pos coupon" 7; `table-bookings.sql` 26 with the outside diner's rules; `db/tests/run.sh` all 1922 assertions; `db/tests/rerun.sh` all 259 migrations re-runnable.
- `npx tsc -b --force` clean; the API's `tsc --noEmit` and `strip-check` clean. Web `npx vitest run`: 1548 passed, 1 failed - `migrationNumbers.test.ts`, the gap 257-262 this branch does not carry.
- API, the full `npm test` twice did not finish on the shared PC (killed at 50 minutes; then Postgres went down at 22:25). Its failures in my files were fixed: `till.test.ts` (the unknown-code sentence kept as it was), `tillSetup.test.ts` (setup's new `serviceChargePct`), `barRole.test.ts` (the new routes use TABLE_ANSWER, the Roles screen's words). Then every file of pos, night-audit, reports, accounting, online-checkin, roleGate, guards and the three that timed out: 696 of 697 passed, one 20 s timeout in `channel-manager/suAvailability.test.ts`; run alone it timed out on 4 of 12 (a year of availability each), every one at 20 s, with other helpers on the same Postgres. This branch changes no channel-manager file: for the master's gate run.
- On the local demo as the GM: a 5% rate saved; DH-001 ₹1,660 with the service charge ₹83, CGST 43.58 + SGST 43.57, round off -0.15, GRAND TOTAL ₹1,830 paid in cash with a ₹100 tip; the bill paper and Bill history say so; Close restaurant day: service charge ₹83 on 1 bill, tips by cash ₹100, Expected ₹3,930 (2,000 + 1,830 + 100). DIWALI10 on DH-002: 10% off ₹700. The Terminal's row. Rohan Mehta booked, refused as a no-show before 20:30, arrived 20:04, seated at N3 - its bill open on Tables. Profit per dish: Paneer Tikka ₹320, cost ₹66.00, 79.4%; Dal Tadka "an ingredient has no cost".

**Left open.**
- `src/test/migrationNumbers.test.ts` will report the gap 257-262 on this branch until the other lanes' migrations merge.
- The virtual printer (`.local/virtual-printer/printer.mjs`, the master's) draws its own copy of the bill: its slip will not show the service charge or the tip until it is changed to match `BillSlip`.
- A coupon's limits cannot be edited; Tables' tiles do not show a booking waiting for a table; the Tally export has no service-charge or tip ledger of its own (the service charge is inside the food's sales).

---

## 2026-11-05 · No 10% limit on a restaurant discount by hand; Settings' "Discounts" is "Room discounts" (the owner's D27-395)

**Asked for.** The owner wanted 20% off a bill, and to "remove the limit". They had added two 20% discounts in Settings → Discounts, but the Till's Discount didn't show them. **Found:** that page is the ROOM discounts list (`room_promotions`, New booking). The Till reads the restaurant's Promotions (Point of sale → Menu), and Amrapali had none. The owner chose: no limit, any percentage or amount with a reason; restaurant only; and rename the Settings page.

**Shipped.**
- `api/src/modules/pos/till.ts` `discountOrder`: the 10% check is gone. It refuses only more than the bill: "₹… is more than this bill's ₹…. To give it free, use No charge (NC)."
- The promotions answer no longer sends `freehandCapPercent`.
- Room discounts keep `app.pos_freehand_discount_cap()` (book.ts), unchanged.
- `pages/Till.tsx` discount window: no limit line. It reads "Any percentage or amount, up to the bill's ₹…", and Apply is held only over the bill. Promotions still come first.
- `pages/Menu.tsx` Promotions card: new words. `lib/permissions.ts`: the waiter's description says they ask the GM for a discount or NC, which they have since D27-352.
- Finance's Settings page is **Room discounts** in the menu, its heading and the setup steps. It adds: "The restaurant's discounts are Promotions, in Point of sale → Menu."
- Manual: A8's Discount row, A17's Room discounts (picture A17-26 retaken), B3 and B6's discount lines. Built.

**Proved.**
- The screen's new test: the GM's 20% by hand is sent. Against the previous `Till.tsx` it fails ("20% is allowed by hand").
- The API's `till.test.ts` rewritten: 20% by hand is taken, more than the bill is refused naming NC, no limit is sent. All three fail against the previous `till.ts`.
- `till`, `sentToTheGm` and `noCharge` pass 98/98. The screens' `pos`, `finance`, `admin`, `components/app` and `lib` pass 714/714.
- Both type checks are clean.

**Left open.** Amrapali's two 20% room discounts ("Customer", "awd") stay as the owner made them.

---

## 2026-11-05 · An NC bill shows what it was worth, and stays out of sales (the owner's D27-394)

**Asked for.** Amrapali's message, sent on by the owner: an NC bill's "total billing amount must reflect in the bill and the software, but should not count in the entire sale". The owner chose, as recommended:
- the value shows on the screens and in the reports, never in sales;
- it is the menu price;
- the printed total has no GST.

This changes D27-351/D27-365 (4), which printed no prices and showed no value.

**Shipped.**
- `components/BillSlip.tsx`, the paper every printing computer, Print here and Bill history draw: an NC bill keeps Rate and Amount, then **Bill total** (`net`, before discount and tax), then **NC - No charge ₹0.00 to pay**, with no tax lines.
- **The Till and the Terminal:**
  - each line's price;
  - Bill total, then "NC · No charge ₹0 to pay";
  - the bill list says "NC ₹…";
  - the confirmation and "send to the GM" wording describe the new paper.
- **Bill history:** "NC ₹…" in Total. The Excel file has a new **NC value** column, and Total stays blank for NC, so a sum of Total is still only what was paid.
- **Close restaurant day:** each NC bill's value and a last line **NC (not in sales)**. The Complimentary tile now reads "NC bills, ₹… not in sales".
- **The Night audit:** the screen shows "(₹…, not in sales)". The report's **POS Bills No Charge (NC)** section has a **Value (not in sales)** column and a total, so the daily email PDF shows it too.
- **Server:** `noChargeBills` and both bill lists send `net` / `value` from `app.pos_order_total`, the same arithmetic as every bill. No sales, tax or money figure reads it.
- **The virtual printer** (`.local/virtual-printer/printer.mjs`, local testing only) draws its own copy of each slip. Its NC paper is changed to match, or the manual's picture would have shown the old slip.
- **Manual:** A8.8's NC paragraph, the "No charge (NC)" row and D27-394 in the decisions; A11's Tally row. Pictures A8-37, A8-38, A8-39 and A8-46 retaken. Built.

**Proved.**
- `noCharge.test.tsx` and `billHistory.test.tsx` were changed to the new rule, and all of `src/modules/pos`, `night-audit` and `reports` pass: 265 tests.
- The API's `noCharge.test.ts` now checks the value in the bill list, Close restaurant day and the report's section and total, and still that sales do not move.
- Fail-first: the value set to 0 on the server, and the Bill total on the paper set to 0, each fail their test; both restored with `cmp`.
- `tsc -b` and the API's `tsc --noEmit` are clean.
- On the local demo, as the GM, through the picture run: the Till showed Dal Tadka ₹260, Butter Roti ₹40, Bill total ₹300, ₹0 to pay; the bill printer printed the same; Bill history showed NC ₹300.00.

**Left open.** The daily report email's key figures don't name NC; it is in the attached PDF.

---

## 2026-10-29 · A dish's MRP, for NC bills in the stock (D27-351, D27-373)

**Asked for** The owner: NC has no value anywhere; "the stock will show it at MRP, which the GM sets up", typed per dish in the Menu, empty a dash.
**Shipped** Migration 252 (`mrp` on dish and variation); `POST /till/menu/items/:id/mrp` (roleGate MENU); the variations save's `mrp` on a first-type choice; the menu read's `mrp`; `noChargeAtMrp` through the front door; the Menu's MRP button and the form's MRP box. The full entry is in the root `CHANGELOG.md` (it crosses into reports).
**Proved** `api/test/modules/pos/dishMrp.test.ts` 6/6 and `ownerDecisions.test.tsx` 24/24, every guard failing when taken out (root entry).
**Left open** The owner's questions in the hand-back; pictures A8-49 and A11-28.

## 2026-10-28 · Table shifting: Move and Join (D27-370)

**Asked for** The owner's D27-370: "Table shifting ... yes to both but separate options", "no slip".
**Shipped** Two buttons on the Till's open dine-in bill, `Move to another table` and `Join another table` (`pages/Till.tsx`, through the existing AskDialog's choices; the tables come from the floor read). Routes `POST /till/orders/:id/move` and `/join` (`api/src/modules/pos/tableMoves.ts`, roleGate TILL: whoever takes orders). Move: to a free table of the same section; table_id and table_ref change, the KOTs and bill go with the order, the old table is free. Join: the other table's lines (and so its KOTs - a KOT number is the outlet's for the day) come onto this bill, the KOTs' printed marks too (else the KOT computer would print them again), and the emptied bill is `joined` (migration 244: the status, `joined_into`, a trigger that keeps it joined) and cleared. Every move and join in `pos_table_moves` (who, when, from, to), shown on the bill. Nothing prints. Refused in a sentence, before any write: another outlet or section, a parcel or room-service order, a table with a bill or an uncleared finished bill, a table a hotel guest booked for today; for a join also a held bill, a function's bill, a discount or round-off, a payment taken, a GM request waiting, something waiting at a printer, another business day.
**Proved** `api/test/modules/pos/tableMoves.test.ts` 5/5 (move, KOT reprint head shows the new table, old table free, no print asked; refusals; join's lines, total, KOT print mark, joined counted nowhere, the database keeps it joined; refusals); each guard removed made its test fail (busy table, uncleared table, section, the KOT print mark, discount, held, the roleGate rule, the joined trigger). `tableShift.test.tsx` 3/3. API pos + guards + roles 454/454; web pos 192/192; db suite 1780 assertions; rerun: 244 migrations re-runnable.
**Left open** The owner's questions in the hand-back (another section, discounts on a join, covers and waiter after a join, the Terminal, the floor tile). Pictures A8-45 and A8-46 for the master.
## 2026-10-27 · Bill history (D27-370)

**Asked for** A full Bill history screen: any range of dates; search by bill number, table, guest name or phone, payment mode, waiter and outlet; open the whole bill; reprint it (DUPLICATE); download the list to Excel; paid, voided and NC bills.
**Shipped** The Till's own `GET /till/bills` takes `from`, `to`, `no` (a part), `table`, `guest` (name or phone; a phone is found however typed), `mode` (a split bill is found by either part), `waiter`, `outlet`, every one a bound parameter; `date` still means one day and `no` alone still answers; it adds `payable`, `modes`, `waiter`, `guest`, `phone`, the hotel's `outlets`, and `capped`/`cap` (at most 500 rows, up from the old silent 100; `limit` may only ask for fewer). The screen `pages/BillHistory.tsx` ("Bill history", under Till, in the Till's own menus): filters, `DataTable`, a bill opens on `BillSlip` and Print the bill is the Till's `useBillPrint` (DUPLICATE); Download to Excel is `toCsv`/`downloadCsv` (a CSV with the BOM, totals as bare numbers, NC blank). Manual A8.7 and a picture plan A8-45.
**Found** The menu tests pin every role's list: `navigation.test.ts` and `spaces.test.tsx` now list "Bill history" for the waiter, the bar and Reception (the Till's own working menus). The picture `A8-45.png` is the master's to take; `manual.test.ts` stays red on that one line until it is.
**Proved** `cd api && npm test -- billHistory kotSection noCharge`: 22 passed (7 new). `npx vitest run src/modules/pos src/components/app src/test`: 311 passed, 1 failed (the missing A8-45.png). Each guard refused when taken out (nine on the API, seven on the screen): the waiter, phone-digits and tender-part filters, the cap on rows and its flag, the range's end, `date` as from = to, the first-after-last check, the route open to anyone; the nothing-to-look-for and first-after-last checks, the cap sentence, Print the bill, NC blank in the file, the guest filter sent, the menu rule.
**Left open** Who may see it beyond the Till's rule, bills closed unpaid, room-service bills charged to a room, other hotels' bills: the owner's (see the report to the master).
## 2026-10-27 · The petty cash book in Close restaurant day (the owner's D27-370), a helper's lane

**Shipped** Close restaurant day › Cash › Record › Expense asks its **Category** (one of five, required) and takes the **Photo of the bill** (optional), finance's `ExpenseFields` through its front door. `till.ts`: `POST /:code/till/day-end/movements` refuses a new expense without a category before the first write, stores it and returns the id; the day's movements carry `category` and `photo`; `POST/GET /:code/till/day-end/movements/:id/photo` wrap finance's `putExpensePhoto`/`serveExpensePhoto` (MEMORY 436), a closed day's expense too (DAY_END to add; the day's readers or `invoice` to read). Each expense in the list shows its category (a dash before 27 October) and its photo or Add photo. Manual A8.9, picture plan A8-45.

**Proved** `src/modules/pos/pettyCash.test.tsx`; the server's half in `api/test/modules/finance/pettyCash.test.ts`; `api/test/modules/pos/till.test.ts` given a category on its two expenses.

---

## 2026-10-26 · The Fidato Printer app updates itself (D27-365, D27-366)

**Shipped** Fidato Printer 1.1.0 (`printer/`): `electron-updater` 6.8.10, generic provider at `https://api.fidatohotels.com/downloads/`; it checks at start and every 24 hours (packaged only), downloads a newer version and installs it at once, silently, after any slip in the printer's hands; restarted with `--updated` it stays by the clock with no window. `deploy/nginx.conf` serves exactly the installer, its `.blockmap` and `latest.yml` from `/var/www/fidato-downloads/`. The manual (A8) and `KOT-STATION-SETUP.md` say it updates itself. **Proved** `node --check printer/main.js`; `npm run dist` wrote the exe, `latest.yml` (checksum matches the exe) and the blockmap; the packaged app against a local feed logged "not available" for 1.1.0 and, with the feed down, logged `ERR_CONNECTION_REFUSED` and kept running; `manual.test.ts`. Not proved: a real install of a newer version (it would install the app on this PC), and `nginx -t` (no nginx here; launch.sh runs it before reloading). **Left open** Version 1.0.0 on the BAR PC has no updater: install 1.1.0 there once by hand.

## 2026-10-25 · Release 12.1: the shortest slip, requests to the GM, a paid bill's payment mode (D27-363)

**Shipped** Each printing computer's shortest slip (160 mm by default) with a test KOT and a test bill in the KOT section. A waiter or cashier sends the GM a strike of a sent dish, a discount, an NC or a void (`posRequests.ts`); approving in Approvals does it through `strikeLine`, `discountOrder`, `noChargeBill`, `voidBill`. A paid bill's cash, card or UPI changed before the night audit by the GM, the owner or an Admin (`tenderChanges.ts`), listed on the bill and the day end. The KOT's time on the hotel's clock. **Proved** `sentToTheGm.test.ts`, `kotSection.test.ts`, `printRoll.test.ts`, `kotSetup.test.tsx`, `restaurantFixes.test.tsx`. The root `CHANGELOG.md` has the whole entry.

## 2026-10-22 · The Fidato Printer app (D27-360)

**Shipped** `printRoll` prints through `window.fidatoPrinter` when the page runs in the Fidato Printer app (`printer/` at the root): no window, no print screen; `KotStation` awaits each slip. Restaurant setup's KOT section offers the app's download first, the setup file second; the setup file's shortcut is called Fidato Printer. **Proved** `printRoll.test.ts`, `kotSetup.test.tsx`; the built app printed four slips by itself on this PC. The root `CHANGELOG.md` has the whole entry.

## 2026-10-22 · Parcels, and KOTs that print the size of the roll

**Shipped** Parcels (D27-359, migration 236): New parcel on Tables, the Till and the Terminal (`components/NewParcel.tsx`), the Parcels section on Tables, "Parcel · <name>" on the KOT and bill, a packing charge once per parcel on the bill only (`addPacking`, `pos_order_lines.packing`), set in Restaurant setup. The roll's paper (`lib/printRoll.ts`, MEMORY 423, 424): 80 mm by the slip's length, at least 90 mm, no margin - for the KOT station and the bill page. **Proved** `api/test/modules/pos/parcels.test.ts`, `parcels.test.tsx`, `printRoll.test.ts`. The root `CHANGELOG.md` has the whole entries.

## 2026-10-21 · Discounts for the GM, the owner and an admin; one line per dish (D27-352, D27-353)

**Shipped** The discount, its clearing and promotions need roleGate DISCOUNT (the owner, an administrator, the GM); the Till's Discount for those three only. `lib/oneLinePerDish.ts`: the same dish of two rounds is one line on the bill, the Till, the Terminal and the pad's "Already sent", carrying the newest round's id. **Proved** `api/test/modules/pos/discountWho.test.ts`, `noCharge.test.tsx`, `oneLinePerDish.test.ts`, `oneMore.test.tsx`. The root `CHANGELOG.md` has the whole entry.

## 2026-10-21 · NC, a bill given free (the owner's D27-351)

**Shipped** Migration 233 (status 'no_charge', who/when/why, `app.gives_pos_no_charge`, the guard, heading 'nc'); `POST /till/orders/:id/no-charge`; **No charge (NC)** on the Till and the Terminal for the owner, an administrator or the GM, with a reason, printed at once with no prices; Close restaurant day and the night audit list it with no value - `pages/Till.tsx`, `pages/Terminal.tsx`, `components/BillSlip.tsx`, `pages/DayEnd.tsx`, `flows/printBill.tsx`. **Proved** `noCharge.test.tsx`, `api/test/modules/pos/noCharge.test.ts`, "pos nc" in `db/tests/modules/pos.sql`. The root `CHANGELOG.md` has the whole entry.

## 2026-10-20 · A wider order pane, and + on a dish (the owner's D27-349)

**Shipped** The Till's and the Terminal's order pane wider on big screens (480 px at xl), names wrapping, Customise an icon; + on the Till's lines (the line's quantity, as the Terminal's +); + under "Already sent" on the waiter's pad, the sent dish with its choices on this round - `pages/Till.tsx`, `pages/Terminal.tsx`, `flows/OrderPad.tsx`; the order's lines say `itemId`, `addonId`, `moreChoiceIds` (`api/src/modules/pos/till.ts`). **Proved** `oneMore.test.tsx`, `api/test/modules/pos/sameDish.test.ts`. The root `CHANGELOG.md` has the whole entry.

## 2026-10-20 · A bill of an earlier day, printed again (the team's feedback of 18 Oct, item 7a)

**Shipped** The Till's **An earlier day's bill** (pick the day or type a part of the number; paid and voided bills; Print the bill prints BILL · DUPLICATE) - `pages/Till.tsx`, `data/till.ts`; `GET /till/bills` in `api/src/modules/pos/till.ts`; the bill printer also takes an earlier day's finished bill asked for within a day (`kotSection.ts`; it took today's only). **Proved** `kotSection.test.ts` (fails with the old rule), `earlierBills.test.tsx`. The root `CHANGELOG.md` has the whole entry.

## 2026-10-19 · Guest documents like the old system's (the owner's D27-344 to D27-348)

**Shipped** **The restaurant bill prints its HSN/SAC** under the FSSAI line: the code of each kind its lines sell under (Settings › Taxes), a dash until set (`components/BillSlip.tsx`; `hotelSac` from `api/src/modules/pos/till.ts`). `BillSlip`'s `sample` draws Settings › Documents' made-up bill (SAMPLE · NOT VALID, no GSTIN). Front door: `BillSlip`, `Order`. **Proved** the real-bill snapshot (one line added), `api/test/modules/pos/billSac.test.ts` 2/2. The root `CHANGELOG.md` has the whole entry and the gate numbers.

## 2026-10-15 · A plain restaurant bill, BILL before payment, and a bill that adds up (the owner's D27-334)

**Asked for:** "it needs to be just like a normal restaurant bill which is given to the guest; remove the interim bill from it, as this will be given to the guest before payment." Then three answers: build it as shown, remove the "not a tax invoice" sentence (the owner asks their CA about "Tax Invoice"), the hotel's name in text only.

**Shipped**
- `components/BillSlip.tsx` rewritten: the hotel's name, the restaurant, place, GSTIN and FSSAI, centred; **BILL** (also before payment); bill number and date, table, covers, steward; Item / Qty / Rate / Amount; Sub total, Discount, CGST/SGST per rate (VAT apart), Round off, **GRAND TOTAL** = `payable`; "Paid by …" only once paid (no NOT PAID); "Thank you. Visit again." No logo, no orange bar, no facts box, no tax-invoice sentence. The `group` prop is gone from it and its two callers (`pages/Bill.tsx`, `components/KotStation.tsx`).
- `data/till.ts`: `BILL_TITLE.interim` is "Bill" (the server's heading key `interim` is unchanged, so no migration); `Order.taxes`. The Tables message reads "Bill sent to …".
- API `till.ts` `readOrder`: `taxes`, the database's split by scheme and rate on the discounted value (`app.pos_order_by_tax`), sorted by rate as a number.
- Manual A8.6 (text, Figures A8-13, A8-14, A8-19 retaken, the book rebuilt); `MODULE.md`, `KOT-STATION-SETUP.md`. The picture tool: `SHOOT_WAIT` (a longer wait on a busy disk), and a failed picture saves what the page showed to `.local/shoot-failed-<id>.png`; A8-13 settles before its click. The local virtual printer (`.local`, not in git) draws the same bill.

**Found**
- POS-38: with a discount or a round off the paper did not add up (tax worked out before the discount, no Discount or Round off line, TOTAL = gross, not payable).
- MEMORY 412 (18% sorted before 5%: ORDER BY a text-cast column), 413, 414.

**Proved**
- Web: `npx vitest run src/modules/pos` 26 files, 164 of 164, the bill snapshot refreshed on purpose. `billPlain.test.tsx` "adds up" with the old arithmetic put back: "expected 316.66 to be 315"; restored.
- API: `till.test.ts` 87 of 87 (through the queue), with the tax lines' sum and 5% before 18%.
- On screen (local, 5EL, the Owner): an order of 2 Paneer Tikka and a water, 10% off - BILL, Sub total 680.00, Discount 10% -68.00, CGST/SGST 2.5% 14.40 each, CGST/SGST 9% 3.24 each, GRAND TOTAL ₹647.28 (= the order's payable). The bill printer's paper in Figures A8-14 and A8-19.

**Left open**
- The owner's CA: should the restaurant bill be headed "Tax Invoice"? (D27-334.)
- The A8 picture script is behind today's order pad (it stays open after Send); only A8-13, A8-14 and A8-19 were retaken.

## 2026-10-15 · A waiting reprint follows its KOT kind to the new computer (the owner's D27-330 (6))

**Asked for:** a reprint waiting for a station follows its KOT kind to the new computer when a manager moves the kind there, and prints there marked REPRINT, instead of being dropped. Only reprints: waiting new KOTs are as before.

**Found** - the station's ask (`kot-stations/poll`, `kotSection.ts`) gave a computer only the reprints asked since its kind came to it (`r.asked_at >= k.station_since`), the rule of new KOTs (D27-161, "start afresh"). Moving the kind sets `station_since` to now, so a reprint waiting for an offline computer belonged to neither: the old one no longer printed the kind, the new one read it as older than its arrival. The claim (`kot-reprints/:id/printed`) already went by the kind's computer now.

**Shipped**
- `kotSection.ts`: the reprints read drops that one condition - a computer gets every unprinted reprint of the kinds it prints now. New KOTs keep `kot_sent_at >= station_since` and the business date (D27-161, D27-167): a new KOT waiting at the old computer when the kind moves does not print at the new one. No migration: the table and its claim were right.
- Notes: manual A8.4 (a lost KOT) and A8.10 (one computer per kind), rebuilt; `KOT-STATION-SETUP.md` ("A printer moves"); `MODULE.md`; DEFECTS POS-37.

**Proved**
- API: `kotReprint.test.ts` "waiting for an offline computer, it follows its kind when the kind is moved (D27-330 (6))" failed on the old code: "it waits at the new computer: expected [] to deeply equal [ [ 4, 'Bar' ] ]". After: `kotReprint` 7 of 7, `kotSection` 7 of 7, `directoryNextStay` 6 of 6 (20 of 20, a scratch database through the queue). The test also restores the Bar computer in a `finally`, so a failure there no longer fails the tests after it.
- With my own virtual printers (my copy in this worktree's `.local/virtual-printer/`, port 5233; with a `<device>.off` file that switches one printer off) and my own API (8833) on `fidato_d330` (the 13 Oct dump, migrated to 225; dropped after): table D330, Paneer Tikka and Fresh Lime Soda sent as KOT 26 - "KITCHEN KOT 26" at Virtual Kitchen, "BAR KOT 26" at Virtual Bar. Virtual Bar switched off and last seen 2 hours back; Reprint of the Bar slip answered `{"ok":true,"station":{"name":"Virtual Bar","online":false}}` and nothing printed for 5 s. The Bar kind ticked on Virtual Kitchen (`this-computer`, as the KOT section does): 3 s later Virtual Kitchen printed "BAR KOT 26 · REPRINT · D330 · 1× Fresh Lime Soda"; `pos_kot_reprints` printed_at 02:18:25 for asked_at 02:18:16. Through the API, as the screens call it; no screen changed.
- Gates, `bash scripts/gates.sh d27-330 quick` at ded1de32 (both fixes and MEMORY 411 committed): web types 0, api types 0, strip 0 (220 files); web tests exit 1, 1359 of 1360 - `src/App.test.tsx` "the module switches" ('Unable to find role="switch"' after 6.3 s under the load; no web file changed here), 33 of 33 run alone after. No database change, so no `db/tests/run.sh` or `rerun.sh`.

**Left open**
- The owner's, if wanted: a new KOT waiting for an offline computer is still not printed when its kind is moved (D27-161's "start afresh"); it shows on the Kitchen screen. D27-330 (6) was only about reprints.
- The main `.local/virtual-printer/printer.mjs` already knows reprints; my copy's `.off` switch is mine only.

## 2026-10-15 · A reprinted KOT prints at the station; Reprint on the Till and the Terminal (the owner's D27-329 (2), (5))

**Asked for:** (2) a reprinted KOT prints at the station's printer - the kitchen's or the bar's, where the KOT first went - not on the device where Reprint is pressed, through the station's own printing; offline, the screen says so. (5) Reprint also on the Till and the Terminal for an open order's KOTs, with the pad's rights (waiter, bar and above). Items (1), (3), (4), (6) were another helper's. Worked without the `pos` claim, so as not to refuse the other helper's.

**Shipped**
- Migration `226_kot_reprint_at_the_station.sql` (re-runnable): `pos_kot_reprints` - a slip asked again (order, KOT number, kind, who, when) and `printed_at`, the station's claim. The app inserts and sets `printed_at` only (no other update, no delete); row security; a test hotel counts it as trading (219's class list copied with that one line). `pos_kot_prints` is untouched: a KOT is printed once, a reprint writes nothing there.
- Server (`kotSection.ts`): `POST till/orders/:id/kot/:no/reprint {kind}` (roleGate `TILL`: the waiter, the Bar, `payment` holders) queues the slip for the kind's computer and answers `station {name, online, seenAt}`; with no computer for the kind, 409 "No computer prints Bar KOTs, so the reprint has nowhere to print. Choose one in Restaurant setup - KOT section."; a slip the KOT does not have, "No such KOT.". The station's ask (`kot-stations/poll`) carries `reprints` - its kinds', unprinted, since the kind came here, as its KOTs are - and `POST till/kot-reprints/:id/printed {device}` (`KOT_PRINT`) is the claim, only by the computer that prints that kind. The order read gives a line sent before kinds (211) its dish's kind, as the station reads it, so an old KOT lists and reprints per kind.
- Screens: `KotsSent` (`components/KotStation.tsx`), one list for the pad, the Till (an open order, under its buttons) and the Terminal (an open order, under its dishes). Reprint asks the server; the screen says "KOT 26 · Bar sent to Bar PC - It prints there, marked REPRINT.", or "Bar PC is offline - KOT 26 · Bar waits there and prints when it is back. Not seen since 23:39.", or the server's sentence. Nothing prints on the device. `KotStationPrinter` prints a station's reprints after its new KOTs and before the bills: the KOT read, the claim, the slip marked REPRINT. `useKotReprint` stays for the station's own last 20 in the KOT section.
- Notes: manual A8.4 (a lost KOT), A8.7 (the button table), A8.8 (the Terminal), the "why" box; rebuilt. `KOT-STATION-SETUP.md`, `MODULE.md`, DEFECTS POS-36 (the pad's reprint printed on the waiter's device).

**Proved** (each new test seen failing on the old code first)
- Web: `kotReprint.test.tsx` (new), `barRole.test.tsx` (the pad's reprint, now to the station), `KotStation.test.tsx` (the station prints a reprint, claimed first): 8 failed on the old code; then 3 files, 28 of 28; all of `src/modules/pos` and `manual.test.ts`, 26 files, 165 passed.
- API: `api/test/modules/pos/kotReprint.test.ts` (new) 5 of 5 failed on the old code ("No route ..."), its sixth (a KOT from before kinds) 1 of 6 on the old order read; then 6 of 6, with `roleGate` (79), `kotSection` (7), `barRole` (7), `till` (87).
- Database: "pos kot reprint" 7 of 7 failed by name on the 13 Oct dump (no 225, written as 226), 7 of 7 after; 225 applied a second time cleanly. `db/tests/run.sh`: all 1747 assertions passed; `db/tests/rerun.sh`: all 224 migrations re-runnable. (The first run.sh stopped at cp6's conflict divider in `pos.sql`; cp6's fix 205d577a was merged in.)
- On screen (own API 8829 and web 5329 on `fidato_reprint`, the 13 Oct dump migrated; the Reception test sign-in made a Waiter there only; my copy of the virtual printers on 5229 as the two stations): Tables, AC1, Masala Chai and Paneer Tikka sent as KOT 26 - "BAR KOT 26" at Virtual Bar, "KITCHEN KOT 26" at Virtual Kitchen. The pad listed "KOT 1", "KOT 26 · Bar", "KOT 26 · Kitchen"; Reprint KOT 26 · Bar: the screen said "KOT 26 · Bar sent to Virtual Bar", and Virtual Bar printed "BAR KOT 26 · REPRINT" 0.3 s later; nothing printed on the pane. The Till (KOTs sent under Close unpaid) and the Terminal the same. The bar printer stopped and last seen 2 hours back: the Terminal said "Virtual Bar is offline - KOT 26 · Bar waits there and prints when it is back. Not seen since 14 Oct 2026, 11:39 PM."; started again, it printed that reprint 10 s later. With the order-read fix, the old "KOT 1" read "KOT 1 · Kitchen" and reprinted at Virtual Kitchen.
- Gates, `bash scripts/gates.sh six-b quick` at 292265a6: web types 0, api types 0, strip 0, web tests 1351 of 1353 - `migrationNumbers` (the 224-225 gap: other helpers' numbers) and `admin/voucherSettings` (a heading not found in time under the load; 7 of 7 alone).

**Left open**
- The virtual printers in the main `.local/virtual-printer/printer.mjs` do not know reprints yet: they would leave a reprint asked of them waiting. My copy (in this worktree's `.local/`) adds the `q.reprints` loop and "· REPRINT" on the paper - the master's to copy over.
- `src/modules/pos/DEFECTS.md` has two POS-35s (the open Roles one and the fixed void one).
- Migration 225 (written as 226, renumbered at merge) redefines `app.test_hotel_classes()`; 224 does not, so 225 carries every table.

## 2026-10-15 · The bar's dishes are the menu's Bar tab; the Bar's Start here and Guest requests; the Roles screen's restaurant line (the owner's D27-329 (1), (3), (4))

**Asked for:** (1) a dish is the bar's by the menu's Bar tab - its section's tax heading, Bar or Alcohol - not by which KOT printer it uses; its KOT still prints at the bar. (3) The Bar gets the Start here card and Guest requests, as the waiter has. (4) The Roles and permissions screen names what the Waiter and the Bar do in the restaurant (POS-35). (2) and (5), the KOT reprint, were another helper's; the reprint code was not touched.

**Shipped**
- Migration 224 (`224_the_bars_dishes_by_the_bar_tab.sql`, re-runnable; written as 225, renumbered at merge): `app.pos_dish_at_bar` is now the dish's section's tax heading (`bar`, `alcohol`) - the order pad's `isBarSection`. It is the Bar role's one definition: the till's menu for a Bar person, `barRefusal` in `till.ts` and 223's trigger all ask it. Where a KOT prints (`app.pos_kot_kind_for`) is unchanged, so a Bar section whose KOT a manager sent to the kitchen is still the bar's and prints in the kitchen; a Restaurant section sent to the Bar KOT (the demo's Beverages) is no longer the bar's.
- (3) `startHereCards.ts`: the waiter's card for the Bar (`atTheTables`; "Send an order to the bar"), on Tables and the Till. Guest requests in the Bar's menu and `REQUEST_ROLES`; the server's `RECEIVERS.fnb` names `bar`, so the Bar sees and answers food-and-drink requests and gets their bell.
- (4) A line under the matrix (admin's CHANGELOG), from `src/modules/admin/restaurantRights.ts`; POS-35 fixed.
- Found on the way: the D27-324 merge (2193c39a) left `=======` in `db/tests/modules/pos.sql` where the void block's `end $$;` and the bar block's rule line were - the file could not run. Put back.
- The manual: A8 ("At the bar: the Bar role", A8.10's section routing line), B2 (both tables, the line under Figure B2-01); rebuilt.

**Proved** (every new test seen failing on the old code first)
- Web: `navigation.test.ts` (the Bar's menu equals the waiter's: "expected [ 'Tables', 'Till', 'Terminal', …(1) ] to deeply equal [ 'Guest requests', …"), `startHereCards.test.ts` (no Bar card), `admin.test.tsx` "D27-329 (4)" (no line): 3 failed, then 8 files, 145 of 145 (with `spaces`, `permissions`, `pos/barRole`, guest-services).
- API, on the old code: `barRole.test.ts` and `directoryNextStay.test.ts` 3 failed, 11 passed - the Bar's teams `[]`, "BARROLE spirits" (Bar heading, kitchen KOT) missing from the Bar's menu, the voided twice marked. The roleGate list test passed before (a guard: the data already true). After: `till` 87, `roleGate` 79, `requests` 10, `roles` 5, `directoryNextStay` 4 passed; `barRole` failed once on its own fixture (an Alcohol section at 5EL, which is not switched on for alcohol: "BARROLE rum is in a section taxed as alcohol ..."), moved to the Bar heading, then 10 of 10.
- Database: "pos bar role" now refuses a food section sent to the Bar KOT and allows a drinks section sent to the kitchen's: 10 of 10; `db/tests/run.sh` all 1741 assertions passed ("pos void" 19 of 19 again, with the merge's lost `end $$;` back); `rerun.sh` all 224 migrations re-runnable.
- Gates, `bash scripts/gates.sh six-a quick` at ac49b20d: web types 0, api types 0, strip 0; web tests 1347 of 1348 - `migrationNumbers` alone (the 224 gap: 224 is another helper's).
- On screen (own API 8829 and web 5329 on `fidato_d329`, the 13 Oct dump migrated with 225; there only: a "Bar drinks" section under Bar with its KOT sent to the Kitchen, the Reception test sign-in made a Bar, the Chef's a Waiter): the Bar lands on Tables with Start here "Open a table / Send an order to the bar / Settle a bill"; menu Guest requests, Tables, Till, Terminal, Close restaurant day; Guest requests opens (server 200). N6's pad holds only Bar drinks (Fresh Lime Soda, Virgin Mojito); the Waiter's menu read has all five sections. As the Bar: Masala Chai (Beverages: Restaurant heading, Bar KOT) refused 409 "Masala Chai is not on the bar's menu. A waiter orders it."; Fresh Lime Soda sent as KOT 26, kind Kitchen. The owner's Roles screen shows the line under the matrix. Read from the page (the pane was hidden); the Roles line also seen in a screenshot, not saved to the manual.

**Left open**
- The owner's: at 5EL's demo menu no section is sold under Bar or Alcohol, so a Bar person there sees no dishes; drinks sold under Restaurant (the demo's Beverages) are the waiter's. Live: each hotel's bar sections need the Bar or Alcohol heading.
- Picture to retake: B2-01 (the Roles screen) if the line should show in it.

## 2026-10-14 · The Bar role, the Waiter, KOT reprint from the order pad, the GM on the Roles screen (the owner's D27-324 (2)-(5))

**Asked for:** (2) a Bar role with the waiter's rights that opens on the bar and sees and orders only the bar's menu sections, its KOTs at the bar printer; (3) "Till Operator" shown as "Waiter" with a true description, rights unchanged; (4) a waiter or bar person reprints a KOT from the order screen; (5) the Roles screen shows the GM managing people, not "View". Worked without the `pos` claim: the void-a-paid-bill helper held it; settle, void and tender code untouched.

**Shipped**
- **The bar's dishes are the ones whose KOT is the Bar kind** - the section's own kind, else its tax heading's (Bar, Alcohol), exactly as 211's `app.pos_kot_kind_for` routes a dish. That is the one link; nothing new is stored. Migration 223 ("the bar role"; 224 until the master renumbered it): `bar` in `app.assignable_roles()` (so whoever gives the waiter's role gives it), `app.pos_dish_at_bar`, `app.pos_bar_only`, and the trigger `pos_order_lines_bar_only` (a Bar person cannot put on a bill, or raise the count of, any other dish: 42501).
- Server: `bar` has exactly the waiter's grants (`TILL_PERSON`) and is named beside `pos` in every roleGate rule and the table-booking bell. `GET /till/menu` gives a Bar person only the bar's dishes; `addOneLine` (every way a dish goes on: a tap, the batch, more of a sent dish, Just 1) and the quantity route refuse a kitchen dish first: "Paneer Tikka is not on the bar's menu. A waiter orders it." `GET /till/orders/:id` carries each line's `kotNo` and `kotKind`.
- Screens: Waiter and Bar on People, Give access and the Roles screen; the Bar's menu is the waiter's four, Restaurant only, landing on Tables; its pad shows no Restaurant / Bar tabs. The order pad lists the open order's **KOTs sent** ("KOT 3 · Bar") with **Reprint** - the KOT read and printing the KOT section's Reprint uses (`useKotReprint` in `components/KotStation.tsx`), the paper marked REPRINT. The GM's `user` grant is view, create, edit (what the server already allowed), so the Roles screen shows "View, Create, Edit".
- The manual: A8 (who uses each screen, "At the bar: the Bar role", the pad's KOTs sent, a lost KOT), B2 (Waiter and Bar in both tables), A0, A11, A16; the GM setup guide. Rebuilt.

**Proved** (every new test seen failing on the old code first)
- Web: `src/lib/permissions.test.ts`, `navigation.test.ts`, `spaces.test.tsx`, `pos/barRole.test.tsx`, `admin/admin.test.tsx` (People, the Roles screen): 12 failures on the old code, then 9 files, 189 tests passing (with `KotStation`, `barSide`, `customAddons`, `ownerDecisions`).
- API: `api/test/modules/pos/barRole.test.ts` failed on the old code at the roster ("staff_hotels_role_valid"), then 7 of 7. With it `roles`, `roleGate` (79), `till` (87), `tillBatch`, `kotSection`, `customAddons`, `tableBookings`, `waitersList`, `notifications`, and the files that list every role by hand, given `bar`: `equipmentApproval`, `stockGrants` (215), `rateSetters`, `repairs` (76), `equipment/grants` (123; its 30 s setup timed out twice under the gate's load, passed alone).
- Database: "pos bar role" failed by name on the old schema (4 of 9); with 223 9 of 9; 223 applied twice. `db/tests/run.sh`: all 1721 assertions passed.
- Gates, `bash scripts/gates.sh bar-role quick` at 30c16ae0: web types 0, api types 0, strip 0, web tests 1332 of 1335 - `migrationNumbers` (the 222 gap: 222 is the void helper's), and `accounting` and `purchasing` timeouts under load that pass alone (2 files, 2 passed).
- On screen (own API 8813 and web 5313 on `fidato_barrole`, the 13 Oct dump migrated; Bar and Waiter testers added there only): the Bar person lands on Tables, menu Tables, Till, Terminal, Close restaurant day; a free table's pad holds only Beverages (the demo's section sent to the Bar KOT), no tabs; Cold Coffee sent as KOT 26, kind Bar; Paneer Tikka posted to the same order by the Bar's own session answered 409 "Paneer Tikka is not on the bar's menu. A waiter orders it."; the pad lists "KOT 26 · Bar" and Reprint printed "BAR KOT 26 / REPRINT / Cold Coffee 1". The Waiter ("Test Waiter, Waiter"): the whole menu, the same KOT reprinted. The Roles screen: Waiter and Bar columns, the GM's Users "View, Create, Edit". The GM's People: "5EL · Waiter", "5EL · Bar", Add somebody offering Waiter and Bar. Read from the page (the pane was hidden, so no pictures were taken).

**Left open**
- POS-35: the Roles screen does not show the restaurant roles' by-name rights (owner's question).
- The reprint prints on the device where Reprint is pressed, as the KOT section's does; a waiter's tablet may not be the bar's or kitchen's printer (owner's question).
- The Bar has no Start here card and no Guest requests (the waiter has both; not asked for).

## 2026-10-14 · A voided bill's cash out of the restaurant tin; migration 222 (the owner's D27-327)

**Asked for:** the owner's answers to the void's three questions: (1) a voided cash bill's cash goes back out of the RESTAURANT TIN, not the voider's front-desk drawer; (2) the refunds' ₹20,000 cash limit stays until the CA answers; (3) a banquet function's bill stays refused. And 222 turned out unused: the migration takes 222, so the numbers have no gap.

**Shipped**
- `222_void_a_paid_restaurant_bill.sql` (was 223): the two drawer functions are gone from it, so `app.pos_expected_cash` (189) and `app.cashier_expected_cash` (219) stand as they were. The tin counts paid bills' cash only, so a voided bill's cash leaves it by itself; no front-desk drawer is touched.
- The void route opens no drawer (finance's `openOwnDrawer` is no longer exported for it; `CASH_REFUND_CEILING` still is). Finance's drawer screen (`cashier.ts`) and the Cashier shift report (`reports.ts`) are back as they were on cp6.
- The Till's dialog: "₹756.00 in cash goes back to the guest out of the restaurant's tin."; the toast likewise. Close restaurant day: "Their cash went back to the guest out of this tin, so it is not in Expected either."; the sum's "Cash of voided bills, still in the tin" line is gone.
- Manual A8.7 and A8.9 say the same; rebuilt. MODULE.md and DEFECTS.md (POS-35) too.

**Proved:** each test changed first and seen failing on the drawer code: "pos void" 2 of 19 failed (the tin's Expected unchanged, the GM's drawer at 475); `voidPaidBill.test.ts` 1 of 8 failed on the drawer route ("a drawer opened for the GM"); `voidPaidBill.test.tsx` 2 of 6 failed (the sentence and the card). All pass after: 19/19, 8/8, 6/6; the manual and migration-number tests pass (no gap now).

## 2026-10-14 · Voiding a paid bill (the owner's D27-324 (1))

**Asked for:** a PAID restaurant bill voided by the owner, Admin or GM, with a reason: the same business day, before the restaurant day is closed; a room-charged bill refused ("reverse it on the guest's bill"); cash out of the voider's drawer as finance's refunds, card or UPI with the refund's reference; the bill keeps its number and prints VOID; its GST and VAT out of sales; the day's report shows who, when, why and how much; KOTs and consumed stock stay; the server and the database refuse everyone else.

**Shipped**
- Migration `222_void_a_paid_restaurant_bill.sql` (written as 223; renumbered, below): status `void`; `voided_by`, `voided_at`, `void_reason`, `void_reference`; `app.voids_paid_pos_bills` (owner, admin, GM, group admin); the guard trigger (who; a paid bill; the bill's own business day; the outlet's day not closed; never room or function; card or UPI names the reference; who and when are the database's; void for good, its record unchanged); its VAT bill's cancellation (a negated numbered row with the reason, as finance cancels one); a void's payments stay (`pos_tender_settled_immutable`); `pos_bill_prints` heading `void`; `app.pos_expected_cash` keeps a voided bill's cash (the notes are in the tin); `app.cashier_expected_cash` takes it out of the voider's drawer.
- `POST /till/orders/:id/void` (`till.ts`, roleGate `VOID_PAID_BILL`): every refusal with its sentence, before the one write; cash through finance's `openOwnDrawer` and under its `CASH_REFUND_CEILING` (both now through finance's front door); the table freed as Clear frees one (`CLEAR_FINISHED`, shared with Clear). The order read carries `room`, `voidedBy`, `voidedAt`, `voidReason`, `voidReference`. A reprint is headed `void`. The kitchen keeps a voided bill's dishes until Ready.
- `voidedBills` (front door): Close restaurant day's "Paid bills voided", the night audit's run (`restaurant.voided`) and the Night audit report's "POS Bills Voided".
- Screens: the Till's "Void this paid bill" (owner, Admin, GM only; off with the sentence for a room or function bill; reason, then the reference for card or UPI); "VOID - reason. Voided by X at HH:MM"; struck in Settled today; the bill printed "Bill · VOID" with why, who, when; the Terminal says VOID; Close restaurant day lists the voids and adds "Cash of voided bills, still in the tin" to the sum.
- Manual A8.7 "Voiding a paid bill", two Watch-out lines, A8.9's sum line; rebuilt.

**What each report does with a voided bill** - every sales reader asks `status = 'settled'`, so it is left out of: the Manager report (F&B, tax, POS payments), the Night audit report's POS Summary and POS Payment Summary (listed in its own "POS Bills Voided"), the Day book and Tally export (`posSales`, GST and VAT), the Store's Days and the Stock consumption report (`outletSales`: sales drop, stock issued stays consumed - there are no recipes, so nothing is consumed by a sale), Close restaurant day's cards and "How the money arrived", the night audit's run (now also its tenders), the banquet function bill (a function bill is never voided). The GST sales register reads tax invoices only; a till bill was never on it, so nothing changes there. The VAT bills register shows the VAT bill and its cancellation.

**Found**
- The night audit's run counted the restaurant's payments with no status at all (POS-35); fixed.
- On screen: `components/AskDialog.tsx` carried the text typed for the first question into the next one, so the void's reference box opened holding the reason; one tap would have recorded the reason as the UPI reference. The next question now starts empty (the web test fails without it: "expected 'Paid twice' to be ''").

**Proved:** `db/tests/modules/pos.sql` "pos void" 19/19 on the scratch copy (13 of the first 16 failed on the old schema); `api/test/modules/pos/voidPaidBill.test.ts` 8/8 (8 failed on the old routes); `src/modules/pos/voidPaidBill.test.tsx` 6/6 (5 failed on the old screens; the reference check failed without the AskDialog fix).

**Opened the screen** (own API 8811 and web 5811, a scratch copy of the 13 Oct dump, migrated; business date 9 Oct): as the GM, on the Till, voided a paid cash bill (the dialog said "₹756.00 in cash goes back to the guest from your own drawer"; then "VOID - Billed to the wrong table. Voided by Test GM at 17:52.") and a paid UPI bill (reason, then the reference box, empty, Void held until typed); a room-charged bill showed "Paid by room (room 201)" and the button off with "This bill went to room 201 - reverse it on the guest's bill."; the server gave that sentence too (409). The bill page printed "BILL · VOID" with the reason and who. Close restaurant day listed both voids, and the sum read Opening ₹3,000 + Cash taken ₹357 + Cash of voided bills ₹756 = Expected ₹4,113. The GM's drawer, opened by the void at ₹0, expected −₹756 with a cash line of −₹756. The Night audit report's POS Summary left both out and "POS Bills Voided" listed them. Signed in as a waiter (the Reception test sign-in made a Waiter on the scratch copy): Print the bill, no Void; the server answered 403. Not seen: the night audit's run screen (the scratch day has open bills, and running it was not needed).

**Left open:** the owner's questions (the report to the master): the cash from the voider's drawer while the notes stay in the tin; the ₹20,000 refund ceiling applied to a void; a function bill refused like a room bill. Migration 222 is another helper's: `migrationNumbers.test.ts` sees the gap until it merges. Pictures to take: A8.7 (the void dialog, a voided bill), A8.9 (the voided card).

## 2026-10-14 · The KOT setup file without a decision code (the owner's D27-319 (1))

`lib/kotSetupFile.ts`: the file's first `rem` line, "KOT station setup for AMR (D27-299), made by Restaurant setup - KOT section.", loses "(D27-299)". **Proved:** `kotSetup.test.tsx` 6 of 6 after the change (none asserts the `rem` line).

## 2026-10-10 · the one-click KOT computer setup (D27-299)

**Asked for:** "make it simple - the team just connects the KOT device, instead of the extra work."

**Shipped**
- Restaurant setup → KOT section → This computer: **Set up this computer for printing** with **Download the setup file** (`components/KotSection.tsx`, `OneClickSetup`).
- `lib/kotSetupFile.ts` writes `KOT-station-setup-<CODE>.cmd` for the hotel in view. It finds Chrome, lists the printers, and makes the typed one the default (Windows stops changing it). It puts the **KOT station** shortcut (`--kiosk-printing`, its own profile, that hotel's Kitchen screen) on the desktop and in Startup, stops sleep while plugged in, and opens the KOT station window on `/pos/<CODE>/setup#kot`. The file is ASCII and CRLF; an odd code or address is refused; `/check` changes nothing; the printer is asked for at most five times.
- The KOT section scrolls into view when opened at `#kot`. Signing in now returns to the page asked for (`App.tsx`, `returnPath`), not the Dashboard.
- KOT-STATION-SETUP.md has "The quick way"; the manual's A8.10 has the one-click steps, and Figure A8-20 is retaken.

**Found**
- A wrong printer number asked again forever once input ran out (MEMORY 405). Capped at five before it was committed.
- Signing in always went to the Dashboard, so the file's last step would have ended there.

**Proved**
- 6 file and button tests, and 2 return-to tests. Each guard was seen failing first: no button, no cap, LF line ends, any code accepted, sleep left on, Windows managing the default printer, sign-in forgetting the page, and following `//` addresses.
- Ran on this PC: `/check` with a right answer, and with wrong answers through closed input (stops after five). The shortcut command ran into a temporary folder, with the right target and arguments.
- Opened on the demo: signed out → `/pos/5EL/setup#kot` → sign in → back on the KOT section with the block.
- Related suites 60/60; web types clean.

**Left open:** not run for real on a hotel computer (it would change this PC's printer and power settings); the paper size stays a by-hand step; the release needs the owner's yes.

---

## 2026-10-09 (evening) · custom add-ons (D27-291) and the KOT section (D27-292)

**Asked for:** the owner: a "custom add-on" in Customise - type a name and a price and add it to
a dish, even one already placed (a thali at the table, one more thing it does not offer); and a
KOT section in Restaurant setup instead of the KOT toggle - several KOT machines by place (bar,
restaurant), and on one machine each slip saying what it is (bill, bar KOT, restaurant KOT,
interim). Every question asked first: 26, in seven rounds (D27-291, D27-292).

**Shipped**
- Custom add-ons (`ea150bfb`, 210): its own line under the dish, its own number, the dish's tax,
  a price or Free; on a sent dish custom and numbered add-ons go on as lines of their own for the
  next Send, and that KOT names the dish; the pad's "Already sent"; the Till's and the Terminal's
  Customise on every dish; strike with a reason; the struck list; "Custom add-ons used" with
  Number it.
- The KOT section (211): kinds; computers, one per kind, ticked on the computer; routing per
  section, stamped when sent; a slip per kind, "BAR KOT 14", REPRINT; the bill printer (INTERIM
  BILL / BILL / BILL · DUPLICATE; Print here; none chosen = the bill page as before); the red line
  per kind; the Kitchen's filter in place of its KOT printer button; the kitchen manager's way
  into Restaurant setup. D27-159's one-device-per-outlet routes and their test are gone.

**Found**
- Nothing broken in the service. The Till's menu panel is wider than a phone-width pane (it
  scrolls sideways); left. The lane script compares with the stale origin/cp6.

**Proved** - see the root CHANGELOG's entry of the same evening.

**Left open**
- Printing by IP through an installed helper: a later phase only if the owner asks.

---

## 2026-10-09 (later) · POS-34, an audit of the new code, and the owner's D27-290

**Asked for:** the owner: "check the extra_choice_ids bug and fix it; the options are not coming
for me in the table view, so fix this; and audit the new code for any issues and errors." Then
three answers (D27-290): Customise found after each tap; "All N / Just 1" on a line of several; the
menu asked again like the add-ons. After a restart: "make this live in local".

**Shipped** (`49155d4a … 07eea56d`)
- POS-34: one fewer of a sent dish with several variation types answered 500. The struck copy
  carries `extra_choice_ids`; 209 lets a line struck as it is written stand aside from today's menu.
- "The options are not coming": the add-on list (and, D27-290, the menu) inherited the app's
  trust-forever read; a device that read an empty list kept it for a week. Asked again on open, on
  focus and when Customise opens (root MEMORY 392).
- The audit (two read-only reviewers, each finding checked before it was fixed):
  - Free stores 0, and 209 holds it;
  - a same-moment duplicate number is a sentence, not a 500;
  - a Customise with no set is refused;
  - Clear never clears a newer bill;
  - 209 closes the kept add-ons' shape gap;
  - Customise says "Reading" or "could not be read", never "No add-ons yet";
  - a fresh panel per line;
  - a customised pad line joins its twin;
  - Customise offline is refused, not held;
  - finished tiles and Clear name their table;
  - kitchen keys by place;
  - the Add-ons tab wraps on a phone and wants rupees and paise.
- D27-290: the "<dish> added · Customise" note beside the pad's footer, staying until the next
  dish (an 8-second version was gone before it could be pressed on the demo); the new line scrolled
  into view on a narrow screen; "All N / Just 1", Just 1 split off on the pad and by the server
  (`just: 1`).

**Found**
- POS-34 (above). FIN-29 (finance): `editCharge.test` picked a stay another file had just invoiced,
  met by the full gates on bda47784; test only.
- Not taken: Customise does not fold into an identical line on the Till (cosmetic, both sides of the
  bill agree); a lowered sent dish's sides still get no struck copy of their own (as before).

**Proved**
- API 230 of 230 on the files touched, through 209; database all 1,553 assertions ("pos audit
  guards" 5, "pos numbered addons" 11, "pos floor" 6); the POS web files and the offline rules, 130
  of 130; web and api types clean.
- Each guard failed first:
  - P1 Free (a 500 without the API fix - 209's own check refuses);
  - P2 no set "expected 200 to be 409";
  - P3 Clear "expected ['blank', null] to deeply equal ['paid', …]";
  - P4–P6 the three 209 guards, one failure each;
  - P7 Just 1;
  - POS-34 the 500 itself;
  - the stale list "Unable to find … Add-on 2, Kebab";
  - the menu, the note, the pad's split and the Till's `just`, one failure each;
  - the note's 8 seconds "gone after 9 seconds".
  - A first version of that last test passed with the timer put back - the clock was faked after
    the tap - and was rewritten before it counted.
- Live on the demo after `migrate.sh` to 209:
  - AC9: a tap gave "Veg Biryani added · Customise", Kebab listed;
  - three on a line gave "All 3 | Just 1", and Just 1 left "Veg Biryani ×2" and "… with add-on
    Kebab ×1";
  - AC10: the note still there after 10 seconds;
  - test lines taken off again; no server error.

**Left open**
- Customise folding into an identical Till line (cosmetic). Live has none of this until the owner
  releases 207-209.

**Commits:** `49155d4a`, `544cc6d2`, `c841a7bb` (FIN-29), `c169fcb5` (D27-290, MEMORY 392), `07eea56d`,
and these notes.

## 2026-10-09 · Numbered add-ons (D27-289), and POS-32's test fix

**Asked for:** the owner, 9 October: "a new section called add-ons, separate from the current
system - don't change anything in the variations - where I can add add-on one or add-on five or
add-on nine; it automatically calculates the price and adds it to the dish: biryani with add-on
kebab, one dish." Asked question by question (D27-289): Add-ons, the old groups relabelled Sides;
a Customise button; every dish; before Send only; ×2 allowed; one bill line plus a breakdown; the
KOT shows "+ Kebab" under the dish; the dish's GST rate; numbers typed, never reused; whoever edits
the menu; the Tables pad, the Till and the Terminal; not on the guest's page yet. POS-32's fix: yes.

**Shipped**
- e7a0a184: POS-32 - the KOT station's print test waits for the slip to leave.
- 8d01590a: numbered add-ons.
  - Migration 208: `pos_numbered_addons` and `pos_order_lines.numbered_addons`; a trigger
    refuses changing them once the kitchen has the dish.
  - `api/src/modules/pos/numberedAddons.ts` holds the rules. `addOneLine` folds the add-ons in,
    and the same-dish merge compares them.
  - Customise on a dish not yet sent; the list's routes; the KOT and the Kitchen read "+ Kebab".
  - More or fewer of a sent dish keep its add-ons.
  - `flows/CustomiseDialog.tsx` on the pad, the Till and the Terminal; the breakdown on the bill,
    the Till and the Terminal; "+ Kebab" on the slip and the Kitchen.
  - The Menu's Dishes and Add-ons tabs (`components/NumberedAddonsTab.tsx`); "Sides" for the old
    groups (labels only); `till-addons` kept offline beside the menu.
- 9664dfd5: phone width, seen at 300px on the demo. The tab's heading stacks over its button,
  Customise's footer wraps, and the add-ons sit in one column with ×n beside the price.

**Found**
- On the way: lowering a sent dish's quantity copies the line without `extra_choice_ids` (the
  suspicion of the morning). Not proved either way yet.

**Proved**
- API on a scratch database at 208: numberedAddons 12, padTotal 5 (the pad and the bill, price
  and name), roleGate, till, sameDish and kotStation - 189 of 189. Database: all 1,548 assertions
  ("pos numbered addons" 11 of 11, "pos floor" 6 of 6). Web: the whole suite, 1,129 of 1,129.
- Each guard failed first:
  - the merge ignoring them: "… to deeply equal … ['Veg Biryani', 1]";
  - no trigger: "pos numbered addons" 1 failed;
  - the pad's price ignoring ×2: "expected 1546.5 to be 1908";
  - the slip without "+ Kebab": "Unable to find … + Kebab ×2";
  - Send dropping them: "expected { … } to match object { lines: [ … ] }".
- Opened on the local demo after `migrate.sh`:
  - Menu → Add-ons: added 2 = Kebab ₹120.
  - Tables: AC7, Veg Biryani, Customise, 2, Done read "Veg Biryani with add-on Kebab" ₹430; Send.
  - Kitchen: "1 × Veg Biryani + Kebab", one ticket. Floor: AC7 ₹451.50 (5% on ₹430).
  - Till: the breakdown, and no Customise on the sent dish. Bill: "Veg Biryani with add-on Kebab /
    Veg Biryani 310 · Kebab +120 / ₹430.00".
  - No console error after a reload.

**Left open**
- The guest's in-room dining page (the owner: not yet). A report of add-ons sold (not asked).
- The `extra_choice_ids` suspicion above. Live has none of this until the owner releases it.

**Commits:** `e7a0a184`, `8d01590a`, `9664dfd5`, and these notes.

## 2026-10-09 · Close unpaid frees its table through Clear (POS-33), and the restaurant's open issues listed

**Asked for:** the owner, 9 October: "list out all the issues present right now with POS"; "when we
are closing without payment it still remains in the blue screen, I'm not able to get rid of the table,
and the amount still stays" (and again with N2's screenshots: "I want it to close fully"); and a plan
for numbered add-ons. Their answer on the fix: a Clear button, as a paid table has.

**Shipped**
- 82a173b3: migration 207 (`app.pos_floor`'s sixth state, `closed`, with no amount); `Floor.tsx`'s
  "Closed unpaid" tile with Clear and its legend entry; the Clear route frees the table of every
  finished bill on it. POS-33 in `DEFECTS.md`.
- POS-32 recorded: `KotStation.test.tsx`'s print test loses a race under the full suite's load.

**Found**
- POS-33, the owner's report, reproduced on AC3 and seen on their N2 (DH-005). Fixed.
- POS-32, from the first full gates on the new PC. Open: the one-line test fix waits for the owner.
- Not yet run, from reading `till.ts` while mapping options for the add-ons plan: lowering the
  quantity of a sent dish copies the line without `extra_choice_ids`, which 164's trigger may refuse
  for a dish with two or more variation types. To prove or clear before it is numbered.
- The Manager report puts side ("Add-on groups") revenue under "Other": side lines carry no
  `item_id`.

**Proved**
- In the copy: web types and api types clean; `closedUnpaid.test.tsx`, `kitchenTwo.test.tsx`,
  `tillSetup.test.tsx` 10 of 10; `till.test.ts` 86 of 86 on a scratch database at 207; the database
  suite with 207, all 1,537 assertions (pos floor 6 of 6).
- Each guard failed first: without 207, "pos floor" 3 of 6 fail (`running`, `0.00`, `printed`) and
  `till.test.ts` "expected 'kot' to be 'closed'"; with the one-order Clear, "expected 'closed' to be
  'blank'"; on the old tile, "expected '38 minN2-' to contain 'Closed unpaid'".
- Opened on the local demo after `migrate.sh`: AC3 and N2 read "Closed unpaid" with Clear; AC3's
  Clear freed it; no console error after a reload.
- The full gates on the merged cp6: in the root `CHANGELOG.md` (9 October).

**Left open**
- POS-32's fix (the owner's yes). The add-ons plan: built after the owner's answers to its eight
  questions (the root `CHANGELOG.md`, 9 October). Live has POS-33 until the owner releases 207.

**Commits:** `82a173b3`, and these notes.

## 2026-10-05 · The restaurant bill page is guarded (the owner's D27-279 (8))

`routes.tsx`: `/pos/:code/bill/:id` is in `RequireAccess`, which takes the Till's rule (D27-275's `entryFor`); the Till, Tables and Terminal that open it have the same roles. **Proved:** `src/components/app/RequireAccess.test.tsx` (housekeeping refused by the Till's name, failing before the guard); in the browser, housekeeping saw "which does not include Till" and the GM the bill.

## 2026-10-03 · The Restaurant, its own space at /pos/:code/... (D27-249, D27-256) - the design lane's

Branch `settings/console-3oct`, with the Settings console (admin's entry of the same day). Claimed pos.
**Asked for:** the restaurant's screens in a space of their own, with their own menu; the old /h/:code/... addresses redirecting; restaurant roles landing there; the full-screen layer for Terminal and Kitchen kept (Q4).
**Shipped:** `routes.tsx` at /pos/:code/tables, table-bookings, till, terminal, kitchen, menu, day-end, room-charges, setup, bill/:id; every old address redirects (`OLD`, `Moved`), its question, hash and bill id kept. `nav.ts` entries moved with them; the point-of-sale section is the Restaurant's menu (`space: "pos"` in navigation.ts). The links inside Floor, Kitchen, Terminal, Till and Setup, the start-here cards, `WORKING_HOME` and KOT-STATION-SETUP.md say /pos. The waiter, chef and kitchen manager have the Restaurant alone, their whole menu in it, no switcher (Q3); reception has it where "Reception can use the POS" is on (Q6); finance and read-only have both (Q2). The switcher (Front office · Restaurant · Settings) is in the top bar from 640px and at the top of the menu drawer on a phone (Q5).
**Found:** (1) On a phone the three names at 14px measured 276px in a 224px drawer: 12px with tighter padding, 224px. (2) No dev tester holds the waiter's role; the chef stood in for "restaurant only".
**Proved:** red first - `spaces.test.tsx` 41 of 42 failed before the build, `settingsConsole.test.ts` failed with no module. The touched folders (src/components/app, admin, pos, App.test, boundaries, channel-manager): 31 files, 268 tests pass. The whole web suite: 146 files, 1025 of 1026; the one, `reservations/newBookingFields.test.tsx`, timed out at 20s under load and passes alone (1/1). Web tsc and oxlint clean. No API or database change; the API suite not run. On screen (5391 on the master's 8787, read-only; `.local\screenshots6-10-03-console\`): owner at 1280 (console, Restaurant, Front office without the restaurant or Settings) and 375 (drawer switcher 224px); GM at 1280 (no Modules, Roles, Sign-ins, Integrations, System health; Modules' address goes to Profile) and 375 (Bank details, nothing sideways, 14/16/26px); reception at 1280 and 375 (Front office and Restaurant; four restaurant entries; Settings refused); the chef at 375 (lands on /pos/5EL/kitchen, no switcher).
**Left open:** the API's links still name /h/:code/... restaurant and settings addresses; they redirect. MODULE.md lists the new addresses.

## 2026-10-02 · A paid-out from the tin waits for a yes (the owner's D27-242) - the cash lane's

**Asked for:** the master, with the owner's answer: every cash paid-out needs
the GM's or the owner's approval - an outlet's tin as the desk's drawer.
**Shipped:** `till.ts`: a paid-out raises a `cash_expense` approval ("<outlet>
tin: <reason>"); the day's expected cash leaves it out until approved
(finance's migration 189, `app.cash_expense_counts`); the day end returns
`cash.waiting` and the close asks a reason only for what the waiting
paid-outs do not explain. Close restaurant day shows "Waiting for a yes" by
the line and in the sums.
**Proved:** finance's `cashExpenses.test.ts`, the tin case (recorded by the GM
- reception's till is a per-hotel switch - approved by the owner).
`till.test.ts`'s "moves the expectation when money goes in and out" failed on
the new rule (500 against 200: the paid-out no longer comes off at once); it
now expects +500 in Expected and +300 waiting. `test/modules/pos` before
that change: 23 files, 224 of 225. Screen: ₹150 for vegetables "Waiting for a
yes - not taken off the tin yet", Expected unchanged; 375 px, no sideways
scroll.
**Left open:** nothing here.

---

## 2026-10-01 · A table at the restaurant, from the guest's page (D27-221, D27-223, D27-224, D27-225)

**Asked for:** section D of `docs/briefs/guest-in-stay-plan.md`. The owner answered Q1–Q5 as recommended:
- the last seating is half an hour before each meal ends;
- a guest may book before arrival (confirmed or checked in), any night of the stay;
- the till's people answer, and the owner, admin and GM set the hours;
- an empty meal is off;
- the guest sees the time and the party, not the table.

Also the voucher's Instagram QR (D27-223). Branch `pos/table-booking-1oct`, under the POS lane's claim; cp6 merged in (step 0 `1befb5a4`, quick taps `5fc3b20a`).

**Shipped:**
- Migration 172 (written as 173; renumbered by the master at merge):
  - `pos_outlets.table_lunch / table_dinner`: NULL means the default (12:30-15:00, 19:30-23:00), `''` means not offered.
  - `app.table_slots`: the one definition of a day's slots, in the hotel's zone.
  - The `table_bookings` table: one hotel per booking by trigger, a reason required on a decline, RLS, audit.
  - The guest's four definers, each starting from `app.guest_unlocked`.
- The staff side:
  - `tableBookings.ts` holds the list, Confirm (a table if known) and Decline (a reason), only while the request waits, plus the hours.
  - The Table bookings screen shows Waiting, Today and Upcoming, by the hotel's today.
  - The hours are set on Restaurant setup.
  - The bell says "N table bookings waiting".
  - roleGate: TABLE_ANSWER and TABLE_HOURS.
- The guest side, by online check-in's rule 8:
  - `api/src/routes/guestTables.ts`, with one mount line in `guestDoor.ts`.
  - `online-checkin/TableBooking.tsx`, with one line in `Behind`. It hides when it has nothing.
  - `at` and `withUnlock` are exported from `guestPage.ts`.
- The voucher's QR: `instagramLink` (a handle, or a URL as typed), drawn beside the Instagram address, with "Scan to connect".

**Found:**
- `pos` (the waiter) has no bell: the matrix gives it no notification. The waiter reads the screen.
- `finance` can ring up an order, so it also sees the answer buttons.
- The answer dialog wrote the date as `2026-10-03`. It now matches the card ("Sat, 3 Oct").

**Proved:**
- API, one file at a time:
  - `tableBookings` 16. The two guest-route cases fail with the route's 409s switched off.
  - `roleGate` 65. The two guest POSTs are added to the person-less-doors pin; the test failed before they were added.
  - `notifications` 2, `guestDoorBehindTheCode` 32, `voucherDocument` 33 (2 fail with the QR forced off).
  - strip-check: 175 files load. api `tsc` exit 0.
- Database: every assertion passes. With the offer switched to `guest_link_stay`, "the link alone" and "another stay's unlock" fail (OCI-5).
- Web:
  - `pos/tableBookings.test.tsx` 5; "today" is the hotel's, and that test fails with the device's day.
  - `online-checkin/tableBooking.test.tsx` 5.
  - `online-checkin`, `pos`, `components/app`, `App`, `src/test`: 205 of 206. The one failure is migrationNumbers: 173 leaves a gap, and 171/172 are other lanes'.
  - web `tsc` exit 0.
- **Opened, 1 October, on `fidato_s45` (migrated to 173):** a made-up stay `TBSCREEN-1` (2–5 Oct), its link unlocked with a code set in the database (sending is not set up locally). The pane was hidden, so buttons were pressed with `element.click()`; the app's own handlers ran.
  - Guest at 375: Fri–Sun nights, twelve slots 12:30 pm – 10:30 pm, no sideways scroll. Sat 3 Oct, 8:00 pm, 4 people, a note: "Waiting for the restaurant" with Cancel. Stored as 3 Oct 20:00 IST.
  - Staff at 1280 x 800 as the GM: the request under Waiting. Confirmed on AC2, it moved to Upcoming with "Table AC2 · by Test GM".
  - Staff at 375: the same, no sideways scroll.
  - The guest's read then said `confirmed`, with no table in it.

**Left open:**
- A booking before arrival shows "room -" on the card (the dash rule). Dropping "room" when there is none is the owner's call.
- The made-up stay `TBSCREEN-1` stays on `fidato_s45`.

## 2026-10-01 · In-room dining from the menu (D27-224, D27-225; the in-stay plan, A)

**Asked for:** a checked-in guest orders from the restaurant's menu on their own page. The order is a SUBMISSION; whoever rings the till accepts it on the Terminal (a room-service order, sent) or declines it with a reason the guest reads. The owner's answers (D27-224):
- prices with "GST added on your bill";
- charged to the room at delivery;
- off while the restaurant or its day is closed;
- no alcohol.
The master's approvals Q1-Q6 (1 Oct):
- the guest's price is kept, and Accept is refused, naming the dish, if it moved;
- the waiter's pop-up, with no per-dish note;
- one note for the order;
- "Room 201" is the stay's room now;
- the five conditions, checked again at Accept;
- TILL accepts, and there is a bell.
Built on step 0's kits (online-checkin MODULE.md rule 8). Branch `pos/room-dining-1oct` from cp6 `1befb5a`.
**Shipped:**
- Migration "in-room dining" (171 for now):
  - `guest_food_orders` (RLS, checks);
  - `app.guest_dining_outlet` (the five conditions);
  - `app.guest_dish_price`, the one price rule: the first choice, plus the further ones, plus the sides, as the till prices it. It is null when the dish is off, taken off the card, alcohol, without a GST rate, or a choice does not belong;
  - the four definers behind the code: `guest_menu`, `guest_food_order_make` (1 to 30 lines, 1 to 20 of each, three waiting at most, a note of 200 at most, each line priced here), `guest_food_orders_mine`, `guest_food_order_cancel`.
- Server:
  - `api/src/routes/guestDining.ts`, mounted with one line in `guestDoor.ts`.
  - `till.ts`: the batch route's `guestOrderId`. The round is the stored basket, priced again; a moved price or a dish gone off refuses the Accept, naming it, and nothing is written. It opens a room_service order for the stay's room, with the note on the first dish, and sends it. The guest order is accepted only `where status = 'waiting'`, otherwise everything rolls back.
  - `GET /till/guest-orders`, `POST /till/guest-orders/:id/decline`, with their roleGate lines (TILL_READ, TILL) pinned. The guest door's pinned writes gain the two new ones.
  - `notifications.ts`: the bell, for whoever may ring the till.
- Screens:
  - online-checkin `RoomDining.tsx`, one line in `Behind`: the menu, a basket where the same dish joins one line, one note, the total with "GST added on your bill", the guest's orders with Take it back. It hides itself when there is nothing to show.
  - `pos/components/GuestOrders.tsx` on the Terminal: "Room-service orders waiting", Accept and send, and Decline (asks why).
  - `DishDialog`'s `guest` hides the per-dish note; pos/index.ts exports it and `MenuItem`; online-checkin's `data/guestPage.ts` exports `at` and `withUnlock` for the feature's data file.
**Proved:**
- Database: "room dining" 17/17, all 1,356 assertions. With the menu keyed on the link alone and no alcohol filter, 4 fail: OCI-5, another stay's unlock, no alcohol, a beer ordered.
- API, one file at a time:
  - `roomDining` 6; 5 of them fail on step 0's `till.ts` (accept, a second accept, a price changed, a dish off, a cancelled order).
  - `roleGate` 65 (the guest door's list pinned), `notifications` 2, `guestDoor` 28, `till` 84, `tillBatch` 5.
  - strip-check: 174 files load.
- Web: `online-checkin/roomDining.test.tsx` 3 (the no-per-dish-note one fails on step 0's pop-up) and `pos/guestOrders.test.tsx` 2. pos + online-checkin + guards: 25 files, 184 passed. Both tsc clean.
- **Opened, 1 October, on `fidato_s46` at 171** (migrated after the master's check for other builds). The pane was hidden for most of it, so the screens were read from the page, and the later taps were script clicks on the page's own buttons.
  - The guest at 375 on a stay in room 201: the menu by section, a dash for dishes sold by their choices, no sideways scroll. Two real taps on Cold Coffee made one line of 2. Paneer Tikka's pop-up had no note section. Large + Extra hot, a note and Order: the total read ₹1,100 (2 x 160 + 280 + 500), then "Waiting for the restaurant · Take it back".
  - The Terminal at 768 as the GM: "Room-service orders waiting · Room 201 · ₹1,100", the dishes and "Please knock softly". Accept and send opened order 20260825-7 for "Room 201": Cold Coffee 2 x 160, Veg Manchurian 280, Paneer Tikka (Large, Extra hot) 500, all sent (KOT 6). The guest order was accepted.
  - The Kitchen at 1280: the three dishes under "ROOM 201 · 20260825-7".
**Left open:** the guest page's screenshots (the pane was hidden; the page was read instead).

## 2026-10-01 · The kitchen has two buttons; Ready goes to the waiter (D27-221, D27-222)

**Asked for:** the owner's D27-221, before the launch. The Kitchen screen has two buttons, Start and Ready, and a ready dish leaves it and shows as "Ready" to the waiter on Tables and the Terminal. D27-222 answered the plan's questions:
- the waiter taps "Taken": beside each Ready dish on the Terminal, and once on the table's "2 ready" badge for all of them;
- the kitchen's route takes preparing and ready only;
- no waiting clock on the waiter's side.
Branch `pos/kitchen-two-1oct` from cp6 `022e14e`, cp6 `7ada298` merged in; `fidato_s46` migrated to 170 with the master's OK.
**Shipped:**
- `till.ts`:
  - The kitchen read holds sent and preparing only. POS-1 now keeps paid food until it is Ready.
  - The at-the-pass clock (and its `app.pos_line_timings` call) went with the third column.
  - The kitchen's move takes preparing and ready ("The kitchen starts a dish or makes it ready.").
  - The floor read gives each table its ready dishes: `ready`, a count of dishes (quantity, sides not counted), and `readyIds`.
  - `POST /till/orders/:id/taken {lineIds}` serves Ready dishes only, all checked before the write, and says why otherwise ("… is not ready yet - the kitchen says when it is", "… is already taken"). It works on a settled order too (151 lets the kitchen status move).
- `roleGate.ts`: the Taken line is TILL (the waiter's), pinned in `roleGate.test.ts`: the waiter may, the chef may not.
- Screens:
  - Kitchen: two columns, Ordered and On the fire; By table has no "Done" fallback; a ticket is judged on its wait.
  - Terminal: a Ready dish reads "Ready" (green) with a Taken button.
  - Tables: "N ready" in green on the table's tile, a row of its own (POS-31), one tap for all.
**What was lost:** the kitchen's at-the-pass clock. Nothing else read it: no report or lateness screen uses `app.pos_line_timings` or `app.pos_line_lateness`. 080 still records every status change, and Taken is the served time, so ready → served stays in the timings for anyone who asks later.
**Proved:**
- API, one file at a time: `kitchenTwo` 3 (new); `kitchenTimings` 4 and `restaurantFixes` 12 (one case each rewritten). All 5 new or rewritten cases fail on cp6's `till.ts` and `roleGate.ts`. Also `roleGate` 63, `till` 84, `tillBatch` 5, `courses` 3, `prepTimes` 5, `kotStation` 3 and `sameDish` 4. strip-check: 169 files load.
- Web: `kitchenTwo.test.tsx` 3; all 3 fail on cp6's screens. `src/modules/pos` + `src/test` + primaryAction + repositories + navigation: 20 files, 129 passed.
- `npx tsc -b --force` exit 0; api `tsc --noEmit` exit 0, both after merging cp6.
- The database suite's timing and course checks are unchanged (no database change); the master runs the suite in the full gates.
- **Opened, 1 October, on `fidato_s46`:**
  - Kitchen at 1280 x 800, as the Kitchen Manager: "Ordered 13" and "On the fire 2", two columns of 640px, no "Picked up". Ready on AC2's Masala Chai took it off the board. By table showed 13 Start and 1 Ready, and no Done.
  - Tables at 1280 x 800, as the GM: "7 ready" on AC1 (the demo's old at-the-pass food) and "2 ready" on AC2. A real tap on AC2's badge cleared it and opened no pad; the database then read Masala Chai and Chicken 65 served, Veg Manchurian still preparing.
  - Tables on a 375 phone: "7 ready" on one line, 136 x 44, no sideways scroll.
  - Terminal at 768 x 1025 on AC1's DH-001: four Ready dishes, each with Taken; a real tap on Veg Manchurian's turned it to "served".
**Left open:** the Till's bill shows no kitchen status (not asked for, D27-221 names Tables and the Terminal).

---

## 2026-09-30 · D27-189 part 2: a dish's variation types on one form (D27-192, D27-195)

**Asked for:** the owner's D27-189 and their answers of 30 September (D27-192, D27-195). "Add variation" is a simple form: pick a type, Size, Quantity or Option (an Option headed by the manager, "Spice level"); list its choices, each with a price or Free. A dish may have SEVERAL types, each a required single choice. The first type carries the full price; each further type's choices add +₹ or are Free. The same name may be in two types. Add-ons stay the Add-on groups, with the Free tick. A 0 is refused unless ticked Free (D27-120 replaces D21-42). The waiter picks in one pop-up. A carried-over dish sells as "Variation" until its type is picked. The master approved the model before any of it was written. The owner stopped work mid-way; it resumed after merging cp6 (rates 162, cash 163).
**Shipped:**
- Migration 164, "several variation types per dish" (written as 182, renumbered at the master's word). `pos_item_variations` gains `type_no` (default 1), `kind` and `heading`, with a check. A name is unique within its type, `(item_id, type_no, label)`. `pos_order_lines` gains `extra_choice_ids`. 045's trigger now asks one choice of every type, all of this dish. The defaults carry every existing variation, the menu import and the demo loader over as "type 1, not picked". The two `on conflict` lines (`till.ts` import, `api/scripts/load-demo.ts`) name the new key.
- `till.ts`:
  - One `PUT /till/menu/items/:id/variations` saves the whole set in one transaction. A choice keeps its row by type and name (a removed one comes back), else by its id; one left out is switched off; emptying the set asks for the dish's price. The three per-variation routes, their data functions and their `roleGate.ts` lines are gone.
  - `addOneLine` takes `moreChoiceIds`: one per further type. The price is the first choice plus the others, worked in paise; the name reads every choice ("Paneer Tikka (Large, Extra hot)"); the match includes them. A + on a sent dish carries them.
  - Add-on options take `free`; the add-ons file refuses 0.
  - "No price" now says "Type a price, or tick Free."
- Screens:
  - Menu: the form ("Add variation" / "Change variations"). Type buttons; Heading for an Option; names filled in, never prices; "Price" on the first type, "Adds" on the others; Free on each choice; "Remove type" (the next one's figures cleared, to be typed again as the price); "Add another type". Under the dish, one line per type. An add-on option has Free, and a ₹0 one reads "Free".
  - The pop-up: a row per type under its heading; "+₹20" / "Free"; Add waits for one of each; with two or more types it says "Choose one of each, and any sides."
  - `pricing.ts` (`typesOf`, `headingOf`, the added price); the pad keeps `moreChoiceIds` (`src/lib/draft.ts`, one optional field, the master's yes).
**Proved:**
- Database (before the merge, on the branch): `db/tests/run.sh`, all 1,280 assertions. "pos variation types" 8/8, and 3 of them fail with the trigger section taken out. `db/tests/rerun.sh`: 162 migrations re-runnable. After the merge the master runs both in the full gates.
- `fidato_s46` migrated to 164 with the master's OK: 116 → 118 tables. The demo's two variations came over as type 1, not picked.
- API, each file on its own after the merge:
  - `padTotal` 4, including the new two-type case: the pad's ₹480 agrees with the bill.
  - `variationTypes` 5; all 5 fail on the pre-PUT `till.ts`.
  - `menuOptions` 8, `sameDish` 4, `restaurantFixes` 12, `till` 84.
  - `tillBatch` 5; `roleGate` 63, with the PUT pinned to the kitchen manager and the menu-route floor at 23 (three routes became one).
  - strip-check: 165 files load.
- Web: `variationTypes.test.tsx` 2 and `ownerDecisions.test.tsx` 22; the 6 new ones fail on the pre-form client. `src/modules/pos` + `src/test` + primaryAction + repositories + navigation: 125 passed, migration numbers included. `npx tsc -b --force` exit 0; api `tsc --noEmit` exit 0.
- **Opened, 30 September, as the GM on `fidato_s46`:**
  - Menu: Bhaaji Pau read "Variation: Oil ₹300.00 · Butter ₹400.00". Its form said "Pick Size, Quantity or Option. It sells as "Variation" until you do", with Save off. Option kept the names and asked for a Heading; "Cooked in" saved, and the dish then read "Cooked in: Oil ₹300.00 · Butter ₹400.00".
  - Paneer Tikka: Size filled in Small / Medium / Large with blank prices and Save off. It was made Regular ₹320 / Large ₹480, plus an Option "Spice level": Regular ticked Free (the same name as in Size) and Extra hot 20. It saved and read "Size: Regular ₹320.00 · Large ₹480.00", "Spice level: Regular Free · Extra hot +₹20.00", with "-" for its own price.
  - Tables, AC7: the pop-up showed Size and Spice level rows, "+₹20" and "Free". Large alone was ₹480 with Add off; with Extra hot, ₹500. Two of the same read one line, "Large, Extra hot · 2 · ₹1,000". Large with a Regular spice was its own line. Sent as KOT 5; the Kitchen screen read "2 × Paneer Tikka (Large, Extra hot)" and "1 × Paneer Tikka (Large, Regular)".
  - The docket: this tab was switched on as the KOT station, with `window.print` recorded. The reprint of KOT 5 put on the paper "KOT - 5 · Dine In · Table No: AC7 · Paneer Tikka (Large, Extra hot) 2 · Paneer Tikka (Large, Regular) 1", with no prices. The station was switched off again.
  - The Till (a new order, Lane T2): the same choices twice read "2× Paneer Tikka (Large, Extra hot) ₹1,000".
  - The Terminal at 768 x 1025, AC7: + on the sent "Paneer Tikka (Large, Extra hot)" made one unsent line of 1 (₹500) with the spice carried; + again made it 2; the tile's pop-up with the same choices made it 3 (₹1,500).
  - Some adds (the second on Tables, the Till's two, the Terminal's tile) were driven by script clicks on the page's own buttons, because the pane's viewport kept jumping. The rest were real clicks.
**Left open:** the menu import cannot carry a second type (not asked for).

## 2026-09-30 · D27-189 part 1: the same dish tapped again is one more of it (POS-27, POS-28)

**Asked for:** the owner's D27-189, with their answers of 30 September (D27-192, Q7 and Q8). An unsent dish tapped again adds to its quantity, and it has a − to reduce it. Once the kitchen has a dish, more of it is a new line for the next KOT (D27-148). A dish with a variation or sides is the same only when its choices are the same. Branch `pos/tap-variations-30sep` from cp6 `c01b150`, copy `.claude\worktrees\admiring-goldstine-34db29`, database `fidato_s46`, API 8905, web 5305.
**Found:** reproduced on all three screens first. The full account is in DEFECTS POS-27 and POS-28:
- Tables' pad appended every tap.
- `addOneLine` started a new line for any dish with sides.
- The Terminal's + on a sent dish made a new line on every press.
- The Till had no −.
- A dish's quantity changed without its sides.
**Shipped:**
- `till.ts`: `addOneLine` matches the variation, the note and the same set of sides, on unsent lines only, and raises the dish and its sides together. The quantity route's "more of a sent dish" calls `addOneLine`, which copies the sides; its own insert and its refusal for a dish with sides are gone. Setting a quantity sets the sides too.
- `OrderPad.tsx` `put()` joins the same dish.
- The Till: a − beside each dish; a sent dish asks for a manager's reason.
- The Terminal: a side sits under its dish, with no −/+ of its own.
**Proved:**
- API `sameDish.test.ts`: 4 passed, and 4 failed on cp6's `till.ts`. `restaurantFixes` 12, `till` 84, `tillBatch` 5 and `padTotal` 3 passed, each file run on its own.
- Web `sameDish.test.tsx`: 4 passed, and 4 failed on cp6's three screens. `src/modules/pos` + `src/test` + primaryAction + repositories: 17 files, 104 passed.
- `npx tsc -b --force` exit 0; api `tsc --noEmit` exit 0; strip-check: 163 files load.
- **Opened, 30 September:**
  - Tables, AC6: three taps read "Butter Roti 3, Rs 120". Bhaaji Pau (Butter) + Onions twice read one line of 2. The second of those two was added by a script click on the pop-up's buttons, because the dialog sat mid-animation. Sent, KOT 4 held Butter Roti 3, Dal Tadka 3, and Bhaaji Pau (Butter) 2 with Onions 2.
  - The Till, order 20260825-3: − took Butter Roti from 2 to 1. The same Bhaaji Pau choices joined the first line, giving "2× Bhaaji Pau (Butter)" and "2× Sides: Onions".
  - The Terminal at tablet width (768 x 1024), AC6 all sent: two presses of + on Butter Roti gave one new "Butter Roti 2". + on Bhaaji Pau gave a new Bhaaji Pau (Butter) 1 with its Onions 1. The sides had no −/+.
**Left open:** part 2, the variation form - done the same day, the entry above.

---

## 2026-09-30 · The cash lane, second round: the outlet's day opens by itself (D27-200, D27-201)

**Asked for:** the owner's D27-200, which replaces the daily "Open the day" of the entry below. The day-end hunks and the settle check's condition only.
**Shipped:** `app.pos_opening_cash` (165): the day's own row, else the float kept at the outlet's most recent close that kept one, however many days back; null only on the first-ever day. `app.pos_expected_cash` reads it. GET day-end shows it (`opened` = not null); Settle refuses cash only when it is null; the night count writes the day's row with it (it refused "Open the day first"); `POST /till/day-end/open` is for the first-ever day and refuses once a float carries. Nothing is written for a day until its night count. `DayEnd.tsx`: the Open card shows only on that first day; its words.
**Proved:** `cashCounts.test.ts`: five days after a close that kept 800 the day is open with nothing pressed, takes cash, expects 800 + the bill, refuses day-end/open, and the count writes 800 down; failed with the carry taken out of the function. POS folder run with the rest (finance's entry). On screen: no Open card, float ₹1,000 from 24 Aug's close, expected ₹1,336.
**Left open:** an expense paid from the tin on a day with no sale and no close shows as a difference at the next close (the owner's yes, D27-201).
**Commits:** 45c21be9.

---

## 2026-09-30 · The cash lane: Open the day, no cash before it, the float kept at the close (D27-190, D27-191, POS-29)

**Asked for:** the owner's D27-190 at each restaurant outlet, which replaces D27-139's "no open step" (D27-191); the master's yes for the day-end routes and the one cash-tender refusal only, away from the order pad the POS lane works on. Branch `cash/counts-deposits-30sep`; finance's own entry has the whole of it.
**Shipped:**
- `POST /till/day-end/open` (roleGate DAY_END, pinned): the float counted once; a blank float refused. `GET /till/day-end` says `opened`.
- Settle refuses CASH (and a split with cash) until the outlet's day is open, after the function and delivery refusals; bills, card, UPI and room charges go on.
- The night count needs the opened day, no longer takes or defaults the float, and refuses a closed day in words (it gave a 500).
- The close asks `keptCash`, the float kept for the next day (0 to counted); `pos_day_ends.kept_cash` (migration 163).
- `pages/DayEnd.tsx`: an "Open the day" card on the note grid; the count step's float field gone (read-only in the sum, a dash until opened); Finalize asks the float kept and shows To deposit. `data/till.ts`: `openDay`, `opened`, `keptCash`.
- Tests that take cash at the till open the outlet's day first (`openTillDay` in `api/test/drawer.ts`): till, cashLimit, settleTwice, restaurantFixes (NA-2), finance's alcoholVat (D22-44), reports (one test); web fixtures carry `opened`.
**Proved:** see finance's entry - `cashCounts.test.ts` guards seen failing without them; POS folder 18 files 190 passed; the screen walked on `fidato_s47`.
**Left open:** the page still serves one outlet (REST). "To the safe" before the day is opened is not refused (not in the master's yes).
**Commits:** 0cadb22, c9ba2b4, and the next.

---

## 2026-09-29 · The folio lane: "Charge to room" on a room with two open bills (POS-26, D27-162)

**Asked for:** the owner's bug of 28 September (a POS charge to a room not on the guest's bill) - root cause, fixed once, one test. Branch `folio/edit-29sep` (from cp6 ca02e37, round F's `fix/leftovers-28sep` merged in), copy `.claude\worktrees\nervous-spence-42dcae`, database `fidato_s31`, API 8871, web 5271.
**Found:** read-only on the master's `fidato`: the owner's order was still open, nothing from the till had ever reached a bill, and the telemetry held one settle answering 409. Room 201 held two checked-in stays; the confirm closed on "yes" and the server's "which of the two?" came back as two small lines under the total. Reproduced on `fidato_s31`. Nothing in the posting code was wrong - it was never reached. Full text: DEFECTS POS-26 (POS-24 went to the KOT lane first; my commits say POS-24).
**Shipped:** `roomAsk` (`components/AskDialog.tsx`), used by the Till and the Terminal: one button per open bill in the confirm itself, a company bill named "guest - bill to company"; the server's question or refusal read in the same box (`Reply`). `/till/rooms` and the settle's choices carry the company (`till.ts`). The two side panels are gone.
**Proved:** `restaurantFixes.test.tsx`, two new cases, both seen to fail on the old screens; web pos 10 files, 75 passed. On screen: the owner's order 20260825-1 settled to Tanvi Bhide and shows on her Bill tab.
**Left open:** a split stay's two GUEST bills (no company) would show one name twice; none exists today.
**Commits:** bb24d07. API `till.test.ts` 84 passed, and 143 with `roleGate.test.ts` after merging cp6 2fac3e8.

---

## 2026-09-29 · One KOT printer per outlet (D27-159, D27-161, D27-167) and the Till's Send to the kitchen (D27-166)

**Asked for:** the owner's D27-159: one device per outlet prints every KOT through its browser (Chrome with `--kiosk-printing`), switched on in Settings by the kitchen manager and admins; no other device prints one; the POS shows the station's status; the station has Reprint; a one-time setup doc. The owner's details, D27-161 (all nine recommendations): the switch in a "KOT printer" panel on the Kitchen screen (the kitchen manager cannot open Administration → Settings); owner, administrator, GM and kitchen manager; a typed name; no fallback, retiring D17-18's slip on every send, POS-10's notice and the docket page; missed KOTs print when the station is back, oldest first, and a station switched on or moved prints from then; the status wording, online = seen within 90 s; the last 20 with Reprint; prints while a restaurant screen is open; 80 mm, the content as today. D27-167: catch up on the business date only. D27-166 (the speed check's W-1): the Terminal's Send to the kitchen on the Till. Branch `pos/kot-station-29sep` from cp6 `7980862`, round F and cp6 merged in; copy `.claude\worktrees\cranky-leakey-4eb5e9`, database `fidato_s33`, API 8875, web 5275.

**How KOTs printed before:** a send on Tables (the order pad) or the Terminal opened `/h/:code/till/orders/:id/kot/:no` in a new tab on the waiter's own device, which printed through the browser's dialog; the Till sent nothing at all (POS-24). Nothing recorded that a docket had printed.

**Shipped:**
- Migration "one KOT printer per outlet" (157): `pos_outlets.kot_station_device / _name / _since / _seen_at` (a device, its typed name and its start together, a check), and `pos_kot_prints` (one row per printed docket; RLS; the app role inserts, never updates or deletes).
- `till.ts`: `GET /till/kot-station`, `POST /till/kot-station/:outlet` (on moves it; off only from the station), `POST /till/kot-station/:outlet/poll` (last seen; the due dockets and the last 20, to the station only), `POST /till/orders/:id/kot/:no/printed` (the claim before the paper). `KOT_STATION_ONLINE` and `CATCH_UP_FROM` are each one named line. `roleGate.ts` (delegated): `KOT_SWITCH` (menu edit), `KOT_PRINT` and `KOT_READ` (the till, the chef, the kitchen manager, `payment`); the docket read widened to the kitchen, which now prints it.
- `components/KotStation.tsx`: the printer (in `PosGate`, so every restaurant screen), claim then `window.print()` with only the slip on the paper, one at a time, asking again on the live channel and every 30 s; the status line on Tables, the Till, the Terminal and the Kitchen; the Kitchen's KOT printer panel (name, "This device prints KOTs", the last 20 with Reprint). `components/DocketSlip.tsx`: the docket's layout, moved from `pages/Docket.tsx`.
- The Till's "Send to the kitchen" (POS-24).
- Retired: the slip on send in `OrderPad.tsx` and `Terminal.tsx`, `SlipNotice.tsx`, `pages/Docket.tsx` and its route.
- `KOT-STATION-SETUP.md`: the owner's one-time setup.

**Found:** POS-24 (the Till never reached the kitchen). POS-25 (mine, caught by its own test: the station asked again at once after a lost claim).

**Proved:**
- API `kotStation.test.ts`: 3 passed. With the business-date bound, the off-only-from-the-station condition and the claim's station check taken out: 3 failed.
- Web `KotStation.test.tsx`: 6 passed. With the claim check taken out: 1 failed.
- `ownerDecisions.test.tsx`: 21 passed. Its new tests are that a send on Tables or the Terminal opens no tab, and the Till's Send.
- `src/modules/pos` + `src/test` + primaryAction + App.test: 110 passed, 1 failed. The failure is `migrationNumbers`, on the gap 157-159, which the master renumbers at merge.
- `npx tsc -b --force` exit 0; `cd api && npx tsc --noEmit` exit 0.
- **Opened, 29 September, 19:38 to 19:50 IST.** `fidato_s33` at 160, API 8875; two devices in the Claude app's browser pane. The station was `localhost:5275`, signed in as the Kitchen Manager. The other device was `localhost:5276`, the same code but a separate origin, so it had its own device id; it was signed in as Reception, then as the GM. `window.print` and `window.open` were replaced in both tabs by a recorder, so no print window blocked the pane; the recorder kept what was on the paper.
  - Before switching on, both devices' lines read "No KOT printer for Fidato Restaurant - KOTs are not printing" in red.
  - Ticking with no name was refused: "Type a name for this device, for example Kitchen PC."
  - With "Kitchen PC" typed, both read "KOT printer: Kitchen PC - online". The six older KOTs showed in the last 20 as "not printed" and did not print.
  - Reprint of KOT 2 put KOT - 2 · Table AC8 · four dishes on the paper, with no price, and wrote nothing to the server.
  - From the other device:
    - Tables (AC3), the Till's new "Send to the kitchen" (N6; the button then read "Kitchen has it all", switched off) and the Terminal (N6) each sent a KOT.
    - The station printed KOT 3, 4 and 5, 1 to 7 seconds after each send, each once, with the dish names, quantities and table.
    - The sending device opened nothing and printed nothing.
  - Reception's panel showed the status only: no switch, no list.
  - The station went to a non-restaurant screen while N5 was sent. After 90 s the other device read "KOT printer Kitchen PC not seen since 7:45 PM - KOTs are not printing". Back on the Kitchen screen, the station printed the missed KOT 6 at once and read online.
  - The GM switched "Till PC" on at the other device. The old station read "KOT printer: Till PC - online", and the next KOT (7) printed on the new one only.
  - `pos_kot_prints` held exactly KOTs 3 to 7, one row each.
  - The only console error from this work was the deliberate 409.

**Left open:**
- Silent printing on a real printer is untested here: the setup doc's step 4 is the owner's test.
- `window.print()` in a minimised window is not guaranteed; the doc says keep it open.
- The last-20 read scans the outlet's lines on every ask (a `ponytail:` note in `till.ts`).

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149), part B: the till's menu entries follow who may ring up (QA RO-4)

**Asked for:** QA RO-4's POS part. Branch `fix/leftovers-28sep`, copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:** `nav.ts` `mayRingUp` - the server's own rule for ringing up (roleGate.ts `TILL`: `payment` create, and the till operator). Tables, Till, Terminal and Close restaurant day (plus the kitchen manager) are offered only to them, not to every role that may read the orders; the Kitchen's "Console" link to the till likewise. The Viewer loses the four; the chef loses Console.
**Proved:** web pos + src/test 13 files, 79 passed; navigation + boundaries 22 passed; the sidebars printed per role (read_only: Kitchen only of the four; finance, front desk, pos: all).

---

## 2026-09-28 · Fix round C: the kitchen keeps paid food, a reason to strike sent food, whole-rupee cash, a closed day stays closed

**Asked for:** the owner's D27-116 (every BLOCKS WORK and WRONG RESULT in QA's restaurant and night-audit tables), D27-117 (ask before charging a bill to a room), D27-118 (on the till: the owner's answer 5), D27-119 (who strikes food the kitchen has). Branch `fix/restaurant-audit-28sep` from cp6 `631ce1f`; migration 151 (the master's number).
**The owner's answers (28 September, round C):** 1 the existing roles strike sent food - owner, administrator, GM, hotel manager, kitchen manager - no Captain role; 2 a bill paid wholly in cash is rounded to the rupee, card/UPI/room exact; 3 the same people and a reason for fewer of a sent dish and for Close unpaid once any of the bill was sent; 4 the reason on the docket, the Kitchen screen, Close restaurant day and the night audit; 5 a closed restaurant day refuses new bills and payments until the night audit (no new "open the drawer" step); 6 fix now: more of a dish the kitchen has is a new line.
**Shipped / found / proved / left open:** DEFECTS POS-22. **Commits:** on the branch.

---

## 2026-09-28 · POS-19: the waiters list (`till.ts`, the read only) lists the hotel's people (D27-97)

**Asked for:** the owner's D27-97, through the master: the same fault as housekeeping's HK-14. **Shipped:** the read uses `app.hotel_people` (migration 149), names only; branch `housekeeping/staff-lists-28sep`. **Proved:** `api/test/modules/pos/waitersList.test.ts` failed on the old code (1 failed) and passed on the fix; `cd api && npx tsc --noEmit` exit 0. Full gates: the master's combined run.

---

## 2026-09-27 · D27-9: the owner's paid-in on a GM's Close restaurant day (from the cash and invoice session)

The master gave the owner's D27-9 to the cash and invoice session
(`compliance/cash-invoice-27sep`): the day end's paid-in/out list in `till.ts`
left-joins `staff`, `recordedBy` null where the name is hidden, "-" on
`pages/DayEnd.tsx`. Tests in `api/test/modules/pos/till.test.ts` and
`functionOrders.test.tsx`, each seen failing without the fix. The whole entry
is finance's CHANGELOG of today.

---

## 2026-09-27 · Five bugs in one session (D27-1): two of them the restaurant's

**Asked for:** D27-1 - a GM told "No such order" for an order the group owner
opened; an outside till's void of a bill already reversed at the hotel
answering an error. The owner's answers (27 September): a name the reader may
not see prints "-" ("Served by -"); the void says "Bill {ref} has already been
taken off the guest's bill at the hotel. Nothing to void."

**Shipped:** `readOrder` in `till.ts` left-joins its three staff reads (opened
by, a line's added by, a payment's taken by - MEMORY 283); `openedBy`,
`addedBy`, `takenBy` are `string | null` and `Bill.tsx` and `Terminal.tsx`
print "-". `pos.ts`'s void refuses a bill whose posting already has its
reversal, before any write (was a 500 on 021's one-reversal index). Beside
them, the same session: GUE-2 (guests), the Night audit report's outlet and
order (reports), and `RequireAccess` naming the page by its menu entry.

**Proved** (cp6 188b504 plus the branch): web tsc exit 0; API tsc exit 0; web
81 files, 706 tests, exit 0; API 99 files, 1,566 tests, exit 0; database 1,180
assertions, exit 0; "all 144 migrations are re-runnable", exit 0. Seen failing
with each fix taken out: `till.test.ts` "a GM reads an order the group owner
opened" - each of the three joins put back fails it ("No such order", a
missing dish, a missing payment); `pos.test.ts` "refuses in words a bill the
hotel already took off" - 500 on cp6's `pos.ts`. On screen as the GM: the
owner's order 20260825-2 opens and reads "Served by -".

**Found:** the day end's paid-in and paid-out list (`till.ts`, `join staff s on
s.id = m.recorded_by`) has the same inner join - a movement the owner recorded
is missing from a GM's list. Not fixed: outside D27-1.

**Left open:** that join; `RequireAccess`'s `resource` prop is no longer read
and is still passed by every route.

---

## 2026-09-25 · Restaurant setup: a new hotel's restaurant without the script — D22-6

**Asked for:** D22-6, "a screen to set up a hotel's restaurant till and tables - yes, before the second hotel". Until now the restaurant (the `REST` outlet Tables, the Till and Close restaurant day open) came only from the demo or `npm run pos:outlet`, and sections and tables only from the demo. **The owner's answers** (D25-20 to D25-26): the restaurant's name, its sections and tables, and a ready-to-open list of six ticks; owner, admin and GM only; tables one at a time or a numbered run, seats optional (a dash when blank); taking a table or section away switches it off, refused while a bill is on it; Point of sale → Restaurant setup, last; "Set up tables" on an empty Tables screen for those who may.

**Shipped:** `pages/Setup.tsx` at `/h/:code/till/setup` (RequireAccess + PosGate); `GET /till/setup` and seven writes in `till.ts`, behind the till's gates, on roleGate `TILL_SETUP` (`room_config` edit); `addOutlet` in `pos.ts`, the one way an outlet row is made - the screen makes REST with no key (staff_id the person who set it up), `pos-outlet.ts` uses it for keyed outlets. The "Set up tables" button on `Floor.tsx`. No migration.

**Found:** POS-17 (mine, caught before commit: the list read a kept menu); POS-18 (the shell's: a typed address keeps the sign-in property's role - reported to the master).

**Proved** (tree with cp6 3399768 merged): web tsc exit 0; API tsc exit 0; web 666/666; API 1,478/1,479 - the one, `reports.test.ts` "counts available rooms from the day the property first traded", timed out at 20 s under load and passed 30/30 run alone; database 1,154 assertions; 138 migrations re-runnable. New: `api/test/modules/pos/tillSetup.test.ts` (16: a fresh property with no restaurant set up through the routes, then a first order rung on its table) and `tillSetup.test.tsx` (5). Seen failing with the rule taken out: the busy refusal (1 of 16), the GST tick (1 of 5). `npm run pos:outlet` made a keyed outlet through `addOutlet` and listed it. On screen: a new property SEC set up by the GM (name, A/C run AC1-AC6, Non A/C N1), a dish on Menu, then the waiter rang Dal Tadka on AC1 (order 20260825-1, ₹180 at 5%, sent to the kitchen). Screens: `.local/screenshots/2026-09-25-till-setup/` (01-08, desktop and phone). The waiter was rostered by SQL (adding a person needs Firebase).

**Left open:** POS-18 (the master's). A second outlet and an outside till's key on screen were not chosen.

---

## 2026-09-24 · The heading picker's three questions, answered — D24-10 to D24-12

**Asked for:** the night-audit lane of 24 September put the three questions the
picker left to the owner. **Answers** (`docs/briefs/decisions-2026-09-24.md`):
D24-10 the Menu screen's picker keeps the menu's people (owner, admin, GM,
kitchen manager) and the finance tax card keeps GST's; D24-11 no way to clear a
heading back to "not set"; D24-12 the import note's "- or alcohol, where the
property serves it" stays. **Shipped:** nothing - all three as built.
**Proved:** the Menu screen opened at 5EL as the GM, desktop and phone
(`.local/screenshots/2026-09-24-night-audit/11-menu-heading-picker-*.png`).

---

## 2026-09-23 · A tax-heading picker on each menu section, and Alcohol in the import — D22-4, D22-46

**Asked for:** the owner's D22-4 - "a tax-heading picker on each menu section:
yes" (the add-dish form keeps its 5% choice; "Section's rate" first was not
chosen) - and D22-46: "Alcohol" as a section's heading in the menu import,
only where the hotel serves alcohol. D22-43 (a dish in an Alcohol section with
its own rate stays GST) is as built and untouched. A helper of the master's,
branch `pos/section-heading-picker`.

**Shipped:**
- `api/src/modules/pos/till.ts`
  - `GET /till/menu` sends each section's `taxKind` (null when not set).
  - `POST /till/menu/categories/:id/tax-kind` - restaurant, bar, banquet,
    other, and alcohol only where `app.module_enabled(hotel, 'alcohol')`;
    anything else refused with a sentence. The alcohol question is asked
    before the write (root MEMORY 243). No "not set": nothing asked for one.
  - The import reads the switch once and accepts "Alcohol" (any case) as a
    Tax heading where it is on; where it is off the row is refused: "Alcohol
    is a heading only where this property serves alcohol. The owner or an
    administrator turns it on in Settings, under Modules." The unknown-heading
    sentence lists alcohol only where it is on.
- `api/src/roleGate.ts` (the core's, as the master asked) - the new route on
  `MENU`: owner, admin, GM, kitchen manager - the same people the import
  already lets set a heading. The tax card's own picker stays `GST`.
- `src/modules/pos/pages/Menu.tsx` - a select in each section card's header,
  after Course and Prep, in the tax card's words (Restaurant, Bar, Banquet,
  Alcohol (VAT), Everything else). Alcohol is offered only where the
  property serves it (the sidebar's own `getModules` read); a section already
  Alcohol at a property that stopped serving it shows it, disabled; a
  section with none shows "Not set", disabled. The header now wraps, so on a
  phone the picker goes under the name rather than squeezing it.
- `src/modules/pos/data/till.ts` - `SectionHeading`, `MenuCategory.taxKind`
  (optional: a menu cached before today lacks it and reads as not set), and
  `setCategoryTaxKind`.
- `src/lib/importSpec.ts` (the master's) - one sentence in `MENU_SPEC`'s Tax
  heading note: "- or alcohol, where the property serves it".

**Proved:** `api/test/modules/pos/sectionHeading.test.ts` (7) and three tests
in `ownerDecisions.test.tsx` ("the tax heading on each menu section"). Each
was seen failing with its piece taken out: the route's alcohol check and the
import's refusal (`expected 200 to be 409`; the import said "is not a tax
heading" instead of the sentence); the import never accepting alcohol
(`expected 1 to be +0`); the menu read without `taxKind` (6 of 7 failed); the
roleGate row removed (roleGate's "has a rule" named the route, and the
picker's writes got 403 "Nobody has been given this yet"); the screen's
picker not sending, and offering Alcohol regardless (2 failed); never
offering it (the third failed). Numbers in the hand-back. **The screen was
not opened in a browser** (a helper, no browser pane).

**Left open:** who may set a section's heading - asked in the hand-back
(the Menu screen's picker is the menu's grant, the tax card's is GST's, so
the kitchen manager can on one and the accountant on the other).

---

## 2026-09-22 · POS-15: a dish's GST is the rate it is rung at, or a dash — D21-94

**Asked for:** the owner's D21-94 - a dish imported with its GST column blank
read "0%"; "the restaurant is 5%, so a dish never has 'no GST'. Show the rate
its section actually charges, or a dash where none is set." Only what the POS
shows; how tax is computed is unchanged (the finance lane is adding the
alcohol/VAT kind at the same time).

**Shipped:**
- `api/src/modules/pos/till.ts` - `DISH_TAX_RATE`, the one expression for the
  rate a dish is rung at (its own, else its section's rule for its price).
  `addOneLine` uses it as before; `GET /till/menu` now sends it too, and sends
  null, not `Number(null)` = 0, when nothing is set.
- `MenuItem.taxRate` is `number | null`. The Menu row, the Terminal tile and
  the Till tile print "-" for null; a real 0 still reads "0%".
- Looked at and unchanged: the dish dialog, the order pad and the import
  preview show no dish rate; a bill's lines carry the rate copied when rung,
  never null.

**Proved:** `api/test/modules/pos/menuTaxRate.test.ts` (3) - failed before the
server change (`expected +0 to be 5`, `expected +0 to be null`), passes after.
`ownerDecisions.test.tsx` "a dish's GST reads its section's rate, or a dash"
(3) - with the screens' dash removed all three failed on a bare "%", pass with
it. `npx tsc -b --force` 0; `api` `tsc --noEmit` 0; `npx vitest run
src/modules/pos` 55/55; `api` `npm test -- pos` 141/141. **The screens were
not opened in a browser** (a helper chat, no browser pane).

**Left open:** a section created on the Menu screen, or imported with the Tax
heading blank, has no heading - so its dishes with no rate of their own now
read "-" and the till refuses them, which is the truth. Nothing on the Menu
screen sets a section's heading; only a re-import does. And the add-dish form
still sends an explicit rate, 5% preselected. Both asked in the hand-back.

---

## 2026-09-21 · Variations and add-ons on the Menu — D21-40 to D21-45, built on PRODUCTION

**Asked for:** `docs/briefs/pos.md`, the 21 September section, and the owner's
D21-38 to D21-45 and D21-56: an "Add variation" button on each dish (a name
and a price; renamed, repriced, removed); add-on groups made once and offered
on many dishes, saying how many a guest may choose; "Preferences" as options
priced at 0 by a person, never by default; and the menu import carrying
variations and add-on groups. **Built on `79e358e`** (production), not `cp6`,
because it goes live on its own (D21-44, D21-56). No migration: 045's four
tables hold all of it.

**The owner's answers during the job (21 September, asked with a recommendation
each; all five took the recommendation):**
- **The import is two files.** The menu file gains **Variation** (one row per
  variation, each with its price) and **Add-on groups** (names, `;` between);
  a separate **add-ons file** - Group, Option, Price, Choose at least, Choose
  at most - is imported first. Re-importing updates and never removes.
- **The Terminal opens the same dish dialog** as Tables and the Till for a dish
  with variations or add-ons (it could not ring a sized dish at all: the server
  refused "Choose one" and there was nothing to choose with), and the Terminal
  and the Till show **"-"** on a sized dish's tile instead of its own price.
- **Build it "the way Bhaaji Pau works, for the whole menu"** - and for the one
  case that does not cover: **removing a dish's last variation asks for the
  dish's price**, typed, before anything is removed.
- **A blank price is refused for a dish too** (POS-14): a typed 0 is kept.
- **₹0 add-ons print on the guest's bill like any add-on** - no change there.

**Shipped** — branch `pos/menu-variations` from `79e358e`.
- `api/src/modules/pos/till.ts`
  - `typedPrice`: a number or a string holding one, 0 or more - null for a
    blank, a null or a word. Used by the dish route (POS-14) and every new one.
  - Variations: add (a removed one of the same name comes back at the new
    price), rename and reprice, remove (switched off, never deleted - a sold
    line points at it; the last one needs `dishPrice`).
  - Add-on groups: list (with their dishes, including a group on none), make,
    edit (name, choose at least, choose at most - refused if a guest could
    never meet it), which dishes offer it (the whole list; every dish checked
    to be this hotel's first). Options: add, rename and reprice, remove.
  - The menu import reads Variation and Add-on groups: a row without a
    variation for a dish that has them (in the file or on the menu) is refused
    with the reason; an unknown group is refused and says to import the
    add-ons file first. The add-ons file import: a blank price refused ("type 0
    for a preference such as No onion"); a group's rule read from any of its
    rows, a row that disagrees with an earlier one refused by name.
  - `addOneLine` holds a line to the group's rule - and every check on the
    sides now comes BEFORE the dish's line is written (POS-16).
  - **Untouched: the "has no GST rate … Settings → Tax" refusal** (cp6 changed
    that line; the master carries it).
- `src/lib/importSpec.ts` — **MENU_SPEC only** (the master's grant): Variation
  and Add-on groups columns and examples. `importSpec.test.ts`: two tests.
- `src/modules/pos/lib/addonSpec.ts` — ADDON_SPEC, the add-ons file.
- `pages/Menu.tsx` — "Add variation" on each dish; variations under the dish
  with Change and Remove; a sized dish's own price is "-"; an **Add-on groups**
  section (rule, options, Change, Remove, Add option, Dishes); **Import
  add-ons** and **Import the menu**. `EntryDialog`: Save waits for a typed
  price. An empty price box on "Add" is refused (POS-14).
- `flows/DishDialog.tsx` — each group says "choose 1 to 2"; Add waits for a
  required choice; a full group greys the rest.
- `pages/Terminal.tsx` — the dish dialog, and "-" on a sized tile.
  `pages/Till.tsx` — "-" on a sized tile.
- `data/till.ts` — ten calls for the routes above, and `importAddons`.

**Found**
- **POS-14** — an empty price box added a dish at ₹0.00 (`Number("")` is 0),
  on the screen and the server. Fixed on the owner's yes.
- **POS-16** — the single-tap route (Till, Terminal) wrote the dish's line and
  then checked its sides; a refusal after a write is a commit (MEMORY 243), so
  the dish reached the bill without the side the guest chose. Fixed.
- **POS-15, open** — a dish imported with its GST column blank reads "0%" on the
  Menu and the Terminal (`Number(null)`); measured, its section has no heading,
  so it has no rate at all and ringing it is refused. Older than this job.
- The Terminal could not sell a dish with variations (above).

**Proved** — this copy, `fidato_pos_menu`, after the last code edit
- `npx tsc -b --force` exit 0 · `cd api; npx tsc --noEmit` exit 0 ·
  `npm run strip-check` 116 files.
- `npx vitest run` **380 of 380, 43 files, exit 0**.
- `cd api; npm test` **1046 of 1046, 64 files, exit 0** (new:
  `api/test/modules/pos/menuOptions.test.ts`, 8).
- `bash db/tests/run.sh` **all 837 assertions passed, exit 0**.
- `npm run build` exit 0, "no test sign-in in dist (6 files checked)".
- **Guards seen to fail**, each put back and re-run:
  - `typedPrice` reading a blank as 0 → 5 of 8 API tests failed ("price
    undefined: expected 200 to be 409"; the dish, the variation, the option,
    the reprice, the last-variation remove).
  - The group's rule checked after the dish's line is written → "a refused
    dish left a line on the bill: expected 2 to be +0".
  - The rule check removed → "expected 200 to be 409".
  - On the screens (`ownerDecisions.test.tsx`, 21 of 21 before): the Terminal
    without the dialog; its tile with the dish's price; Add not waiting for a
    required choice; a full group not greyed; Save enabled with no price (3
    failed); the last variation removed without a price; the Menu showing a
    sized dish's own price - each failed 1 test by its own name.
- **Opened on screen** (`fidato_pos_menu`, as the owner, API 8797, web 5197):
  Main course, "Chicken Biryani" with an empty price → "Not added", no request
  sent; at 250 → added. "Add variation": Half with no price → Save disabled; Half
  ₹180, Full ₹320 → the dish reads "-", its variations under it. "Choice of
  raita" (choose up to 1: Plain ₹40, Boondi ₹50) on Chicken Biryani AND Veg
  Biryani - "Choice of raita is on 2 dishes". "Preferences": No onion with no
  price → Save disabled; typed 0 → saved; Jain 0; on Chicken Biryani.
  **Tables, AC5**: the pad tile "Chicken Biryani -"; the dialog - Add disabled
  until a variation; Full, Plain then Boondi (Boondi replaced Plain), No onion →
  ₹370; Send → **kitchen slip KOT 2: "Chicken Biryani (Full) 1 · Choice of
  raita: Boondi raita - 1 · Preferences: No onion - 1"**, no prices. In the
  database: 320.00, 50.00, 0.00; net 370.00, tax 18.50, gross 388.50.
  **The Terminal**: tile "Chicken Biryani · 5% · -", tap → the dish dialog;
  Half + Jain → "Chicken Biryani (Half) ₹180.00 · Preferences: Jain ₹0.00",
  total 388.50 → 577.50. **Both imports through the dialog's file box**: the
  add-ons file - 2 new, "Garlic naan" refused for its blank price; the menu
  file - Mutton Rogan Josh Half ₹280 / Full ₹480 with Choice of bread (choose 1
  to 2) and Preferences. At 375px: no sideways scroll, every name 170-180px
  wide; at 1280px every dish row still one 44px line. No console error after a
  marked reload.
  ⚠ The pane was hidden for most of it: dialogs froze mid-animation off-screen
  and screenshots timed out, so the pad, the Terminal and the imports were
  driven with `element.click()` / a file set on the input and read back as
  text; screenshots of the Menu, the groups and the slip were taken at an
  explicit 1280x720.

**Left open**
- **POS-15** (above) - the owner's to say; recommendation: send the resolved
  rate, and a dash where there is none.
- `npm run lane` was not trusted for file counts (it diffs against a frozen
  `origin/cp6`); the real set is `git diff --name-only 79e358e..HEAD`.
- For the master: this branch is on `79e358e`, not `cp6`, and must stay there
  (D21-44) - do not rebase it onto `cp6`. Since `79e358e`, `cp6` changed one
  line in these files: the GST refusal in `till.ts`, untouched here.

**Commits:** see the hand-back.

---

## 2026-09-17 (evening) · D17-21, the till's half — restaurant food on a banquet function's bill

**Asked for:** the owner's D17-21 — *"the POS chat then lets staff attach an
order to one of those functions when ordering (`pos_orders.event_id` exists).
Banquet goes first."* The banquet chat committed its half (`f16a1bd`) during
the day. The owner's answers the same afternoon: **build on banquet's commit**
(its branch alone leaves Rule 2b red until the till calls its door); attach on
**Tables, the Terminal and the Till**; an attached order is **paid on the
function's bill only**, recorded as a new payment **"To a function"**.

**Shipped** — branch `pos/d17-slip-addons-dates`, banquet's `f16a1bd` merged in
(`30a8d3a`).
- `db/migrations/099_pos_settled_to_a_function.sql` — payment method
  `function` on orders and payment rows, and a bill settled to a function must
  name one. Replay-guarded (MEMORY 284). **Number 099 is also the night-audit
  chat's**; the master renumbers at merge.
- `api/src/modules/pos/till.ts` — the order header and the pad's round take
  `eventId`; the server asks banquet's `whyNotAttachable` (its front door)
  before writing, and again before settling to the function; cash, card, UPI, a
  room and a split are refused for an order on a function, with the function's
  name; settling to it writes nothing to a folio; `readOrder` returns
  `eventId` and `eventTitle`.
- `components/FunctionPicker.tsx` — "Banquet function", banquet's list through
  `@/modules/banquet`; not drawn where there is nothing to choose. On Tables'
  pad (sent with the round), the Terminal's order and the Till's order.
- The Terminal and the Till — an order on a function offers **Charge to
  {function}** and shows room, cash, card, UPI (and on the Till, Part)
  switched off with the reason. A settled one reads "On {function}'s bill".
  The printed bill says "Charged to {function}'s bill". Close restaurant day
  lists "To a function", and says it is not in the tin.
- Tests: `api/test/modules/pos/functionOrders.test.ts` (8), `src/modules/pos/
  functionOrders.test.tsx` (8), `db/tests/modules/pos.sql` (new, 8).
- `MODULE.md` (endpoints, the picker, 099, banquet's door under "Leans on",
  the rule), `DEFECTS.md` (POS-13).

**Found**
- **Why the payment question had to be asked:** `app.banquet_event_total` (061)
  counts every settled order on a function whatever its method — cash at the
  till would have been billed to the host as well.
- **POS-13, mine, before commit:** the first database check, with the
  constraint taken out, did not fail by name — its clean-up could not remove a
  settled order's payment and the suite stopped. Rewritten to undo the attempt;
  it now fails by name.

**Proved** — this copy, after the last code edit
- Web: `npx tsc -b --force` exit 0. `npx vitest run` three runs on this tree:
  **302 of 303, exit 1** twice — each time `nightAudit.test.tsx` "sends the day
  it shows" (its one-second wait, the night-audit chat's to fix; alone: 1
  passed, exit 0); and **286 passed, exit 1** once, with `repositories.test.ts`
  failing as a file — its error not captured; alone it passed 17 of 17 (Rule 2b
  included), and it passed in both other runs. **A fourth run, on the
  committed tree (`f671b19`) with this copy's dev servers stopped: 31 files,
  303 tests, exit 0.** `npm run build` clean, "no test sign-in in dist".
- API: `npx tsc --noEmit` exit 0 · strip-check 76 files · `npm test` **42
  files, 773 tests, exit 0**.
- Database: `db/tests/run.sh` **744 assertions, exit 0** (pos function 8 of 8) ·
  `db/tests/rerun.sh` all 99 re-runnable, exit 0.
- Guards against the faults put back: the server's four refusals removed → 4
  of 8 failed (the cash one now on "the order was settled anyway"); six screen
  faults → 7 of 8 failed; the constraint removed → "a bill settled to a function
  with no function is refused | it was allowed". Each restored and green.
- **Opened**, as the owner, API 8795 on `fidato_pos` (banquet switched on there,
  a hall "Lawn", "Sharma wedding" confirmed for 25 August 18:00–23:30):
  Tables AC6 — "Banquet function" offered Sharma wedding, chosen, Paneer
  Butter Masala sent; the order written on the function. The Till — "Charge to
  Sharma wedding" the one primary action, room/cash/card/UPI/Part off, the
  reason; pressed → 200, "Settled today · function · ₹357". Banquet's page for
  Sharma wedding — "Restaurant orders ₹357", "20260825-7 · Settled · Table
  AC6"; total a dash (the hall is unpriced). Database: `pos_amount` 357 once, a
  `function` payment row, no folio posting. Close restaurant day — "To a
  function ₹357". The Terminal — a new order put on the function: the same
  offer and the same switched-off buttons.

**Left open**
- A function chosen on Tables is not kept in the pad's saved draft (the draft's
  shape is the core's); close the pad before Send and the choice goes.
- Settling to a function with the line down gets the shared offline sentence
  "…unless it is charged to a room" (`@/lib/offline.ts`, the core's).
- The Till's list of today's bills reads "· function", as it reads "· cash".
- **For the master:** merge banquet (`f16a1bd`) before this branch — it is in
  this branch already; renumber 099 against night audit's; the root MEMORY
  lessons from POS-8 and POS-13.

**Commits:** the commit that adds this entry.

---

## 2026-09-17 (later) · The owner's four answers: a blocked slip, the Menu on a phone, a table on the slip, how function food is paid

**Asked for:** after `50080a0` the owner answered what that entry left open,
each on the recommendation: **POS-10** — say so when the browser refuses the
slip, with a button, as a notice on the screen (not in the pop-up, which has
no button and is gone in 4.5 seconds); **POS-9** — wrap the Menu's dish rows
on a phone; **POS-12**, found on screen after it — copy the table's name onto
orders taken on Tables, no back-fill; and for **D17-21** — an order attached to
a banquet function is paid on the function's bill only.

**Shipped**
- `components/SlipNotice.tsx` (new), `pages/Floor.tsx`, `pages/Terminal.tsx`,
  `flows/OrderPad.tsx` — a refused slip becomes a line on Tables or the
  Terminal: "Order 4 for AC4 is with the kitchen, but its slip did not open —
  the browser blocked the new tab." · **Open the kitchen slip** · close. One per
  slip; refused again, it says to allow pop-ups.
- `flows/OrderPad.tsx` — the sent round leaves the device BEFORE the slip opens
  (POS-11, below).
- `pages/Menu.tsx` — a dish row's controls go under the name when the row is
  too narrow; unchanged at a desk.
- `api/src/modules/pos/till.ts` — the order pad's route copies the table's
  name into `table_ref`, as opening one order does. **A server change**, the
  batch route only; no migration.
- Tests: `ownerDecisions.test.tsx` 9 → 15; `api/test/modules/pos/tillBatch.test.ts`
  4 → 5.
- `DEFECTS.md` — POS-9, 10 fixed; POS-11 (mine) and POS-12 added and fixed;
  nothing open. `MODULE.md` — the notice, and D17-21's answer.

**Found**
- **POS-11, mine, from `50080a0`:** the slip opened before the pad cleared the
  saved round. In the preview pane the new tab replaced the page, and AC1 read
  "not sent" with a dish already at the kitchen still on its pad — one Send
  from cooking and billing it twice. Fixed; see `DEFECTS.md`.
- **My first POS-11 test passed with the fault put back** — the pad clears an
  empty draft by itself as it opens, and the test counted that. Rewritten; it
  fails on the fault now.
- **POS-12:** the order pad's route never wrote `table_ref`, so every slip,
  bill and Terminal line for an order taken on Tables had no table, since
  8 September.
- **My own slip on screen:** a script that was meant to hand the page its real
  `window.open` back handed it nothing, and the notice's button threw "window.open
  is not a function". The test rig's fault, not the screen's; redone on AC4
  with the real one kept.

**Proved** — this copy, after the last code edit, one gate after another
- `npx tsc -b --force` exit 0 · `npx vitest run` **29 files, 284 tests, exit 0**
  · `npm run build` built, "no test sign-in in dist", exit 0.
- `cd api && npx tsc --noEmit` exit 0 · `npm run strip-check` 75 files load ·
  `npm test` **39 files, 757 tests, exit 0**.
- Guards against the faults put back: POS-10 — hand-off, Terminal notice and
  "blocked again" each removed → 3 failed; POS-11 → failed ("expected 'slip
  opened' to be 'draft cleared'"); POS-12 → failed ("expected null to be
  'AC1'"). Each restored and green.
- `db/tests/run.sh`: not run — no database change.
- **Opened**, as the owner, API 8795 on `fidato_pos`, website 5178, the
  browser made to refuse new tabs where needed: Tables AC3 and AC4 (the
  notice; the second refusal's sentence; the button opened slip 4), the
  Terminal order 5 (notice under the header, no page scroll, no console
  error); two sends that replaced the page left no draft and no "not sent";
  AC5 → slip "KOT - 6 · Dine In · Table No: AC5"; the Menu at 375px (names
  171–178px, nothing past the row) and at a desk (one 44px line).

**Left open**
- **D17-21, this service's half** — still waits on banquet's front door. Built
  to the owner's answer when it is ready: an attached order settles "to the
  function" only. The banquet chat should hear the answer (its total rule is
  unchanged by it).
- Orders taken on Tables before the POS-12 fix keep no table name (the owner
  chose no back-fill).
- The Terminal sets no browser-tab title and its page reads "Fidato PMS" —
  the brief's P2, not touched today.

**Commits:** the commit that adds this entry.

---

## 2026-09-17 · The owner's D17-18, D17-19 and D17-20

**Asked for:** the owner's answers of 17 September
(`docs/briefs/decisions-2026-09-17.md`), the three that are the POS chat's —
*"Tables opens the kitchen slip on every send, like the Terminal"* (D17-18,
POS-5); *"on/off switches for add-ons on the Menu screen, like dishes have"*
(D17-19, POS-2); *"Tuesday, 25 August 2026" and the hotel's name with it, the
button included* (D17-20, POS-7). Then, once the banquet chat's front door is
ready, this service's half of D17-21.

**Shipped** — branch `pos/d17-slip-addons-dates`, copy `D:\fidato-pos`,
database `fidato_pos`. No migration, no server change.
- `flows/OrderPad.tsx` — a send the kitchen received opens its slip in a new
  tab, the Terminal's address and the Terminal's way. Nothing for a round on
  the bill alone or a round held on the device.
- `pages/Menu.tsx`, `data/till.ts` — each dish lists its add-ons under it, and
  each add-on has the dish's "Out of stock" control (one `OffControl` for
  both): 2/4/8/24 hours or Tomorrow, then "Off till … — put back". No "Why"
  (nowhere to keep one); a shared group names every dish it goes off on; the
  row wraps on a phone. `takeAddonOff` and `putAddonBack` give the two routes
  their first caller.
- `pages/DayEnd.tsx` — the heading line, the closed line, the toast and the
  button carry the day in words and the hotel's name, looked up by the page's
  own code (the code itself if no name is known). The button is two lines:
  "Close Tuesday, 25 August 2026" over "5 Elements Akkalkot".
- `ownerDecisions.test.tsx` — 9 tests; `readStates.test.tsx` — its day-end
  heading check now expects the hotel first.
- `DEFECTS.md` — POS-2, POS-5 and POS-7 fixed; POS-8 (mine, below), POS-9 and
  POS-10 new. `MODULE.md` — the add-on routes' caller, the docket's openers,
  the tests, the claim command, D17-21's state.

**Found**
- **POS-8, mine, before commit:** the add-on dialog's duration buttons called
  the posting prop directly, so the switch was sent and the dialog never
  closed. The tests passed — they checked only the request. The type check
  caught it; the test now waits for the dialog to close and the menu to reload,
  and fails with the fault put back.
- **On screen, before commit:** the new close button's label was 355px in a
  317px button and ran over both edges; now two lines. And a switched-off
  add-on's "Off till … — put back" squeezed the add-on's name to 0px on a
  phone; the row wraps now.
- **POS-9 (open):** on a phone every DISH row on the Menu screen shows no name
  (0px) and its last buttons sit 77px outside the card — as before today.
- **POS-10 (open):** a send slower than the browser's few seconds of allowed
  pop-ups opens no slip and says nothing — Tables and the Terminal alike.
- **For D17-21:** `app.banquet_event_total` (061) counts every settled order on
  a function whatever the payment method, so an attached order paid in cash at
  the till would be billed to the host too. How an attached order is paid is
  the owner's question, asked in chat.
- **A slip of mine, no harm:** reading a recorded API result I also started
  `npm test` in `api/` with a 5-second limit; the shell was cut off and the
  suite ran on in its own scratch database, which its harness drops on exit.

**Proved** — this copy, 17 September, after the last code edit
- `npx tsc -b --force`: exit 0 (the run before the POS-8 fix: exit 2, three
  errors in `Menu.tsx`).
- `npx vitest run src/modules/pos`: 29 passed, exit 0 (before the last two
  layout edits). Against the old code (the four source files stashed):
  `ownerDecisions.test.tsx` 8 failed — no slip opened, no add-on control, no
  hotel name — and the updated `readStates` check failed; the two "opens
  nothing" checks passed on both, as they must.
- `npx vitest run` (all): 27 files passed, 2 failed — `front-desk.test.tsx` and
  `stayViewStates.test.tsx`, each at ~8.5s while the API suite ran beside it.
  Those two and `nightAudit.test.tsx` (which failed the same way on the first
  run) rerun alone: 3 files, 15 tests, exit 0. **Second full run, final code:
  29 files, 278 tests passed, exit 0.**
- `cd api && npm test`: 39 files passed, exit 0.
- `npm run build`: built, "no test sign-in in dist (6 files checked)", exit 0.
- `db/tests/run.sh`: not run — nothing here touches the database.
- **Opened**, as the owner, API 8795 on `fidato_pos`, website 5178:
  Menu — Onions off for 2 hours (200; dialog closed; toast; "Off till 04:46 pm
  — put back"; `off_until` 16:46 in the database), the waiter's dish dialog on
  Tables showed Onions struck "off today", put back (200, "Onions is back on").
  Tables — AC1, Bhaaji Pau (Oil) with Curd, Send → the slip "KOT - 1", no
  price, order `20260825-1`. Close restaurant day — "5 Elements Akkalkot ·
  Fidato Restaurant · Tuesday, 25 August 2026", Finalize, the two-line button;
  no ISO date anywhere. Measured at a desk and at 375px: nothing over its
  edge, no sideways scroll. No console error after the mark.

**Left open**
- **D17-21, this service's half** — waits on banquet's front door
  (`getAttachableFunctions`, `whyNotAttachable`; being built on
  `banquet/diary-heading`, uncommitted when looked at) and on the owner's
  answer on how an attached order is paid.
- POS-9 and POS-10 — the owner decides; recommendations in `DEFECTS.md`.
- The toast on Tables still says "Kitchen docket 5." where the Terminal says
  "Order 5 is with the kitchen" — not part of D17-18, left as it was.
- For the master: root MEMORY lesson from POS-8 — *a test that checks only the
  request a screen sent passes while the screen never finishes the act.*
- The preview pane reads the master checkout's `launch.json`, so this copy's
  servers were run from a shell; `.claude/launch.json` here holds two local
  entries and is not committed.

**Commits:** the commit that adds this entry.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner's request of 15 September — the code split into one
folder per hotel service, so one agent can be given one service and several
can work at once (`docs/SERVICE-FOLDERS-PLAN.md`). For this folder: its brief.

**Shipped**
- Step 3 (`e9dd6b1`): `nav.ts` — the Point of sale menu entries and who works
  from each; `routes.tsx` — the nine screen addresses; `index.ts`; a first
  `MODULE.md`; and `api/src/modules/pos/index.ts`, which mounts the till, the
  person side of the bridge and `/api/pos`.
- Step 4a (`23cd2e4`): `posBridge.ts` cut out of the shared `billing.ts` data
  file; the import report type left `till.ts` for the core
  (`src/data/repositories/importReport.ts`).
- Step 4 (`c2dd9d5`): moved in — pages Bill, DayEnd, Docket, Floor, Kitchen,
  Menu, Pos, Terminal, Till (from `src/pages/`); flows DishDialog,
  OrderHeaderPanel, OrderPad (from `src/components/flows/`);
  `components/PosGate.tsx` (from `src/components/app/`); `data/till.ts` and
  `data/posBridge.ts` (from `src/data/repositories/`); `lib/pricing.ts` (from
  `src/lib/`). The shared data index stopped re-exporting them.
- `3cd6f51`: `api/test/padTotal.test.ts` prices lines with
  `@/modules/pos/lib/pricing` directly — a server test must not load the
  restaurant's screens through its door.
- This brief: `MODULE.md` rewritten from the code — nine screens, 51
  endpoints, the tables and migrations, the owner's rules, open items; this
  file; `DEFECTS.md` indexing 42 root entries.

**Found** (while writing the brief; nothing numbered here)
- Nothing in the till sets `pos_orders.event_id`, so a bill cannot be charged
  to a banquet function — recorded as banquet `DEFECTS.md` BQ-1.
- Bill, Docket, Kitchen and Terminal set no browser-tab title; the two add-on
  on/off endpoints have no caller; `pages/Pos.tsx` draws two page headings
  (details in `MODULE.md`, Open items).

**Proved** — run in this worktree on 15 September, on the commit that adds
this file
- `npx tsc -b`: clean.
- `npx vitest run src/test/boundaries.test.ts`: 4 passed. With
  `src/modules/crs/MODULE.md` taken away it failed naming that file; put back,
  it passed.
- `npx vitest run`: 204 passed in 15 files, with placeholder
  `VITE_FIREBASE_*` values supplied. Without them 31 tests in
  `src/App.test.tsx` fail here — this worktree has no `.env` (gitignored), so
  the session signs itself out — and the same 31 failed with the brief-only
  folders taken out. Every run also reports 2 unhandled rejections from
  `src/lib/outbox.ts` under jsdom, with or without these changes.
- Every line under "Before the move" below, and in `DEFECTS.md`, was matched
  against the root files' headings by a script: all exact.
- Not run for this entry: the server's gates and `db/tests/run.sh` — nothing
  here touches the server or the database. The move commits record their own
  gates in their messages (web types clean, 204 tests).

**Left open**
- The server code is still in `api/src/routes/till.ts` (3,555 lines) and
  `api/src/routes/pos.ts`; moving it into `api/src/modules/pos/` is step 5,
  in progress elsewhere. Splitting the till into parts is not done.
- Tests still live in `api/test/` and `src/App.test.tsx` (step 7);
  `db/tests/modules/pos.sql` does not exist yet.
- The root `CHANGELOG.md` and `HANDOVER.md` were not touched by this brief —
  the core owner's to update.

**Commits:** `e9dd6b1` · `23cd2e4` · `c2dd9d5` · `3cd6f51`, and the commit that
added this file.

---

## Before the move — entries in the root CHANGELOG.md

The restaurant's earlier work is recorded there. Read these entries in the
root file; the bodies are not copied here.

- 2026-09-15 (deploy) · Everything since 10 September is live
- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (review) · An audit, a security review, and an account takeover closed
- 2026-09-15 (step 3) · A menu for each person, and the search it depends on
- 2026-09-15 (step 2) · One main action per screen
- 2026-09-15 · An audit, a front-end pass, a usability critique, one vocabulary, and this handover
- 2026-09-14 · The walk-in bug, n8n webhooks, the stay panel, test sign-ins, and staff-first phase 1
- 2026-09-09 → 2026-09-10 · Phase 2, and n8n on the box
- 2026-09-08 (deploy) · Live, and four faults on the way there
- 2026-09-08 (night) · Course sequence and the pass by table — Stage C5
- 2026-09-08 (night) · Timing capture — Stage C3
- 2026-09-08 (late) · Preparation times — Stage C2
- 2026-09-08 (evening) · A room charge with the line down
- 2026-09-08 (later) · The order pad — Stage C4
- 2026-09-08 · Deploy to production, then Stage C

Before 8 September the root file has no entries: `git log`, `PROGRESS.md`
and `POS-PROGRESS.md` are the record.
