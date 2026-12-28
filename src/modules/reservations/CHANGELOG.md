# Reservations — changelog

This service's own log, newest first. One entry per working session, in the
same shape as the root `CHANGELOG.md` ("How to write an entry"): **Asked
for · Shipped · Found · Proved · Left open · Commits** — numbers you ran,
not numbers you remember. Work that spans several services, or the whole
project, still goes in the root `CHANGELOG.md`.

---

## 2026-12-28 · The bell shows when a hold was released (V-2, lane rest-47)

**Asked for:** the brief's V-2 (night audit's changelog has the whole of it).
**Shipped:** `holdAlerts` gives `releasedAt`, the latest `cancelled_at` of the holds it names. Where several were released, the one line shows the newest one's time.
**Proved:** `holdsAndRequired.test.ts`, seen failing on the old code.

## 2026-12-22 · Holds with a release date (D22D-6) and required fields per hotel for bookings and walk-ins (D22D-7), migration 347

**Asked for:** lane booking-form (`docs/briefs/lanes/booking-form.md`): the owner, 22 December, "Add all the options, but don't make it default right now. Don't break the current system."
**Shipped:**
- Migration `347_holds_and_required_fields.sql` (346 is lane cal-drag's): three hotel switches, all off (`holds_release_on`, `holds_auto_release`, `holds_guest_reminder`); `reservations.hold_release_at` and `hold_remind_days` (1-90, only with a release); four more fields on 192's list (title, expectedDeparture, company, companyGstin); `required_walk_in_fields`, copied once from the booking list the day it is made; `app.release_due_holds()` and `app.hold_reminders_owed()` for the minute's sweep (FORCE row security, nobody signed in).
- `api/src/modules/reservations/holds.ts`: `holdFrom` (refused with release dates off, on a confirmed booking, a time gone, after the arrival day, a reminder outside 1-90), `PUT /:code/stays/:id/hold` (every waiting room of its group; roleGate `reservation: edit`), `runHolds` (release, then the reminder email through `sending.ts`, kind `hold-reminder`), `holdAlerts` for the bell. `POST /:code/bookings` takes `holdReleaseAt`/`holdRemindDays`; `missingField` reads the walk-in list for a walk-in source and checks the company and the billed company's GSTIN.
- Outside this service, each a few lines (the lane report lists them): front desk's `stays.ts` (a stay's `hold`, only with the switch on), `lists.ts` (the settings), `FrontDeskPage.tsx` (Required on a booking / on a walk-in with the name and the source locked; Waiting bookings' three switches), `StayTable` (the release under Waiting), `StayDrawer` (beside the status), `StayActions` (Release date), `StayView` (the bar's card); core `types.ts`, `lib/api.ts`, `routes/hotels.ts`, `routes/notifications.ts` (two bell items), `roleGate.ts` (one line); guest messaging's `jobs.ts` (one `.then`); `deploy/n8n/pms-send-crs.json` (the reminder email's DRAFT words).
- New booking: Release on and Remind the guest under Waiting for the hotel, only with the switch on; the walk-in list for a walk-in source; Salutation, Expected check-out and the company marked when required. Quick booking sends the clerk to More details for the four new fields. All bookings: "Waiting bookings at their release".
- Manual A2.7 (A2-43, A2-44) and A17 Front desk rules (A17-38 retaken); built.
**Found:** RES-19 (the paths the required fields do not hold, by the brief). The front desk's existing test held a walk-in to the booking list; it now ticks the walk-in list (the lists are separate since 347).
**Proved:** see the lane report: db `run.sh` 2456 assertions (holds 20/20), API `holdsAndRequired.test.ts` 12 + `deskSettings.test.ts` 11, web tests, each guard broken and seen failing, every screen opened with the switches on and off.
**Left open:** the questions in the lane report (the release term in percent, WhatsApp for the reminder, the paths in RES-19, purpose of visit).
**Commits:** branch lane/booking-form.

## 2026-12-18 · The walk-in's "Which ID is this?" only under the hotel's new guest ID rules (D18-2)

**Asked for:** the owner's D18-2: the new guest ID rules behind one per-hotel setting, off.
**Shipped:** `BookingPage.tsx`: "Choose which ID the photo is of." holds Check in now only with `deskRules.newGuestIdRules`, and `guestIdState` gets the switch. Off, as at release 44. The rest is online-checkin's and guests' (their entries of today).
**Proved:** onePage.test.tsx with the rules switched on for the walk-in's ID test; see online-checkin's entry.

## 2026-12-14 · The organiser's email, and the voucher in the organiser's name (D14-34, migration 342)

**Asked for:** the owner's D14-34 on D14-33's follow-ups: (a) a group booking gets an optional organiser's email on New booking, the booker's when left empty, so the group's voucher also goes by email; (b) the voucher PDF names the organiser as its guest while room 1 is unnamed; (c) the host-pays invoice stays in the organiser's name after room 1 is named: no change.
**Shipped:**
- Migration `342_group_organiser_email.sql`: `reservation_groups.organiser_email` (citext, optional); `app.guest_messages_owed` is 341's with one change, the lead room awaiting its name takes `coalesce(o.organiser_email, gu.email)`; `app.voucher_organiser(uuid)`, a definer giving the organiser's name while the booking awaits its guest's name.
- `book.ts`: `organiserEmail`, checked with `emailProblem` (the booking's own email's rule) beside the organiser's phone; stored, else the booker's typed email, as the phone falls back. `groups.ts POST /bookings` passes it through.
- New booking: an "Organiser's email" box beside the organiser's name and phone, its problem said beside it and under the buttons.
- The rooming list's organiser carries `email`; the gate withholds `email` on `GET /groups/:id/rooming-list` with the phone (a role that reads no guests' details). The Group panel's Organiser line reads name, phone, email.
- Manual A2.6, A10, B5, B7; built.
**Found:** groups booked before 342 have no organiser email: their voucher goes on WhatsApp only, as before.
**Proved:** api `groupBooking.test.ts` 8/8; with `roomingList.test.ts`, `roleGate.test.ts`, `viewVoucher.test.ts`, `voucherDocument.test.ts`, `finance/legalName.test.ts`: 162/162 on a scratch database. Old behaviour put back: (a) 342's email `gu.email` and no booker fallback, 2 failed ("to deeply equal": the booker's email, the voucher's email row); (b) the voucher's organiser name removed, 1 failed ("expected 'Guest 1 · GBKT Voucher' to be 'GBKT Planner'"). Web `onePage.test.tsx`, `groupPage.test.tsx`, `groupMasterBill.test.tsx`, `src/test/manual.test.ts`, `migrationNumbers.test.ts`: 51/51. `db/tests/run.sh`: 2413 assertions passed. `tsc -b --force` and api `tsc --noEmit` clean.
**Left open:** the voucher prints the organiser's name only; its Email and Phone rows stay the lead room's (empty until named). Not opened on screen (no server started in this lane).
**Commits:** branch worktree-agent-aa0bca3266a84c4c6.

---

## 2026-12-14 · A group's voucher and its host's invoice to the organiser (D14-33, migration 341)

**Asked for:** the owner's D14-33 on GB-1's two open points: (a) until room 1 (the lead room) is named, the group's voucher goes to the organiser's phone and email; (b) a host-pays group billed to nobody is invoiced in the organiser's name, from now on only.
**Shipped:**
- (a) Migration `341_group_voucher_to_the_organiser.sql`: `app.guest_messages_owed` (289's, the booking CTE only) addresses a group whose lead room is `awaiting_name` to `reservation_groups.organiser_name` / `organiser_phone`; named, the guest's own again. The sweep and Send voucher both read it. `guest-messaging/jobs.ts withVoucher`: the WhatsApp template's `guestName` is the recipient's, not the PDF's "Guest 1 · …".
- (b) `finance/invoices.ts POST /groups/:id/invoice`: company, else `organiser_name`, else the lead guest, else the group's name; with an organiser the address is none (no address of theirs is kept; Rule 46(e), one party). Issued invoices are untouched (the name is frozen on issue, as before). `GroupPanel`'s "Billed to …" reads the same order (the rooming list's organiser).
- Manual A2.6, A10, B5, B7 say it; built.
**Found:** the group holds NO organiser email (308 added name and phone only), and since GB-1 the booker's typed email is kept nowhere. So (a) is the organiser's phone on WhatsApp (when the booking's WhatsApp tick is on); the email way stays the lead room's, which has none until named. The voucher PDF itself (`app.guest_voucher`) still prints the lead room's "Guest 1 · …" as its guest.
**Proved:** api `groupBooking.test.ts` 8/8 + `finance/masterBill.test.ts` 10/10 = 18 passed on a scratch database (341 applied); with 341 emptied and the old recipient back, 2 failed (the voucher "to deeply equal", the invoice "to match object"). Web `groupMasterBill.test.tsx` 7/7; with the old `billTo` back, 1 failed ("Unable to find … Billed to MBL Planner"). `src/test/manual.test.ts` + `migrationNumbers.test.ts` 4/4. `tsc -b --force` and api `tsc --noEmit` clean.
**Left open:** an organiser email (a column and a New booking box, or keep the booker's typed email) - asked of the owner; whether the voucher PDF should name the organiser while room 1 is unnamed. Not opened on screen (no server started in this lane).
**Commits:** branch worktree-agent-a8ac512adda88755d.

---

## 2026-12-14 · A hidden advance box, and Check in now before the ID's type (lane small-fixes-dec14)

**Asked for:** the master's three small fixes after lanes bookings-answers and guest-id-rules: (1) New booking takes no advance from a box Host pays all or Entire bill hid; (2) Check in now waits for "Which ID is this?" when a photo is attached.
**Shipped:** `pages/BookingPage.tsx`: `paying` draws the advance box and gates its amount and problem, as Quick booking (RES-17); Check in now's reason "Choose which ID the photo is of." while a photo to be sent has no type (RES-18). Manual A2 says it (chapter and build).
**Proved:** web `onePage.test.tsx` 37/37 (two new tests, one extended), and with `src/test/manual.test.ts` 40/40; with the faults put back, 3 failed (both advance tests "expected true to be false", the walk-in "expected '' to contain 'Choose which ID the photo is of.'"). `tsc -b --force` and api `tsc --noEmit` clean.
**Left open:** not opened on screen (no server started in this lane).
**Commits:** lane small-fixes-dec14.

---

## 2026-12-14 · The owner's answers QB-1, GB-1 to GB-4, DU-1 (lane bookings-answers, D14-30)

**Asked for:** the owner's D14-30, "go with recommended": QB-1 (the Booked message's Balance counts only the guest's own share after Bill to company plus a guest advance, both screens together); GB-1 (every room of a group booking starts unnamed, the booker only the group's contact); GB-2 (host pays all: confirm); GB-3 (an unnamed room's stay shows the organiser's phone); GB-4 (unnamed placeholders out of the Guests list until named); DU-1 (a day use at or after its booked From is never early).
**Shipped:**
- QB-1 (RES-16): `flows/QuickBooking.tsx` and `pages/BookingPage.tsx` give `paidWords` no total when a company is billed: "Advance of ₹… taken, held as the guest's credit." and no Balance (Room + taxes puts the booking's whole known total on the company's bill; the guest's own share is their extras, not known at booking).
- GB-1: `book.ts makeBooking` with `unnamedRooms`: EVERY room is `Guest <n> · <group>` from Guest 1, `awaiting_name`; no guest record is made for the booker (they stay in no room) and no address is kept for them; the group's organiser name and phone fall back to the booker's when none is typed. New booking's Group booking switch and organiser hints say so.
- GB-2: confirmed as built, no change; the three parts are already tested: no advance on New booking with Host pays all (`onePage.test.tsx` "sends the rooms unnamed, the organiser and Host pays all, with no advance"), the host's advance on the group page's master bill (`api masterBill.test.ts` "takes a payment in one of the hotel's ways"), a routed room's first night on the host's bill at check-in (`api firstNight.test.ts` "puts a room routed to its group on the group's bill").
- GB-3 (stay panel) is front desk's entry; GB-4 (Guests list) is guests'; DU-1 is front desk's (FD-37).
**Proved:** web `quickBooking.test.tsx` + `onePage.test.tsx` (new QB-1 tests, each failing with the old `total` back); api `groupBooking.test.ts` 7/7 (Guest 1-4, no booker record, organiser falls back to the booker, GB-3, GB-4; the GB-1 fault put back: 5 failed). Web, 15 files (the reservations and front desk check-in neighbours, `src/test/manual.test.ts`): 97 passed. Api, 14 files (`groupBooking`, `feesAndDayUse`, `roomingList`, `firstNight`, `masterBill`, `directoryNextStay`, `oneGuestOneRecord`, `blockedRoom`, `inHouseRule`, `dayAndRoom`, `idScanCheckIn`, `apiGate`, `roleGate`, `guards`): 267 passed. `tsc -b --force` and api `tsc --noEmit` clean.
**Left open:** a group's one voucher goes to its lead room's guest, now "Guest 1 · …" with no phone until named; a host-pays group billed to nobody is invoiced to its lead room's guest. Both asked of the owner. Pictures: the group booking section of New booking (A2) shows the old switch words if retaken.
**Commits:** branch worktree-agent-a7ed16bc309c793c4.

---

## 2026-12-11 · Each night at its own price (lane STAY, release 42, D17-82, migration 313)

**Asked for:** P1 for Hill Top Panhala (`.local/r42/P1-LANES.md`, lane STAY item 1): a booking takes the Rates calendar's price for EACH night and keeps it night by night; the audit charges each night its own; changing dates prices only the new nights; the booking and the bill show the price night by night; existing bookings keep their single rate; the GM's Change rate still works; a night with no price refuses the booking, naming it.
**Shipped:**
- Migration `313_each_night_its_price.sql`: `reservation_nights` (one row per night, `price_before_tax` not null, >= 0; RLS, audit trigger, a test hotel's trading data, in the full reset), `app.night_rate(reservation, night)` (the kept price, else `agreed_rate`), and a trigger: a change of `agreed_rate` (Change rate, a move with a rate) drops the kept nights, so every night is that one rate.
- `book.ts makeBooking`: a line priced from the calendar or a contract asks every night (`tariff_for` / `contract_price` over the nights in one query); the GST-inclusive split and the discount are applied to each night by the same steps; the rows are written after the reservation; `agreed_rate` = the arrival night's. A night with no price: "Deluxe has no price for the room on 13 December 2026. Set it on Rates, or enter a rate for this booking." A typed rate, a day use, a gift and an import with no rate are one figure, no rows. The company credit-limit check sums the nights.
- New booking and Quick booking (`flows/bookingPrice.ts`): each night's price, its GST by its own slab, the summary and each line's total adding them; "Each night at its own price: 11 Dec 2026 ₹3,699.00 · 12 Dec 2026 ₹4,499.00 · …" replaces "The first night's price is kept for every night"; an unpriced night is named on the line.
- Decided under D27-396: a booking on one rate (typed, or from before 313) keeps that one rate for nights added, because the rate was agreed; nights added to a stay priced night by night take the calendar's price (its contract's) with the booking's discount, before GST (whether the original line was "Rate includes GST" is not kept); Change rate keeps meaning "every night of the stay" (it names them all), because that is what the GM's tool has always done.
**Proved:** api `test/modules/reservations/eachNight.test.ts` 10/10 (calendar nights kept, refusal naming 29 August, check-in's first night, audit nights 2 and 3 at their own prices, dates added, a booking from before, Change rate); `db/tests/modules/reservations.sql` the 313 block (8 assertions) passing on r42stay; web `eachNightPrice.test.ts` 3/3 and the reservations and front-desk folders. New booking opened (r42stay, 5EL, 11-14 Dec with a Saturday at ₹4,499): the line lists the three nights, the summary ₹11,897.00 + ₹594.85.
**Left open:** finance's "Charges to come" on the Bill tab and the stay panel's Due, and refunds' nights to come (`refunds.ts`), still multiply the agreed rate by the nights; reports' booked-nights forecast (`reports/figures.ts`) likewise. Each is one read of `app.night_rate`; not touched here (FIN's and REP's files).
**Commits:** branch r42/stay.

---

## 2026-12-08 · Big group bookings on one group page (lane GB, D8-2, D8-3, migration 308)

**Asked for:** the owner's D8-2 and D8-3: a per-hotel "Group bookings" switch, off until turned on; with it, New booking's "Group booking" (group name, organiser name and phone, rooms by type, dates, who pays); the rooms hold the calendar with no guest names or room numbers; an unnamed room reads "Guest 3 · Sharma Wedding", its contact the organiser's phone, and needs its real name and ID before it checks in; ONE group page names the rooms, gives room numbers, checks several in, checks out all, settles the host's bill.
**Shipped:**
- Migration `308_group_bookings.sql`: `group_bookings` in `hotel_modules_known` (absent row = off, as `app.module_enabled` already reads it); `reservation_groups.organiser_name`, `organiser_phone` (optional, length-checked); `reservations.awaiting_name` and the constraint `reservations_named_before_arrival` (an awaiting room can never be checked_in or checked_out, whatever the way in).
- Switch: `SWITCHABLE` (admin `moduleSwitches.ts`) and `src/lib/moduleList.ts` "Booking page" gain **Group bookings**: "Off until you turn it on…". New booking reads it as `=== true` (unreadable is off here, unlike its neighbours).
- `book.ts makeBooking`: `unnamedRooms`, `organiserName`, `organiserPhone` (the desk's only). Refused when the switch is off, for fewer than two rooms, for a bad organiser phone. The first room stays the booker's; every other room gets a guest record of its own, `Guest <n> · <group name>`, with no phone or email (so every list shows it by that name, nothing is ever sent to it, and no phone-match finds it), and `awaiting_name = true`. The group keeps the organiser.
- `groups.ts POST /bookings`: `hostPays` - after the booking, in its transaction, the group's master bill is opened (empty; the old `/master` SQL is now `insertMaster`, shared) and every room routed to it. Host pays with a company refused: "Host pays all or Bill to company: choose one."
- `roomingList.ts`: rows carry `awaitingName`; the group carries `organiser` (its `phone` withheld by the gate's existing `phone` key). PUT on an awaiting room renames that room's own placeholder record in place (a new record only if somebody re-pointed it) and clears the mark; a file row matched by type and dates goes to an unnamed room first.
- `BookingPage`: with the switch on, a **Group booking** switch in the Stay card; on, the Group name always shows, **Organiser or leader**, **Organiser's phone**, and **Who pays** (Host pays all / Each room its own / Bill to company, the last only with the Company section on and driving the same Bill to company block, QB's `BillToCompanyFields`). Host pays all hides the advance: "Take the host's advance on the group's page, after saving." Switch off: the page as before.
- `GroupPanel` is the one group page: the rooming list folded into the Rooms table (Guest and Phone boxes per room still to arrive, an unnamed room's box empty with "Guest 3 · …" greyed in it; **Save names** through the rooming list's PUT; **Print or download** and **Read the group's file** in the header), **Give a room** (front desk's `AssignRoomFlow`), tick rooms and **Check in n** (front desk's `CheckInFlow`, one room after the other in its window, "Room 1 of 3"), **Check out all** (rooms in house whose own bill is ≤ ₹0.50, through front desk's `checkOut`; the owing ones listed with the amount, a refused one listed under "Still in house" with the server's reason). The header names the organiser. `pages/RoomingList.tsx` removed; `/groups/:id/rooming-list` redirects to the group page.
- Under D27-396: the first room is the booker's (the lead, who gets the group's one confirmation), numbering starts at Guest 2; Check out all leaves out a room owing more than ₹0.50 (the server decides again); Host pays all takes no advance on the booking page.
**Found:** a check-in of a routed room posts its first night at check-in (front desk's existing rule) and it lands on the host's bill, as 056 intends. The demo hotel has 18 rooms (8 Deluxe, 10 Superior), so the screen test was an 11-room group (every free Deluxe and Superior that day), not 16; the inventory read `available 0` for both types after it.
**Proved:** api `groupBooking.test.ts` 4/4 (new: switch off refuses; 4 rooms = booker + Guest 2-4, own records, no phone/email, awaiting, 4 confirmed; organiser kept and on the list; check-in refused in words and by the constraint; named = same record renamed, mark cleared; host pays = one open master with 0 lines, every room routed; host pays + company refused); with `roomingList` 8, `modulesPerHotel`, `hotelClock`, `roleGate`, `reservationInserts`: 6 files, 106 passed; check-in neighbours (`expressCheckIn`, `deskChecks`, `firstNight`, `idScanCheckIn`, `guards`, all of `modules/reservations`): 14 files, 181 passed. Web: `onePage.test.tsx` +2 (off = no switch; on = body `unnamedRooms`, organiser, `hostPays`, 16 rooms, no payment call), `groupPage.test.tsx` 3 (new: placeholder and save through PUT; Check in asks the name first, "Room 1 of 1"; Check out all leaves out the owing room), `groupMasterBill` + `groupLead` 7; the reservations folder, front desk's check-in tests, admin, `src/test`: 47 files, 336 passed. `db/tests/run.sh`: all 2154 assertions passed. `tsc -b --force` and api `tsc --noEmit` clean. Screens opened (fidato_gb, 5EL, API 8851, web 5191): Settings › Modules (Group bookings off, turned on); New booking with Group booking, organiser, Host pays all, 7 Deluxe + 4 Superior, saved FH-5EL-2612-5031…5041; Arrivals listing "Guest 7 · Sharma Wedding" and the rest; Groups ("11 billed to the host"); the old rooming-list address landing on the group page; three rooms named and saved; two ticked and checked in together (the second asked "Guest's name" first, then the ID); Check out all (2 rooms); Give a room 210.
**Left open:** pictures to retake: A2-14 (the group page), A2-38 (rooming list, now the group page's rows), A2-39 (problems card on the group page), new ones wanted for New booking's Group booking section and the check-in window asking a name; A17's Modules picture (Group bookings line). Questions for the owner in the report.
**Commits:** branch worktree-agent-ae0783f7691fe38bd.

---

## 2026-12-08 · Bill to company in Quick booking (lane QB, D8-1, no migration)

**Asked for:** the owner's D8-1: "where we are giving the payment options it's not showing BTC". Quick booking's Payment was None / Advance / Full payment, and a hotel billing companies by default was told "use More details".
**Shipped:** `flows/BillToCompanyFields.tsx`: New booking's company block (the searchable company, its GSTIN line, "The company pays", its sentence) and `OverLimit` (D27-275), lifted out of `BookingPage` unchanged, which now uses them. Quick booking: Payment None | Advance | Full payment | Bill to company (only with the Company section on, D27-372); the company, then what it pays; "Guest's own advance" only for Room + taxes (+ travel), none for Entire bill; the company's contract prices it (`useQuotes` `contractOf`, D27-184) and the price line names the contract; `companyId` + `btcType` in the same POST /bookings body; over the credit limit, the same sentence and "Allow, with reason" for the owner, an administrator or the GM. A hotel whose default bill-to is the company starts on Bill to company; the "use More details" refusal is gone. More details carries the company and its way to the full page (`QuickCarry.companyId`, `btcType`). Under D27-396: the price line shows "· Contract: <name>" (the full page's words, on one line).
**Found:** nothing new on the server: the quick booking sends what the full page sends, and the server prices and refuses the same way. The Booked card's "Advance … Balance ₹…" counts the whole total, the company's room included, as the full page's Booked card already does.
**Proved:** web `quickBooking.test.tsx` 11/11, 3 new (Bill to company: contract total ₹2,625 not ₹3,150, the contract line, no advance box with Entire bill, body `companyId: co-1, btcType: room`, no `agreedRate`; the hotel's default starts on it with no "More details"; over the limit, the GM's reason is sent the second time). BookingPage's own, unchanged: onePage, contractPrice, overCreditLimit, guestCompany, groupMasterBill, newBookingFields, newBookingReturning - 7 files, 58 passed. `src/test/boundaries.test.ts` 4, `src/test/manual.test.ts` 3. Web `tsc -p tsconfig.app.json` clean. Screen opened on the lane's own servers (fidato_qb, 5EL, Test Reception, a 10% contract added to Fidato Hotels in that database): Quick booking › Bill to company › Fidato Hotels › Room + taxes, ₹3,883.95 became ₹3,495.56 with "Contract: Fidato Hotels 2026-27"; booked FH-5EL-2612-5031 (company Fidato Hotels, btc_type room, agreed_rate 3,329.10, the contract on it); its Bill tab: "Bill to company, Room + taxes. The room and its GST go on Fidato Hotels's bill…". New booking's Payment card still shows the block.
**Left open:** pictures: none of Quick booking in the manual today (A2.2 text updated); the master may want one of its Payment row with Bill to company.
**Commits:** branch worktree-agent-a757535e8fbd222b9.

---

## 2026-12-07 · New booking's day use: the hotel's option, from an hour to an hour (lane DU, migration 301)

**Asked for:** the owner's D7-1.

**Shipped:** `book.ts makeBooking` refuses a day use where `hotels.day_use_on` is off, and one without both hours (expectedArrival, expectedDeparture, HH:MM, the second after the first): `dayUseHoursProblem`. `BookingPage`: "Booked for: Nights / Day use" only where on; Date, From, To for a day use; the expected check-in/out fold hidden for it; off, the departure starts the day after. Full entry: front-desk's CHANGELOG of today.

**Proved:** api `feesAndDayUse.test.ts`, `contracts.test.ts` (its day use now switched on and given hours); web `onePage.test.tsx` (2 day-use tests), `contractPrice.test.tsx`. Faults put back fail them.

---

## 2026-12-03 · Bill to company, three ways (lane BT, migration 292)

**Asked for:** the owner, 3 December: "Move Bill to company next to Full payment and remove the Company section below. When I give BTC I choose the company, then the type of BTC" - Room + taxes, Room + taxes + travel, Entire bill.
**Shipped:** New booking's Payment row: Advance | Full payment | Bill to company (only with the Company section on, D27-372). Bill to company: the searchable company (GSTIN under each name, its GSTIN line), then "The company pays" - none chosen until the desk chooses; "Choose the company." / "Choose what the company pays." under the buttons. A guest's own advance for Room + taxes (+ travel); none with Entire bill. The Company fold is gone. Server: `btcType` on POST /bookings (makeBooking checks it and that a company goes with it); the booking opens the guest's bill and the company's (Entire bill: the company's alone). PUT `/stays/:id/bill-to` (CHANGE_BOOKING) changes the company and way before check-in only, through `app.btc_set` (empty bills dropped, the needed ones opened, a bill with lines never moved); refused in the house, for a booking site's booking, and when the company's bill has lines. More options › Bill to company opens it (`BillToFlow`). Not in Quick booking: its Payment row is None/Advance/Full payment and it already sends a company booking to More details.
**Proved:** API `billToCompany.test.ts` 11/11 (each way from the desk, the night audit and the restaurant's line; no way and a booking site's unchanged; transfer stays; credit limit only on the company's lines; check-out of both bills; the two invoices' recipients and the company's never owed to the guest; the edit route; another hotel's stay refused; 292 twice). Neighbours in the same scratch run: creditLimit 5, invoiceRecipient 2, perBill 13, chargeDoor 8, refunds 13, roleGate 80, editCharge 4, masterBill 9 - 9 files, 145 passed. Web: onePage 31 (the row, the picker, the way, no Company fold, the switch off), contractPrice 3, overCreditLimit 2, guestCompany 8, quickBooking 8, finance perBill 3, addCharge 4, billTabControls 2 (its bill name updated), front-desk afterCheckIn 10, wave3Front 9, changeRateBeforeArrival 3, manual 3. Web tsc clean; API tsc clean but for `guest-messaging/voucher.ts` (two Uint8Array errors, not this lane's). Screens opened at 1280x720 and 375x812 on a scratch database (`.local/shots/` in the lane copy).
**Left open:** the stale pictures (A2-04, A2-16 and the booking pages' Payment card; A4's split-bill strip).

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** All bookings: the date, New booking, then the search (the search was before New booking). Groups: the view switch, then PDF and Excel. Waitlist: Put a guest on the waitlist, then PDF and Excel. The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

## 2026-12-02 · New booking and Quick booking send record only only when the clerk moved it (lane F2, audit 10)

**Found:** both forms always sent `messagesOff`, from the browser's copy of the hotel's rules, so a tab opened before Settings changed "New bookings send nothing" overrode the hotel's default on the server (`coalesce($37, app.new_bookings_send_nothing(hotel))`).
**Shipped:** the switch shows the hotel's default until moved; untouched, `messagesOff` is not sent. Quick booking's More details carries an untouched switch as untouched.
**Proved:** `newBookingFields.test.tsx`, `quickBooking.test.tsx` (untouched: not sent - failed before; moved: sent).
**Commits:** branch dec02/audit-fixes.

---

## 2026-12-02 · A walk-in's ID by photo or scan (lane V)

**Shipped:** New booking's ID, for an arrival today where the hotel keeps ID photos, offers "Photo or scan": the photo or PDF scan is chosen with the guest's yes, and Check in now sends it as the booker's between the booking and the check-in, which then takes the document's type alone. Save booking sends nothing. **Proved:** `onePage.test.tsx` (29). **Commits:** branch dec02/id-scans.

---

---

## 2026-12-02 · Record only on New booking and Quick booking (lane X, migration 288)

**Asked for:** the owner, 2 December: "Add an option for not sending mail or WhatsApp - it's just for recording the data."
**Shipped:** the switch "Send nothing to the guest (record only)" on New booking (under Guest agreed to WhatsApp) and Quick booking (above Payment), carried to More details; it starts on the hotel's `deskRules.recordOnly` (Settings > Guest messages). The booking route takes `messagesOff`; `makeBooking` saves it on every room, absent = the hotel's default (`app.new_bookings_send_nothing`). Send voucher on the Booked card asks "Send anyway?" for a record-only booking; the training hotel's Send voucher is on.
**Proved:** `newBookingFields.test.tsx`; `api/test/modules/guest-messaging/demoAndRecordOnly.test.ts` (the default, a group's every room).
**Commits:** branch dec02/demo-messages.

## 2026-12-02 · GST state codes moved to the API (lane I)

**Shipped:** `gstinFacts.ts`'s `GST_STATES` now lives in `api/src/validate.ts` (the tax invoice's "State" reads it there) and is re-exported here; nothing else changed.
**Commits:** branch dec02/invoice-structure.

---

## 2026-12-02 · Booking first: New booking the main button, Quick booking, GSTIN facts (lane Q)

**Asked for:** the owner, 2 December: "In the calendar view, the dashboard and the room view, add a New booking button which is predominant - the main CTA of the page." "Make the booking as simple as possible: there needs to be a quick booking, and there also needs to be the customer data." The master's change mid-lane: no phone round +; lane N builds the phone bar and a top-bar + on ONE opener exported from here.

**Shipped**
- `flows/QuickBooking.tsx`: `QuickBookingProvider` (mounted once in `AppShell.tsx`) and `useQuickBooking().open(start?)`, the one opener; `NewBookingButton`, the page's one primary with the N key; Quick booking (dialog; a sheet from the bottom on a phone) and its done state (number, payment, Add guest details, Open the booking). Book = `createBooking` (POST /bookings) + `settle` + `assignRoom`, as the page. More details = `/book` with `QuickCarry` in router state; `pages/BookingPage.tsx` fills itself from it once.
- `flows/bookingPrice.ts`: the page's price calculation moved out unchanged (`useQuotes`, `bookingBill`), used by both forms.
- `flows/GuestCompanyFields.tsx`: the page's company fields moved out, with `gstinFacts` under the GSTIN, "Check on the GST portal", and a fill from a GSTIN the group knows.
- `gstinFacts.ts`: state (GST state codes 01-38, 97, 99), PAN, holder (the PAN's 4th letter); null for an invalid GSTIN, null parts for codes not on the list.
- Server: `GET /:code/known-gstin` (`desk.ts`; roleGate STAYS): Companies and agents, else the latest booking with that guest GSTIN, under row security. Nothing written.
- `flows/BookedCard.tsx`: `paidWords` exported for the done state.

**Proved:** web `npx tsc --noEmit -p tsconfig.app.json` clean; `npx vitest run --maxWorkers=2` on this service's folder, primaryAction, manual, boundaries-adjacent screens (front desk's refusedControls, front-desk, stayViewStates, stayViewNoRooms, calendarKey, boardReads; reports' dashboard and testHotel; App.test; commandPalette): 27 files, 182 tests passed; then boundaries, repositories, navigation and quickBooking again (all passed; quickBooking 7 of 7 after the phone fix). Server `npx tsc --noEmit -p api` clean; through dbq + with-test-db: `guestCompany.test.ts` + `newBooking.test.ts` 40 of 40 (2 new), `roleGate.test.ts` + `apiGate.test.ts` 87 of 87. Opened on the copy (API 8798, web 5188) at 1280x720 and 375x812: one orange New booking on each of the three screens, N opens Quick booking, a Calendar cell opens it on room 201 Superior 15 Oct with the Rates price, GSTN's example shows "Maharashtra · Firm/LLP · PAN AAPFU0939F" and fills Acme Traders from an earlier booking, More details carries the guest, phone and source to the full page with the same ₹3,883.95; on a phone a sheet from the bottom, nothing sideways. Screenshots in the copy's `.local/q/`.

**Left open:** pictures A2-02, A2-32 and the Dashboard, Rooms and Calendar ones (the master's retake).

---

---

## 2026-12-02 · A booking arriving: a toast, the bell, and the room flashes once (lane A)

**Asked for:** the owner, 2 December: when a booking comes in (channel manager, website/CRS, another desk, a group)
the desk sees a toast "New booking · guest · dates · room type" with Open, the bell gets an entry, and the room
tile / calendar cell flashes once (orange to white, 600ms; reduced motion: colour only).

**Shipped**
- Migration 284 "a booking arriving is announced": an AFTER INSERT trigger on `reservations` sends
  `<hotel>:booking:<id>` on the existing `pos_changed` channel - every door (all end in makeBooking's one
  insert, and a bare insert too), sent on commit, nothing private in it.
- `api/src/routes/live.ts` (core): on that topic, the desk's stream (whoever may create a booking) reads the
  booking under the watcher's own session (RLS, that hotel only), bursts within 300ms read once (20 at most,
  with the count), and sends `event: bookings` - id, reference, guest (only for a role that reads guests),
  arrival, departure, room type, room, source, `mine`. No phone, email or ID.
- `api/src/routes/notifications.ts` (core): the bell's "New booking" entry for the desk - made in the last
  24 hours by anybody else, one entry named by the newest, so the next booking makes it unread.
- `src/lib/useBookingArrivals.ts` (core), mounted once in AppShell: the toast with Open (own booking silent;
  one guest's rooms are one toast), the booking lists read again, then the flash. Not on the Terminal or
  the Kitchen. `useLive` passes other events to an optional `onEvent`.
- The flash: `.booking-flash` in theme.css, an orange layer fading out (opacity only); reduced motion holds
  the colour for the 600ms.
- Manual A2.1, "When a booking arrives".

**Proved** API (scratch DB, `with-test-db.sh`): `test/bookingArrived.test.ts` 7/7 (desk route, channel door,
bare insert, other hotel silent, waiter silent, `mine`, the bell), `test/live.test.ts` 6/6,
`test/notifications.test.ts` 4/4. Web: `src/lib/useBookingArrivals.test.tsx` 6/6, `src/test/motion.test.ts` 4/4,
`front-desk.test.tsx` + `housekeeping.test.tsx` + `pos/readStates.test.tsx` 52/52 after the housekeeping test
fix, `manual.test.ts` passed. `tsc` web clean; api clean but for two errors in `guest-messaging/voucher.ts`
already on cp6. On screen (copy's servers, shared demo DB, a `pg_notify` for an existing 5EL booking - no
row written): Reception on Calendar got "New booking · Vikram Desai / 10 Oct - 13 Oct · Superior" with
Open, room 202's bar took the flash class, Open went to All bookings `?res=`.

**Left open** the shell's stream is a second stream on a live screen's tab (Housekeeping, Floor): ten per
person (SEC-21), past that a screen polls. One shared stream per tab if desks reach it.


## 2026-12-02 · Fits a small monitor: less bulk, clearer headings (lane U)

**Asked for:** the owner, 2 December, on the hotel's 1280-1366 PC: "its size is big ... the menus are too big and the
headings are not very clear" (lane U, the small-monitor step).

**Shipped** (the step itself is in `src/styles/theme.css`, the shared core; the master's root entry has it whole)
- The group panel's and the rooming list's column names: 12px, 600, grey-600, in their own case.

**Proved** web `npx tsc --noEmit -p .` clean; `npx vitest run --maxWorkers=2` on the 88 test files that import a touched file (the ui kit, the app shell, this service's flows, manual.test.ts): 88 files, 566 tests passed. Measured in headless Chrome at 1280x720, 1366x768, 1440x900 and 1920x1080 (lane U report): at 1280 the top bar 56->49, nav rows 36->32, title 28->24, table rows 63-67->60; at 1920 unchanged.

**Left open** pictures: every manual picture of this service's screens is stale (the master's one full retake).

**Commits** on the lane U branch.

---

## 2026-12-02 · Advance or Full payment at booking, in one or several ways (lane P, the owner's 2 December)

**Shipped:** `pages/BookingPage.tsx`: the Advance card is now **Payment**, with **Advance** / **Full payment**. Full payment fills the Amount with the booking's total, tax in (`bookingBill`, the summary's own figures, now one function); not known (a room unpriced, no tax rule), nothing is filled in and the card says why. Finance's `MoreWays` adds Method 2 / Amount 2 (the rest of a full payment offered), sent as one payment through the bill's door. The summary's row reads "Full payment" or "Advance". `flows/BookedCard.tsx` says, from the amounts: "Paid in full: ₹… (Cash ₹…, UPI ₹…)" or "Advance of ₹… taken, held as the guest's credit. Balance ₹…" (no balance where the total is not known). No new column: derived.

**Proved:** `onePage.test.tsx` (four new cases; the first advance case now reads Paid in full, its ₹3,150 being the whole total).


---

## 2026-12-02 · The Booked card's guest's page link only where online check-in is on (the owner, 2 December; lane F)

**Shipped:** `BookedCard` reads the voucher's own guest-messages query (same key) and shows "The guest's page link" only where `onlineCheckIn` is true, beside Send check-in link, which already hid itself. Off by default since migration 281. The route behind it (`POST /stays/:id/guest-link`) is unchanged: the guest's page also carries the bill and the in-stay sections.

**Proved:** `testHotel.test.tsx` - off: neither button; on: both.
---

## 2026-12-02 · New booking counts what is left to fix (UXF-06's summary; lane L, the leftovers of Waves 1-3)

**Asked for.** The owner, 2 December: "fix all pending stuff"; the master's lane L, item 1 (wave 2 left it open).

**Shipped.** `pages/BookingPage.tsx`: the reasons are one list (`fixes`), in the order the line under the buttons named them; the line is the first, and with more than one it starts "3 things to fix · ". A hotel's required fields all count, not only the first; nothing else changed (the buttons' gate is still the first reason).

**Proved.** See the lane's report (`onePage.test.tsx`, `newBookingReturning.test.tsx` read the line with `toContain`).

## 2026-11-25 · All bookings keeps its tab and date, New booking where bookings are looked for, New walk-in (D27-400 wave 3, front desk)

**Asked for.** The master, wave 3 (D27-400): PAT-12, UXF-17, UXF-16, UXF-33, UXF-18, maxLength 120 (SEC-38).

**Shipped.**
- `pages/Reservations.tsx`: the tab (`?tab=`) and the date (`?since=`) in the address, replaced not pushed, so Back and a reload keep them; never the search (names and phones). New booking in the title row and under an empty state, for reservation create. A visible "Leaving from". A guest handed from the Guests list (`searchBookingsFor`, `data/booking.ts`, memory only) opens as the search.
- `nav.ts`: New booking order 5, first in Bookings (the owner's D27-400 (12)); `navigation.test.ts` updated.
- `pages/BookingPage.tsx`: `?walkin=1` - tonight, the Walk-in source, Check in now the filled button, the room picked on the page. Visible labels: Percent / ₹ a night, Reason for the discount, Why it is allowed. Full name `maxLength` 120.

**Proved.** `allBookingsWindow.test.tsx` 3 of 3 (new: tab and date in the address, never the search; New booking's link; the handed search); `onePage.test.tsx` (new: New walk-in's page, the 120 cap); `newBookingFields.test.tsx` reads the new labels.

**Left open.** FilterBar not adopted (council: delete it if unused - the shared lane's call). No Source filter (an owner question).

## 2026-11-25 · New booking: problems beside the field, folds that open, one Save, check-in in place, 1,500 in the advance (D27-400 wave 2, front desk)

**Asked for.** The master, wave 2 of the council's plan (D27-400 (9), (10)): UXF-06 + PAT-22, UXF-07, UXF-08, UXF-09, and wave 1's left-open advance with commas.

**Shipped.** `pages/BookingPage.tsx`:
- A `touched` set (on leaving a box) and `tried` (pressing the reason under the buttons, now a link): each box says its own problem as Field's `error` - the name, phone, email, GSTIN, company name, booking source, Bill-to company, the other sales person, the hotel's required fields and the advance; never while typing. Pressing the reason scrolls to the first box in trouble. The reason line stays the first problem, as before.
- `Fold` takes `open`: Booking details or More about the guest opens by itself when it holds a field the hotel requires or one whose problem is showing, and never snaps shut by itself; required fields carry Field's red star.
- "Save and assign room" removed: Save booking reads "Save booking and give room 204" when a room is picked (none while waiting for the hotel).
- The advance reads through `parseAmount` (a text box with `numeric`): "1,500" is 1500.
- `flows/BookedCard.tsx`: "Check in now" (which went to Arrivals) is front desk's own `CheckInFlow` in place on the booked stay, started from the ID typed on the page (`guestId`, held in the page only; nothing about the ID is sent before the check-in).

**Proved.** `onePage.test.tsx` 22 of 22 (new: a phone's problem only after leaving the box; the reason pressed shows the name and source problems; a required Market segment opens Booking details with its star; 1,500 sent as 1500; the Booked card's Check in opens with the typed Aadhaar and nothing of it was sent with the booking); the two tests that named "Save and assign room" now prove it is gone and the label names the room.

**Left open.** The brief's "2 things to fix" count under the buttons was not made: the line keeps the first reason (PAT-22's version), which pressed shows them all. The nationality's required problem is said under the buttons only (it is on the ID card, always open).

**Commits:** `74ad615d`, and this session's last.

---

## 2026-11-25 · Wave 3, shared parts (D27-400)

**Shipped:** New booking first in Bookings, order 5 (UXF-17 menu order); New booking's Company is the searchable Combobox with each GSTIN (PAT-05, VIS-16); the Waitlist's empty list offers Put a guest on the waitlist, its Remove in the window is secondary, not orange (PAT-20). **Proved:** contractPrice, overCreditLimit, onePage tests pick the company through the searchable box (onePage by typing and Enter); 22 pass. navigation.test.ts pins the new order.

---

## 2026-11-25 · New booking asks "Leave without saving?" (PAT-15, D27-400 wave 1)

**Asked for.** The master, wave 1 of the council's plan the owner approved (D27-400): leaving a half-filled New booking asks first; nothing stored on the PC.

**Shipped.** `pages/BookingPage.tsx` mounts the shell's new `components/app/LeaveGuard.tsx` while a name, phone, email, company, group name, note, special request or advance is typed and the booking is not being saved. A click on a link to another screen opens Leave without saving? (Stay / Leave, Leave re-clicks the same link so the menu drawer closes as before); closing or reloading the tab gets the browser's question (`beforeunload`). Nothing goes to localStorage.

**Proved.** `components/app/leaveGuard.test.tsx` 3 of 3 (asks, Stay keeps the screen, Leave goes where the link said; beforeunload prevented; nothing asked when nothing is typed); `src/modules/reservations` in the lane's 605 of 605.

**Left open.** The browser's Back button and a screen opened from Ctrl K are not caught: react-router's `useBlocker` needs a data router, and `App.tsx` uses `BrowserRouter` (the master's file). Recommend moving to `createBrowserRouter` as its own change, then `useBlocker` in LeaveGuard.

**Commits:** `f3e44b6c`

---

## 2026-11-25 · A guest's name at most 120 characters, trimmed (SEC-38, the council's wave 1, D27-400)

**Asked for:** the council's SEC-38, approved by the owner ("go with the council"): the main booking path took a name of any length, untrimmed; it prints on cards, bills and KOTs and goes to WhatsApp, which refuses one over 1,024 characters.

**Shipped**
- `api/src/modules/reservations/book.ts`: beside the blank check, the name is trimmed and refused over 120 characters ("A name is at most 120 characters."), the rooming list's and waitlist's own rule. Every caller of `makeBooking` goes through it. The channel fingerprint is still taken from the name as sent, so a channel's retry matches as before.
- The guest's edit and the other adults on a stay: guests' `CHANGELOG.md`.

**Proved**
- `newBooking.test.ts` 26/26 (two new: 121 characters refused with nothing written; a name sent with spaces is kept trimmed).

**Left open**
- New booking's name box has no `maxLength`; the server refuses in words. A screen change is not this lane's.

**Commits:** see the master's merge of the wave 1 security lane.

---

## 2026-11-07 · An old system's bookings come in through makeBooking (D27-383 item 7, by the build-all helper)

Admin's Bring in old data (`api/src/modules/admin/oldSystem.ts`) makes each booking to come with `makeBooking`,
`refuseWhenFull` - the same act and refusals as every booking. The front door now exports `makeBooking` and the
rooming list's `fileRows` and `fileDate`. One addition in `book.ts`: a line's `rateNotKnown` (only the import sends
it) keeps the rate empty, a dash, instead of looking one up; `bookings[].rate` may then be null. Migration 280 lets
`reservations.agreed_rate` be null before arrival only. The whole account: admin's `CHANGELOG.md`.

## 2026-11-07 · Rooming lists, allotments and the waitlist (D27-383 item 8, built under D27-396)

**Asked for.** The audit's Step 2, item 8 (`.local/hms-audit.html`), by the master's build-all brief: a group's rooming list (typed or read from the group's Excel/CSV, errors listed before anything is saved, nothing half-saved, printed and exported; the names become the bookings' guests); allotments (contracts' side, `src/modules/contracts/CHANGELOG.md`); a waitlist (nothing booked or messaged by the system). Branch `worktree-agent-a0fcc88e8c55a4bc6`.

**Shipped.**
- **Rooming list**, `/h/:code/groups/:id/rooming-list` (`pages/RoomingList.tsx`, the group page's new **Rooming list** button). `api/src/modules/reservations/roomingList.ts`: `GET .../rooming-list` (and `?as=pdf|xlsx|csv`, drawn by the shared `reportRender.ts`, so the reports' `ReportDoc.report` gained `"rooming-list"` in both copies), `POST .../rooming-list/read` (an .xlsx through exceljs, already the API's; a CSV by a small splitter; headings matched by their usual names; each row tied to a room by Booking, else by room type + arrival + departure (+ plan); every problem listed by row; nothing written), `PUT .../rooming-list` (every row checked above the first write, all or none).
- **Waitlist**, `/h/:code/waitlist` (`pages/Waitlist.tsx`, `flows/WaitlistDialog.tsx`), migration **268**. `api/src/modules/reservations/waitlist.ts`: `GET /waitlist` (each waiting entry with `free`, the fewest rooms of its type free on its nights from `app.inventory_grid`, so a cancellation, a shorter stay or a released allotment shows by itself), `POST /waitlist`, `POST /waitlist/:id/remove`. New booking's room line offers **Put on the waitlist** at 0 left; All bookings says "n guests on the waitlist can have a room now"; **Book** opens New booking with `?waitlist=`.
- **New booking** (`pages/BookingPage.tsx`): `?allotment=` (an allotment's Book from it) and `?waitlist=` fill the page once; `allotmentId` and `waitlistId` go to `POST /bookings`. `book.ts` checks both above the first write (contracts' `allotmentPickup`; the entry still waiting), stamps `reservations.allotment_id` and marks the entry booked in the booking's transaction. A pickup skips the hotel-full check (its rooms are held for it) and is made for the allotment's company.
- roleGate: the two rooming-list writes are `reservation: edit` (CHANGE_BOOKING), the waitlist's `reservation: create`; reads STAYS; the phone withheld from roles without `customer` view on both reads.

**Decided under D27-396** (the owner reviews later):
- The rooming list changes the guest's name and phone only, on rooms still to arrive. Room type, dates, plan and who pays are the booking's (priced, billed; routing is `invoice: edit`): shown, printed and checked against the file, a mismatch listed as an error, never changed from it - because a list typed by a group must not reprice or rebill a booking.
- A name that differs from the booking's guest becomes a new guest record (guests are never deleted); the same name only fills a blank phone, never overwrites one - book.ts's "filled, never overwritten" rule.
- File dates are read day first (12/11/2026 is 12 November), as India writes them; an .xls is refused with "save as .xlsx or CSV"; a file over 2 MB is refused.
- The printed and downloaded list carries no phone numbers: it leaves the hotel.
- Anyone who reads bookings may download the list; filling it in is whoever may change a booking.
- The waitlist may be added to whether or not the type is full (the desk decides); Waitlist is search-only for reception (the working menu is pinned by the core's navigation test - the master's call), with All bookings' notice and New booking's button as the desk's way in.

**Proved.**
- API (scratch databases): `roomingList.test.ts` 8/8 (a CSV with five problems listed by row and nothing saved; an Excel file matched by type and dates; too many rows refused; .jpg and .xls refused in words; all or none on Save, a viewer refused; an arrived room refused; PDF, Excel and CSV with names and no phone; day-first dates), `waitlist.test.ts` 4/4 (each refusal and a viewer's, nothing written; oldest first with `free`, which falls by one after a booking; the phone withheld from housekeeping; booked through New booking, a second booking refused with no guest left behind; removed with its reason).
- Database: `reservations.sql` waitlist 6/6 on this copy's database (departure on the arrival refused, booked without a booking and removed without a close refused, the app deletes nothing).
- Web: the whole suite, 1539 of 1540; the one failure is `migrationNumbers.test.ts`'s gap (257-270 are other helpers'), the master's at the merge.
- Screens, on this copy's demo: the Kulkarni Wedding's Rooming list (four rooms); a CSV with two bad rows showed "Nothing was saved" with "Row 3: no guest name." and "Row 4: no Deluxe room of this group from 15 Nov 2026 to 16 Nov 2026 is left to name.", nothing filled; a good one filled three names ("3 bookings will take the name typed"), Save wrote three new guests (checked in the database); the Waitlist empty ("Nobody is waiting"), then Farah Khan added through its window and "Still full"; two Nair Conference rooms cancelled and All bookings said "1 guest on the waitlist can have a room now"; Book opened New booking with her name, phone, 25-27 Nov, Deluxe and "1 left", and saving marked her booked; New booking at 0 left offered Put on the waitlist with the name and nights carried over. At 375 px the Waitlist, the Rooming list and the company page were 375 wide.

**Left open.** Reception's working menu does not carry Waitlist (the master's call). The rooming list does not add rooms to a group (that is New booking).

---

## 2026-11-02 · Normal guest or Company guest, and a Business source only for a company (the owner's D27-392)

**Asked for.** The owner's screenshot: Business source offered only "None" at Shimla. Their words: a walk-in has no company, so how can they give one? They asked for a toggle between a normal guest and a GST-registered company guest. For a company, they want the screen to say whether the company already exists, and to add a new one, with the GSTIN needed. They chose all three recommendations (D27-392).

**Found.** Business source was listed from the hotel's own past bookings only. Shimla had none since its fresh start, and its Front desk rules require Business source, so New booking could not save there (MEMORY 461).

**Shipped.**
- `pages/BookingPage.tsx`, the Guest card:
  - **The guest**: Normal guest (the default) or Company guest (GST registered), shortened to "Company guest" on a phone.
  - A company guest needs a GSTIN and a Company name; the address is optional.
  - A GSTIN on Companies and agents says "Found: …" and fills the name and address from the record. One not on the list says saving adds it, or, for someone who may not add a company, that it stays on this booking.
  - Business source is asked of a company guest only. It starts on their company and lists Companies and agents, then the names on past bookings.
  - "Use this company" for a returning guest chooses Company guest.
- `api/src/modules/reservations/groups.ts`:
  - The hotel's required Business source is not asked of a booking without a guest company.
  - After a new booking, `addGuestCompany` adds the company to `companies` (corporate, no credit), when the person holds `company: create` and neither the name nor the GSTIN is already on the list.
- Manual: A2.2 (new figure A2-32), A2-02, A2-05 and the Booking details table, A17's Front desk rules, and the build.

**Proved.**
- `guestCompany.test.tsx` 8/8 and `onePage.test.tsx`, with the whole reservations folder and `boundaries.test.ts` at 53/53.
- The API's `guestCompany.test.ts` 11/11: added once, no credit, no copy for the same GSTIN; nothing added by a hotel manager; Business source required of a company guest only.
- Fail-first, each break counted and restored with `cmp`: the add, the exemption, the permission check, and the screen's exemption all fail their tests.
- `tsc -b`, the API's `tsc --noEmit` and oxlint are clean.
- Opened on the local demo as Reception: Normal guest has no Business source; Company guest shows the line and Business source on the company; the toggle fits at 375 px after a reload.

**Left open.** The stay panel's company edit (A10.3) is unchanged: it doesn't look the company up or add it.

---

## 2026-11-02 · All bookings opens on the last 90 days (the owner's D27-387)

**Asked for.** The owner's choice after the load test: "Last 90 days and all future", older bookings found by search or by choosing dates.

**Shipped.** `pages/Reservations.tsx` reads `/stays?since=<business date - 90>`, a date box beside the search sets an earlier day, and a search of three letters or more asks `/stays?q=`, every booking ever. The badge says "shown", not "on file". The Ctrl K search still reads every booking, only once something is typed. Manual A2.1, figures A2-01 and A2-24, and the build.

**Proved.** `allBookingsWindow.test.tsx`: the screen asks the window on opening, the whole book when searched, and the date chosen. The API's window and search: front-desk's `staysAskedBy.test.ts`. At 5EL with three years: opening 23.3 s to 0.1 s, a search 22.4 s to 0.35 s.

---

## 2026-10-30 · A walk-in's other adults (D27-382)

**Shipped.** `flows/BookedCard.tsx`: the guests service's `StayCompanions` on the card, once Check in now has checked the guest in; the stay does not exist before that, so it is not on the form. Takes `today` from the page. The whole entry is the guests changelog's.

---

## 2026-10-28 · The guest's company: the owner's follow-ups (D27-372)

**Asked for:** a returning guest's last company offered on New booking for the
clerk to confirm; Settings' Company section (`booking_company`) switched off
hides the guest's three company fields too.

**Shipped:** `BookingPage.tsx` - Company name, GSTIN and Company address are
drawn, checked and sent only while the Company section is on (off: not shown,
no GSTIN check, no `guestCompany` sent; the server refuses nothing, as for the
other booking sections). The returning-guest line gets `onUseCompany` (only
while the section is on): after **Same person**, "Last company: ... · GSTIN
..." and **Use this company**, which fills the three fields; nothing fills by
itself. No new storage: the guests service reads it from their latest booking
that had a company (247's columns).

**Proved:** `guestCompany.test.tsx` 5/5 (two new: the switch hides and sends
nothing; the offer fills only on the tap and is saved). Each new test failed
with its code taken out (the `show.company` gate; the `onUseCompany` prop),
then passed restored.

**Left open:** none here; questions in the helper's report (cross-hotel last
company; "last" = last booking that had one).

**Asked for.** Salutation beside Full name; Company name, GSTIN and Company
address on New booking, all optional; the GSTIN checked; with a GSTIN the tax
invoice in the company's name and in the GST sales register as B2B; the guest
still pays; 'Bill to company' unchanged; the company not added to the list.

**Shipped.**
- `pages/BookingPage.tsx`: the Guest card opens with **Salutation** (the
  hotel's default still fills in) beside **Full name** (was "Guest or
  company"); Title left the "More about the guest" fold. Under the phone and
  email: **Company name, GSTIN, Company address**, all optional. A GSTIN is
  checked by `gstinProblem` (api/src/validate.ts - the one check, which already
  held GSTN's mod-36 check digit): said under the field once 15 characters are
  typed, and under the buttons. Sent as `guestCompany`.
- `api/.../book.ts`: `guestCompany` checked in `deskTerms` (above the first
  write) and kept on every room of the booking in its own statement.
  `groups.ts` passes it through.
- `api/.../desk.ts`: `PUT /:code/stays/:id/guest-company` - one stay's
  company changed after booking (reservation edit, `roleGate.ts`).
- Migration **247**: `reservations.guest_company_name / _gstin / _address`,
  the GSTIN's shape and the lengths as constraints (the check digit is the
  server's). Re-runnable.
- Finance, guests and front desk: see their changelogs (the invoice, Edit
  guest, the stay panel).

**Proved.** API `guestCompany.test.ts` 7/7; web `guestCompany.test.tsx` 3/3,
`editGuest.test.tsx` 2/2; reservations web 45/45 (13 files). Each guard taken
out and the test run: the booking's check (4 of 7 fail; a bad shape then
reaches the constraint as a 500), the stay route's check, the invoice
addressing, Bill to company's precedence, the gate rule (3 of 7 fail); the
screen's two checks (2 of 5 fail). All restored before commit.

**Left open.** Questions for the owner in the master's report (place of
supply, an invoice issued before the GSTIN, the guest profile remembering
the company, online check-in, the automatic send, a B2B column).

**Commits.** On the helper's branch.

---

## 2026-10-19 · Guest documents like the old system's (the owner's D27-344 to D27-348)

**Shipped** **A Special request box of its own** on New booking (D27-347), up to 500 characters, printed on the voucher; Notes say they are the hotel's own and never on the voucher (`pages/BookingPage.tsx`, `data/groups.ts`; `book.ts` and `groups.ts` on the server, migration 231). A booking site's or the CRS's request is copied into it as well as the notes (`channel.ts`). **Proved** `onePage.test.tsx` 17/17, `api/test/modules/reservations/newBooking.test.ts` 24/24. The root `CHANGELOG.md` has the whole entry and the gate numbers.

## 2026-10-15 · All bookings finds a room with a letter (the owner's D27-335) - RES-15

`pages/Reservations.tsx`: the room is lowered like the guest and reference before the search compares it. The whole change: inventory's `CHANGELOG.md`, 15 October.

## 2026-10-15 · New booking takes the advance before Check in now (the owner's D27-328 (3))

`pages/BookingPage.tsx` `submit`: the advance (finance's payment door, held as the guest's credit) is taken right after the booking call and BEFORE front desk's check-in; it was taken after, so with "Advance before check-in" on the check-in was refused and the booking left due in with the money paid. Test: `onePage.test.tsx` "is taken before Check in now checks the guest in" - the calls in order bookings, payments, check-in; seen failing on the old code (bookings, check-in, payments). Seen on screen (helper copy, 5EL, advance rule "The first night"): New booking, room 208, an advance of ₹5,000 by UPI, Check in now - "Checked in · In house, room 208 · Advance of ₹5,000.00 taken". `MODULE.md` says the order. Part of front desk's and finance's D27-328 entries.

## 2026-10-14 · No decision codes in the booking-site refusals (the owner's D27-319 (1))

`api/src/modules/reservations/channel.ts`, `cancelChannelBooking`: "A cancellation says why (111)." and "A booking from a site is cancelled under the site's policy (D17-44)." lose their codes; the sentences are otherwise unchanged (the codes stay in the comments). **Proved:** no test asserted the old words; `channelDoor.test.ts` and `channel-manager/suInbound.test.ts` re-run in the session's API run (see the front desk's entry for the numbers).

## 2026-10-12 · "Rates", not "the rate calendar" (the owner's D27-307 (4))

New booking with no price for a line: "No price for …. Set it on Rates, or type a rate on the line." (`pages/BookingPage.tsx`, found by the A17 video check); the server's own refusal (`api/.../book.ts`) "… has no price for …. Set it on Rates, or enter a rate for this booking." **Proved:** no test asserted the old words; on a scratch copy of the demo with the room types' prices taken off, the New booking page showed the line, and my API answered a booking with no rate with that sentence (nothing written).

## 2026-10-12 · Settle the master bill on the group's page (the owner's D27-305 (10))

The host's account on the group's page now says who it is billed to and carries finance's own Settle and "Issue tax invoice" (the routes and the dialogs are finance's; see its CHANGELOG). Opening the host account (`POST /groups/:id/master`) addresses it to the company the group is billed to - the group's own, else its lead room's, one booking having made every room - with `bill_to = 'company'`, as a function's bill is; GET `/groups/:id` adds the master's `company` and its standing `invoice`. The invoice is offered once every room has left and nothing is owed. **Proved:** `groupMasterBill.test.tsx` (6) and `api/test/modules/finance/masterBill.test.ts`; opened on the local demo (finance's entry of the same day).

## 2026-10-04 · A booking over its company's credit limit (the owner's D27-275 part 5)

`makeBooking` asks finance's `overCreditLimit` as its last refusal, for a booking naming a company: every room's nights at its rate with the room's GST, plus what the company owes now, against its limit. Refused with `needs: "credit-limit"`; `overLimitReason` from the owner, an administrator or the GM books it and records the allowance. Only the desk's booking names a company, so a channel's is never asked. New booking shows the sentence under the buttons, with "Allow, with reason" for the three (`keeper`). **Proved:** `api/test/modules/finance/creditLimit.test.ts` (refused, writing no guest; the GM's allow books); `overCreditLimit.test.tsx` (reception told who can; the GM's reason is sent), both failing with the page's branch broken.

## 2026-10-03 · A discount in rupees off each night; the promotions list moves to Money (the owner's D27-259 Q4) - the cash lane's

**Shipped:** `book.ts` takes `discount.amount` (₹ off each night) beside the percent, in its own blocks: by hand up to 10% of the night with a reason, more only through a named promotion, which may now be ₹ (migration 191: `reservations.discount_amount`, `room_promotions.amount`). `desk.ts`: GET room-promotions returns `amount`; its PUT went - the list is kept on Settings › Money › Discounts (finance's `/discounts`). New booking: "₹ off" beside "Up to 10%", the price preview takes it off, and the promotions keeper button and dialog went. The advance's "Paid by" is the hotel's own list without Bill to company (`payingWays`).
**Proved:** `newBooking.test.ts` - ₹500 off a ₹4,000 night by hand refused, ₹400 kept (3600, discount_amount 400), a ₹1,500 promotion gives 2500; the promotions cases now use POST /discounts.
## 2026-10-03 · New booking starts on the hotel's settings (the owner's D27-260)

Branch `settings/frontdesk-3oct`. The guarantee (Confirmed/Tentative) and bill-to start on the hotel's; the market segments are the hotel's own list; a field the hotel requires is said before Save and refused by `groups.ts` (the desk's route only, never a channel's). The cancel flows offer the hotel's ready reasons. Proved by front desk's `deskSettings` tests.

## 2026-10-03 · The desk may overbook, per hotel; "Prepaid on the booking site" (the owner's D27-243 3.2, D27-246)

Branch `settings/phase3-2oct`. **Shipped:** `makeBooking` refuses the desk's booking - a group's whole - past a full house when the hotel's "The desk may overbook" is off (187; on by default, as D17-43). New booking shows "Prepaid on the booking site" (on) when the source is a booking site and sends it; `book.ts` writes `reservations.prepaid_on_site`. New booking starts on the hotel's title, ID and way of paying an advance. **Proved:** front desk's `frontDeskRules.test.ts` 3.2 cases.

## 2026-10-02 · Who made a booking is written (RES-14, the owner's D27-239 8.2)

Branch `frontdesk/onepage-2oct`. **Shipped:** `book.ts` writes `created_by = app.current_user_id()` on every booking. **Proved:** front desk's `feesAndDayUse.test.ts` "records who made it".

## 2026-10-01 · New booking makes a day use, its price typed every time (the owner's D27-227, D27-229)

**Asked for:** through the master. Branch `fix/dayuse-booking-1oct` from cp6 5d049167, the booking and bill lane; migration 176 (front desk's Change dates).
**Shipped:** `book.ts` takes a departure ON the arrival day as a day use (015's `is_day_use`); only a departure before the arrival is refused, and the 90-night rule counts 0..90 for a day use. A day use's price is TYPED on every booking: refused "Type the day-use price." with none typed or a zero (a complimentary room aside) - never the night's tariff (`app.tariff_for` is not asked), never a zero; any role that books may type it, no override reason. The page (`BookingPage.tsx`): Departure may equal Arrival (a day use moves with its arrival day); the hint "Day use - in and out on 2 Oct 2026. Type the day's price; it is charged at check-in."; the tariff is never asked for a day use; Save holds with "Type the day-use price."; the line reads "₹1,500.00 for the day … · day use"; the summary "Nights: Day use" and the total is one day x rooms. The night stays for sale: no inventory or channel change (the owner).
**Proved:** web `onePage.test.tsx` "a day use" (fails on the old page); API front desk's `feesAndDayUse.test.ts` "a day use from New booking" (no price and a zero refused; saved as a day use at the typed price; amended keeping its price, refused as nights).

## 2026-09-30 · The cash advance hold goes (D27-200 item 6)

Branch `fix/booking-bill-30sep`, on the master's go once the Cash lane's 165 was in cp6. A receptionist's drawer now opens by itself on the first cash, so the hold of D27-193 (RES-12) is removed from `pages/BookingPage.tsx`: no drawer read, no sentence, no held buttons; finance's `getCashierDrawer` export went with it. **Proved:** onePage 14/14, the flipped case failing on the old page (the server says no drawer is open; the advance is taken and the page never asks). Screen: a ₹1,500 cash advance with no drawer open - "Advance of ₹1,500.00 taken" on the Booked card, "Received - Cash" on the Bill tab, and Cashiering showing the drawer open since 14:37 at a ₹0 float with the receipt in it.

## 2026-09-30 · "Rate includes GST" covers the list price, as a tick beside the rate (D27-199)

Branch `fix/booking-bill-30sep`, the booking and bill lane. **Shipped:** `api/src/modules/reservations/book.ts` - the split block moved to after the tariff branch, so with no rate typed the list price is the all-in figure too (₹3,699 = ₹3,522.86 + ₹176.14; `app.tariff_for` untouched; the gap refusal and the paisa rule as before). `pages/BookingPage.tsx` - the page splits the calendar's first-night price the same way and sends `rateIncludesGst` without a rate; the sliding Switch is the kit's Checkbox under the Rate field, whose column is wider so the tick sits on one line. **Proved (failing on the old code first):** inclusiveGst 6/6 (the list-price case), onePage 14/14. Screen, desktop and 390 px: ₹3,699 list with the tick reads ₹3,522.86 + ₹176.14, due ₹3,699.00; the booking kept 3,522.86.

## 2026-09-30 · Booking and bill: the owner's walk-through (D27-187, D27-193)

Branch `fix/booking-bill-30sep` (from cp6 c01b150), copy `.claude\worktrees\zealous-wu-560bed`, database `fidato_s44`, API 8901, web 5301. Lane session "Booking and bill fixes"; the master answered D27-193.
**Asked for:** D27-187 - three bugs reproduced first (new bookings missing from Arrivals, the advance not on the bill, no GST section); charges to come on the bill; Rate inclusive of GST per room line; Change rate before check-in; View voucher; Extras off the page; three small defects (the demo loader's teardown, `/stays/:bad-id/inclusions`, the Dashboard's `<div>` in `<p>`). D27-193: the demo on today; the early check-in warned and confirmed; the cash advance said before saving; GST folded into Company.
**Found (root causes, the owner's own rows on the master's `fidato`):** RES-11 (a 1 Oct booking on a demo pinned to 25 Aug: outside both Arrivals views); RES-12 (cash refused with no drawer ever opened, one amber line); RES-13 (the GST fold read-only, no demo company with a GSTIN); FD-22 (the same booking's check-in moved it to 25 Aug: 39 nights).
**Shipped:** `npm run demo` passes `--today` (`api/scripts/demoDate.ts`, load-demo and demo-history read every snapshot date through `shift`; a check refuses to commit when arrivals on the business date differ from the snapshot's on 25 Aug; the teardown deletes rows naming the hotel without a cascade first). The one page: the cash advance's reason under Advance with the buttons held; the company's GSTIN under the picker; the summary's "GST"; no Extras. View voucher on the Booked card and the panel's menu (`viewVoucher`, a tab opened inside the press). Front desk: the early check-in's confirm (FD-22), Change rate on the panel's menu, `/stays/:id/inclusions` 404 on a bad id (FD-21). Finance: charges to come on the bill; `ChangeRateDialog` and `getCashierDrawer` on the front door. Guest messages: `GET /stays/:id/voucher.pdf`. Admin: the GST and Extras switches left `SWITCHABLE` and the Settings card. Reports: REP-15.
**Proved:** each fix's test run on the old code first and seen failing: badStayId 3/3 failed then passed; reports 5/5; onePage 11/11 (3 new failed on the old page, View voucher's failed on the old card); viewVoucher 3/3 and roleGate 61/61; dayAndRoom 8/8 and earlyCheckIn 7/7 (each new one failed on the old code); changeRateBeforeArrival 2/2 (failed on the old menu); chargesToCome 1/1 (failed on the old bill); the loader check seen refusing (0 against 7). The API harness still loads 25 Aug (badStayId after the change). Screens at desktop and 390 px: the page's folds, the cash hold, the GSTIN line; the check-in's move sentence and a check-in confirmed end to end (arrival 2 Oct -> 30 Sep, the reason kept); Change rate before arrival (3,433.68 -> 3,200.00, nothing posted); charges to come (5 nights, 15,431.35, as the check-in quoted); View voucher (one tab at the PDF, checked in the page - the app's pane shows no tab a page opens itself).
**Then, D27-195 (the owner's answers):** Rate includes GST, a switch per room line, off by default: the typed figure is split by finance's `roomRateBeforeGst` (the slab on the pre-tax value, rounded a night as the audit rounds it; the nearest total not above the typed figure, "₹502.00 can't split exactly: the bill will say ₹501.99 a night."; the slab gap 7,875.01-8,850 refused in the owner's words, on the server and the page). `book.ts` keeps the rate before GST (the approved block after the rate line; the tariff branch untouched); `GET /tax/room/before-gst` shows it on the page. A rate changed before any night is charged keeps its reason in the notes ("Rate ₹3,433.68 → ₹3,200.00: why", finance's `changeStayRate`). Proved, each failing on the old code first: inclusiveGst 5/5 (4,000 exact; 7,875 at 5%, 7,875.01 and 8,850 refused, 8,850.01 at 18%; 502 → 501.99; a booking keeps 3,809.52 and adds back to 4,000.00; the gap writes nothing), rateBeforeArrival 1/1, onePage 13/13; roleGate and newBooking still pass (88/88). Screen: the five figures against the server at desktop and 390 px; a booking at ₹4,000 inclusive kept 3,809.52 and its voucher totals INR 4,000.00.
**Left open:** the demo's companies appear three times each (the contracts lane's).

## 2026-09-29 · One page for booking, a room and check-in: three buttons, the walk-in as the page, the sections in Settings (D27-158, D27-163; "Book this lead", D27-170)

Branch `frontdesk/one-page-29sep` (from cp6 7980862; cp6 59df358, round F, merged in), copy `.claude\worktrees\modest-wilson-2807a1`, database `fidato_s32`, API 8873, web 5273.
**Asked for:** D27-158 - one page with guest, dates, room type, rate, room (optional), ID and advance; "Save booking", "Save and assign room", "Check in now"; Company, GST, Extras and Notes folding open, each switched per hotel in Settings; the rule from now: two pages or three clicks. The owner's details, D27-163: GST is the chosen company's GSTIN, read-only; Extras are the stay's inclusions; one Notes box; the walk-in becomes this page (the single-lady tick with it; the booking's 10% rule in place of the below-rack reason; Walk-in pre-chosen only from an empty room); an advance at booking is held as credit; a picked room is kept on Save booking; the four switches start ON; the arriving booking's check-in becomes one page. The master: "Book this lead" (`?lead=`, D27-170), the Phone line.
**Shipped:** `pages/BookingPage.tsx` replaces `pages/NewBooking.tsx` at `/h/:code/book`. Every button uses a door that exists: the booking call; front desk's assign and check-in; finance's payment (heldAsCredit); front desk's inclusions. Each button greyed with its reason under it (Rule 6), including the server's phone and email rules (X-2) and "Pick a room." A refused later step leaves the booking standing and the Booked card says which step and why (`flows/BookedCard.tsx`). `?room=&date=`: tonight's is a walk-in (that room, the Walk-in source, Check in now filled); a later night's a booking of that room. `?lead=`: the lead's name, phone, source and campaign; a lead gone shows its sentence. Server: `POST /:code/bookings` takes `notes`, `isSingleLady` and `campaign` (book.ts, groups.ts; campaign by its own update, only when sent). Migration 159 puts the four sections among the module switches, on until turned off.
**Clicks (from the screen the job starts on; typing and list picks not counted):**
```
job                 before                                          after
a booking           New booking, Add, Confirm - 3, 1 page           New booking, Save booking - 2, 1 page
a room              at booking 0 extra; later 3 from Rooms          pick + Save and assign room - 2; later 3
check-in            Arrivals, row, Check in, Continue x4, Check in  Arrivals, row, Check in, Check in -
                    - 8, 7 views; book-and-check-in 9               3, 2 views; a new guest: 2, 1 page
walk-in             free room, Confirm and check in - 2, 1 dialog   free room, Check in now - 2, 1 page
```
**Found (and fixed before merge):** the first room's list read "clean" for room 302 while Check in now answered "awd is in this room" - it now says what check-in says (ff4c9e4).
**Proved:** web tests (this service, front desk, guests, admin, src/test): 152 passed, 1 failed - `migrationNumbers`, the 157-160 gap the provisional number left until the master renumbers it. `onePage.test.tsx` 8/8 (greyed reasons, the order of calls and a refused check-in, the advance, a lead and a gone lead, the walk-in with the tick, a later night); four rules broken on purpose each failed it. Before the master's stop, the API's `newBooking` + `moduleSwitches` on a scratch database: 40/40 with 159 (notes and the tick stored). On screen, fidato_s32, desktop and 390 px: a booking checked in to 307 with Aadhaar and a ₹1,000 advance (FH-5EL-2608-5032, read back from the database); a walk-in from free room 208 with the tick and the Walk-in source (FH-5EL-2608-5033); Notes switched off in Settings and gone from the page; no sideways scroll at 390 px.
**Proved after the master's go (release 1 checked):** API `reservations` (bookings, newBooking, channelDoor, cancelConfirmed, reservationInserts), `moduleSwitches`, `phonesAtEveryDoor`, `oneGuestOneRecord`, `bookingReference`: 9 files, 109 passed; the notes-and-tick assertion fails with the two fields dropped from groups.ts (1 failed, 19 passed) and passes restored. `db/tests/run.sh`: all 1263 assertions passed (admin 3/3, the four sections). cp6 7a554fa merged in: tsc clean, the same 152 passed / 1 failed (the migration gap).
**Since:** leads merged (cp6 b041b5c): the page reads leads' own `fetchLeadForBooking` and the stand-in `leadForBooking` is gone; the campaign is stored (leads' 161, reservations.campaign) and a campaign over the column's 200 characters is refused in words before any write, both in the API's newBooking test. `SendCheckInLink` is on the Booked card beside Send voucher since 30 September (7d3ff32; not once the guest is in house; onePage 8/8).
**Commits:** 0ba2f49, 999cf18, 68195e1, ff4c9e4, b2f789c, c65892b, 20336aa, c59ad92, 7c0373e.

---

## 2026-09-29 · Fix round F (QA leftovers, D27-149), part D: New booking says what it waits for; the group page's sentences; Void found; meal plans in code and words (QA BK-6, BK-7, BK-8, BK-10, RO-4; D27-164)

Branch `fix/leftovers-28sep` (cp6 7c52bb9, round D, merged in), copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:** New booking: "Still needed: …" under Confirm (BK-6); its meal plans "EP · Room only" … "AI · Everything charged to the room" (BK-7, D27-164); offered only with `reservation` create, the server's BOOK rule (RO-4). The group page: one whole footer sentence and no hanging "·" (BK-8). All bookings: voided bookings in "Cancelled, void & no-show", and search finds a phone by its digits (BK-10). BK-7's "Walk-In" beside "Walk-in" is a company row in QA's database, not code; not reproducible on fidato_s30. Wording only in NewBooking (D27-158).
**Proved:** web reservations tests passed; on screen "Still needed: the guest's name." and the new tab.

---

## 2026-09-28 · Fix round D: cancel a confirmed booking, the link, the dates (QA of 28 Sep)

**Asked for:** D27-116 - every BLOCKS WORK and WRONG RESULT of the QA's Bookings
table; the owner's answers of 28 September (round D, 1, 9-12).
**Shipped:** QA BK-1 - "Cancel this booking" on a confirmed booking, THIS ROOM
ONLY, under the terms frozen on it: nothing inside the free window or with no
terms, else the retention on the bill (misc, the room's slab, as the no-show's);
owner/admin/GM may waive it with the reason; a dryRun shows the figure first
(desk.ts cancelConfirmed, CancelConfirmedFlow). QA BK-2 - `send` takes any 2xx as
the yes, so the guest's page link shows. QA BK-3 - an arrival before the business
date is refused in makeBooking, below the repeat check. QA BK-4 - nationality is
an ISO country. QA BK-12 (D27-123) - migration 153, references take the business
month. X-2/X-3 - New booking refuses an impossible phone or email, 0 adults, -1
children.
**Proved:** api reservations/cancelConfirmed.test.ts 7 (all 7 fail on the old
route), newBooking.test.ts 20, bookingReference.test.ts 6 (2609 without 153, 3103
with); web cancelConfirmed.test.tsx 2, guestLink.test.ts 1. On screen (5263):
booked FH-5EL-2608-5031, the link shown, cancelled with ₹3,699 + 5% on its bill.
**Left open:** nothing of the Bookings table's blocking or wrong rows. Cosmetic
rows (BK-5..BK-11) wait for the pilot (D27-116).
**Commits:** 8919792, a6d510e (X-3 on New booking).

---

## 2026-09-27 · Cancel a booking waiting for the hotel (D27-64, RES-5)

**Asked for:** the owner, through the master: "Cancel it directly". Three
answers the same day, all as recommended: no charge (it was never
confirmed), every waiting room of the booking, and a short reason.

**Shipped** - `POST /:code/stays/:id/cancel` in `desk.ts`: refuses with no
reason and refuses a booking that is not waiting, both before the one write;
sets cancelled, when, by whom and why on every waiting room of the booking.
The gate: the same reservation-cancel grant as the void. "Cancel this
booking" replaces Void on a waiting booking's panel (`StayActions`), through
`CancelWaitingFlow`. No database function changed: 044 already counts no
cancelled booking and 073 already releases a cancelled booking's room.

**Proved** - `newBooking.test.ts` 15 of 15, two new: a waiting booking of two
rooms cancels whole, the grid gains both rooms back, nothing on either
folio, nothing owed by `app.guest_messages_due`, nothing sent, the reason
and the clerk kept; a confirmed booking refused and unchanged. Both refusals
broken on purpose and seen to fail. `cancelWaiting.test.tsx`: the button
sends the reason to that booking.

---

## 2026-09-27 · Phase 1: New booking records every field of the owner's screenshot (D27-33)

**Asked for:** the owner, "start Phase 1" - docs/PLATFORM-PLAN.md § 3's
"add" rows, in our layout. Eight answers from the owner the same day (all as
recommended): the walk-in's segments; both lists start empty; Mr, Ms, Mrs,
Dr or none; complimentary and the lists for owner, admin and GM; a Confirm
action for a waiting booking; the summary shows what the bill will carry;
typed rates unchanged. A ninth, later that day (asked for by the redesign
session): "Waiting for the hotel" is grey on the booking lists.

**Shipped** (details in MODULE.md, "Phase 1")
- Migration 146 (renumber at merge if Form III lands first).
- `book.ts`: Waiting, complimentary (refused for other roles), the discount
  (10% by hand with a reason, more by a promotion; lowers `agreed_rate`),
  company billed, title, nationality, address, expected check-out, sales
  person - every refusal above the first write.
- `desk.ts`: the two lists and Confirm. `groups.ts`: the answer carries each
  booking's id and its status.
- Guest messages: `POST /:code/stays/:id/confirmation` (Send voucher) and one
  turn per booking that the sweep's sender takes too, so a voucher never goes
  twice (D27-35).
- The screen, the Booked card, the list dialog; "Confirm the booking" on the
  stay panel; "Waiting for the hotel" in All bookings.

**Found** RES-4 (fixed), RES-5 and RES-6 (open), in DEFECTS.md.

**Proved** - `newBooking.test.ts` 13 of 13; guards broken on purpose and
seen to fail: the complimentary role check, the 10% cap (the CHECK then
refused it: 500), the sweep's "already sent", the voucher's second press and
the waiting refusal. The screen opened at 1280 and 375 wide as owner and
reception: booked with 10% off and room 307 assigned, the Booked card, a
waiting booking held and then confirmed from its panel, the sales-people
list saved; after the last cp6 merge, a waiting booking grey on the lists
and confirmed from the restyled panel. The full suite found two of mine,
RES-7 and RES-8, both fixed. Full gates on 40b2617 (cp6 de2e98e merged in),
1,159 s, every step exit 0: web types, API types, strip (145 files), web
710 of 710, API 1,585 of 1,585, database 1,195 assertions (new-booking 15)
on 146 migrations, all 146 re-runnable.

**Left open** - advance and tax exempt (the CA, O8); the registration card
(O7); contract rates (O11); the Sales/Marketing roles (Phase 4); RES-5,
RES-6; the master's requests in MODULE.md.

---

## 2026-09-26 · "Guest agreed to offers" on the booking form (D25-39)

**Asked for / Shipped:** the compliance lane (in full in the front desk's
changelog, 26 September). The booking form and `POST /bookings` send and
record `offersAgreed` (a yes against the phone and email) in place of
`noOffers`. **Proved:** `newBookingReturning.test.tsx`,
`oneGuestOneRecord.test.ts` (the booking's yes on the list).

---

## 2026-09-24 · A test for the lead button

**Asked for:** the master, through the front desk follow-ups session - the
one missing web test: the group panel's lead button sends the right request.

**Shipped** - `groupLead.test.tsx` (new): on a group of two rooms, the lead's
own button is disabled, and pressing the other's sends exactly one POST to
`/api/hotels/5EL/groups/grp-1/lead` with `{ reservationId: "res-b" }`. No
screen change.

**Proved** - passes; with `lead()` made to send the current lead's id it
fails ("res-a" where "res-b" was pressed).

---

## 2026-09-24 · The group's lead guest, chosen on the group's screen (D22-52)

**Asked for:** the owner's D22-52 - the lead is by default the room booked
first that still stands, and the desk can assign another. Started by a helper
on `guest-messaging/group-lead`, finished on `front-desk/finish-24sep`.

**Shipped** - `POST /:code/groups/:id/lead` (`groups.ts`): the room must be in
this group at this property and still stand, both refused above the one
write (MEMORY 243); mapped in `api/src/roleGate.ts` as a change to a booking
(`reservation: edit`). `GET /:code/groups/:id` answers `leadId` from
`app.group_lead`. The group panel has a "Lead guest" column: the lead's
button carries a flag, a cancelled room's is disabled, and a press says
"<guest> leads the group - The group's confirmation and its review request go
to them."

**Proved** - the route in `api/test/modules/reputation/reputation.test.ts`
(assign, refuse outside the group or cancelled, refuse a role that may not
change a booking). On screen: pressing Kavita Salunkhe's button in the demo's
Pancham Hall function moved the flag and `app.group_lead` answered
FH-2608-5010-303 (`.local/screenshots/2026-09-24-front-desk/05-group-lead-*`).

**Left open** - on a phone the rooms table slides sideways and "Lead guest"
is at its far right, beside "Host pays". **The owner, 24 September: keep it
for now**; the panel's phone layout goes with the design work. No web test
drives the lead button.

**Commits:** `8e3c1e2` (the helper's), merged in `891790f`.

---

## 2026-09-21 · A booking may be a returning guest's, and carries the two ticks

**Asked for:** the CRM chat's phase 1 (`docs/briefs/crm.md`, D21-20, D21-72,
D21-22); the whole entry is `src/modules/crm/CHANGELOG.md`.

**Shipped** - `book.ts`: `guestId` checked again by `app.use_returning_guest`
above the first write, the guest's own name in the answer, `whatsapp_agreed`
on every room; `groups.ts`: the three fields, and "no offers" recorded in the
booking's own transaction; `NewBooking.tsx`: the suggestion and the ticks.
The fingerprint (RES-3) is unchanged; a machine sends none of these.

**Proved** - `newBookingReturning.test.tsx` (what Confirm sends, what the
clerk is told); the API half in `oneGuestOneRecord.test.ts`. Gates in the CRM
entry.

**Commits:** branch `crm/phase-1`, `1d62c8d`.

---

## 2026-09-16 · RES-2 part 2 — the booking door takes its reference from app.next_reference

**Asked for:** the master chat, after merging RES-3, RES-1 and migration 092
into cp6 — replace the inline `'FH-' || to_char(now(),'DDMM')` reference SQL
in `groups.ts` with `select app.next_reference($1)`, in the same transaction
as the insert. Not front desk's `operations.ts`: front desk switches its own
door after its current job.

**Shipped** (branch `reservations/res-2-reference`, copy
`D:\fidato-reservations`, after `git merge cp6`)
- `api/src/modules/reservations/groups.ts` — every room's reference is
  `select app.next_reference($1)`, asked inside the booking's `withSession`
  transaction, just before that room's insert. `FH-<hotel code>-<YYMM>-<n>`,
  the month on the hotel's own clock, under the hotel's lock until commit.
  The RES-3 race comment updated: two copies no longer build one reference,
  but the walk-in door's inline copy still can collide with a booking.
- `api/test/modules/reservations/bookings.test.ts` — two RES-2 tests: every
  room of a three-room booking is `FH-5EL-<YYMM>-<n>` with consecutive
  numbers; two different bookings held and released at the same moment both
  land, four different references. The hold-and-release machinery RES-3's
  race test had inline is now one helper, `heldTogether`, used by both.
- `DEFECTS.md` (RES-2: part 1 the master's, part 2 done, the walk-in door
  open), `MODULE.md` (open items).

**Found**
- Nothing in `src/` parses a reference: the other `FH-` strings are demo
  fixtures, a placeholder and the design-system page.
- **Two slips of mine in the proof, neither committed.** (1) A shell step
  turned `\\d` into `\d` inside a template literal, which JavaScript reads as
  `d` — the format test failed on a correct reference. `String.raw` now. (2)
  The break script put the old SQL back with `String.replace` and a STRING
  replacement, in which `$'` means "the rest of the input" — and the old SQL
  contains `'[0-9]+$'`. The run said "no tests": the file had been corrupted
  and nothing ran. My output filter had hidden the load error. A function
  replacement, a type check of the broken file first, and the proof re-run.

**Proved**
- `npm test -- modules/reservations` — **17 passed**, exit 0.
- Broken on purpose (the pre-092 SQL put back, type-checked clean): the
  format test failed on `FH-1609-5050` — the 16th of September — and the
  same-moment test failed with a 500 on
  `reservations_hotel_id_reference_key`. Restored, and the file compared
  byte for byte with the good copy.
- `npx tsc -b --force` — clean. `npx vitest run` — **236 passed**, 23 files,
  exit 0.
- `cd api; npm test` — **425 passed**, 34 files, exit 0.
- Not run: `db/tests` — this change has no SQL; 092 is the master's and was
  gated there.

**Left open**
- **The walk-in door** (`front-desk/operations.ts`) still makes references
  inline, with no lock, in the old `FH-YYMM-n` shape — front desk's to switch.
  Until then a walk-in and a booking at the same moment can still collide
  (a 500, nothing kept).

**Commits:** the commit that carries this entry.

---

## 2026-09-16 · RES-3 and RES-1 — the booking door a channel manager can use

**Asked for:** the owner, 16 September — RES-3, then RES-1, because the
channel manager (SU) is waiting on them. Migration 091 is this service's;
092 and 093 are the master's. For RES-1, copy the walk-in route's fix (root
MEMORY 243) without touching front desk's folder. RES-2 not started: the
master is building the shared reference generator (092), and both doors
switch to `FH-<hotel code>-YYMM-<number>` when the master says it is ready.

**Shipped — RES-3** (branch `reservations/res-3-res-1`, copy
`D:\fidato-reservations`)
- `db/migrations/091_booking_external_ref.sql` — `reservations.ota_line` and
  `ota_fingerprint` beside 005's dormant `ota_reference`; a partial unique
  index on (hotel, booking source, reference, line); a CHECK that a line
  number never stands without its reference, channel and fingerprint.
- `api/src/modules/reservations/groups.ts` — `POST /:code/bookings` takes
  `externalRef`. A repeat is looked up before any write: same details →
  `200` with the first answer and `duplicate: true`; different details →
  `409` naming the references on file. Two copies at once: the loser's unique
  violation is answered as the repeat. The desk sends no `externalRef` and
  nothing changes for it.
- `api/test/modules/reservations/bookings.test.ts` (new) and
  `db/tests/modules/reservations.sql` (new).
- `MODULE.md`, `DEFECTS.md` — RES-3 moved to Fixed, with what was done.

**Found**
- **The first race test did not race.** With the race handling deleted it
  still passed: fired with a bare `Promise.all`, the two copies never
  overlapped (most likely the second was still opening its connection). The
  test now locks `reservation_groups`, waits until both copies are held at
  the group insert, and releases them together.
- **And then its poll could not see them.** Inside a transaction,
  `pg_stat_activity` answers from a snapshot taken at the first read, so the
  gate's loop counted 0 waiting while both sat at the lock in plain view from
  another connection. `pg_stat_clear_snapshot()` before each read. I had
  first blamed the slow disk and written that into a comment; corrected
  before any commit.
- **A chained break-and-restore command hung**, and left the deliberate break
  (the race catch removed) in `groups.ts` until I stopped it and restored the
  file. Found by checking the file before anything else; nothing was
  committed from it. Breaks now run one per command.
- **The machine's Postgres is saturated by the parallel lanes.** Nine lanes'
  databases on one server; a checkpoint's sync took 557 seconds
  (4,119 files), and every `create database` / `drop database` — which every
  API and database gate run does — queued behind it for minutes. Not a code
  fault; it makes every lane's gates slow and can make a pool connection time
  out. For the master.

**Proved — RES-3**
- `bash db/tests/run.sh` — **636 assertions passed**, exit 0 (622 + 14 new).
  With the index made non-unique: 2 failed, exit 1.
- `bash db/tests/rerun.sh` — **91 migrations re-runnable**, exit 0.
- Before any change, in this copy: `cd api; npm test` — 370 passed, 29 files,
  exit 0.
- `cd api; npm test -- modules/reservations` — **10 passed** (8 new + the 2
  channel-guard tests), exit 0; tsc clean.
- Broken on purpose, `bookings.test.ts`: rooms not stamped with the reference
  → 5 of 8 failed; the early "already received?" check skipped → the
  switched-off test failed; the race handling removed → the held-race test
  failed with a 500 (and passes with it).

**Shipped — RES-1**
- `api/src/modules/reservations/groups.ts` — the walk-in route's shape (root
  MEMORY 243): the transaction checks the repeat, the channel, and every
  line's room type, fit and price into a plan, and only then writes the
  guest, the group, the rooms and their folios. A marked line —
  *"Nothing below this line refuses"* — divides the two.
- `bookings.test.ts` — five RES-1 tests: each refusal on a booking's SECOND
  line, then the database counted (guests, bookings, groups by name as well,
  folios) — nothing; and the same booking put right goes through whole.
- `DEFECTS.md` (RES-1 to Fixed), `MODULE.md` (the rule, the open items).

**Found — RES-1, reproduced for the first time.** Against the unfixed route
all four refusals answered `409` and kept the guest; the unpriced line, the
room type not here and the party too large each also kept **the first line's
two rooms, confirmed**. Until today RES-1 had only been read.

**Proved — at the end, in this copy**
- `npx tsc -b --force` — clean, exit 0. `cd api; npx tsc --noEmit` — clean.
- `npx vitest run` — **212 passed**, 19 files, exit 0 (no web file changed).
- `cd api; npm test` — **383 passed**, 30 files, exit 0 (370 before + 13).
- `bash db/tests/run.sh` — 636 passed, exit 0 (run after 091; RES-1 changed
  no SQL). `bash db/tests/rerun.sh` — 91 re-runnable, exit 0.
- `npm run build` — built, "✓ no test sign-in in dist", exit 0.
- RES-1's four refusal tests failed on the unfixed route (4 failed, 9 passed)
  and pass with the fix (15 of 15 in `modules/reservations`).

**Left open**
- **RES-2** — not started, as instructed. Both doors switch to the master's
  generator (092) and `FH-<hotel code>-YYMM-<number>` when the master says it
  is ready. Until then two bookings in the same moment can still collide on a
  reference: a 500, nothing kept (RES-1 made that clean).
- **Not in RES-3, and in the same step of the integration plan (1.3):** no
  `channelCode` (PMS-8), the D10 rules for machine callers (stop-sell,
  minimum nights, a price of 0 refused unless complimentary — PMS-6, PMS-7),
  and no ids in the answer (PMS-11). None was asked for here.
- **Nobody can knock on this door as a machine yet**: there is no
  integration key (plan step 1.1), and the server checks no role on writes
  (PMS-2).
- **The desk form sends no key.** A clerk's double-press still makes two
  bookings, as before — though the form greys its button while sending
  (`disabled={saving || …}`, read in `pages/NewBooking.tsx`, not tried).
- The offline zeros and the two search boxes on All bookings (the brief's
  first two items) — paused for this, not started.
- **For the master** (project lessons, not this service's): the local
  Postgres saturated by nine lanes; `db/migrate.sh --with-dev-identities` on
  a fresh database printed a green ✓ under a psql ERROR ("expected 3 staff …
  found 0") and exited 0 — the dev identities need the suite's staff, which a
  lane database built by the brief's command does not have; and
  `pg_stat_activity` is a snapshot inside a transaction.

**Commits:** `2c3c879` (RES-3), and the RES-1 commit that carries this entry.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner, 15 September — one folder per hotel service, so
one agent can be given one service and several can work at once
(`docs/SERVICE-FOLDERS-PLAN.md`).

**Shipped**
- Step 3 (`e9dd6b1`): the menu entries in `nav.ts`, the screen addresses in
  `routes.tsx`, the front door `index.ts` and a stub `MODULE.md`; on the
  server, `api/src/modules/reservations/index.ts`, at first mounting
  `api/src/routes/groups.ts`.
- Step 4a (`23cd2e4`): the groups reads came out of `stays.ts` into
  `groups.ts`, in place.
- Step 4 (`51a48c9`), moved into this folder:
  - pages — `GroupPanel.tsx`, `Groups.tsx`, `NewBooking.tsx`,
    `Reservations.tsx` (from `src/pages/`)
  - flow — `GroupRoomsPanel.tsx` (from `src/components/flows/`)
  - data — `groups.ts` (from `src/data/repositories/`)
  - the door gained what front desk uses.
- Step 5, the server (`3424882`): `groups.ts` moved to
  `api/src/modules/reservations/`, and `reservationInserts.test.ts` to
  `api/test/modules/reservations/`.
- This brief (`MODULE.md`), this log and `DEFECTS.md`, written from the code
  at `c804aa2`.

**Found**
- RES-1 (this folder's `DEFECTS.md`): `POST /:code/bookings` writes the guest,
  and for several rooms the group, before four of its refusals — defect
  243's shape in the booking door. Read in the code while writing the
  brief; not reproduced, not fixed.

**Proved**
- The move commits report web types clean and 204 web tests.
- For the brief, at `c804aa2`: `npx vitest run src/test/boundaries.test.ts`
  — 4 passed, exit code 0. The whole web suite in this worktree, which has
  no copy of the untracked root `.env`: 173 of 204, exit code 1 (19 failures
  in `src/App.test.tsx`, 10 in front desk's, 2 in reports'); with
  `VITE_ALLOW_DEV_AUTH=1` and `VITE_DEMO_MODE=1` set, 200 of 204 (the 4 left
  in `src/App.test.tsx`, not investigated). This change is Markdown only.

**Left open**
- RES-1.
- The groups list, `GET /:code/groups`, stayed in front desk's `stays.ts`
  through the split; whether it should move here is not settled.

**Commits:** `e9dd6b1`, `23cd2e4`, `51a48c9`, `3424882`, and the commit that
adds this file.

---

## Before the move — entries in the root CHANGELOG.md

Read them there. Date · title:

- 2026-09-15 (plan) · One folder per service
- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (step 3) · A menu for each person, and the search it depends on
- 2026-09-15 (step 2) · One main action per screen
- 2026-09-14 · The walk-in bug, n8n webhooks, the stay panel, test sign-ins, and staff-first phase 1

Before 8 September the root file records nothing: `git log` and
`PROGRESS.md` are the record for that time (the root file's own note).
