# Front desk — changelog

This service's own log, newest first. One entry per working session, in the
same shape as the root `CHANGELOG.md` ("How to write an entry"): **Asked
for · Shipped · Found · Proved · Left open · Commits** — numbers you ran,
not numbers you remember. Work that spans several services, or the whole
project, still goes in the root `CHANGELOG.md`.

---

## 2026-12-22 · Drag on the Calendar, a switch per hotel, off (D22D-2, migration 346; lane cal-drag, branch `lane/cal-drag`)

**Asked for:** the owner's D22D-2 (the Yanolja audit's gap 2): drag across empty nights for a new booking, a bar to another room to move it, a bar's end for the departure - each only opening the existing dialog, filled in; nothing saved by a drop; "Add all the options, but don't make it default right now. Don't break the current system."
**Shipped:** `flows/calendarDrag.ts` (pointer events, no package): `dropOutcome` decides what a drop opens or refuses; `useCalendarDrag` attaches nothing with the switch off. StayView: cells carry `data-night` and the bars their pointer-down and an end handle only when on; a drop opens Quick booking (`open({ room, date, to })`), `MoveRoomFlow` (`initialRoom`; its night is the booking's own, as from the menu - never the column grabbed) or `AmendStayFlow` (`initialDeparture`). Refusals in one line: checked out, cancelled or void, no show; a move the menu refuses, in the menu's words (`moveRefusal`, now one copy for StayActions and the drag). Mouse after 4 px, touch after a 450 ms press (a quick swipe still scrolls), Escape cancels and swallows the release's click, the chart scrolls at its edges on a 30 ms interval. Cells for `reservation: create`, bars for `reservation: edit`; no new endpoint, the dialogs' own gates. The switch: `hotels.calendar_drag` (346, off, a test hotel copies it), `PATCH /:code/desk-settings` `calendarDrag` (SETUP_CHANGE, as day use), `/api/hotels` `deskRules.calendarDrag`, Settings › Front desk rules › The Calendar. Outside this service: reservations' `QuickStart.to` (its own commit), core `src/lib/api.ts` (one type line) and `api/src/routes/hotels.ts` (the read, three lines).
**Found and fixed on screen:** FD-38 (the bar's tip hid the target row on a long press; the edge scroll did nothing on animation frames in a background page; Escape then letting go on the first night opened New booking).
**Proved:** see the lane report `.local/lanes/cal-drag-report.md` for every number; web `calendarDrag.test.tsx` 12/12 and `quickBooking.test.tsx` 13/13; API deskSettings + frontDeskRules + feesAndDayUse 38/38; `db/tests/run.sh` all 2441 (drag on the calendar 5/5); `rerun.sh` all 346 re-runnable. Seen failing: 8 of the 11 drag tests and the Quick booking test with the screens at cp6; the switch, refusal and permission tests under three mutations; Escape and edge scroll under two more; the API switch test with the routes at cp6.
**Left open:** the questions in the lane report (a real phone's touch drag; group master bars; the Quick booking change belongs to reservations).

## 2026-12-18 · The check-in's ID step follows the hotel's new guest ID rules (D18-2, migration 344)

**Asked for:** the owner's D18-2: the new guest ID rules behind one per-hotel setting, off.
**Shipped:** the check-in asks `app.new_guest_id_rules_on` before refusing an Aadhaar by photo (validate.ts `idAtCheckInProblem`'s `newRules`, K-7) and passes the hotel to `saveIdentity` (an Aadhaar's last four only with the rules on); CheckInFlow passes `deskRules.newGuestIdRules` to `guestIdState`. `/api/hotels`' `deskRules.newGuestIdRules`. Off, as at release 44.
**Proved:** see online-checkin's entry of today (idScanCheckIn and deskChecks with the rules switched on in their setup; deskSettings' off half seen failing on the old code).

## 2026-12-14 · Holidays carry an uplift % for the suggested rates (D14-30 RM-1, migration 340; lane staff-barcode-holiday, branch `worktree-agent-ae05b26bb5b6db0f4`)

**Asked for:** RM-1: one % per holiday, the GM's, blank = none, where holidays are kept.
**Shipped:** `hotel_holidays.uplift_pct` (340; null or 0.01 to 100, a check). `lists.ts`: `GET` returns `upliftPct`; `POST` takes it; `PATCH /:code/holidays/:id` changes it alone (null takes it off); refused in words outside the range: "An uplift is a % from 0.01 to 100, or blank for none." roleGate: the PATCH is `SETUP_CHANGE`, as POST and DELETE (a line in the shared `api/src/roleGate.ts`). `settings/ListPages.tsx` Holidays: an "Uplift %" box beside the name on Add, and a box on each holiday's line saved when you click away; blank shows "-". The page's note no longer says "No price reads them". Manual A17.10 (picture A17-32 retaken with the uplift box and five arrows) and A15.3.
**Found and fixed on screen:** a % refused on a line (0) left "0" in the box while 20 stayed saved; the box now goes back to what is saved (web test; it failed without the fix, "expected '0' to be ''").
**Proved:** API, the six touched files on a scratch database: 136/136 (staffRecord 13, barcodes 5, engine 12, suggestions 16, deskSettings 10, roleGate 80); web staffRecord + deskSettings + manual 12/12; `bash db/tests/run.sh` from zero: all 2403 assertions; `npx tsc -b --force` and api `tsc --noEmit` clean. On screen: Christmas added with 20%, shown on its line; 0 refused with "Not changed". API `deskSettings.test.ts` (blank unless typed; 0, -5, 101 and "20" refused; 12.5 set and taken off; the database refuses 0); web `deskSettings.test.tsx` (typed on a line, blank on Add). Guards seen failing: the server's check taken out, "0: expected 500 to be 409"; the line's save taken out, "expected setHolidayUplift to be called".
**Left open:** none.

## 2026-12-14 · A day use at its hour is not early; an unnamed group room's organiser (lane bookings-answers, D14-30: DU-1, GB-3)

**Asked for:** the owner's D14-30 "as recommended": DU-1, a day use checked in at or after its booked From is never treated as an early check-in (no fee); GB-3, an unnamed group room's stay shows the organiser's phone as its contact.
**Shipped:**
- DU-1 (FD-37): `operations.ts` POST `/stays/:id/check-in`: early = `app.arrival_is_early` and not (a day use whose `check_in` + `expected_arrival` has come on the hotel's clock). `GET /early-arrival?from=HH:MM` (a valid time only) answers the screens the same way; `earlyArrival(hotelId, dayUseFrom)`; `CheckInFlow` sends the stay's `dayUse.from`, reservations' New booking its typed From.
- GB-3: `stays.ts` SELECT reads `organiser_phone` for a room `awaiting_name`; the stay carries `organiser: { phone }` (under the key "phone", so the gate withholds it as the guest's phone); `StayDrawer`'s header shows "Organiser 91234 56789" (a tel link) where a guest's phone would be. Named, it goes.
**Proved:** api `feesAndDayUse.test.ts` DU-1 (no From: refused for a reason; From 00:00: checked in, no early fee, no early record; `/early-arrival` true, `?from=00:00` false, `?from=99:99` true) and `groupBooking.test.ts` GB-3; web `earlyCheckIn.test.tsx` (a day use asks with its From, no reason box) and `stayPanelDue.test.tsx` (the header). Each seen failing with the fault put back.
**Left open:** nothing of these.
**Commits:** branch worktree-agent-a7ed16bc309c793c4.

---

## 2026-12-11 · Amenities given on the stay panel (lane REP3, release 44)

**Asked for:** the master, release 44 lane REP3: a short read-only list of the room amenities given on the stay.

**Shipped:** `GET /stays/:id/amenities` (`api/src/modules/front-desk/stayExtras.ts`, read rule STAYS in `roleGate.ts`): the date, item, unit and how many from the stay's `amenity` store documents (migration 326), summed per day and item, an undone one left out, and NO cost. The stay panel's Stay tab shows "Amenities given" under the companions (`flows/StayDrawer.tsx`, `AmenitiesGiven`), only when there are any.

**Decided under D27-396:** nothing at all is drawn when the list fails to load: it is a note about the stay, and an error box in the panel would weigh more than the list.

**Proved:** `api/test/modules/front-desk/stayAmenities.test.ts` (reception reads 2 piece of soap after housekeeping gives it, never a value; gone after the Store undoes it; a bad id is no such stay).

## 2026-12-11 · A guest added mid-stay, and each night's price on the stay panel (lane STAY, release 42, migration 313)

**Asked for:** P1 for Hill Top (lane STAY item 2): adding an adult or a child to a checked-in stay adds the extra-adult or extra-child add-on to the REMAINING nights, by the desk, no GM; removing takes it off the remaining nights; past nights never change; each night's line shows it.
**Shipped:**
- `amendBooking` (PATCH `/stays/:id`) asks night-audit's `planNightPrices` BEFORE `app.amend_stay` writes, and keeps the result after it (`keepNightPrices`): every night no room line pays for yet gains or loses the calendar's add-on for the new party on that night (tariff_for new minus old, contract's under a contract), on top of its kept price, so the room's discount stays; new nights take their price (reservations' entry). A night with no add-on price refuses, naming it: "No price for the extra child on 27 August 2026. Set it on Rates first, or ask the GM to change the rate." Nothing written on a refusal.
- `GET /stays/:id/nights` (roleGate: STAYS): each night, its price before GST, whether it is charged.
- Stay panel: "Per night" while every night is the same; else "Each night", two columns wide, "Sat 12 Dec ₹4,499", "charged" beside a night already charged. Change dates or guests: the "₹11,097 of room charges at ₹3,699 a night" line went (wrong once nights differ); the note says how nights are priced.
- Decided under D27-396: the add-on is the calendar's list price, before GST and not discounted (the discount was on the room); the same rule applies to a booking still to arrive (all its nights are "remaining").
**Proved:** api `eachNight.test.ts` (Reception adds an adult: 26th charged ₹2,000 unchanged, 27th ₹2,500, 28th ₹3,500; a child with no price refused; the adult taken off after the 27th was charged: 28th back to ₹3,000, the audit posts 2,000 / 2,500 / 3,000). Opened as Reception (r42stay): Priya Kulkarni, checked in to 301, 3 adults saved; Each night read Fri 11 Dec ₹3,699 charged, Sat 12 Dec ₹5,099, Sun 13 Dec ₹4,299.
**Left open:** the panel's foot "Due" and the Bill tab's "Charges to come" are finance's and still use one rate x nights (showed ₹11,651.85 for that stay).
**Commits:** branch r42/stay.

---

## 2026-12-08 · A group room with no guest's name is named at check-in (lane GB, D8-3, migration 308)

**Asked for:** the owner's D8-3: the real name and ID before an unnamed group room checks in. Full entry: reservations' CHANGELOG of today.
**Shipped:** `operations.ts` POST `/stays/:id/check-in` refuses `awaiting_name` before any write: "This group room has no guest's name yet. Type the guest's name first." (308's constraint holds every other way in). GET `/express-check-in` answers `awaitingName`. `CheckInFlow`: for such a room, **Guest's name** (required) and **Phone** (optional) first; Check in saves them through reservations' rooming list PUT (`saveRoomingList`, now on reservations' front door), then checks in as before, the ID asked as always. New optional props `open`, `onOpenChange`, `step`: opened from outside with no trigger, "Room 2 of 5" in its description - the group page's Check in uses them.
**Proved:** api `groupBooking.test.ts` (the refusal, `awaitingName`), `expressCheckIn`, `deskChecks`, `firstNight`, `idScanCheckIn`; web front desk's check-in tests unchanged and passing, `groupPage.test.tsx` (the name asked first). Screen: the group page's Check in, the second room asked its name.
**Commits:** branch worktree-agent-ae0783f7691fe38bd.

---

## 2026-12-07 · Day use as each hotel's option, with its hours (lane DU, migration 301)

**Asked for:** the owner's D7-1: day use per hotel, OFF unless switched on; its price stays typed on each booking (no slabs, no default); booked from/to times, the real in/out, hours stayed, and a Day use report.

**Shipped:**
- 301: `hotels.day_use_on` (default off; a test hotel copies it); check `reservations_day_use_hours` (a day use's leaving hour after its coming hour, NOT VALID so old rows stand).
- The booked hours ARE `expected_arrival` (064) and `expected_departure` (146): New booking already wrote them; a second pair of columns would be a second answer. Under D27-396 - the brief said new columns on `reservations`; the master or the owner may overrule.
- `makeBooking` (reservations/book.ts, every caller: desk, CRS, API): a day use is refused where the switch is off ("Day use is off at this hotel. Settings > Front desk switches it on."), without both hours, with an hour not HH:MM, or with To not after From. Exported `dayUseHoursProblem`.
- Settings › Front desk rules: a "Day use" card, "Day use bookings" switch (`PATCH desk-settings {dayUseOn}`; `GET /api/hotels` deskRules.dayUseOn).
- New booking (reservations): "Booked for: Nights / Day use" only where on; a day use has Date, From, To (required), the hint "In and out the same day..."; the Booking details' expected check-in/out are hidden for a day use (they are From/To). Off: the departure's min is the day after; a same-day departure typed in is named under the buttons.
- `GET /stays`, `/stays/:id`: a day use carries `dayUse {from, to, inAt, outAt}` (the audit trail's check-in/out, asked of day uses only). The stay panel's Stay group has "Hours": "Booked 11:00–17:30 · in since 11:32", "· stayed 5 h 40 min", "Booked -" for an old one. The Calendar bar's hover says the same (`data/dayUse.ts`).
- Reports › Day use (`/reports/day-use`, see reports' CHANGELOG).

**Found:** a day use booked from 11:00 at a hotel whose rooms are ready from 14:00 is asked "Why the room is being given early" at check-in, and where the hotel charges an early check-in fee it would be charged it (220 made a day use never late, nothing made it never early). Not changed: money, the owner's question.

**Proved:** api `feesAndDayUse.test.ts` (16: switch off refused; hours missing, one, reversed, equal, "9:00"; the hours kept and the DB check refusing a reversed update; the switch saved, 409 on a non-boolean, read by /api/hotels; the stay's dayUse before and after the trail's in/out; an ordinary stay has none; the report's row 5.67 h at ₹1,200 and its totals), `deskSettings.test.ts` (9, dayUseOn false to begin), `contracts.test.ts` (9), `reportFiles.test.ts` (15), `reports/reports.test.ts`: 5 files, 80 passed. With the four faults put back (switch check, hours check, hours ÷60,000, the 301 check commented out) 4 failed, 12 passed. Web: `front-desk/dayUse.test.ts` (2), `deskSettings.test.tsx`, `reservations/onePage.test.tsx` (day use on: From/To, the reversed-hours sentence, the body sends expectedArrival/Departure; off: no tab, departure min the day after, the sentence), `contractPrice.test.tsx`, `reports/reports.test.tsx`, `test/manual.test.ts`: 6 files, 50 passed; with the web faults (always on, no hours check, minutes ÷3,600,000) 4 failed. Neighbours: navigation, calendarKey, stayPanelCrs, stayPanelDue, wave3Front, listExport, voids: 7 files, 55 passed. `tsc -b --force` and `api tsc --noEmit` clean. Screens opened on my own servers (API 8795, web 5195, database fidato_du): Front desk rules (off, switched on, saved), New booking (off: no choice, min the day after; on: Day use, From 17:00 To 11:00 named, saved 11:00–17:30 at ₹1,500), the stay panel before and after check-in, the old demo day use ("Booked - · in since 10:57"), the Calendar bar's hover, Reports › Day use and All reports; the .xlsx and .pdf downloaded (200).

**Left open:** the early check-in question above; a hotel booking day uses today loses the choice at release until it is switched on (D7-1) - switch them on first; the stay panel still says "Per night" beside a day use's price; key cards still refuse a day use ("no time a day use ends") though it now has a To. Pictures: A17-39 to retake; new ones for A2 (Day use chosen) and A11 (the Day use report).

**Commits:** branch worktree-agent-a7354637f11aafd02.

---

## 2026-12-03 · The registration card exactly like eZee's (lane GR, no migration)

**Asked for:** the owner sent eZee's printed Guest Registration Card: "modify the booking registration card like this".

**Shipped:** `RegistrationCardSheet` in eZee's order and labels: the hotel's address in lines (town, state, pincode once) with URL / Email / Phone on the right; Name | GR Card No. | Folio No. | Res. No.; Address in lines beside Arrival Date, Room ("202 - Superior"), Departure Date, Adults, Children; E-Mail; Mobile | Tariff (amount and the meal plan in the desk's words, `MEAL_PLAN_CHOICES`); Direct Billing Company (GSTIN under the name, a Voucher No. line to write on) and Travel Agent with Voucher No., each with E-Mail and Phone; Identity "Aadhaar - XXXX XXXX 5674" | Nationality; other adults (D27-382); Arrival From | Next Destination; Remark; the house policies as Notice; Guest Signature; the offers box; Printed On. API `GET /stays/:id/registration-card` adds `folioNo` (invoices.ts billNo of the guest's own bill), `printedAt` and `hotel.pincode` on the hotel's clock, and sends arrival/departure as eZee prints them (`DD/MM/YYYY HH12:MI:SS AM` once it happened, else the booked day). Settings › Documents' sample follows. Still one A4 page with a long address and 3 companions (259 mm of 265).

**Proved:** web `registrationCard.test.tsx` (12), `admin/documents.test.tsx`, `finance/printPage.test.tsx` (36 in all); api `registrationCard.test.ts` + `guests/companions.test.ts` (23, incl. Folio No., check-in moment vs booked day, Printed On, another hotel's stay refused 404); web and api tsc; manual build + `manual.test.ts`.

**Left open:** no Fax, no company/agent country, no company voucher and no Place/City/State for Arrival From / Next Destination are stored, so none is printed; the guest has one number, printed as Mobile. Picture A3-P1 is stale.

---

## 2026-12-03 · Bill to company on a booking; the stay carries its way (lane BT, migration 292)

**Shipped:** More options › Bill to company on a booking still to arrive (grey once arrived, with the sentence; hidden with the Company section off). `stays.ts`: each stay carries `btc` (way, company id and name) for the Bill tab's line.

---

## 2026-12-03 · The invoice's copies moved to Documents (lane EQ, migration 291)

**Shipped:** Front desk rules keeps what check-out does with the tax invoice; how many copies it prints is on Settings › Documents. The rules card's starting value is 1 copy. **Proved:** api deskSettings.test.ts (1 to start, changed to 2 and back).

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Arrivals and In house: the view switch's counts come from `Segmented`'s own `count` (the local `Count` is gone; a count not read yet is a "-"). Walk-ins: New walk-in in the `primary` slot. The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

---

## 2026-12-03 · Phone fit: the stay lists' search row (lane R32)

**Asked for:** the owner, 2 December: "The mobile version is not translating."
**Found:** on Arrivals, In house, Walk-ins and Folios at 375px the search box shared its row with PDF, Excel and the count, was 95px wide and read "Guest,".
**Shipped:** `components/StayTable.tsx`: below 640px the row wraps and the search takes the whole first line.
**Proved:** `front-desk.test.tsx` (16) and `wave3Front.test.tsx` pass; Arrivals at 375x812 (`.local/shots/arrivals-*.png` in the lane copy).
**Left open:** nothing.

## 2026-12-02 · The check-in's ID: Photo or scan, or the number (lane V)

**Shipped:** the check-in's ID offers "Photo or scan" (first where the hotel keeps ID photos) or "Type the number" for an Indian guest; the booker's photo or scan kept on the stay stands in for the number (the server's `express-check-in` answer says `idPhoto`). A foreign guest's numbers stay typed, their scan beside them. The server's check-in refuses by `idAtCheckInProblem` (api/src/validate.ts), the screen's rule, and notes "ID by photo or scan - <type>" on the stay. **Proved:** `idScanCheckIn.test.tsx` (5), `api/test/idScanCheckIn.test.ts` (6), `deskChecks`/`identity` API tests. **Commits:** branch dec02/id-scans.

---

---

## 2026-12-02 · Record only on the stay panel (lane X, migration 288)

**Asked for:** the owner, 2 December: a booking saved only to record it shows so, and can be changed later.
**Shipped:** the booking's panel shows "Record only — nothing is sent" and, for whoever may change a booking, the tick "Send nothing to the guest (record only)" (`POST /stays/:id/record-only`, CHANGE_BOOKING; every room of the group follows). `guest-marks` answers `recordOnly`.
**Proved:** `api/test/modules/guest-messaging/demoAndRecordOnly.test.ts` (the group follows the tick).
**Commits:** branch dec02/demo-messages.

## 2026-12-02 · The registration card: Company and GSTIN always, room to sign, prints in the Fidato Printer app (lane W)

**Asked for:** the owner, 2 December (A4, print in the app, signature space, company and GSTIN blank when none).
**Shipped:** the card's route (`operations.ts`) sends the booking's company with its GSTIN: the corporate account, else the company the guest typed on the booking (D27-371). The card prints **Company** and **GSTIN** always, side by side (blank dotted lines when none; no GSTIN on a test hotel's card); the signature sits beside the box for no offers, so the card stays one page (273 mm before, 241 mm after, on 5EL's card with four house policies), and the guest's signature as an 18 mm space over a line labelled "Guest's signature". Print goes through `printPage` (silent in the Fidato Printer app 1.2.0).
**Proved:** api `registrationCard.test.ts` (5, one new: none, the guest's own company, the corporate account); web `registrationCard.test.tsx`.
**Left open:** pictures A3-P1 (the printed card) stale.
**Commits:** branch dec02/print-a4.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Rooms and Calendar are the Front office's Rooms group; Arrivals, In house and Walk-ins its Bookings group; Due out also answers to "departures". Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.
## 2026-12-02 · New booking on Rooms and the Calendar; an empty Calendar night opens Quick booking (lane Q)

**Asked for:** the owner, 2 December: a New booking button, the page's main action, on the Calendar and Rooms.

**Shipped:** `pages/StayView.tsx`: reservations' `NewBookingButton` in the head (the one primary; Assign room stays secondary), and an empty Calendar cell calls `useQuickBooking().open({ room, date })` (falls back to the one page outside the shell). A free tile on Rooms still opens the one page (the walk-in, checked in at once).

**Proved:** `refusedControls.test.tsx` and the board tests unchanged (lane Q's report).

---

---

## 2026-12-02 · A booking arriving flashes on Rooms and Calendar (lane A)

**Shipped** one attribute: Calendar's room-type free-room cells carry `data-type-day="<type>|<date>"`, so a
booking with no room yet flashes its type's nights. The bar (`data-booking-bar`) and the Rooms tile
(`data-room-tile`) were already marked. The flash itself is `src/lib/useBookingArrivals.ts` (reservations'
entry has the whole of it).


## 2026-12-02 · Fits a small monitor: less bulk, clearer headings (lane U)

**Asked for:** the owner, 2 December, on the hotel's 1280-1366 PC: "its size is big ... the menus are too big and the
headings are not very clear" (lane U, the small-monitor step).

**Shipped** (the step itself is in `src/styles/theme.css`, the shared core; the master's root entry has it whole)
- The stay panel's Note and Voided labels, and the Assign room dialog's "Waiting for a room" and "Room"
  labels, lose their spaced faint capitals (12px, 600, grey-600). All bookings / Arrivals / In house dates
  (`StayTable`) no longer break over two or three lines (`whitespace-nowrap`).

**Proved** web `npx tsc --noEmit -p .` clean; `npx vitest run --maxWorkers=2` on the 88 test files that import a touched file (the ui kit, the app shell, this service's flows, manual.test.ts): 88 files, 566 tests passed. Measured in headless Chrome at 1280x720, 1366x768, 1440x900 and 1920x1080 (lane U report): at 1280 the top bar 56->49, nav rows 36->32, title 28->24, table rows 63-67->60; at 1920 unchanged.

**Left open** pictures: every manual picture of this service's screens is stale (the master's one full retake).

**Commits** on the lane U branch.

---

## 2026-12-02 · The stay lists' cards sort too (lane L, the leftovers of Waves 1-3)

**Asked for.** The owner, 2 December: "fix all pending stuff"; lane L item 5 (wave 3: "On a phone the stay lists show cards, which have no sort control").

**Shipped.** `components/StayTable.tsx`: above the cards (a phone, or Cards chosen) a "Sort by" of the sortable columns the page shows (As listed while unsorted) and an arrow for the other way; the same remembered sort as the table's headings.

**Proved.** `wave3Front.test.tsx` "sorts the phone's cards too": numbers in the lane's report.

---

## 2026-12-02 · More options: The voucher we sent (lane S, the owner's 2 December)

See `src/modules/online-checkin/CHANGELOG.md`, 2026-12-02, and `deploy/STORAGE-VOLUME.md`.

- `StayActions.tsx`: **The voucher we sent** opens the very voucher PDF that went to the guest, kept when it was sent (guest-messaging's `sendVoucher`, `api/src/keptCopies.ts`). A booking whose voucher went before 2 December says none was kept. Picture A1-7 is stale.

## 2026-11-25 · Wave 3, the front desk (D27-400): just checked in, offers already agreed, sorting, the Calendar's date, New walk-in, Move before arrival

**Asked for.** The master, wave 3 of the council's plan (D27-400): UXF-02, UXF-34, UXF-13, UXF-16, UXF-29, UXF-18, UXF-33, VIS-10, MOT-03/VIS-24, the master's additions (Move before arrival, maxLength 120).

**Shipped.**
- `flows/StayDrawer.tsx`: after Check in (CheckInFlow's `onDone`) a green card "Room 204, in house" with Print registration card, Take an advance (opens Bill) and the key cards; no Settle and check out until the panel is opened again (UXF-02; AfterCheckIn.tsx is undo/ask-the-GM, it had no next steps). Facts in regular weight, the group headings sentence case with no rule; only the balance at the foot is bold (VIS-10).
- `flows/CheckInFlow.tsx`: a yes to offers already on record shows "Agreed to offers on …" instead of the switch; none, the switch, off (UXF-34, DPDP). API: `GET …/express-check-in` sends `offersAgreedOn` (the phone's or email's earliest yes, nothing when either said no).
- `flows/StayActions.tsx`, `flows/MoveRoomFlow.tsx`: Move for a booking due in that has a room (the server's move already took it; proved); the greyed reason corrected; the window's words before arrival.
- `components/StayTable.tsx`: Room, Guest, Arrival, Departure and Balance sort (kept on the device, `fidato-stay-sort`, a column name only); the view toggle's lift is `shadow-raise`. The empty list's next step is the shared lane's `emptyNext` (merged in; this lane's own `emptyAction` dropped for it), used by All bookings too.
- `pages/Arrivals.tsx`: New booking in the title row (reservation create); `pages/WalkIns.tsx`: New walk-in (`/book?walkin=1`), a visible Leaving from; `pages/StayView.tsx`: a DatePicker beside the arrows sets the fortnight's start (UXF-13; drag and shift-click not built).
- In the shared kit, small wiring (MOT-03, VIS-24): `components/ui/Menu.tsx` uses Overlays' now-exported `MENU_SURFACE` (motion-menu, shadow-popover, rounded-md; the uninstalled plugin's animate-in classes gone) and `bg-brand-red-50`; `Misc.tsx` Segmented's lift is `shadow-raise`; `components/app/startHereCards.ts`' check-out line names Take payment and check out.

**Proved.** `wave3Front.test.tsx` 8 of 8 (the card and no Settle and check out after Check in, back when reopened; offers said or asked off; sort by room both ways and remembered, balance with a missing one lowest; the empty action; Move enabled before arrival, the no-room reason). API `moveBeforeArrival.test.ts` 1 (whole stay in the new room, the old released, nothing posted), `expressCheckIn.test.ts` 5 (new: the day, then nothing after a no).

**Left open.** On a phone the stay lists show cards, which have no sort control (the remembered sort still applies). The night audit's stage checklist (UXF-30, optional) not built.

## 2026-11-25 · Wave 3, shared parts (D27-400)

**Asked for:** the council's wave 3 for the shared parts, wired into this service's pages by props only. **Shipped:** StayTable takes `emptyNext` (a link under an empty list, UXF-18); Arrivals offers Calendar (today) and New booking (Upcoming, for whoever may book), In house offers Arrivals; Rooms with no rooms offers Room types (who may see room setup). Check-in's room tiles that cannot take the guest are `aria-disabled`, so a tap opens the reason and chooses nothing (UXF-20). Due out is found by settle, check out, checkout, leaving in Ctrl K (PAT-07). **Proved:** checkInChecks.test.tsx (8 pass, a new one for the tapped reason), front-desk suite green. **Left open:** the page layouts are the front-desk lane's.

## 2026-11-25 · Wave 2, In house and Due out balances in one request (D27-400, UXF-23)

**Shipped:** In house and Due out read every guest's balance with one `GET /folios?stays=…` (finance's
`getFolioBalances`) instead of one bill read per row. A stay with no bill stays a dash.

**Proved:** `menuWordsOfflineBalances.test.tsx` 6 (new: no per-stay folio read, one `?stays=` read, figures
shown); `billRefresh.test.tsx` 1; API `noBill.test.ts` 4.

**Left open:** the front-desk flows' bare `invalidateQueries()` stay - by default it refetches only what is on
screen, and the per-row balances were most of the 36 requests; the front-desk lane is in CheckIn/Assign.

## 2026-11-25 · Check out from Due out, rooms as tiles for Assign and Move, check-in seeded with a typed ID (D27-400 wave 2, front desk)

**Asked for.** The master, wave 2 of the council's plan (D27-400): PAT-16, UXF-10, UXF-11, UXF-09 (front desk's half), PAT-22 (the Check in dialog's ID).

**Shipped.**
- `components/StayTable.tsx`: `rowAction`, one act on a row besides opening it (a last column in the table, under the card on a phone; its clicks do not open the row). `pages/InHouse.tsx`: on Due out, a guest whose balance is ₹0, not foreign, whom `canCheckOut` allows, has finance's `QuickCheckOut` for whoever may edit a reservation.
- `flows/RoomTiles.tsx`: check-in's room grid as its own part, used by `CheckInFlow` (unchanged on screen), `AssignRoomFlow` and `MoveRoomFlow`. `allowDirty` lets a later arrival or move be given a room dirty now.
- `flows/AssignRoomFlow.tsx`: a `stay` prop (controlled open) skips the list of every unplaced booking; the room is picked from `assignableRooms` tiles asked from the arrival, so the nights are the stay's own. `flows/StayActions.tsx`: The room › **Assign room** for a booking due in with no room; Move's greyed reason points to it.
- `flows/MoveRoomFlow.tsx`: To which room is the tiles (their own type first, from the chosen night to departure, their own room not offered); typing stays in the box under them.
- `flows/CheckInFlow.tsx`: `startId` seeds the ID (New booking's Booked card); `onDone(room)`. Exported from the front door.

**Proved.** `quickCheckOut.test.tsx` 2 of 2 (offered at ₹0, asks first, the row does not open; not offered at ₹500 - fails without the balance guard, tried once); `roomTiles.test.tsx` 2 of 2; `checkInChecks.test.tsx` (a wrong ID said once the box is left).

**Left open.** A booking due in that already has a room still cannot change it from the panel (the server's assign refuses it, "Move them from the room"; Move is for a guest in the house); the old reason "change the room with Assign room on the Calendar" stays for it, and the Calendar's list does not show it either. Recommend letting Move work before arrival (the server already takes a confirmed booking).

**Commits:** `9088fcfe`, `74ad615d`, and this session's last.

## 2026-11-25 · Room move asks before taking a guest out; check-in's dialog keeps what was typed (D27-400 wave 1)

**Asked for.** The master, wave 1 of the council's plan the owner approved (D27-400): UXF-12, "take them out of the room" asks first; PAT-03/UXF-04, a click beside the Check in dialog no longer closes it.

**Shipped.**
- `flows/MoveRoomFlow.tsx`: "Take them out of the room without assigning another" opens a question in the Move window ("Take … out of room …? The booking stays; they will have no room.") with Keep the room and Take them out (danger); only the answer calls `unassignRoom`. Closing the window drops the question.
- The Check in dialog (and every dialog) keeps its typed ID, party and early reason on a click beside it: one change in the shared `components/ui/Overlays.tsx`. Esc still closes it and `CheckInFlow`'s reset on close is unchanged (the plan: "Esc still closes it").

**Proved.** `moveRoomWords.test.tsx` 2 of 2 (the new case: the first tap sends nothing, Keep the room clears the question, Take them out sends one request); `src/modules/front-desk` with the lane's other folders, 605 of 605 web tests in 110 files.

**Left open.** The brief's version moved the line to its own menu item in StayActions; the question was put in place in the window instead, the smaller change. Say if the menu item is wanted.

**Commits:** `f3e44b6c`

## 2026-11-07 · Check-in refuses a booking brought in with no rate; a dash for a stay with none (D27-383 item 7, by the build-all helper)

A booking brought in from an old system with no rate (admin's Bring in old data, migration 280) is refused at
check-in in words (`operations.ts`: "This booking came in from the old system with no rate. Set its rate first:
Change rate, on its bill."), behind the database's own `reservations_rate_by_arrival`. `stays.ts` sends
`offeredTariff` null for it, and `StayTable`, `StayDrawer`, `StayView`, `CheckInFlow`, `AmendStayFlow` and
`MoveRoomFlow` show a dash, never ₹0. The whole account: admin's `CHANGELOG.md`.

## 2026-11-06 · After check-in: the GM undoes, cancels, voids and changes; the front desk asks (the owner's D27-397)

**Asked for.** The owner, 6 November: "After the check-in ... we can't cancel the booking or settle out ... we need an option where the GM doesn't have the lock, which is there for the reception and the front desk, but not for the GM. It's an option in the settings." And: "Remove the restriction on change and void for GM. But it needs to be there for front desk. If the front desk needs to do, they need to get approval ... from the GM." Their answers: both Undo check-in and Cancel/Void on a guest in house; the arrival date, Change rate from the guest's menu, the room type, "the rate or methods or things in general"; the switch on Front desk rules, on at every hotel. Brief: `.local/build-all/after-check-in.md`.

**Shipped.**
- Migration **262** (`262_after_check_in.sql`, numbered 266 in its copy): `hotels.gm_may_undo_check_in` (on at every hotel); `stay_requests` (one of a kind per stay waiting, nobody decides their own) and the approval kind `stay_request` with a GM rule (owner and Admin too) for every hotel and every new one; `app.amend_stay` lets the owner, an Admin or the GM (`app.corrects_closed_days`) move an in-house arrival - never after the business date, never into a closed day, not once a Night audit has charged a night - every refusal of 176 kept, the old lock for everybody else; the room hold follows the arrival earlier or later. The three lists other migrations grow (approval kinds, a test hotel's classes and columns) are added to in place, not rewritten.
- `api/src/modules/front-desk/afterCheckIn.ts`: `POST /stays/:id/undo-check-in`, `POST /stays/:id/cancel-in-house` (the undo, then reservations' `cancelBooking`, one transaction, `dryRun` writes nothing), `POST /stays/:id/requests` (the front desk asks: undo_check_in, cancel, void, arrival, rate, payment_method), `performStayRequest`/`rejectStayRequest` for `routes/approvals.ts`. `operations.ts`: the void becomes `voidBooking` and voids a guest in house after the undo (a savepoint takes both back on a refusal); the PATCH becomes `amendBooking`; the move takes `changeType`. `night-audit/roomNight.ts` `CHARGED`: a first night whose check-in was undone is charged again. roleGate: the three new routes and finance's.
- Screens: the guest's menu (`StayActions.tsx`): Undo check-in, Change room type, Change rate and Cancel/Void on a guest in house for the owner, an Admin and the GM (switch on); the front desk sees Ask the GM to undo the check-in / cancel / void / change the rate; switch off, the old lock with its reason. `flows/AfterCheckIn.tsx`: `undoRightFor`, `UndoCheckInFlow`, `AskGmDialog` (also used by the Bill tab). `AmendStayFlow.tsx`: the Arrival open to the three, locked with "The GM may change it." and Ask the GM to change the arrival date for the others. `MoveRoomFlow.tsx` `changeType`: rooms of the other types only, Upgrade to begin with. `FrontDeskRules.tsx`: Figure "GM may undo a check-in" and the Switch. Reservations' `CancelConfirmedFlow` `inHouse` (the same dialog, the in-house door).
- Manual: A2.8 (the menu's table, the arrival, Change room type, Figure A2-35), A2.9 (undo, cancel and void in house, reception asks: Figures A2-33, A2-34, A2-36, A2-37), A4.6 and A4.7 (finance's), A12.2/A12.3 (Front desk: sent to you, Figure A12-17), A17 Front desk rules (Figure A17-37 retaken with the switch). `manual.html` rebuilt.

**Decided under D27-396** (the owner reviews later):
- The switch covers the three acts that unmake an arrival - undo, and cancel and void in house - because it is named "The GM may undo a check-in" and the lock the owner described was on those. The arrival date, the rate and how a payment was taken follow their role rules (owner, Admin, GM; the front desk asks) whatever the switch, because the rate already had its rule (D27-187) and the brief gives the other two theirs.
- "The front desk" is anybody who may change a booking but is not the owner, an Admin or the GM: Reception and the Hotel Manager, because that is the matrix's `reservation edit` without `approve`.
- The check-in's own first night is taken off BY THE UNDO (its reversal marked `check_in_undo`), not refused, because the brief lists the Night audit's nights, the early check-in charge and a restaurant bill - not the line the check-in itself wrote - and a night reversed by hand counts as charged to the audit and the next check-in, so it would never be charged again. Any other live charge refuses, a room line with no source (a walk-in's whole stay) and a discount included; payments and refunds stay as an advance.
- The arrival day "closed" is the arrival day or any later day closed by a Night audit, because a later closed day also means a night of the stay went through an audit: the stricter reading.
- Form C: an arrival filing for the stay (the lead guest or a companion) refuses the undo. Not filed, the register (`app.form_iii_people`) lists only stays checked in or out, so it is simply no longer due. Checked in again, the 24 hours count from the FIRST check-in (the audit log's earliest) - the stricter reading, for the CA or lawyer to confirm.
- What check-in wrote, one by one: the status goes back to confirmed; the early-arrival record (time, reason, who) is cleared, because the arrival it recorded is undone (its charge must be reversed first); an arrival an early check-in moved to today stays today, because the guest did come; the room stays assigned (the brief), and a room given ahead and released at check-in is not given back (nobody slept there); the bill stays open (payments as an advance); the first night is reversed (above); the ID document, nationality, Form III's visit details and the other adults stay, because they are facts about the guest and serve the next check-in; the registration card number stays (printed once); the offers agreement, "Prepaid on the booking site", adults, children and meal plan stay (corrections to the booking); a key card cut stops (as at check-out); the room is vacant and dirty.
- The reason is kept on the booking ("Check-in undone - why"), and the Audit log's row for that change says who and when, as "ID not captured - why" does; no new kind of audit entry.
- Void on a guest in house ignores the check-in's own first night and the undo's reversal of it, because the system wrote both and they come to nothing; anything else, payments included, still refuses ("cancel it instead").
- An approved request to cancel applies the booking's terms with no waiver, because a waiver is the approver's own decision: they cancel directly instead.
- A request to change the rate is a rate before tax (no "Includes GST" in the ask), the simplest that the GM's approval can apply as Change rate does.
- Change room type moves the guest (a room of another type) and, for a guest in house moved from tonight or earlier, gives the booking the room's type, so the panel, the rooms left to sell (`app.inventory_grid` counts the booking's type) and the reports count the type they sleep in. A plain Move keeps the type booked, as the owner decided for an upgrade (D27-328 (1)). The front desk changes the room type itself, because moving guests is already reception's (roleGate ROOMING) and asking would add a lock that does not exist today.
- Undo, cancel and void are checked against the undo's refusals when the front desk asks, so a request bound to be refused never reaches the GM; the GM (or owner, Admin) asking is told "You may do this yourself".
- The switch is saved by `PATCH /front-desk` (whoever may change the front desk rules, a GM included), as the owner said: "an option in the settings, which the GM can access".

**Found.** Opening the screen as the GM: Undo check-in went through on Tanvi Bhide with "Room 201 · 2 nights" (₹7,084.69) on her bill - a walk-in's whole stay, posted with no source, and `not (room and source = 'check_in')` is NULL for a null source, so the line was skipped. Fixed with `is not distinct from` in the undo's and the void's checks; the test fails on the old line (1 failed, 34 passed) and passes after. The booking was put back by hand on this copy's database. For MEMORY (the master numbers it): a NOT over a comparison with a nullable column drops the row.

**Left open, for the master.** `app.amend_stay` does not stretch a CONFIRMED booking's hold back when its arrival moves earlier (176's `greatest(...)`): seen, left as it was. The Approvals empty state still names only purchases, equipment and cash expenses. `src/test/migrationNumbers.test.ts` fails in this copy only because 257-265 belong to other helpers.

**Proved.** See the commits and the report: `api/test/modules/front-desk/afterCheckIn.test.ts` 35/35 (fails first on each refusal and right: without the code the routes do not exist), db `after check-in` 17/17 and the suite's amend test now naming who it refuses, web `afterCheckIn.test.tsx` 10/10 and finance `paymentMethod.test.tsx` 2/2. Screens opened in the browser pane at 1280: the GM's and reception's menus on a guest in house, Undo the check-in (done on a comp guest: confirmed, room 206 vacant and dirty), the refusal sent back at ask time, Change room type (Deluxe rooms only), the Bill tab's wallet button and its dialog, Ask the GM to change the rate then Approvals' card approved (₹3,200, both nights corrected), Front desk rules' card and switch (off: Undo, Cancel and Void grey with their reasons), Change dates' Arrival open for the GM.

**Gates, this copy, each by its exit code.** `npx tsc -b --force` 0 (and the API's `tsc --noEmit` 0). `npx vitest run` 1552 passed, 1 failed, exit 1: `src/test/migrationNumbers.test.ts` only, because 257-265 are other helpers' and not in this copy. `cd api && npm test` 3077 passed, 2 failed, exit 1: `guards.test.ts`'s "refuses to void a stay that already happened" asked an in-house stay, which the owner may now void (D27-397) - it now asks a departed one - and `suAvailability.test.ts` timed out at 20 s under load; the two files alone, a scratch database: 57 passed, exit 0. `db/tests/run.sh`: all 1909 assertions passed, exit 0.

## 2026-11-07 · The Calendar shows rooms an allotment holds (D27-383 item 8, by the build-all helper)

**Shipped.** `GET /:code/calendar-prices` (`api/src/modules/front-desk/stays.ts`) also answers each type's `held` that night (`app.allotment_held`, migration 267). `data/stayview.ts` takes it off the type's and the footer's free count (never off occupancy: held is not sold); `pages/StayView.tsx` shows it beside the free figure as "+3h", with "Rooms held for an allotment, not sold" in the key when any day has one. By floor, held is 0 (it is a room type's). `api/test/modules/front-desk/calendarPrices.test.ts`'s exact answer gains `held: 0` (5/5). **Proved:** seen on the local demo, Deluxe on 20 Nov "4 +3h", the footer 14 for 17 sellable. The rest: contracts' CHANGELOG, 7 November.

---

## 2026-11-02 · Walk-ins opens on the last 90 days, like All bookings (the owner, 2 November)

**Asked for.** The owner: "Last 90 days, like All bookings".

**Shipped.** `GET /stays?source=…&since=…` narrows a source to the bookings leaving on or after the day. `pages/WalkIns.tsx` opens on the walk-ins leaving in the last 90 days and everything ahead, with a date box beside the heading for older ones, as All bookings has. The badge says "shown". Manual A1 (Walk-ins) says so; manual rebuilt. Its picture A1-17 was still to be taken.

**Proved.** `api/test/modules/front-desk/staysAskedBy.test.ts`, 7 of 7. The new case fails with the date dropped from the source read (6 passed, 1 failed), then the file was restored and checked identical. Web types clean. The screen is to be opened on the release copy before release 18 is called ready.

---

## 2026-11-02 · Every list of bookings: the rack price once per room type (D27-387, the load test)

**Found.** `GET /stays`'s `rack` step says "once per room type, not per stay", and the planner folded it into the join and priced it for every booking: 8,672 times and 22 s at a hotel three years in, behind every list of bookings.

**Shipped.** `with rack as materialized`. And `since=` (bookings leaving on or after a day) and `q=` (a search of every booking: guest, reference or group's, room, three or more digits of the phone) for All bookings.

**Proved.** Release 17 and this code on one database with three years: `/stays`, the desk's read and the board's read at 5EL, LT001, AGR and PUN, 12 answers byte for byte the same. Every booking at 5EL 22 s to 0.58 s; Folios' read 25.5 s to 0.49 s; Walk-ins' 22.5 s to 0.11 s. `staysAskedBy.test.ts` covers the window and the search, and fails with the name search broken.

---

## 2026-11-02 · Assign room and Walk-ins stop reading every booking (D27-387, the load test)

**Shipped.** `flows/AssignRoomFlow.tsx` reads who is checked in and every booking still to arrive (`fetchStays(hotel, today, "9999-12-31")`). `pages/WalkIns.tsx` reads the walk-ins only (`fetchStaysWhere(hotel, "source=Walk-in")`). The API's `GET /stays` takes `source=` and `owing=1`.

**Proved.** `api/test/modules/front-desk/staysAskedBy.test.ts`: `owing=1` is exactly the stays on GET /folios, `source=Walk-in` exactly the walk-ins of the whole list; it fails with the balance rule broken.

**Left open.** Walk-ins still lists every walk-in on record, because that is what the screen is: a hotel whose bookings are nearly all walk-ins gains little.

---

## 2026-10-30 · Every adult in the room (the owner's D27-382, GUE-6)

**Shipped.** The guests service's `StayCompanions` on the check-in window (`flows/CheckInFlow.tsx`, under the ID, following the party as typed) and the stay panel (`flows/StayDrawer.tsx`, Stay tab). `POST /check-in` is unchanged: each person is saved on their own call, so nobody missing can stop it. `operations.ts`: the registration card lists the other adults with `maskedId` (`ID_MASK` moved to guests as that); its own `form_iii_stays` read is the lead's row (`guest_id is null`); check-out asks a next destination for a foreign companion under an Indian lead (`needs: "next-destination"`) and hands it on with `saveCompanionsDeparture`. `pages/RegistrationCard.tsx`: "Other adults in the room". The whole entry is the guests changelog's.

**Proved.** `registrationCard.test.tsx`, `companionsCheckIn.test.tsx` ("is never held up, and the check-in's own call knows nothing of them"), API `companions.test.ts`.

---

## 2026-10-28 · The guest's company on the stay panel (the owner's D27-371)

**Shipped.** `api/.../stays.ts` reads the booking's guest company
(`guestCompany`, null when none; `Stay.guestCompany` in the shared types,
optional). `StayDrawer.tsx` shows it under Booked through as "Guest's
company" with its GSTIN, and hands it to Edit guest for whoever may change a
booking. Front desk's web tests: 151 tests in 32 files with the guards, one
failing only for the migration-number gap below 247.

---

## 2026-10-19 · Guest documents like the old system's (the owner's D27-344 to D27-348)

**Shipped** **The guest registration card** (D27-344, D27-345, D27-346): `pages/RegistrationCard.tsx` at `/h/:code/stays/:id/registration-card`, the old card's boxes in Fidato's document style (Aadhaar its last four, the house policies over the signature, a blank Remark, the no-offers box); `GET /stays/:id/registration-card` in `api/src/modules/front-desk/operations.ts`, gated as Form C (customer edit); **Print registration card** in the panel's top row on both tabs for a guest in the house or checked out (`flows/StayDrawer.tsx`). Its **G.R. card no** is given at check-in, 1, 2, 3 per hotel, by migration 230's trigger; a stay checked in before has none. **Front desk rules** gains *The tax invoice at check-out* and its copies (229; `settings/FrontDeskPage.tsx`, `lists.ts`). Front door: `RegistrationCardSheet`. **Proved** `registrationCard.test.tsx` 4/4, `refusedControls.test.tsx` 8/8, `api/test/modules/front-desk/registrationCard.test.ts` 4/4, `deskSettings.test.ts`. The root `CHANGELOG.md` has the whole entry and the gate numbers.

## 2026-10-16 · A blocked room is never given to a guest (the owner's D27-339)

**Asked for:** the hotel's list - GST picks company details, a maintenance block, out of order, and both "minus from inventory" - checked and tested. Found and shown by a test: a room blocked out of order three days ahead was given by Assign room to a booking on those exact days (the inventory already counted 0 sellable). The owner: refuse it everywhere; rename "Out of service" to "Maintenance / out of service"; add to release 6.

**Shipped**
- `operations.ts` `blockedFor`: Assign room (from the arrival, or today for a guest already in), Check-in (from the arrival to the departure) and Move room (from the move's night) refuse a room with a block on any night of the stay - a day use counts its one day - with "Room 101 is out of order from 19 Oct to 20 Oct, so it cannot take this stay. Choose another room, or end the block first."
- The pickers say the same before anything is pressed: Check-in's room list marks such a room not allowed with the block's words; Assign room leaves it out for the chosen stay's dates (`blockedFor` in `src/data/repositories/rooms.ts`). Move room's room is typed; the server answers.
- "Out of service - held back deliberately" reads "Maintenance / out of service - held back deliberately" (`BLOCK_REASONS`); manual A6.7, rebuilt.

**Proved**
- API: `blockedRoom.test.ts` 4/4 (the room still clean and already out of the inventory; Assign refused with the words and a free room given; Check-in refused for a later night; Move refused); the whole front desk folder with repairs and out-of-service: 19 files, 225 tests. With the check disabled: 3 failed; restored.
- Web: front-desk, housekeeping, data - 27 files, 169 tests. Types 0 / 0.
- Not seen on screen: the browser pane hung opening the out-of-service window; the label is one string in `BLOCK_REASONS`.

**Left open**
- On a block's first day the room's own status is not turned to out of service (only a block starting today or earlier does it at entry); every door now reads the block itself, so it no longer matters for selling - the Housekeeping board still shows it by status.

## 2026-10-15 · The stay lists find a room with a letter (the owner's D27-335) - FD-36

`components/StayTable.tsx` and `data/stays.ts` (line 118 only): the room is lowered like the guest and reference before the search compares it. The whole change: inventory's `CHANGELOG.md`, 15 October.

## 2026-10-15 · The Check in window lists every room type; a deposit before arrival with the advance rule off (the owner's D27-330 (1), (2))

**Asked for:** D27-330 (1) and (2), before launch. Helper copy `worktree-agent-aed37fbbf14267246`, fast-forwarded to cp6 3b355c7f. Web only: the server took another type since FD-34 and a payment before arrival since FIN-36. The guest directory and the restaurant were not touched. Finance's entry points here.
**Shipped:**
- **(1) FD-35.** `data/operations.ts` `assignableRooms`: every room, the booked type's first (a stable sort), in place of the booked type plus the room already held. `CheckInFlow.tsx`: "Deluxe (different type)" on its own line under the room number (beside the status pill it was cut to "Deluxe ..."); the Room note adds "A room of a different type is an upgrade: the booked rate stays." Choosing one checks in as FD-34's upgrade. New booking's Check in now reads the same list by its room number, unchanged.
- **(2) finance's FIN-37.** `FolioPanel.tsx`: before arrival, with no advance asked and nothing owed, Settle opens as "A deposit before arrival", the amount EMPTY (no default prices), held as the guest's credit without the tick. With an advance asked, FIN-36 unchanged. Who may press Settle unchanged.
- Manual: A3.2 (every room, the upgrade at the window), A3.6 (a deposit with no advance asked), A4.7 (Settle before arrival); rebuilt. Picture A3-T2 not retaken: it shows the booked type's rooms, which still come first, but not the other types below them.
**Proved:**
- Tests first, seen failing: `checkInEveryType.test.tsx` (new) listed `[204, 205]` for `[204, 205, 101, 302]`; `finance/settleAdvance.test.tsx` "opens with no advance asked, the amount empty ..." found Settle disabled. The in-house guard ("stays grey in house when nothing is owed") and FIN-36's two cases passed before and after. After: those two files plus `checkInChecks`, `deskRead`, `reservations/onePage`, `earlyCheckIn`, `formIIICheckIn`, `frontDeskRules` and `manual.test.ts` all pass. No API change, so no API run.
- On screen (API 8863, web 5363, scratch `fidato_d330fd` from the 13 Oct dump migrated, 5EL on 9 Oct, rule "none", General Manager, 1280x720): Lata Bhosale (FH-2608-5005, Superior, 204 still occupied) - the list showed 201-210 Superior first, then 301-308 each "Deluxe (different type)"; 307 (made clean on Housekeeping) chosen, "Room 307 · Clean · Deluxe (different type)", checked in: the panel "307 · Deluxe · booked Superior", per night ₹2,857 (the booked rate). Shridhar Kamble (FH-2608-4864, arriving 10 Oct, nothing posted): Settle open, "A deposit before arrival · Shridhar Kamble", Amount empty, Take payment grey until typed; ₹2,000 cash typed: "A deposit before arrival: it is held as the guest's credit until the stay's charges are posted." - "₹2,000 received · Cash", Due ₹10,130.46 to ₹8,130.46.
- Gate: see the report (`bash scripts/gates.sh last-desk quick`).
**Left open (questions in the report):** after a deposit (or FIN-36's advance) before arrival the Bill tab shows refund's own banner "₹2,000.00 is owed back to the guest." with Refund - true for a cancelled stay, misleading for a deposit held against the stay.

## 2026-10-15 · Three check-in/out dead ends (the owner's D27-328): the upgrade at check-in, a booking-site refund, the advance before arrival

**Asked for:** D27-328, before launch, each proved by a verifier through the API and on screen. Helper copy `worktree-agent-ac63a94c40745bcab`, fast-forwarded to cp6 5fed71f2 first. front-desk and finance are still claimed by lanes A and B (13 Oct, merged into cp6), so `claim` was not run; this copy only. The whole session is here; finance's and reservations' entries point to it.
**Shipped:**
- **(1) The upgrade (FD-34).** `api/.../operations.ts` check-in: a room of another type is taken, no longer refused "That room is a different type from the one booked."; it answers `typeChanged` and `typeName` exactly as Assign room does, and the booking keeps its type and **its agreed rate** (the guest keeps the booked price; the first night posts at it). `stays.ts`: every stay read gives `givenRoomType`, the room's own type when it is not the type booked (one optional field on the core `Stay` type, `src/data/repositories/types.ts` - a core file, said here). Web: `CheckInFlow.tsx` marks "(different type)" on the room's one line ("Room 302 · Clean · Deluxe (different type)") and in the list, as Assign room's list does; its message adds Assign room's own sentence, "Note: Deluxe is not the room type they booked."; `StayDrawer.tsx` Room reads "302 · Deluxe · booked Superior".
- **(2) The booking-site refund (finance's FIN-35):** `api/.../finance/refunds.ts` - see finance's CHANGELOG.
- **(3) The advance (finance's FIN-36):** Settle opens before arrival for the advance owed (finance's `FolioPanel.tsx`, reading front desk's `expressCheckIn`, now on the front door); New booking takes the advance before Check in now (reservations' `BookingPage.tsx`).
- The manual: A3.2 (the room list's mark, the upgrade checked in at the booked rate, the panel's Room) and A3.6 (Settle before arrival, New booking's order); A2.3's Check in now row; A4.7 (Settle before arrival); A5.7 (a booking-site guest who paid the hotel). The writers' two HTML comments are gone. Rebuilt with `build.mjs`; no picture retaken (none shows the changed parts).
**Proved:**
- Tests first, seen failing on the old code. API (`with-test-db.sh` through `dbq`): `test/modules/front-desk/upgradeCheckIn.test.ts` and `test/modules/finance/bookingSiteRefund.test.ts` - 7 failed, 1 passed (the guard that the notice stays where the site was paid): "That room is a different type from the one booked." 409, `givenRoomType` missing, the booking-site notice in place of UPI. Web: `checkInChecks.test.tsx` "an upgrade given by Assign room" ("Room 302 · CleanChange room" had no mark), `finance/settleAdvance.test.tsx` (Settle disabled before arrival and in credit; its third case, grey with no advance, passed as a guard), `reservations/onePage.test.tsx` "is taken before Check in now" (calls bookings, check-in, payments) - 4 failed.
- After: the web files 29 of 29 (with `settleOnce.test.tsx`). API, the front desk and finance folders plus `identity.test.ts` through `dbq` (before merging the newer cp6): 41 of 44 files, 304 of 306 tests - mine all pass (`upgradeCheckIn` 3, `bookingSiteRefund` 5, `refunds` 11, `frontDeskRules` 8, `identity` 7); `chargeDoor` and `roomCleaning` failed on lane B's and lane A's own changes (cp6 b43c38e9 and f9da7c84 fixed both tests meanwhile), `expressCheckIn` timed out in its `beforeAll` (30 s) under the load.
- Gate: `bash scripts/gates.sh deadends quick` at 1790c0a6 - web types 0, API types 0, strip 0; web tests exit 1: 1,330 of 1,331, the one `admin/systemHealth.test.tsx` "yesterday amber" (a `findBy` timing out at ~15 s under the full run; alone, 2 of 2 pass). The API suite, the database and the replay are not in the quick gate.
- Merged the newer cp6 (0f8568be) in: cp6 had taken FD-33 and FIN-34, so these are FD-34, FIN-35, FIN-36. After the merge: both type checks 0; the touched web tests, `manual.test.ts`, `boundaries.test.ts` and `systemHealth` 42 of 42; API through `dbq` - `upgradeCheckIn`, `bookingSiteRefund`, `chargeDoor`, `roomCleaning` and `expressCheckIn` (alone) 5 files, 23 of 23.
- On screen (this copy: API 8861, web 5361, scratch `fidato_d328` from the 13 Oct dump migrated, 5EL on 9 Oct, General Manager, 1280x720/1100): **(1)** Superior booking FH-5EL-2610-5048 given Deluxe 302 by Assign room (its list: "302 · Deluxe · ₹3,699 (different type)"); the Check in window "Room 302 · Clean · Deluxe (different type)", the list "302 Deluxe (different type) clean" among the occupied Superiors. On the OLD server the check-in came back 409 "That room is a different type from the one booked." and the panel said "302 · Superior"; on the new, 200 `{"ok":true,"typeChanged":true,"typeName":"Deluxe"}`, the panel "302 · Deluxe · booked Superior", the first night "Room 302 · 1 night" ₹4,099 + ₹204.95 GST - the Superior's agreed rate. **(2)** Harsha Kamat (FH-2608-4860, Expedia, one night ₹3,286.24) paid ₹6,572.48 by UPI at the desk: on the old server the step said "A booking-site stay: the booking site refunds the guest..." and Check out stayed grey; on the new, Refund, "Back by: UPI - up to ₹3,286.24" only, refunded with a reference, "Refunded - UPI (UPI D328 TEST)", balance ₹0, Check out open, checked out. **(3)** advance rule "The first night": Shridhar Kamble (FH-2608-4864, arriving 10 Oct, nothing posted) - Settle open, "₹3,376.82 advance owed before check-in", Amount 3376.82, "An advance before check-in: it is held as the guest's credit until the stay's charges are posted."; ₹1,000 by UPI taken, Settle opened again on ₹2,376.82, taken in cash, then grey (Received ₹3,376.82). New booking with an advance of ₹5,000 and Check in now: "Checked in · In house, room 208 · Advance of ₹5,000.00 taken".
**Left open (questions in the report):** the check-in list still offers only the booked type plus the room already held - an upgrade at the desk goes through Assign room first; whether Settle should take a deposit before arrival when the hotel asks no advance; a company's credit to its City ledger (after launch, D27-328).

## 2026-10-14 · FD-33: a voided booking is not an arrival nor a next stay (the owner's D27-326 (1)); FD-12's test follows leaving early

**Asked for:** the master's helper on the final release copy. (1) D27-326 (1): a VOIDED booking out of Arrivals Today, Upcoming and the Dashboard's Arrivals tile (lists and "expected" counts) and out of a guest's next stay, exactly as a cancelled one; `listVacant` too. At the root, test first. (2) The release's API run: `roomCleaning.test.ts` FD-12 checked a guest out a night early with no reason, which lane A's rule (D27-315 A) now asks. Branch `worktree-agent-a5f7c1ecdbb604327`, fast-forwarded to cp6 9ad852aa. front-desk is still claimed by lane A's branch (merged); worked in this copy only.
**Shipped:**
- `data/stays.ts`: `isCancelledOrVoid`, on the front door; `listArrivals` and `listVacant`'s tonight list ask it. `pages/Arrivals.tsx` (Upcoming), `data/stayview.ts` (`toneFor`, FD-32's line) and reports' `Dashboard.tsx` (the Arrivals tile) ask it. Guests' `directory.ts`: the next stay leaves out `('cancelled', 'void')`.
- The manual: A1.3 "without cancelled or void ones (neither list counts them)"; rebuilt. No picture changes (no void in the demo's lists).
- `roomCleaning.test.ts` FD-12: the complimentary stay is one night, so leaving on the arrival day frees none - the test is about the room, not the dates. The rule is unchanged.
- `DEFECTS.md` FD-33; FD-32's note points at it.
**Proved:** web `data/voidArrivals.test.tsx` (3; in `data/` because a test outside the seam importing `listVacant` counted as its caller in `repositories.test.ts` Rule 2b - seen, and moved) and reports' `dashboard.test.tsx` "D27-326 (1)", all four seen failing on the old code (Today "8 expected" for 7 with the voided row shown; Upcoming shown and counted; `listVacant`; the tile 8 for 7), then 45 of 45 with `stayview.test.ts` and `deskRead.test.ts`. API `directoryNextStay.test.ts`, seen failing ("2027-08-25" for the voided guest), then in the one full API run. `roomCleaning.test.ts` 2/3 before, 3/3 after. `npx tsc -b --force` and the API types: exit 0. **Not opened in the browser** (no running copy with a voided booking; the screens were rendered in the tests with the demo data).
**Left open (the owner's):** the guest directory's "possible duplicate" mark still counts a voided booking (FD-33).

## 2026-10-14 · FD-32: a voided booking is struck through on the Calendar and leaves its room free (the owner's D27-323 (1))

**Asked for:** D27-323 (1), before the final release: a VOIDED booking that held a room is drawn struck through like a cancelled one, the key reads "Cancelled or void", and it no longer takes a free room off its type's count. Fixed at the root, once; every other free-room count checked for the same mistake. Branch `worktree-agent-a109d3b679784cc82`, fast-forwarded to cp6 e112db14 first (it began at 548db9b8, behind D27-319). front-desk is still claimed by lane A (`lane/early-checkout-a`, 13 Oct, fully merged into cp6), so `claim` refused; worked in this copy only.
**The root:** the Calendar counts its free rooms itself, in the web app - the room type row and the footer (`getStayView`) and the floor row (`StayView.tsx`) count every room with a bar not of the struck-through tone. All three read `toneFor`, which knew `cancelled` and not the API's `void` (not in `StayStatus`), so one line was both the wrong colour and the wrong count. The server and database were already right: voiding releases the room (042/073) and `app.inventory_grid` leaves out `void`.
**Shipped:**
- `data/stayview.ts`: `toneFor` gives `void` the struck-through tone too.
- `pages/StayView.tsx`: `BAR_LABEL.void` "Cancelled or void" - the key and the stay panel's pill (they share it).
- Tests: `data/stayview.test.ts` "a voided booking (FD-32)" (new); `calendarKey.test.tsx` expects "Cancelled or void".
- The manual: A1's bar table, "Pale red, struck through - Cancelled or void" (it still said "Void"); rebuilt with `build.mjs`. **Picture A1-13 needs a retake** (the key), not taken.
- `DEFECTS.md` FD-32 FIXED; `MODULE.md` (stayview.ts and its test).
**Checked for the same mistake** (a status list that names `cancelled` and not `void`), every free-room count: New booking (`book.ts`), the channel manager's ARI and inbound, Rates' inventory all read `app.inventory_grid` - right. Rooms' Empty, the Dashboard's Free rooms ready and its strip read `app.house_now` - right. The check-in's room list (`assignableRooms`) and Assign room take in-house and due-out only - right. Night audit (`roomNight.ts`, its report) and the statistics name the statuses they count - right. `listVacant` (`stays.ts`) has the mistake but no screen. **Not a free room, but the same mistake, not changed:** Arrivals Today (`listArrivals`), Upcoming (`Arrivals.tsx`) and the Dashboard's Arrivals tile filter `!== "cancelled"`; seen, Upcoming listed the voided booking with a "Void" pill and counted it in "15 expected". Also guests' `directory.ts` (a guest's next stay). The owner's call.
**Proved:**
- Web, seen failing on the old code: the bar "confirmed" not "void", the Deluxe free count 2 not 3, the footer 9 not 10 (three soft checks, all three failed), the key "Cancelled". After: the two files, 29 of 29.
- On screen (my copy: API 8863, web 5363, scratch `fidato_fd32` from the 13 Oct dump migrated to 219 files, 5EL, business date 9 Oct, General Manager, 1280x720): FH-2608-5020 (Farida Contractor, room 307, 14-17 Oct) a pale blue bar, Deluxe free 6/6/6 on 14-16 Oct, Available 14/15/16, the panel's pill "Confirmed". Voided ("Entered twice"; the panel's buttons pressed from the console, the pane hidden): toast "Voided", the pill "Cancelled or void"; on the Calendar the bar pale red and struck through (`bg-brand-red-50 ... line-through`), Deluxe 7/7/7, Floor 3 7/7/7, Available 15/16/17, Reserved 9 to 8; `app.inventory_grid` Deluxe 7/7/7; the key "Cancelled or void".
- Gates (`bash scripts/gates.sh fd32 quick`, at 37838125): web types 0, API types 0, strip 0; web tests exit 1 - 1,316 of 1,317, the one `src/test/migrationNumbers.test.ts` "no gaps": cp6 has 217 then 220 (218 and 219 are lane B's). Nothing under `db/` changed here. The API suite, the database and the replay are not in the quick gate.
**Left open:** A1-13's retake; the arrivals lists above (owner's call).

## 2026-10-14 · A day use is never late; the Calendar's key names all seven colours (the owner's D27-319 (1) and (2))

**Asked for:** D27-319 (2): a day-use guest (arrival and departure the same date) is never asked "Leaving after check-out time" and never charged a late fee, changed once in the rule of migration 217. (1): the Calendar's colour key names all seven bar colours, in plain words. The whole session (admin, reservations, reports, POS and banquet had a line each) is here. front-desk was claimed by lane A (D27-315 A); this copy kept to one line of the check-out route.
**Shipped:**
- Migration `220_a_day_use_is_never_late.sql` (written as 218; renumbered at merge after lane B's 218 and 219): `app.departure_is_late(hotel, at, arrival, departure)` - false when arrival = departure (a day use), otherwise 217's rule (on or after the departure date by the business date, past check-out time on the property's clock). The three-argument version is dropped, so one rule is left; replay-safe as 217 is.
- `api/src/modules/front-desk/operations.ts`, the check-out route: the one query passes `check_in` too. Nothing else in the route changed (lane A's "Leaving early" sits elsewhere in it, and decides lateness before it moves the departure).
- `pages/StayView.tsx`: the key above the chart names In house, Due out, Confirmed, Waiting for the hotel, Checked out, No show and Cancelled (it named the first three), each in the hotel's own colour where it chose one (D27-260 Q6), as the bars are. The struck-through colour is given only to a CANCELLED booking (`toneFor`), so its name is "Cancelled" (was "Void"), in the key and the stay panel's pill.
- `MODULE.md` (check-out row), `DEFECTS.md` FD-32 (open, below).
**Found:** FD-32 - a VOIDED booking that held a room is drawn as a pale blue Confirmed bar and takes a free room off its type's count (`toneFor` knows `cancelled`, not `void`). Seen on screen. Not fixed: the owner's call (recommendation in FD-32).
**Proved:**
- Web: `calendarKey.test.tsx` 2 of 2 (new), both seen failing on the old key (3 names; no hotel colour). Quick gates (`bash scripts/gates.sh d27-319 quick`, run after the 04:05 restart cut the first): web types, API types, strip and web tests all exit 0 - 189 files, 1,314 tests.
- API (through `dbq.sh`), after: lateDeparture, feesAndDayUse, setupWizard, inventory, channelDoor, channel-manager/suInbound, reports/stockReports, night-audit/nightAudit - 8 files, 126 of 126. Before (the same two files, on a scratch copy of the old code and old db tests): 29 of 31 - exactly the two new cases failed: the day use was answered "Check-out was 00:00. A late departure needs a reason ... and carries a ₹400 charge." (`needs: late-reason`), and the test hotel's checklist still listed `gstin`.
- Database (through `dbq.sh`): `db/tests/run.sh` 1,697 of 1,697 on 218 migrations (late departure 8 of 8, two of them the day use); before, on a copy of the old migrations with the new tests, the suite stopped at `suite.sql` - "function app.departure_is_late(uuid, timestamp with time zone, date, date) does not exist". `db/tests/rerun.sh`: all 218 migrations re-runnable.
- On screen (my copy, API 8846, web 5346, scratch `fidato_d319` from the 13 Oct dump, at 13:10 IST, check-out 11:00, late fee set to ₹500 on 5ELT): a day use (11 Oct, room 201), paid, Check out - checked out, no late dialog, no late line. An overnight stay leaving that day (room 202), paid, Check out - "Leaving after check-out time", "Waive the ₹500 charge"; cancelled. The Calendar's key read all seven, one line at 1280 wide. (The confirm buttons were pressed through `element.click()` from the console; the pane was hidden.)
**Left open:** FD-32. The manual (lines in the master's report): A1 "Pale red, struck through - Void" becomes "Cancelled"; A5 (check-out) is not written yet - when it is, a day use is never asked the late question.

## 2026-10-14 · Leaving early: Check out before the booked departure frees the nights not stayed (the owner's D27-315, Part A)

**Asked for:** lane A (`docs/briefs/lanes/early-checkout-a.md`). Branch `lane/early-checkout-a` from cp6 79062314 (D27-314's 217 in it); scratch copy `fidato_lane_a` (the 13 October dump, migrated to 217), API 8851, web 5351. Front desk claimed. No migration: nothing new in the database.
**Shipped:**
- Night audit's `roomNight.ts`: `leavingEarly(client, hotel, stay)` - the booked departure, the business date, the new departure (the later of today, the day after arrival and the day after the last night a room line pays for, by the run's own CHARGED test: a group's master bill and a several-night line count), the nights freed and whether it is a booking-site stay; null when no night is freed. Exported from night-audit's front door.
- `operations.ts`: `GET /:code/stays/:id/leaving-early` (read rule STAYS in `roleGate.ts`); the check-out, after the late decision and every refusal and before the status flips, refuses without `earlyReason` (`needs: "leaving-early"`), then moves the departure through `app.amend_stay` (the hold trimmed) and writes "Left early on <day>, booked to <day>: <why>" into the booking's notes. Nothing posted is removed.
- `flows/LeavingEarlyStep.tsx` inside finance's Check out dialog (`FolioPanel.tsx`): booked departure, today, "Nights not stayed: N - they are not charged and the room goes back on sale", "Tell the booking site the guest left early." for an OTA stay, and the required reason; Check out stays grey until it is typed.
**Proved (each seen failing first - 6 API tests and the web test, on the old code):** `api/test/modules/front-desk/leavingEarly.test.ts` 6/6 - reason required and nothing moved without it; departure becomes today, hold trimmed, reason kept, the nights freed in `app.inventory_grid`; a same-day leave keeps its first night; a several-night line keeps its nights; a night on the group's master keeps it; lateness decided before the move (no late fee for an early leaver). Run with lateDeparture, feesAndDayUse, inventory and nightAudit: 70 of 71, the one nightAudit's "a stale screen > refuses to close a day that is already closed" timing out at 20 s (file not touched); alone it passes, 23/23. Web `src/modules/finance/leavingEarly.test.tsx` 2/2.
**Database:** `db/tests/run.sh` all 1,695 assertions passed. `db/tests/rerun.sh`: all 217 migrations re-runnable (14 Oct, a fresh database; the 13 Oct run had hit "tuple concurrently updated" on 202 while another run worked the cluster).
**Gates** (`bash scripts/gates.sh lane-a quick`, at c15f9ae7, 4,408 s on a loaded PC): web types 0, api types 0, strip 0; web tests 1,310 of 1,314 - three timeouts (laundry, perBill, newBookingFields) and boundaries (my web test sat in front desk reaching finance's panel; moved to finance, fbf45c63). The four files and mine alone: 5 files, 20/20 pass. The API suite, database, replay and pg16 not run by the quick gate.
**Screen opened** (5351 on `fidato_lane_a`, General Manager, 1280x800, headless Chrome through the manual's own `shoot.mjs`): room 305, A4 Test Kulkarni, booked 9-11 Oct, business date 9 Oct, one night posted; bill settled (₹4,282.95 UPI through the API). Check out showed "Booked to leave 11 Oct 2026. Today is 9 Oct 2026. Nights not stayed: 1 - it is not charged and the room goes back on sale.", the reason box, Check out grey - pressed, nothing happened. Typed "Family emergency", Check out: the booking checked out, departure 10 Oct, the reason in its notes, no room line added; Deluxe on 10 Oct in `app.inventory_grid` 2 sold / 5 available → 1 / 6. FH-2608-4859 (one 2-night line) offered no step - its nights are paid for, so none is freed.
**Left open:** money back on the bill is Part B's (a guest in credit stays blocked). The booking-site line is words only - nothing is sent. The manual: chapter A5 (Check-out) is not written yet; lines for it are in the lane's report.
**Files outside front desk:** night-audit `roomNight.ts`, `index.ts`; `api/src/roleGate.ts`; finance `flows/FolioPanel.tsx`, `leavingEarly.test.tsx` (new).

## 2026-10-14 · Rooms, the Calendar and the Dashboard read only their dates; a payment refreshes only what it changed (the owner's D27-316 (1) and (2))

**Asked for:** through the master. Branch `worktree-agent-aabda194a79ab1bd3` from cp6 fe5e2304, cp6 merged in again at f8bc1b4b (D27-314's 217); scratch copy `fidato_d316` (the 13 October dump, migrated to 217), API 8844, web 5344. Front desk, reports and finance claimed; D27-314's `operations.ts` not touched.
**Shipped:**
- (1) `GET /:code/stays?from&to&board=1` (`api/.../stays.ts`): every booking with a day in the window (arriving by `to`, leaving on or after `from`), whoever is checked in, and the bookings still to arrive that hold a room - a tile's Arriving and Reserved are about any later date. "Holds a room" is asked of the booking's own assignments: on the room join it took 2.7 s for 35 rows (FD-31). Every stays read now ends its order with the booking's id. `data/stays.ts`: `fetchStays(hotel, from, to, board)`. `data/stayview.ts`: the board reads its window once and hands it to finance's `listOpenFolios` (which takes the stays to match, default every booking). `pages/StayView.tsx`: Rooms' names read the desk's day. Reports' `Dashboard.tsx`: today's work reads the day's board, keyed by the date.
- (2) Finance's `FolioPanel.tsx` (FIN-31): a charge, payment, reversal, edit, move or second bill marks every read out of date (asked again when next shown) and asks again now only this stay's reads, the bell, the Rooms board and Folios, giving In house and Due out this stay's balance from its own read. Change rate and check-out still refresh everything.
**Callers of every booking checked:** now bounded - the board (`getStayView`: Rooms, the Calendar, the Dashboard's tiles), Rooms' names, the Dashboard's today's work. Still every booking, by need - All bookings and Find (any booking), Walk-ins (every walk-in), Assign room (every unplaced booking ahead), housekeeping's board, Folios (`listOpenFolios`: a guest who left can owe), a group's rooms, the spa diary (every future arrival), laundry (HTTP).
**Same rows on screen:** in the app's pane on `fidato_d316`, the old board (a copy of the old `stayview.ts`) against the new for 20 windows - every fortnight 22 May to 31 December, a week either side of the business date, the Dashboard's day: equal (JSON) once ties were ordered (two demo bookings of one room arriving one day came back in plan order: 303, 305, 307 in early June). Rooms' names (14 rooms) and the Dashboard's today (16 arriving, 1 to come, 5 leaving, 3-4 still here) equal from both reads on 8, 9, 10 October and 20 September.
**Measured** (`fidato_d316`, 5EL, business date 9 October): every booking 793 rows, 475 KB, 2.8-4.6 s (curl); the fortnight's board 35 rows, 21 KB, 0.13-0.42 s; the day's 32 rows, 0.11 s. As the screens read them, old and new taken in turn (3 each, a loaded PC): the Calendar 7.8-9.3 s → 0.33-0.48 s; Rooms 10.4-14.9 s → 0.28-0.49 s; the Dashboard's board and today 11.7-12.4 s → 0.40-0.58 s. After a payment over In house: 36-37 reads (21 a bill per row) settled 1.5-5.2 s after it → 9-11 reads (this stay's, the bell) in 0.32-0.60 s.
**Proved (each seen failing first):** API `deskStays.test.ts`, 2 new - on the old route both failed (the board read was the desk's), 7/7 pass. Web `boardReads.test.tsx` 2 (the Calendar read every booking twice; Rooms 3 times), reports' `dashboard.test.tsx` 1 new (3 reads of every booking), finance's `billRefresh.test.tsx` 1 ("another row's bill read again: stay-2") - all failed on the old code and pass. `refusedControls.test.tsx` now gives the board's read its guest ids.
**Gates** (`bash scripts/gates.sh d316 quick`, at 1a115a77): web types 0, api types 0, strip 0; web tests 1,295 of 1,304, the 9 timeouts (5-25 s, 1,390 s for the run on a loaded PC) in 8 files that pass alone (149/149: App, admin x2, channel manager, purchasing, reputation, reservations' onePage, front desk). The API suite, database, replay and pg16 not run (quick).
**Screens opened** (5344 on `fidato_d316`, Reception, 1280x720): In house - ₹100 on room 203's Bill: the row went ₹7,482 → ₹7,382 without the list being read; ₹1,890 on 202's (due out): Check out grey "₹1,890 is still owed on this bill." then open, the row ₹0, Due out "3 departures still owing ₹11,705" (was 4, ₹13,595); 202 checked out (everything refreshed, the row gone). Rooms: one board read and the day's names, 17 tiles, 202 Needs cleaning, In house 13. The Calendar, paged back two weeks: one read per window. The Dashboard: two reads of the day, 16 arrivals, Due out 5 · 3 left · ₹11,705.
**Left open:** a cash count and anything else not on screen is marked out of date after a payment, not read - asked when next shown, as the money rule already does on opening. The manual: no line changes (nothing on screen changed).
**Files outside front desk:** finance `data/folios.ts`, `flows/FolioPanel.tsx`, `billRefresh.test.tsx` (new), `checkOutFollowsBalance.test.tsx` (a comment), `MODULE.md`, `DEFECTS.md`, `CHANGELOG.md`; reports `pages/Dashboard.tsx`, `dashboard.test.tsx`, `MODULE.md`, `DEFECTS.md`, `CHANGELOG.md`.

## 2026-10-13 · The desk's lists load only the stays they show; Check out keeps its answer (the owner's D27-313 (1))

**Asked for:** through the master, from the day check (D27-300). Branch `worktree-agent-adc16c45a8c6b2a39` from cp6 d8dc8d2c; scratch database `fidato_d313` (the 13 October demo dump, migrated to 215), API 8841, web 5341. Finance claimed too, for the Bill tab's Check out (FIN-30 there).
**Shipped:**
- `GET /:code/stays?from&to` (`api/.../stays.ts`): only the bookings checked in now and those arriving from..to (`to` defaults to `from`; a day not YYYY-MM-DD is 400), each row as the full list has it. Without `from`, every booking, as before.
- `data/stays.ts`: `fetchStays(hotel, from?, to?)`; `listArrivals`, `listInHouse`, `listDepartures` ask for the business date's rows and filter as before. `data/operations.ts`: the check-in's room list (`assignableRooms`, also New booking's) reads `listInHouse`, not every booking; `checkOutAllowed` went (no caller left). `pages/Arrivals.tsx`: Upcoming asks for the fortnight's arrivals.
- Finance's `flows/FolioPanel.tsx`: Check out is `canCheckOut` on the balance the panel shows - no second query, so no reasonless grey after a payment, and refused with the amount as soon as money is owed (FIN-30).
**Measured** (`fidato_d313`, 5EL on 9 October, curl against 8841): every booking 793 rows, 3.29-4.03 s before (6 runs) and 2.76-6.65 s after (the same read, 4 runs, a busy disk); the desk's day 18 rows, 0.08-0.12 s (6 runs); Upcoming's fortnight 31 rows, 0.12-0.14 s (4 runs).
**Proved:** `api/test/modules/front-desk/deskStays.test.ts` 5 tests - on the old route 3 failed (83 rows for 9, 83 for 22, 200 for 400), all 5 pass. `deskRead.test.ts` - on the old data files failed ("a desk list read every booking": 5 reads of `/stays`), passes. Finance's `checkOutFollowsBalance.test.tsx` 2 tests - on the old panel both failed ("greyed with the bill settled"; "expected '' to match /800 is still owed/"), both pass.
**Callers of the stays read checked:** desk rows now - Arrivals (Today, Upcoming), In house, Due out, the check-in's room list. Still every booking, by need - All bookings (reservations), Walk-ins (every walk-in ever), Assign room (every unplaced future booking), Rooms' names and the Calendar's fortnight (`stayview.ts`, any window), Find (core `CommandPalette`), the Dashboard, housekeeping's board, Folios (`listOpenFolios`: a checked-out guest can still owe), a group's rooms, laundry (HTTP), the spa diary (every future arrival).
**Left open:** Rooms and the Calendar still read every booking twice (the floor's names and the chart's window) - a question for the owner in the master's report. The manual: no line changes (A1's "Check-out stays greyed out, with its reason, until the balance is zero" is truer now).
**Gates** (`bash scripts/gates.sh d313 quick`): at 9c65bdf6 web tests 14 failed - 13 were six finance tests drawing the panel with no `TooltipProvider` (Check out's reason now shows there; fixed in 53e4655f), one an admin timeout. At 53e4655f: web types 0, api types 0, strip 0, web tests 1,298 of 1,299 - the one, admin's `propertiesD27308` "starts Add somebody here on Reception", timed out at 20 s and passes alone (8/8). The API suite, database, replay and pg16 were not run (quick); `deskStays.test.ts` was, 5/5.
**Screens opened** (5341 on `fidato_d313`, Reception, 1280x720): Arrivals Today (16, read `?from=2026-10-09&to=2026-10-09`), Upcoming (15, the same as from every booking), In house (15 rows, 14 rooms), Due out (4, ₹13,595 owing), the check-in dialog (room 204 "Guest still in - Ganesh Patil has not left this room yet", its room read 464 ms), and a ₹1,890 cash payment on room 202's bill: Check out went from grey with "₹1,890 is still owed on this bill." to open in the same moment the headline went to ₹0, never grey without a reason.
**Files outside front desk:** finance `flows/FolioPanel.tsx`, `nextDestination.test.tsx` (its mock of the removed `checkOutAllowed`), new `checkOutFollowsBalance.test.tsx`, six tests given a `TooltipProvider`, `MODULE.md`, `DEFECTS.md`, `CHANGELOG.md`.

## 2026-10-13 · A late departure asked once, and only on or after the departure date; Start here says Save booking (the owner's D27-314 (1)-(3))

**Asked for:** through the master, from the A1/A3/A5 script writer's findings. (1) The late check-out charge that may post twice: reproduce it first; if real, the second Check out reuses the reason recorded and posts nothing again, enforced where the charge is posted. (2) "Leaving after check-out time" only when the guest leaves on or after the departure date; an early leaver is never asked or charged. (3) The Start here card says "Save booking". (4), early check-out, is not this lane's. Branch `worktree-agent-a9eb2caeb81728c14` from cp6 a4fe4a46. front-desk was held by the D27-313 (1) helper, so this lane claimed `core` with a note and touched only the check-out POST route here (clear of FolioPanel's Check out and CheckInFlow).
**Reproduced (1)** on a scratch copy of the demo (`fidato_d314`, from `fidato-before-day-check-13oct.dump`, migrated to 215, ₹1,000 late fee on 5EL), as Reception in the app's own pane: Kapil Ganjoo, room 206, nothing owed. Check out → "Leaving after check-out time" → reason → Late check-out ₹1,000 + GST ₹50, "₹1,050 is still outstanding". Settle ₹1,050 cash → ₹0. Check out → the dialog again, empty → reason → a second ₹1,000 + ₹50, ₹1,050 owed again, the first reason overwritten (database: two `late_checkout` lines, 15:46:09 and 15:46:57). Real, and a loop. FD-29.
**Shipped:**
- Migration `217_late_departure_on_the_day.sql` (after 216, D27-313 (2); cp6 faa0758a merged into this branch for it): `app.departure_is_late(hotel, at, departure)` - the hotel's BUSINESS date on or after the departure date, and the hour on the property's clock past check-out time. The two-argument version (063, hour only) is dropped. The A5 script's early leaver departed after the business date, and "Due out" is the business date too (FD-30).
- `api/src/modules/front-desk/operations.ts`, the check-out route: one query, `departure_is_late(hotel_id, now(), check_out) and late_checkout_at is null`, read after the stay's row lock. A late departure already recorded is not asked again and not charged again, whatever the body sends; an early leaver is never asked. No screen has a late rule of its own (`src/lib/rules.ts` has none; FolioPanel opens the dialog only on the route's `needs`), so no screen changed.
- (3) `src/components/app/startHereCards.ts` (core): "Fill in the guest and the nights, then Save booking."; the manual's A1.9 table (`docs/manual/chapters/a1.html`, rebuilt).
**Proved** (each seen failing first):
- `api/test/modules/front-desk/lateDeparture.test.ts` (new, its own property FLD, business date set per test). On the old route and 063: 3 of 4 failed - the early leaver was asked (`needs: "late-reason"`), the second check-out was asked again, a reason sent again posted a second charge (2 lines); "on the departure date it is still asked" passed, as it should.
- `db/tests/modules/front-desk.sql` "late departure", 6 checks (before / on / after the date, 10:30 on the day, the business date not the clock's, one version left): before 217 the suite stopped at the missing function. After, with cp6's 216: `db/tests/run.sh` all 1,695 assertions passed (late departure 6/6, early late 13/13); `db/tests/rerun.sh` "all 217 migrations are re-runnable", exit 0.
- API, after: `lateDeparture` 4/4, `feesAndDayUse` 9/9, `nightAudit` 23/23, `formIII` 15/15; `firstNight` 21/21 (three of four runs, the last alone; the other, beside other runs, had two 20 s timeouts in tests this change does not reach).
- `bash scripts/gates.sh d27-314 quick` at 1ba71cc6: web types 0, api types 0, strip 0 (219 files), web tests 1,296 / 1,297 - the one, `stayViewNoRooms` (a find under load), passes alone with `migrationNumbers` (2/2). The run before the cp6 merge failed `migrationNumbers` on the 216 gap, as expected. `nightAudit`'s late stays now give Pune's rooms back clean in its late block's teardown: they leave today, so the next fixture's clear-out released and dirtied them, and `formIII` ran out of rooms (seen once, fixed).
- `src/components/app/startHereCards.test.ts`: received "Confirm the booking" before; passes after, with `src/test/manual.test.ts` (4/4).
- Changed to the rule: `nightAudit.test.ts`'s late fixtures now arrive yesterday and leave today (they left tomorrow - an early departure); `feesAndDayUse.test.ts`'s late fee test moved to `lateDeparture.test.ts` (a stay checked in on the business date leaves early); `suite.sql`'s two calls pass the departure date.
**Screens** (the app's own pane, `fidato_d314` with 217, Reception, 1280 px, business date 9 Oct, clock past 11:00): Rekha Gaikwad (room 201, departing 9 Oct, a late leaver) - Settle ₹3,890.08, Check out → "Leaving after check-out time" → "Late train, agreed at reception" → Late check-out ₹1,000 + ₹50, ₹1,050 outstanding → Settle ₹1,050 → Check out → no dialog, "Rekha Gaikwad checked out"; one late line. Ananya Bose (room 207, departing 10 Oct, an early leaver) - Settle ₹2,957.46, Check out → no dialog, "Ananya Bose checked out"; no late line, no late record.
**Left open** (questions in the master's report): a day use leaves on its arrival day, so after check-out time it is asked the late question (unchanged); live may already hold a late charge posted twice (a read-only count needs the owner's yes); D27-315 Part A (early check-out shortens the departure) must ask the late question before it moves the date, or an early leaver becomes "on the date"; still saying "Confirm the booking" for New booking: `manual-rest`'s `a1.html:564`, reservations' `MODULE.md` (lines 197-202) and `docs/go-live/staff-sheets-5EL.md:28`.
**Files outside front desk:** `db/migrations/217_late_departure_on_the_day.sql`, `db/tests/suite.sql` (two calls), `src/components/app/startHereCards.ts` and its new test, `docs/manual/chapters/a1.html` + `manual.html`, `api/test/modules/night-audit/nightAudit.test.ts` (fixture dates).

## 2026-10-12 · A room's cash count includes its group's master bill (the owner's D27-307 (5))

**Asked for:** through the master. The ₹2 lakh cash count (Income-tax Act s.186, was 269ST; D25-40) was one-sided for groups: the master bill's Settle (D27-305) counted its rooms' cash, but a room's own count did not see cash taken on its group's master bill. Each room's count is to include it, changed in the one place every caller goes through, by a migration that is replay-safe and changes no figure for a stay in no group. Branch `worktree-agent-a18a6aa96d834cf94` from cp6 9c55050e. Claimed here, not in finance: finance was held by another helper (D27-307 (2)(4)), and the count's database and API tests have lived in front desk since D25-40.
**Shipped:**
- Migration `214_cash_with_the_master_bill.sql`: `app.cash_taken(stay, date)` re-made with the same signature, return type, language and security (invoker), its body as 142's plus one join condition: the group's master folio (`group_id` set, no stay) is joined once, through the stay itself, and counted on any day, as the group's rooms are. A stay with no group has `group_id` null, which matches no folio. The stay's payment route (`postings.ts`) already asks this function; nothing in the API changed. The master's own Settle keeps its count (the master's and its rooms' cash).
- `MODULE.md`: the cash rule under "Rules that bind it".
**Proved:** `db/tests/modules/front-desk.sql`, three new checks on the cash fixture (₹25,000 cash on the group's master, dated another day): room A counts 125,000 and room B (another guest) 105,000; stays in no group keep 70,000 / 30,000 / 40,000. Seen failing first: `db/tests/run.sh` without 214, 2 failed (A 100,000, B 80,000), the unchanged check passing; with 214, all 1,672 assertions passed (cash limit 8/8). `db/tests/rerun.sh`: "all 214 migrations are re-runnable", exit 0. API, with 214: `masterBill.test.ts` 8/8 and `front-desk/cashLimit.test.ts` 13/13 (21/21). **Screen** (the app's own pane, a scratch copy of the demo, `fidato_cash214`, as Reception, 1280 px): the A2 Test Mehta wedding group, host account opened, a ₹1,60,000 line put on it (by SQL - a confirmed group has no nights posted yet), Settle ₹1,50,000 Cash with Form 97 taken; then room FH-5EL-2610-5042's Bill, Add charge ₹70,000 food, Settle ₹82,600 Cash: "Could not settle - Cash of ₹2,00,000 or more from one guest is not allowed (Income-tax Act s.186). ₹1,50,000.00 has been taken in cash already, so less than ₹50,000.00 more can be cash. Take the rest by card, UPI, cheque or bank transfer." No payment written on the room. Before 214 that room's count was ₹0.
**Left open:** the master's count and the room's are still two queries (the master's in `postings.ts`, inline); they now agree on the group, but the room's also counts the guest's other stays that day and the master's does not (a question for the owner, in the master chat's report).
**Files outside front desk:** `db/migrations/214_cash_with_the_master_bill.sql` (the master's folder; number 214 given by the master).

## 2026-10-04 · The property picker opens the same screen; the menu's words; offline balances marked (the owner's D27-271, 1, 2 and 4)

**Asked for:** through the master, from the manual's questions. Branch `worktree-agent-afd6a66305910bfb0` from cp6 877ea67a. Item 3 (the Calendar's prices) is not this lane's. `AccountMenu.tsx` (core) edited for item 1 with the master's leave.
**Shipped:**
- (1) Picking a property in the account menu sets the property every screen reads (`useUi`) as well as the session's, and moves the address to the same screen for it: the code in `/h/:code/...` or `/pos/:code/...` swapped, the rest and the query kept. Where the role there may not open that screen (`mayReach`) or the property does not have its module (the menu built with its modules, the sidebar's own `["modules", code]` read), it opens that property's first screen, worked out as the landing after sign-in does (`homePath`, then `workingHomeFor`). An address with no property (`/settings/...`, the Dashboard) stays where it is. TopBar has no property picker of its own; this is the only one.
- (2) Arrivals' switch says "Today / Upcoming" and In house's "In house now / Due out", the menu's words. Page titles already matched the menu ("Arrivals", "In house", "Due out"). "current stays" stays a Find a screen keyword.
- (4) While `isOnline()` is false, In house and Due out show "Balances as of 4:36 PM, may be out of date." under the header (the query's `dataUpdatedAt`, `timeOnly`), for a role that sees balances. Online, nothing changes.
**Found:**
- The account menu never changed the property the Settings pages and most screens read (`useUi.hotelId`): only the session's id and so the business date. On `/settings/...` picking a property changed nothing on the page. Now it does (for the master: a root MEMORY entry).
- FD-25: with the line down and the wifi up, the balances' re-check failed and the list's error replaced the rows. Fixed with item 4.
**Proved:** written first and seen failing: `src/components/app/accountMenu.test.tsx` 7 (the address for `/h/` and `/pos/`, Settings and the Dashboard left alone, the role and the module refusing, the menu moving the address and both properties, Settings staying put) and `menuWordsOfflineBalances.test.tsx` 5 (both words, the note offline only, on Due out, the rows kept with the line down). Broken on purpose: `opens` forced true fails 2; the error passed on again fails 1. `signOut.test.tsx` now renders the menu in a router. Web tsc 0. App.test, src/components/app, boundaries, primaryAction, front-desk, reservations, signOut: 36 files, 238 tests.
**Screens** (the app's own pane, this copy's preview build on the demo snapshot, as the Owner, 1280 px): Arrivals › Upcoming at 5EL, Agra picked: `/h/AGR/arrivals/upcoming`, "Arrivals · Fidato Agra", Agra's dates (3 to 16 April 2027) and its empty list. Settings › Profile at Agra, 5 Elements picked: the address stayed, the page became 5 Elements'. In house: 8 rows and no note; offline, "Balances as of 4:36 PM, may be out of date." with the rows; Due out the same with its 3 rows and "3 departures still owing ₹11,495"; online again, no note.
**Then (D27-273, 3685cd65):** a record's address (`/h/:code/equipment/:id`, `/h/:code/stays/:id/bill`) lands on the new property's matching list (Equipment, In house) instead of "no such record". The manual (`docs/manual`) still says "Next fourteen days" and "Current stays": the manual's lane.
**Files outside front desk:** core `src/components/app/AccountMenu.tsx`, `src/components/app/accountMenu.test.tsx` (new), `src/lib/signOut.test.tsx`.
## 2026-10-04 · The Calendar shows each night's own price (the owner's D27-271, item 3)

**Asked for:** through the master. Branch `worktree-agent-acc5dbcb7470b128c` from cp6 62fa2c30; database `fidato_cal271` (migrated to 196, demo loaded).
**Shipped:**
- `GET /:code/calendar-prices?from&days` in `api/src/modules/front-desk/stays.ts`: each room type on each night, `app.price_for(type, 'EP', night)` - the Rates screen's main row. The night's own price (a base, or the master's plus a difference), else the standard (rack) price, else null. No price worked out here.
- `data/stayview.ts`: `getStayView` asks it once for the whole window, beside the rooms and stays; each night's figure replaces the business date's price repeated across the fortnight (`rackFor`, and its "Stage 9" comment, are gone). A 404 reads as no prices, as `getHouseNow` does.
- Core, one entry: `api/src/roleGate.ts` - the read is for the Calendar's readers (`reservation` view), who all saw a price on every night before.
**Found (FD-26, open):** a price saved on Rates does not reach the Calendar until something else refreshes its cached window (`stay-view`: `staleTime: Infinity`, persisted). The fix is one line in inventory's `Rates.tsx`; written on Requests in `MODULE.md`, not made.
**Proved:**
- Each new test seen failing on the old code first, then passing.
- API `calendarPrices.test.ts` (FCP), 5: a night with its own price shows it (2,500); the nights either side show the standard 3,000; an unpriced type is null every night; every figure equals `GET /pricing?plan=EP`'s cell; a bad date is refused. With `roleGate.test.ts`: 2 files, 84 passed.
- Web `data/stayview.test.ts`, 26 (4 new): the night's price, the standard price, null for none, and one read `?from=<start>&days=14`.
- App, components/app, boundaries, front-desk and reservations: 32 files, 226 tests, exit 0. Web and API tsc exit 0; strip-check 210 files.
- Screen, 1280 px, `fidato_cal271`: set Superior's base for Tue 6 Oct to ₹5,200 on Rates; the Calendar showed 5.2k that night and 4.1k (the standard) on the others, from one `calendar-prices?from=2026-10-04&days=14`. With Deluxe's standard price cleared, every Deluxe night showed "-".
**Left open:** the Rates refresh above; the owner's question on base occupancy (the master's report).

## 2026-10-03 · The way of paying is set on Money (the owner's D27-259 Q1) - the cash lane's

**Shipped:** Front desk rules shows the default way of paying and no longer edits or sends it; it is set on Settings › Money › Payment methods. **Proved:** `frontDeskRules.test.tsx` - the save carries no `defaultPaymentMethod`.
## 2026-10-03 · Phase 5 of the settings plan: the front desk's settings and the lists (the owner's D27-260)

**Asked for:** through the master, plan first (approved with every recommendation, D27-260). Branch `settings/frontdesk-3oct` from cp6 8181f452, console contract 106e819b merged; migration 192 (renumbered at the merge).
**Shipped:** migration 192: `hotel_lists` (market segments seeded with today's five; ready reasons for block, cancel, void, bill correction), `hotel_holidays`, `vip_levels` (one list for the group; `guests.vip_level_id`), `room_blocks.was_status`, and the hotel's settings (default guarantee and bill-to, required booking fields, three housekeeping switches, ID types Off, state colours, the restaurant's round-off, how a complimentary room and a day use count). `lists.ts`: the lists, holidays, VIP levels and `PATCH /:code/desk-settings` (roleGate: reads `anyone`, changes `SETUP_CHANGE`). Every screen reads the settings and holidays from `GET /api/hotels` `deskRules`. Console pages (`desk.settings.ts`): front-desk/front-desk (taking over the stand-in) and lists/market-segments, reservation-types, reasons, holidays, id-types, vip, built on one `ListEditor`. On the desk: New booking starts on the guarantee and bill-to, offers the hotel's segments and says a missing required field (the server refuses it, the desk's route only); the ready reasons as chips under the cancel, void, block and three bill-correction reason boxes; the Calendar shades holidays (the name on hover) and takes the state colours; Rates shades holidays; IDs that are Off leave the desk's choice and the guest's online form; Mark VIP asks the level, and the stay shows "VIP · Gold".
**Found:** a day use is not counted in "Sold Room" today (it has its own line) - the master was told "one room"; the switch's Off keeps today's zero and On adds half a room.
**Proved:** see the master's report (deskSettings API and web tests).
**Files outside front desk:** db/migrations/192; core `api/src/routes/hotels.ts`, `routes/guestDoor.ts`, `src/lib/api.ts`, `roleGate.ts`, `src/data/repositories/types.ts`; reservations `groups.ts`, `pages/BookingPage.tsx`, cancel flows; housekeeping `roomStatus.ts`, `flows/OutOfOrderFlow.tsx`; guests `directory.ts`, `GuestIdFields.tsx`, `data/directory.ts`; one-line edits: reports `figures.ts`, `builders/manager.ts`; pos `till.ts` (round-off); finance `flows/FolioPanel.tsx` (three reason chips); inventory `pages/Rates.tsx`; night-audit `nightAudit.ts`; online-checkin `GuestPage.tsx`, `data/guestPage.ts`.

## 2026-10-03 · The front desk's rules, per hotel (the owner's D27-243 Settings phase 3, D27-246)

**Asked for:** through the master; plan for 3.3 agreed. Branch `settings/phase3-2oct` from cp6 f6eee640 (76f38f2a merged); migration 189, 187 at the merge.
**Shipped:** one "Front desk rules" card on Settings › Operations (`components/FrontDeskRules.tsx`, through `index.ts`; one line in admin's `Settings.tsx`), saved by inventory's `PATCH /:code/front-desk` and read by every screen from `GET /api/hotels` (`deskRules`), fetched again after a save. Each rule starts on what the code did:
- 3.1 the way of paying the desk's screens start on: the bill (finance's `FolioPanel`), a function's bill (banquet's `FunctionBill`), New booking's advance. The till keeps Cash.
- 3.2 "The desk may overbook" (on): off, the desk's booking - a group's, whole or not at all - is refused past a full house like a machine's (`makeBooking`).
- 3.3 the advance before check-in: none / the first night / the whole stay. Check-in refuses with the amount: "An advance of ₹2,100 is owed before check-in (the first night ₹2,100, paid ₹0). Take it on the Bill tab." Asked: the agreed rate and its GST per night (no GST rule for rooms: the rate alone); paid: payments less refunds on the stay's own bill (New booking's advance counts). Never asked of a company's booking, a room the group's host pays for, a complimentary room, or a booking-site booking "Prepaid on the booking site" (D27-246: ticked by default; the desk unticks it on New booking or on the check-in). No override. The check-in dialog holds Check in with the server's own figure (the express read gains `advance`, `bookingSite`, `prepaidOnSite`, and `?prepaid=false`).
- 3.4 the weekend days, shading only: the Calendar (`isWeekend(iso, days)`) and inventory's Rates.
- 3.6 what the ID, the nationality and the title start on: check-in and New booking (guests' `deskGuestId`: the ID type only for a guest of the hotel's nationality, never an Aadhaar from abroad).
**Proved:** API `frontDeskRules.test.ts` (FRL): 8 cases; on the old code the 6 that are new fail (the 2 that keep today's behaviour pass both times). Web `frontDeskRules.test.tsx`: 4 cases, all fail on the old code. The folders touched and the guards (front desk, guests, reservations, banquet, admin, inventory, finance's flows, primaryAction, navigation, boundaries, App): 42 files, 291 tests. Web and API tsc 0.
**Screens** (the app's own pane, as the owner, `fidato_s44` at 189 (187 on cp6); 1280 and 375 px): the card under the front desk's hours, its editor (way of paying, advance, the overbook switch, the seven weekend days, ID, nationality, title); saved UPI, the first night, Friday and Saturday, Aadhaar - the card read them back at once. The Calendar shaded Fri 9 and Sat 10 Oct, not Sunday. Rohan Desai's check-in (direct, no payment): the ID started on Aadhaar, and after the ID and the early reason Check in held with "An advance of ₹3,150 is owed before check-in (the first night ₹3,150, paid ₹0). Take it on the Bill tab." At 375 px "Advance before check-in" ran into "Weekend" - the card's labels now wrap. The rules were put back to their defaults afterwards.
**Files outside front desk:** `db/migrations/189_front_desk_rules.sql`; core `api/src/routes/hotels.ts`, `src/lib/api.ts`; inventory `inventorySetup.ts`, `pages/Rates.tsx`; reservations `book.ts`, `groups.ts`, `data/groups.ts`, `pages/BookingPage.tsx`; finance `flows/FolioPanel.tsx`; banquet `components/FunctionBill.tsx`; guests `components/GuestIdFields.tsx`, `index.ts`; admin `pages/Settings.tsx`.

## 2026-10-02 · The check-in laid out like New booking; express check-in; a room dirtied only by a guest (the owner's D27-236, D27-237, D27-239, D27-242)

**Asked for:** through the master, plan first for the server pieces. Branch `frontdesk/onepage-2oct` from cp6 3336a219; migration 182; database `fidato_s44`.
**Shipped:**
- The Calendar's room types always open: no fold, no chevron (D27-236 4.1).
- One line in every screen's top bar when the business date is behind the hotel's today - "Business date 11 Sep, 21 days behind today (2 Oct). Close the days in Night audit." - Night audit a link only for who may reach it (D27-237 4.2; core: `GET /api/hotels` gains `today`, `components/app/BusinessDateBehind.tsx`, `TopBar.tsx`).
- The check-in dialog laid out like New booking (D27-236 3.1-3.3): the room given on one line with Change room, the grid only when needed; the ID; an early arrival only when early; offers; on the right the dates, the party and the meal plan as they stand, each with Change, and the rate. Explanations behind (i). The dialog is the wide one (760 px) so the two columns fit; on a phone they stack. A given room somebody has not left yet says who, under its line (the grid's tooltip said it). GU-2, CRM-3, D27-193, D27-204 and Form III/C unchanged.
- Express check-in (D27-242): only THIS stay's own confirmed online submission, never a document from an earlier visit; decided by the server; never for a foreign guest. `GET /:code/stays/:id/express-check-in`; the check-in takes that document when the desk sends none. The dialog: "ID confirmed from online check-in: Aadhaar ••••9012", "Use a different ID".
- FD-10, FD-12 fixed (migration 182, 185 at the merge; DEFECTS). Check-in lets go of the stay's other advance room before it marks the stay checked in.
**Proved:** API `roomCleaning.test.ts` (FCL) 3/3, all fail on the old trigger; `expressCheckIn.test.ts` (FEX) 4/4, all fail on the old code. Web `businessDateBehind.test.tsx` 2/2 and `front-desk.test.tsx` "no group that folds", each failing on the old screen; `checkInChecks.test.tsx` "laid out like New booking" 3 cases fail on the old dialog; with the nine older check-in cases updated (they wait for "Room 204" and open the party's Change), checkInChecks, earlyCheckIn and formIIICheckIn 14/14. Web and API tsc exit 0.
**Screens** (the app's own pane, as Reception, `fidato_s44` migrated to 182): an Indian guest with a confirmed online check-in at 1280 px - "Room 202 · Clean" with Change room, "ID confirmed from online check-in: Aadhaar ••••••••0124" with Use a different ID, the stay on the right; Check in landed with no skip note and "Room 202 · 1 night" ₹3,000 + ₹150 posted. A guest with none at 375 px - "Room 203 · Guest still in", "Omkar Shinde has not left this room yet.", the ID fields; Change room opened the one-column grid, 204 picked went back to one line; the stay below, meal plan's Change opened its list; no sideways scroll. The top-bar line at 375 and 1280 px ("Business date 2 Oct, 1 day behind today (3 Oct). Close the days in Night audit.", with 5EL's clock moved ahead in my copy and put back). The Calendar: no group folds (0 `aria-expanded` on a room type, 17 room rows). FD-10 live: rooms 204 and 207, let go by bookings that never arrived, stayed clean.

## 2026-10-01 · A day use can be amended (the owner's D27-229)

Branch `fix/dayuse-booking-1oct`. **Shipped:** migration `176_a_day_use_can_be_amended.sql` - `app.amend_stay` takes check-out = check-in (only a departure before the arrival is refused), counts a day use's own charged day as inside it, and keeps its same-day hold. The rate is still not touched: a day use keeps its typed price. `PATCH /:code/stays/:id` refuses turning a day use into nights or a stay into a day use, in words: the rate is a day's or a night's. Change dates (`AmendStayFlow.tsx`) saves a day use's change ("Day use, in and out on …, at its day price") and says why a conversion is refused. **Proved:** `feesAndDayUse.test.ts` "can be amended, and keeps its price; it does not turn into nights" (refused "a stay ends after it starts" before 176).

## 2026-10-01 · The early and late fees say what they are; a day use is charged at check-in (the owner's D27-223, D27-225)

**Asked for:** through the master, after the pre-launch review. Branch `fix/fees-dayuse-1oct` from cp6 9a9e7a3b; database `fidato_s44` at 175.
**Shipped:** check-in's "Early check-in" and check-out's "Late check-out" are posted with source `early_checkin` and `late_checkout` (were `front_desk`), so finance's bill puts them under Room (D27-223). A day-use stay (out the day it comes) is charged its day rate with GST at check-in - "Room 102 · day use" - through the night audit's own `roomNightsDue`/`postRoomNight`, like a first night; complimentary nothing, no GST rule nothing; the run never charges a day use (D27-225).
**Proved:** `api/test/modules/front-desk/feesAndDayUse.test.ts` (its own hotel, FFD): the early fee's source on the posting, the Bill tab and the printed bill; the late fee's; the day use posted with its words and GST; complimentary and no-rule nothing; the run's read leaves a day use out. The fee and day-use cases fail on the old code.

## 2026-09-30 · The first night is charged at check-in; an early arrival's hold moves with it (D27-204, D27-205, FD-24)

**Asked for:** the owner's D27-204 and D27-205, through the master, plan first. Branch `fix/booking-bill-30sep` (cp6 634f8622 merged in), the booking and bill lane; database `fidato_s44` at 166, no migration; API 8901, web 5301.
**Shipped:**
- `POST /:code/stays/:id/check-in` posts the first night's room charge and GST as its last write, dated the business date, by calling the night audit's own code (`night-audit/roomNight.ts`: `roomNightsDue` for this one stay, then `postRoomNight` with source `check_in`). Same transaction, after every refusal (MEMORY 243) and after the room hold, which names the room on the line. The audit finds that night charged (D24-14's rule, unchanged) and posts each later night. Complimentary: nothing. A room routed to its group: on the group's bill. No GST rule for rooms: checked in, nothing posted, the audit posts it once the rule is set (D27-205).
- FD-24: a check-in that moves the arrival now asks the room's clash from today and holds the room from today (DEFECTS).
- `POST /:code/stays/:id/move` with a new rate on the arrival day puts tonight's posted night right to it (finance's Edit, "Room move: upgrade"), asked before `app.move_room` writes (D27-205).
**Found:** FD-24. And finance's Edit and Reverse could not find a stay's own room night on its group's bill (finance DEFECTS FIN-23), which the routed first night made reachable.
**Proved:** `api/test/modules/front-desk/firstNight.test.ts`, 14 tests: 11 fail on the old code; the move and the group's-bill lookup each fail their own test when taken out alone. The nine files that call check-in, one at a time: identity 7, guards 45, roleGate 63, guests/formIII 15, guests/notSamePersonAndBookingSites 11, guests/oneGuestOneRecord 28, inHouseRule 14, dayAndRoom 10, deskChecks 15 - all passed. Two of them flipped and were changed: `guests/formIII` "checks out with it" pays the night first (a same-day leaver owes it, D27-205; 3 cases had failed from that one check-out), and `dayAndRoom`'s two FD-17 cases take room 107, because 104 and 105 are now held from the 26th by that file's own early arrivals (FD-24; they had relied on the missing hold). Also one at a time: night-audit 23 and 20, reports 1, 1 and 31, finance's 18 files (106 tests), front desk's badStayId 3, cashLimit 13 and firstNight 14 - all passed. `dayAndRoom` timed out once on a loaded machine (20 s on one case) and passed three runs after; the two new calls in check-in measure 13-26 ms and 6-8 ms.
**Screens** (the app's own pane, desktop and 390 px, as Reception then the owner): check-in → the Bill tab shows "Room 210 · 1 night · 30 Sep · Test Reception ₹3,809.52", two nights to come, Due ₹12,000.00; an upgrade move to 302 at ₹4,500 → the night struck through, its reversal "(why: Room move: upgrade)", the night again at ₹4,500.00, Due ₹14,175.00; the night audit of 30 September posted 2 rooms, neither of them this one; on 1 October the interim bill showed the night to be posted; the audit of 1 October posted "Room 302 · 1 night".
**The Move dialog** said "Nights already posted stay as they are", which on the arrival day is not true of tonight; with the master's yes it says "Nights before tonight stay as they are". **Left as it is** (the master): the corrected line reads "Room 210" for a night slept in 302 - a room night's words are not edited, and the reversal beside it says "Room move".

---

## 2026-09-30 · The walk-in route is gone (Rule 2b: no dead code); two rules it held are kept (D27-197)

**Asked for:** the master's cleanup lane. `POST /:code/walk-ins` has had no screen since 29 September, when New booking's one page took the walk-in (D27-158). Branch `cleanup/walk-in-route` from cp6 dfc5d39, cp6 672ae1b merged in; copy `.claude\worktrees\quizzical-bouman-ff2071`; no servers, no database of its own (`npm test`'s scratch one only), no migration. Front desk was held by `fix/booking-bill-30sep` at the start; the master said to go ahead, the files being disjoint, and the claim was taken once that lane let go.
**Shipped:**
- The route is out of `api/src/modules/front-desk/operations.ts` (346 lines, and two validators its import no longer needs), its rule and `WALK_IN` out of `api/src/roleGate.ts`, its pattern out of `src/lib/offline.ts` (core, asked for by the master). Callers before the cut, by grep: five API test files, roleGate and the offline queue - no screen, no other service.
- D27-197, the owner: at check-in, "IN" typed never replaces a foreign nationality on file, and Form III is asked of the one on file (FD-23). It was the walk-in route's rule; it is the check-in's now, from Arrivals too. A wrong nationality is corrected on the guest's record.
- D27-197: a booking is at most 90 nights (`MAX_NIGHTS`), as the walk-in route held it and Change dates does - one refusal in reservations' `makeBooking`, above the first write. It reads "Nights is a whole number from 1 to 90."
- A booking on a switched-off source is told where to fix it again: "That booking source is not on the list any more. A manager can switch it back on under Property setup → Booking sources." (reservations' `book.ts`; the walk-in route's hint, with the section's new name).
**Tests moved onto the booking plus the check-in**, which is what "Check in now" sends: `guards` (segment, source, seller, single lady, the reference, the Walk-in channel, NULL not empty, a switched-off channel, a refusal that leaves no guest), `deskChecks` (the ID or a reason, the Aadhaar, the skip reason kept, 400 nights, -2 nights, children, phone, email), `inHouseRule` (FD-8, D21-36, rule A's fixtures), `dayAndRoom` (an untyped rate is priced at the base, cp6's new case), guests' `formIII` (asked what check-in asks; lands on the register; a returning foreign guest stays foreign), guests' `oneGuestOneRecord` (YES keeps her record and both ticks; Guest 360's real charge is posted through `/stays/:id/charges`, the check-in posting no room night). `offline.test` pins check-in, assign and unassign. Reservations' `reservationInserts` said "two doors" and now says one. No case was deleted.
**Found:** FD-23, and the missing night limit, both above. A refused check-in from the one page leaves the booking standing (D27-158), so "writes nothing" in the old walk-in cases is now "nobody is checked in" for the check-in's refusals and still "no guest" for the booking's.
**Seen failing first:** "Nights 400" (200, not 409), the switched-off source's sentence, and the returning foreign guest (200 and IN, not 409 and GB) - each on the code before its fix.
**Left with no caller, none of them front desk's to remove:** `app.walk_in_source()` (085; a migration, and these tests still ask it which source is the Walk-in one), `canConfirmWalkIn` and `rateOverrideNeedsReason` in `src/lib/rules.ts` (the master's, noted 29 September), and the night audit's whole-stay line rule (D24-14), which now serves only walk-ins taken before today.
**Proved:** each API file alone, `cd api && npm test -- <file>`, all passed: guards 45, deskChecks 15, inHouseRule 14, dayAndRoom 10, formIII 15, oneGuestOneRecord 28, reservationInserts 2, roleGate 63 (its "no rule names a route that is not mounted" is the route's pin), and the others that book or check in - bookings 15, newBooking 21, identity 7, guestDoorBehindTheCode 31, notSamePersonAndBookingSites 11, suInbound 9, crsAnswerWorkflow 7, inclusiveGst 5, rateBeforeArrival 1, cashLimit 13, checkinLink 5, viewVoucher 3. Web `npx vitest run` 819 passed; `npx tsc -b --force` and `api` `tsc --noEmit` exit 0; strip-check 165 files; oxlint 0 errors. The full API suite and the database suite were not run. No screen was opened: nothing a screen draws changed, and the two new sentences reach the one page as the server's reason in its "Not booked" toast.

## 2026-09-30 · The rack is today's price in the new model (162, D27-188) - the master's follow-up

Branch `fix/booking-bill-30sep` (cp6 merged in), database `fidato_s44` at 163. The Rooms and rates lane moved every reader of the old rack to `app.price_for`; front desk's last two were left. **Shipped:** `stays.ts` - a stay's `rackTariff` is `app.price_for(type, 'EP', the business date)`, once per room type (a CTE), so a hotel priced only by a base shows its price on the stay panel and the check-in, not a dash. `operations.ts` - the walk-in route's rack the same way (no screen calls the route; the cleanup lane removes it - nothing removed here). **Proved:** dayAndRoom 10/10, both new cases failing on the old code (null for 2500; "That room type has no rate set"); deskChecks 15, inHouseRule 14, formIII 15, oneGuestOneRecord 28, guards 45, each file on its own; strip-check 165 files; both tsc clean. Screen, desktop and 390 px: Deluxe with no old rack and a base of ₹3,111 shows "Rack rate ₹3,111" on its booking panel.

## 2026-09-30 · Booking and bill (D27-187, D27-193)

Branch `fix/booking-bill-30sep`, the booking and bill lane; the whole account is reservations' CHANGELOG, same date. Here: a check-in more than a day early shows the move and its cost and needs Confirm, `confirmMove` on the server (FD-22; dayAndRoom, earlyCheckIn); Change rate and View voucher on the panel's menu (changeRateBeforeArrival); `/stays/:id/inclusions` answers 404 on a bad id (FD-21, badStayId).

## 2026-09-29 · Check-in on one page; the walk-in is New booking's page (D27-158, D27-163)

Branch `frontdesk/one-page-29sep` (from cp6 7980862; cp6 59df358, round F, merged in), copy `.claude\worktrees\modest-wilson-2807a1`, database `fidato_s32`, API 8873, web 5273.
**Shipped:** `flows/CheckInFlow.tsx` - the five steps (Guest, Room, ID, Rate, Done) are one page under one Check in: Arrivals, row, Check in, Check in (8 clicks to 3). Same boxes, same call, same body; the ID is guests' shared `GuestIdFields`. Check in is greyed with its reason under it, "Pick a room." until a clean room is chosen (the speed lane's finding 6). `pages/StayView.tsx` - a free room's tile and the Calendar's empty cell open `/h/:code/book?room=&date=`. Removed `flows/WalkInFlow.tsx` and the client's `createWalkIn`; the server's `POST /:code/walk-ins` stays, called by no screen. Front door: `checkIn`, `assignableRooms`, `listInclusions`, `addStayInclusion` for the one page.
**Found:** FD-20, the room tiles cut their pill at 390 px - fixed (7c0373e).
**Proved:** checkInChecks (+ "Pick a room"), earlyCheckIn, formIIICheckIn, refusedControls (+ a free tile opens the page on its room and today), actorFromSession: all passed. On screen: Lata Bhosale checked in to 209 from Arrivals in one page; a walk-in from free room 208.
**Left open:** `canConfirmWalkIn` and `rateOverrideNeedsReason` in `src/lib/rules.ts` (the master's) have no caller now.
**Commits:** 999cf18 (front door), 20336aa, c59ad92, 7c0373e.

---

## 2026-09-29 · Fix round F (QA leftovers, D27-149), part D: one occupancy, Sellable 17, EP not RO, dates and words (D27-151, D27-164; QA FD-10, FD-12, FD-13, FD-14, FD-15, FI-18, BK-9, BK-10, RO-4)

**Asked for:** the master's part D, after round D merged. Branch `fix/leftovers-28sep` (cp6 7c52bb9, round D, merged in), copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:**
- D27-151: the Calendar footer's occupancy counts nights as the Manager report does (bookings confirmed, in house or checked out, complimentary in; no-show, tentative and day use out) - `data/stayview.ts`. 26 Aug on fidato_s30: 35%, as the Dashboard (was 41%).
- D27-164: the chip that counts the sellable rooms reads "Sellable 17" (FD-13); check-in and walk-in offer "EP · Room only", "CP · Room + breakfast", "MAP · Room + breakfast + one meal" and no RO - a booking already on RO keeps it (FD-15, `MEAL_PLAN_CHOICES` in `data/operations.ts`).
- FD-10: the check-in room step names "Occupied" and "Guest still in" (it said "clean").
- FD-12: the amend and walk-in dialogs print dates as 25 Aug 2026. FD-14: "Left empty, the rack rate is charged."
- FI-18: "₹784 over" has a real space (`StayTable.tsx`). BK-10: a voided booking reads "Void". BK-9: More options points to Assign room on the Calendar.
- In house and Due out skip the per-stay bill reads for a role without bills (round B's note).
Wording only in CheckInFlow and WalkInFlow (D27-158).
**Proved:** `data/stayview.test.ts` "counts a night as the Manager report does…" fails with the old footer ("41.2 to be 35.3"); web front-desk 12 files, 72 passed; tsc -b exit 0. On screen: Calendar "Sellable 17", 35% for 26 Aug; Folios "₹784 over"; the walk-in form "Room 209 · arriving 26 Aug 2026", its plans and the rack line.
**Not seen on screen:** FD-10 - every arrival on 26 Aug has its room still held by a due-out guest, so Check in is disabled and the room step cannot open on this data.

---

## 2026-09-28 · Fix round D: the ID step, the counts, the room slept in (QA of 28 Sep)

**Asked for:** D27-116 - the QA's Front desk table; the owner's answers of 28 Sep.
**Shipped:** QA FD-1 - the walk-in asks every guest for an ID or a reason, keeps
an Indian guest's document, notes a skipped one. QA FD-2/FD-3 - the ID rules
(guests' identityProblem) at check-in and walk-in; the summary shows an Aadhaar as
"ending 0124" (D21-18). QA FD-4/FD-6/FD-9 - Change dates and the walk-in refuse
children -1, a cleared date, -2 or 400 nights (at most 90). QA FD-5 - migration
154 and the ORDER BY in stays.ts (and five other services' copies): the room left
last. QA FD-7 - the walk-in's phone and email. QA FD-8 - adults 0 stopped at step
1 and refused in words. The check-in's ID checks sit below the room checks (the
master's report). "Edit guest" in the stay panel (GU-1), "Cancel this booking"
beside Void (BK-1).
**Proved:** api front-desk/deskChecks.test.ts 15 (all fail on the old
operations.ts), dayAndRoom.test.ts FD-5 (105 without, 106 with); web
checkInChecks.test.tsx 2, walkInReturning.test.tsx 6. On screen: the walk-in's ID
step, "12ab" and -2 nights refused, checked in FH-5EL-2608-5032 with its Aadhaar
kept; the wizard's adults 0, "12ab", "Aadhaar ending 0124".
**Left open:** check-out's "Are you sure?" (D27-117) is round A's (FolioPanel).
Cosmetic rows wait for the pilot.
**Commits:** 0a1eaab, a6d510e, 750c2c1, 8919792.

---

## 2026-09-27 · Touched by the reservations session: Cancel a waiting booking (D27-64)

`StayActions` shows "Cancel this booking" (reservations' `CancelWaitingFlow`)
in place of Void on a booking waiting for the hotel. See
`src/modules/reservations/CHANGELOG.md`.

---

## 2026-09-27 · Touched by Phase 1, New booking (reservations session)

`assignRoom` on the front door (New booking's room pick); `StayActions` offers "Confirm the booking" on a waiting booking; `StayTable` labels status `tentative` "Waiting for the hotel".
See `src/modules/reservations/CHANGELOG.md`, 27 September.

---

## 2026-09-27 · Form III at the desk (D27-25) - the guests lane's

The guests lane (`guests/form-iii-27sep`) changed this service's files for
Form III, written in full in the guests changelog of the same day: the check-in starts from the nationality on file and always sends it; its ID step takes the guests service's `ForeignGuestFields`; the walk-in asks nationality and, for a foreigner, the document and the fields, and takes its market segments from reservations' `MARKET_SEGMENTS` (Phase 1's one list; exported from reservations' front door) rather than its own inline copy; the late check-out passes on the next destination; the server's check-in, walk-in and check-out apply the guests service's rule before their first write (`api/src/modules/front-desk/operations.ts`). Test: `formIIICheckIn.test.tsx`.

---

## 2026-09-26 · Compliance first fixes: ID reads (D25-38), offers opt-in (D25-39), cash of ₹2 lakh and the PAN (D25-40), FSSAI (A16)

**Asked for:** the master, for the owner's D25-38 to D25-40 and the audit's
A16 (`docs/SELLING-IN-INDIA.md`): branch `compliance/first-fixes-26sep`. The
whole lane is written here; guests, reports, marketing, crm, reservations and
admin carry a line each pointing back. Finance, POS and online check-in are
other lanes' (held at the time): the owner said yes to small separate changes
there (D26-5), and they are listed below, not in those services' logs.

**The owner's answers, 26 September** (recorded as D26-5 to D26-11; and
D26-12, no headless Edge from any session - this lane's screenshots were taken
with it before that, and its profile showed the owner's account: reported to
the master, profile deleted): small changes in the held services; guests never asked get no offers;
the yes is asked at booking, walk-in, check-in, the guest's page and Guest 360,
a later answer replacing an earlier one; cash counted "stay, group and day",
refunds not subtracted; PAN, or "Form 97 taken", or a foreign guest, else
refused; the till the same per bill; FSSAI built as a per-hotel setting.

**Shipped**
- **A · D25-38.** `api/src/roleGate.ts` asks the role on three reads too
  (`READ_RULES`): `GET /form-c` and `GET /reports/c-form` take `customer: edit`
  (owner, admin, GM, hotel manager, reception - who may record Form C), and
  `GET /online-checkin` keeps its own `DESK_ROLES`. Every other read is
  unchanged. The Form C and C-Form menu entries (`canSee`), their route guards
  (`RequireAccess`) and the All reports list (`mayReach`) follow.
- **B · D25-39.** `offer_opt_ins` (migration "offers only with a yes"): a yes
  against the phone or email for the whole group, as D21-22's no;
  `app.record_offers_yes` takes that key's no away and `app.record_no_offers`
  its yes. The booking form, the walk-in (`ConsentTicks`, "Guest agreed to
  offers", off until ticked), the check-in's last step, the guest's own page
  (recorded at once, `recorded_by` null) and Guest 360 (`/crm/offers-yes`,
  owner/admin/GM) record it. Marketing's `mayBeWrittenTo` needs a yes and no no.
- **C · D25-40.** `app.cash_taken(stay, day)` (migration "cash limit and
  PAN"): this stay, its group, and the guest's other stays that business day;
  a reversed payment left out, a refund never subtracted.
  `api/src/modules/finance/cashLimit.ts` holds the two sentences; the desk's
  `POST /stays/:id/payments` and the till's settle ask them **before any
  write**. PAN (capitals, `ABCDE1234F`) or Form 97 kept on `payments` and on
  `pos_orders` (with `non_resident` at the till). The Settle dialog and both
  till screens show the PAN box above ₹1,00,000.
- **D · A16.** `hotels.fssai_number` (14 digits or null), `PUT
  /hotels/:code/fssai` (owner, admin, GM: room setup), a card on the hotel's
  page, a line on every restaurant bill, and on a tax invoice with food,
  drinks or minibar lines.

**Every read that returns an ID field** (grep `id_number|passport|visa` in
`api/src`): `GET /form-c` (passport) and `GET /reports/c-form` (passport,
expiry, visa, address) - now gated; `GET /online-checkin` (the guests' own
details, Aadhaar masked) - gated since 21 September by `DESK_ROLES`; the
guest's own page (`/api/guest`, link + code, the guest's own data). Not ID:
the invoice prints the guest's address from `guest_documents` (the issue
route, a write gated by `invoice: create`). ID photos: not built (D21-11).

**Found**
- GUE-2 (open): the Form C register prints a long dash for a stay with no room,
  from `app.form_c_due` (025) - against D17-48.
- The till's order read hides an order the group owner opened from a GM
  ("No such order") - pos's, told to the master.
- The route guard's refusal reads "which does not include customer" - the
  shared `RequireAccess` names the resource; told to the master.
- `/api/pos/tickets` (an outside till's door) is not asked the cash rule.

**Proved** - the six checks on `78141bf` (cp6 `995982b` merged in), 26
September 23:21 to 23:37, every one exit 0: `tsc -p tsconfig.app.json`
clean; `api` tsc clean; web 80 files, 705 tests; API 99 files, 1562 tests;
database 1179 assertions (crm 25, cash limit 5, front desk's others as before);
the replay "all 143 migrations are re-runnable". Each rule was seen failing
with it taken out and passing with it back: the Form C read rules (housekeeping
got the register, 200), the Form C menu rule (the accountant and viewer could
reach it), a yes taking the no away (database), the check-in's yes (Rohit's
email missing), marketing's yes check (two list tests), the desk's ₹2 lakh
refusal (three tests), a reversed payment left out (110000 counted, not
100000), the till's ₹2 lakh refusal, the FSSAI 14-digit check (500, not 409).
Screens at 1280 and 390 wide in `.local/screenshots/2026-09-26-compliance/`
(A1-A4 Form C and C-Form refused for housekeeping, shown for reception; B1-B5
the offers tick at booking and check-in, Guest 360 before and after the GM's
yes, the guest's page; C1-C4 the PAN box, the PAN refusal, the ₹2 lakh
refusal, the till; D1-D3 the FSSAI setting and the restaurant bill).

**Left open**
- The outside till's tickets and the cash rule; a list of PANs and Form 97s
  for the CA (Form 98) - neither in this brief.
- The FSSAI number is read live on an invoice, not frozen at issue as the
  GSTIN is (`ponytail:` note in `invoices.ts`).
- Two clerks taking cash for one guest in the same second can both pass
  (`ponytail:` note in `postings.ts`).

**Commits:** `0f5ca78`, `2e2a4f0`, `78141bf` (with merges of cp6 `1cd306c`, `5e963d4`, and the last one), and this note.

---

## 2026-09-26 · FD-7 held by a test

**Asked for:** the owner's D25-27 (a test for each fix built but held by none, then close it; no behaviour changed), in the five-tests session, branch `tests/five-25sep`. **Shipped:** `front-desk.test.tsx`, "puts Today, once a week is paged, in a row that wraps (FD-7)". **Proved:** seen failing with `flex-wrap` taken out of `StayView.tsx`; passes on the fix. FD-7 moved to Fixed. **Left open:** no 375px browser measurement this time; the class is what is held. **Commits:** `689f837`.

---

## 2026-09-25 · The check-in's line to Online check-in (D25-4), from the room cards session

**Asked for:** the owner's D25-4, in the room cards session
(`online-checkin/room-cards-25sep`), with the master's agreement to touch this
folder: in the check-in's ID step, only when THIS booking has details waiting
from the guest's own page, a line to Online check-in in a new tab.

**Shipped** - `flows/CheckInFlow.tsx`: one import from online check-in's front
door and `<WaitingDetailsLink reference={stay.reference} />` under the ID
step's first paragraph. The line and who sees it (the desk's roles only) are
online check-in's (`WaitingDetailsLink.tsx`).

**Proved** - `earlyCheckIn.test.tsx`, "the ID step, when the guest sent their
details online > points to Online check-in" (fails with the line taken out of
the check-in: no such link).

---

## 2026-09-24 · Polish A-E: controls the server refuses (D24-27), own role (D24-28), FD-16, FD-17, the printed Night audit

**Asked for:** the master, for the owner's D24-27 and D24-28 and two open
defects: branch `front-desk/polish-24sep`. **A** - hide every front desk
control the server refuses the person looking (housekeeping first), each
asking the server's own question; the late check-out's waive from the
server's `mayWaive`. **B** - a GM or hotel Admin may not change their own
role on People. **C** - FD-16. **D** - FD-17. **E** - the printed Night
audit's Room Charges and Checked Out columns overlap.

**The owner's answers in this chat, 24 September**
- "Settle and check out" (it opens the Bill tab, where both the payment and
  the check-out happen): **shown to whoever may settle OR check out** - the
  Accountant keeps it; only roles that may do neither lose it.
- The stay panel's "Check in" and "Agreed to WhatsApp" tick, which the
  server also refuses housekeeping and D24-27 did not list: **hide both**
  (D24-18).
- A Rooms tile whose guest leaves today, with the room given ahead to
  today's arrival, printed the arrival's name under "Due out": **fix now -
  name the guest in the room** (FD-18).

**Shipped**
- **A** - each control asks roleGate's question of its write, from the one
  matrix (`can(role, ...)`): a free tile and the Calendar's cells open a
  walk-in only with `reservation: create` (otherwise a plain tile, a plain
  cell - not a disabled button); the panel's Check in and More options with
  `reservation: edit`, its Void with `cancel`; Mark VIP and the WhatsApp tick
  with `customer: edit`; Settle and check out with `payment: create` or
  `reservation: edit`. `LateCheckOutFlow` reads `mayWaive` from
  `GET /:code/early-arrival` (the Bill tab has already asked it), as the
  check-in does. Files: `pages/StayView.tsx`, `flows/HouseFloor.tsx`,
  `flows/StayDrawer.tsx`, `flows/StayActions.tsx`, `flows/GuestMarks.tsx`,
  `flows/LateCheckOutFlow.tsx`. Who may do what is unchanged.
- **FD-18** - `pages/StayView.tsx`: an arrival never replaces a guest
  already named for that room.
- **B** - `api/src/modules/admin/admin.ts`: `POST /admin/staff/:id/access`
  for yourself, and `POST /admin/staff` with your own address and a
  property (the second door: it brings back a person already there and
  upserts their row), both refuse first - "You cannot change your own role.
  Ask the owner or an administrator to do it." People needed no change:
  nothing on your own row changes your role (admin's ADM-8).
- **C** - FD-16: the check-in's fallback is `resolveDate`, the swap's
  `businessDateFor`, and the groups list's "current" test
  `app.business_date($1)` - the same stale read, found beside them.
- **D** - FD-17: in `stays.ts`' one query, a released assignment counts for
  every status except `confirmed`.
- **E** - `api/src/reportRender.ts` (the shared renderer, every report's
  PDF): a section keeps its fixed shares (text 2.6, figure 1) while
  everything fits; where anything would not, each column is sized to the
  widest thing it prints, the spare width shared out, and a section still
  wider than the page prints in smaller type. Sections that fitted print as
  before.

**Found**
- The stay panel's Bill tab (finance's `FolioPanel`: Add charge, Settle,
  Interim bill, Split bill, Check out) is also offered to housekeeping and
  refused by the server. Finance's files; told to the master.
- Other reads of the frozen `hotels.business_date`: the channel manager's
  ARI (`greatest(h.business_date, today)`) and `pos/till.ts`. Not ours; told
  to the master.
- An unassigned booking cannot be opened from a Rooms or Calendar link (no
  bar to find); Arrivals opens it. As before.
- Demo room 201 has two checked-in guests (FD-11's old case); its tile names
  one of them under "Due out". Data from before FD-11; not changed.

**Proved** (this copy, database `fidato_s6`, API 8819, web 5219)
- The six, on cp6 `acf10a8` merged into this branch (`9caa0cb`, migration
  138 from finance; none from here): `npx tsc -p tsconfig.app.json
  --noEmit` exit 0; `cd api && npx tsc --noEmit` exit 0; `npm test` 71
  files, 661 tests, exit 0; `cd api && npm test` 94 files, 1463 tests, exit
  0; `bash db/tests/run.sh` all 1154 assertions, exit 0; `bash
  db/tests/rerun.sh` all 138 migrations re-runnable, exit 0.
- Each fix's test fails without it (the change set aside, the test run,
  the change put back): **A** - `refusedControls.test.tsx` on the old
  screens, 6 of 7 fail (free tiles "expected [BUTTON...] to not include
  'BUTTON'"; the Calendar "got 238"; tile 204 "expected 'Lata Bhosale' to
  be 'Ganesh Patil'"; the panel for housekeeping and for the Accountant;
  the late tick for a hotel admin); the 7th, a GM still offered the waive,
  holds either way. **B** - `propertyAdmin.test.ts` and
  `addPerson.test.ts`, D24-28: "gm: expected 200 to be 409" on both doors
  (two more in the file fail as knock-ons). **C, D** - `dayAndRoom.test.ts`
  on the old routes, 4 of 5 fail with the defects' own words; the 5th
  (departed stays keep their room) holds either way. **E** -
  `api/test/reportColumns.test.ts`, the Night audit of every demo day
  (1-25 August) printed through the file route, every cell and heading
  measured against its column: old renderer, 474 different strings too
  wide ("Rent Date", "Nrml. Tariff", ...); new, none.
- Screens, `.local/screenshots/2026-09-24-polish/` in the main folder,
  desktop 1280x800 and phone 390x844, headless Edge over its debugging
  port, each with what the page itself reported: `01-*` Rooms for
  housekeeping (no Assign room, free tiles plain), `02-*` Calendar for
  housekeeping (0 Book room cells), `03-*`, `04-*` the stay panel for
  housekeeping (no Check in, Settle and check out, Mark VIP, WhatsApp tick
  or More options); `05-*` to `08-*` reception's (all of them, 238 cells);
  `09-*` the Accountant's (Settle and check out only); `10-*` People, the
  GM's own row (Password, Edit); `11-*` tile 204 names Ganesh Patil with
  Lata Bhosale held for 204; `12-*`, `13-*` after she is taken out (tile
  204 Ganesh, Arrivals shows her with no room); `14-*` to `17-*` the
  printed Night audit of 20 and 24 August before and after, and the PDF.
  Setup in `fidato_s6` only: the Start here card put away for the roles
  photographed, Lata taken out of 204.

**Left open** - FD-10, FD-12, FD-5, FD-7 as before; the Bill tab's controls
(finance).

**Commits:** `4b8dfe2` (A-E and tests), merge `9caa0cb`, and these notes.

---

## 2026-09-24 · Follow-ups A-I: the in-house rule everywhere, a future move's room, controls the server refuses, the guest's messages, own access

**Asked for:** the master, for the owner's answers of 24 September (D24-15,
D24-16, D24-17, and a web test): branch `front-desk/follow-ups-24sep`.
**A** - moving a guest into a room, or assigning one, where `app.in_house`
says somebody is still in it is refused with FD-11's words; the walk-in's
refusal names the guest; fixed where every caller passes. **B** - a move
booked for a future day dirties the old room when that day comes. **C** -
the early check-in waive tick only for those the server lets waive. **D** -
the guest's page lists their messages, Sent or Handled. **E** - a web test
for the group panel's lead button. Added the same afternoon: **F** (D24-18) -
a control the server refuses is hidden: "Assign room" on the Rooms board for
housekeeping; **G** (D24-19) - a GM or a hotel's Admin may not switch their
own access off on People; **H** - a refused access removal said "They did
not have access"; **I** - close FD-6's note and the `PERSISTED` request.

**The owner's answer in this chat** - asked whether A also refuses a room
given ahead (this morning, for this afternoon's arrival, while the room's
guest leaves at 11) or a move for a later night: **"Only when they go in
now"** - refused: check-in, walk-in, a move or swap from tonight, a room for
a guest already checked in; allowed: a room given ahead to a booking not yet
here, and a move for a later night (the check-in still refuses on the day).

**Shipped**
- **A** - `stillIn()` in `api/src/modules/front-desk/operations.ts`: FD-11's
  query and sentence, once. Asked by the check-in (as before), the walk-in
  (was "Somebody is already in that room."), the move (a checked-in guest,
  from the business date or earlier), the assign (a guest already checked
  in) and the swap in `stayExtras.ts` (from the business date or earlier;
  neither of the two counts) - each above its first write (MEMORY 243).
- **B** - `db/migrations/137_future_move_room_is_dirty.sql` (cp6 took 134
  to 136 while this ran): the business date moves in one place, a night audit run
  becoming `completed`, so a trigger there asks 130's question for the new
  date. New function and trigger; no earlier function changed (MEMORY 317).
- **C** - `GET /:code/early-arrival` answers `mayWaive` (the server's own
  `mayWaive`, for the caller); `CheckInFlow` draws the tick from it instead
  of `can(role, "approve", "reservation")`. Who may waive is unchanged.
  (The server decides waiving in `mayWaive`, not in `api/src/permissions.ts`
  or `roleGate.ts`, so the screen asks it rather than copying a list.)
- **D** - online-checkin's `MessageTheDesk` (its CHANGELOG has the entry).
- **E** - `src/modules/reservations/groupLead.test.tsx` (its CHANGELOG).
- **F** - `pages/StayView.tsx` draws "Assign room" only for a role the
  matrix gives `reservation: edit` - the question roleGate's `ROOMING` asks
  of `/stays/:id/assign`, from the same matrix (`api/src/permissions.ts`,
  which the website re-exports). Who may do what is unchanged.
- **G, H** - `api/src/modules/admin/admin.ts` and `admin/pages/People.tsx`;
  admin's ADM-8 has the whole of it.
- **I** - MODULE.md's `PERSISTED` request and DEFECTS.md's FD-6 "Still true
  after this" closed: the admin lane's merge keeps `stay-view` (D22-23).

**Found**
- **FD-17** (open) - a booking taken out of its room still shows that room
  (`GET /stays/:id` and the Rooms tile: Lata Bhosale on 204 after "Take them
  out of the room").
- Controls on these screens the server refuses for housekeeping, seen as
  the Housekeeping sign-in (F asked for a list, not a sweep): a free room's
  tile opens the Walk-in form (a walk-in is `reservation: create`); the
  Calendar's 238 "Book room" cells (the same); the stay panel's "Settle and
  check out", "Mark VIP" and "More options" (change dates, move, exchange,
  inclusions, void - all `reservation: edit` or `cancel`).
- **FD-16** (open, DEFECTS.md) - the check-in's and the swap's fallback date
  is `hotels.business_date`, which never moves once a night audit has run;
  the screens send their own date, so only a hand-sent call is behind.
- The late check-out's waive tick still asks the role (FD-14's note); the
  same `mayWaive` answer would do it and D24-18 reads as covering it. Not
  done - not in A-E.

**Proved** (this copy, database `fidato_s5`, API 8813, web 5213)
- The six, on cp6 `c57d7ee` merged into this branch (migration 137):
  `npx tsc -p tsconfig.app.json --noEmit` exit 0; `cd api && npx tsc
  --noEmit` exit 0; `npm test` 70 files, 653 tests, exit 0; `cd api && npm
  test` 92 files, 1455 tests, exit 0; `bash db/tests/run.sh` all 1151
  assertions, exit 0 ("moved-out room" 9/9); `bash db/tests/rerun.sh` all
  137 migrations re-runnable, exit 0.
- Each fix's test fails without it: **A** - `inHouseRule.test.ts` on the old
  routes, 6 of 14 fail (walk-in sentence; move, swap, assign "expected 200
  to be 409" or another sentence; the sixth a knock-on of the old move going
  through). **B** - the database suite with 137's trigger left out: "moved-out
  room" 8 passed, 1 failed, "got clean". **C** - `earlyCheckIn.test.tsx` on
  the old screen, "expected <input> to be null"; the route's answer,
  "expected undefined to be false". **D** - `onlineCheckin.test.tsx` on the
  old page, the words never shown. **E** - `groupLead.test.tsx` with the
  wrong id sent, "res-a" for "res-b". **F** - `front-desk.test.tsx` without
  the guard, "expected <button> to be null". **G, H** - ADM-8.
- Screens, `.local/screenshots/2026-09-24-follow-ups/` in the main folder,
  desktop 1280x800 and phone 390x844: `01-move-refused-names-guest-*` ("Not
  moved: Ganesh Patil (FH-2608-5004) is still in room 204. Check them out
  first, or choose another room."), `02-walk-in-refused-names-guest-*`
  ("Could not check in", the same words), `03-check-in-waive-hidden-hotel-
  admin-*` and `03-check-in-waive-offered-owner-desktop`, `04-guest-page-
  messages-sent-and-handled-*`, `05-rooms-board-assign-room-hidden-
  housekeeping-*` and `05-...-shown-reception-desktop`, `06-people-gm-own-
  row-no-switch-off-*`. Taken with headless Edge driven over its debugging
  port (the app's pane could not draw while hidden).

**Left open** - FD-16, FD-17; the late check-out's tick and the
housekeeping controls above (D24-18 reads as covering them); changing your
own role on People (ADM-8); FD-10 and FD-12 as before.
A move dated for a later night into a room whose late-checkout guest has
still not left when that night comes goes through with no refusal (nothing
is written that night; the owner's scope allows it ahead of time). The demo
setup used for the screens (Lata Bhosale's advance room on 204 taken off;
5EL's check-in hour 23:30 and a ₹500 early charge; the "Admin" dev sign-in
made a 5EL-only administrator; a guest link unlocked with a code put in by
hand, as the door's tests do) lived only in `fidato_s5`, now dropped.

**Commits:** `c899565` (A-E), `f740274` (F-I and notes), `39f1ada` (137); merges
`b777b73`, `8036dba`, `c45f5d5`; and these notes.

---

## 2026-09-24 · The three stopped branches finished; early check-in works again (FD-15, FD-14)

**Asked for:** the master, for the owner - finish and prove the three
branches the owner stopped on 23 September (`front-desk/fd11-fd9-wording`,
`guest-messaging/group-lead`, `online-checkin/message-the-desk`), on one
branch, `front-desk/finish-24sep`: D23-11 wording, D23-12 (FD-11, FD-9),
D23-13 (FD-13), D22-52/53/10 (a group's lead), D23-14 (message the desk).

**Shipped**
- The three merged onto cp6; their migrations numbered **130** (a moved-out
  room is dirty), **131** (a group's lead), **132** (a message to the desk).
  Nothing of cp6's was overwritten; no conflict.
- **FD-15 (found today, fixed with the owner's yes)** - the check-in screen
  never sent the early-arrival reason or the waive, so every check-in from
  the screen before the check-in hour was refused since 4 September.
- **FD-14 (the owner's yes)** - a clerk's waive of the early charge is refused
  before anything is written.
- **Guest messages in reception's menu** (the owner's choice for where the
  desk sees a guest's message, D23-14).
- The in-house rule's web test no longer imports `@/data/fixtures`: cp6
  itself failed the whole web suite on it (repositories.test.ts, Rule 2) -
  merged at 17:54 on 23 September, after the last full gate log (17:31).
- 131's new column carries no foreign key back to `reservations` (the
  property reset could not order the loop; `guest-messaging/CHANGELOG.md`).

**Found**
- ⚠ **A copy's own web server never sees its own edits.** `vite.config.ts`
  ignores `**/.claude/worktrees/**`, and every copy lives there - so Vite in
  a copy serves the files as they were when it started. The check-in screen
  kept sending the old body after the fix until the server was restarted.
  Restart a copy's web server after every edit (for the master's MEMORY).
- Stale claims: `front-desk` (the stopped fd11 helper) and `online-checkin`
  (`D:\fidato-guests`, 21 September) - left for the master.

**Proved** (this copy; its own database `fidato_s2`, API 8813, web 5213)
- Types: `npx tsc -p tsconfig.app.json --noEmit` exit 0; `cd api && npx tsc
  --noEmit` exit 0.
- API, whole suite: 87 files, 1408 tests, exit 0. Database: all 1093
  assertions, exit 0. Replay: all 132 migrations re-runnable, exit 0.
- Web, whole suite: 68 files, 617 tests, exit 0 (its first run, before the
  fixture-import fix, was 1 failed, 616 passed - Rule 2).
- Each guard seen refusing: FD-13's test without `gridRow: 1` (fails: the 14
  cells lose it); FD-11's check-in guard, the review's `notLead` and the lead
  route's "no longer stands" switched off (4 tests fail, "expected 200 to be
  409"); FD-9's trigger left out of the migration (database suite, "moved-out
  room" 1 failed, "got clean"); FD-15's two tests and FD-14's test before
  their fixes.
- Screens, `.local/screenshots/2026-09-24-front-desk/`, desktop and phone:
  `01-property-empty-*` (Empty 10, In house now 7), `02-properties-bookings-
  checked-in-*` ("8 bookings checked in - it cannot be closed until they check
  out."), `03-calendar-one-row-per-room-*` (all 17 rows 37px),
  `04-check-in-refused-*` ("Ganesh Patil (FH-2608-5004) is still in room 204.
  Check them out first, or choose another room."), `05-group-lead-*`,
  `06-group-messages-on-another-room-*`, `07-guest-page-message-*` (phone),
  `08-desk-*` ("2 unread"), `09-desk-marked-handled-*` ("Handled by Test
  Reception, 24 Sep 2026, 12:51 PM"), `10-early-check-in-with-reason-desktop`
  (Lata Bhosale into 209 at 13:16, before 14:00, "Overnight train" recorded).

**Left open** - as the 23 September entry below: a future-dated move is not
dirtied when its date arrives; the walk-in's refusal still names nobody; a
move or assign into a room a late-checkout guest is in is not refused (only
the check-in, as D23-12 said). And FD-14's note: a hotel-level administrator
sees the waive tick and is refused.

**Commits:** merges `7c7d89b`, `891790f`, `e938205`; `1ce2d3f` (numbers),
`9260945` (FD-15, FD-14), `252658c` (menu), `3cb7c36` (no foreign key),
`2594de6` (the fixture import), and the notes.

---

## 2026-09-23 · FD-11, FD-9, FD-13 and the D23-11 wording

**Asked for:** the master, for the owner's D23-11 (wording), D23-12 (FD-11
and FD-9 fixed) and D23-13 (FD-13 fixed). Branch
`front-desk/fd11-fd9-wording`.

**Shipped**
- **FD-11** - the check-in route refuses a room somebody is still in, by
  `app.in_house`, above its first write: "Ganesh Patil (FH-2608-5004) is
  still in room 204. Check them out first, or choose another room." Shown as
  the check-in screen's "Could not check in" toast, like every refusal.
- **FD-9** - a new migration, `130_moved_out_room_is_dirty.sql` (the master
  renumbers at merge): a trigger on a new room assignment dirties the room
  the same checked-in stay was moved out of, on or before the business date,
  when it is clean or inspected and nobody is in it by `app.in_house`. No
  earlier function changed.
- **FD-13** - `gridRow: 1` on the Calendar's empty cells; every room row is
  one row tall.
- **D23-11** - the property page's "Vacant" reads "Empty"; the Properties
  list reads "8 bookings checked in - it cannot be closed until they check
  out." (singular "1 booking checked in"). Those two places only
  (`admin/pages/Property.tsx`, `admin/pages/Properties.tsx`).

**Found** - FD-14 (DEFECTS.md, open, found by reading): the check-in's
"waive the early charge" refusal sits below its writes, so a refused waive
is still a check-in, with no early charge. Not fixed - outside D23-12.

**Proved** - FD-11: `api/test/modules/front-desk/inHouseRule.test.ts` 8/8;
with the guard switched off, 1 fails ("expected 200 to be 409" - the second
guest is checked in), 7 pass. FD-9: `db/tests/modules/front-desk.sql`
"moved-out room" 6/6; with the trigger dropped, 1 fails ("got clean").
FD-13: `front-desk.test.tsx` "keeps a room with a booking one row tall" -
fails without the fix (14 cells, grid-row empty), passes with it.
Screens, on this copy's own database (`fidato_fd11`, API 8797, web 5183),
in `.local/screenshots/2026-09-23-fd11/`: `01-property-page-empty.png`
(Empty 10, In house now 7), `02-properties-bookings-checked-in.png`,
`03-calendar-one-row-per-room.png` (every room row measured 37px),
`04-check-in-refused-guest-still-in-room.png`.
Gates here: none - the helper was stopped before its gate run. Finished and
proved on 24 September in the merged copy (the entry above).

**Left open** - a move dated in the future is not dirtied when the business
date reaches it (no write happens then); the walk-in still says "Somebody is
already in that room." without the name; a move or an assign into a room a
late-checkout guest is still in is not refused (only the check-in is, as
D23-12 said). Questions in the master's report.

---

## 2026-09-22 · One rule for In house and Empty (D21-36, D21-37), and FD-8

**Asked for:** the master, for the owner's D21-36 and D21-37 - one
definition every screen reads, and a test that fails if any screen
disagrees; and FD-8, found and fixed at its root.

**Shipped** - the rule is in the database (the one in-house rule migration,
numbered 129 on this branch for the master to renumber): `app.in_house`
(every stay checked in and not checked out, whatever its departure date, in
the room `app.room_for` gives on the business date) and `app.house_now`
(every room: in house, out of order - a block covering tonight - or Empty).
`GET /:code/house-now` serves it. Rooms, the Dashboard's The house now, In
house (its badge), the property page (In house now and Vacant) and the
housekeeping board (its In house group) read it and count nothing themselves.
The counts are ROOMS. `rooms.occupancy_status` is set from `app.in_house` by
070's two triggers (new bodies) and a new one on a stay's status, and
corrected once for every room; the check-in and walk-in no longer write it.

**Found** - FD-8's cause (DEFECTS.md): 070 set the column `occupied` on any
live assignment, so every room given in advance to a later booking was
"occupied" - 208 and 307 in the demo - and a room left by a mid-stay move
stayed "occupied". Also FD-9 (a mid-stay move never dirties the room left),
FD-10 (a room nobody entered is dirtied when its advance booking lets it go),
FD-11 (a check-in does not ask whether a late-checkout guest is still in the
room), FD-12 (a room checked out of stays clean while a later booking holds
it). On the demo, 25 August: 8 checked-in bookings in 7 rooms (201 holds
FH-2608-4857, due out, and FH-2608-4858, arrived into it) - so In house is 7
rooms, Empty 10, Out of service 1.

**Changed for housekeeping** - only what reading the rule needs: the board's
In house group is every room with a guest in it (a guest's room marked out of
service sat in no group). What makes a room dirty is untouched.

**Proved** - `inHouseRule.test.tsx` 6/6 (all 5 screen tests fail with the
screens' own counting put back); `api/test/modules/front-desk/inHouseRule
.test.ts` 7/7 (6 fail with the walk-in and triggers put back);
`db/tests/modules/front-desk.sql` 16/16 (5 fail with the triggers put back).
Gates here: both type checks exit 0; the front-desk, reports, housekeeping and
App web tests 105/105 exit 0; `db/tests/run.sh` 981/981 exit 0; `rerun.sh`
125 re-runnable exit 0; the API suite twice, 1297/1298 each, a different
order-dependent test failing each time (`guestDoor.test.ts`, which the
master's own gate log of 22 September shows failing too, then
`guest-messaging/messages.test.ts`), both files run before this one's; then,
with 074's dirty guard put back exactly (FD-12 left open rather than changed),
the five API files that touch rooms and dirt: 70/70.
`src/test/migrationNumbers.test.ts` fails on the gap 125-128 until the master
renumbers the migration.

**Left open** - questions for the owner in the master's report: rooms or
bookings for In house; "Vacant" on the property page against "Empty"
everywhere else; the Properties list's "N guests in house" (bookings, for the
close refusal); the night audit's Room Status Occupied/Vacant (a closed day's
own figure, unchanged); FD-9 to FD-12.

---

## 2026-09-21 · The walk-in asks a phone and email; the stay panel's CRM marks

**Asked for:** the CRM chat's phase 1 (`docs/briefs/crm.md`); the whole entry
is `src/modules/crm/CHANGELOG.md`.

**Shipped** - the walk-in: optional phone and email, the returning-guest
suggestion and blacklist warning, the two ticks; the name list under Guest is
gone (the owner, CRM-Q4). `operations.ts` takes them and checks a confirmed
guest above the first write. The stay panel (`flows/GuestMarks.tsx`):
"stayed with the group N times", the WhatsApp tick the desk may change, a
Guest 360 link for owner, admin and GM (`stayExtras.ts` routes).

**Found** - FD-8 (open): the walk-in refused a room Rooms showed Free.

**Proved** - `walkInReturning.test.tsx` (5; all 5 fail on the old form),
`guestMarks.test.tsx` (2); on screen, a walk-in on a returning guest's record
and the tick saved from the panel. Gates in the CRM entry.

**Commits:** branch `crm/phase-1`, `1d62c8d`.

---

## 2026-09-16 · Rooms says when the server does not answer, and FD-2

**Asked for:** the owner, round 1 of the service chats — (1) the `/stay` error
branch (critique P0): an error with a retry, the last good room grid kept on
screen, proved with the API stopped; (2) FD-2. Off-limits: `StayTable.tsx`,
`InHouse.tsx` and every reader of `getFolioBalance`,
`api/src/modules/front-desk/operations.ts`. None was touched (`npm run lane --
front-desk`: all six code files yours, exit 0).

**Shipped** (branch `front-desk/stay-error-branch`, copy `D:\fidato-front-desk`)
- `pages/StayView.tsx` — loading, did-not-load, offline and not-current are
  four different screens now instead of one skeleton (FD-6):
  - loading: a skeleton shaped like the tiles on Rooms and the grid on
    Calendar, under the real heading;
  - nothing ever loaded: `ErrorState` "The rooms did not load" + Try again;
    for an unreachable server "Could not reach the server, and there are no
    rooms from earlier to show in their place.";
  - device offline, nothing loaded: "No connection", no retry — the read
    resumes by itself;
  - a later read fails: the last good house stays, under a strip — "No
    connection — these rooms are as they were at 7:23 PM. The fortnight from
    1 Sep 2026 has not loaded." + Try again.
- FD-2 — `flows/CheckInFlow.tsx`, `flows/WalkInFlow.tsx`, `data/operations.ts`:
  the `"front desk"` literal and the `user` field are gone from check-in and
  the walk-in.
- Tests: `stayViewStates.test.tsx` (2), `actorFromSession.test.ts` (2).
- `DEFECTS.md` — FD-2 and FD-6 fixed; FD-5 and FD-7 found and open.
  `MODULE.md` — open items, guards, the new claim command, and four requests
  under "Requests from this service".

**Found**
- **`placeholderData` would not have kept the grid.** The critique named it;
  React Query uses a placeholder only while a query is pending and drops it
  when the query fails (`query-core/src/queryObserver.ts`). The page records
  the last window that loaded — this hotel, this business date — and reads it
  back from the cache. A lesson for the root MEMORY, passed to the master.
- **A second road to the endless bars:** with the device offline React Query
  pauses the read rather than failing it, so an `isError` branch alone would
  never have fired. Handled.
- **FD-2 was dead data, not a wrong name.** Neither route reads `user`; the
  server takes the person from the session (`app.current_user_id()`). Removed
  rather than replaced with the session's name — which is what the entry
  proposed, so the owner was told.
- **FD-5** — a hotel with no rooms answers `null`, which still draws the
  skeleton forever; its words are the owner's.
- **FD-7** — at 375px, after paging a week, "Today" ends at x=378.
- **Not this service's, passed on:** `PERSISTED` in `App.tsx` names
  `tape-chart`, which matches no query key, so Rooms is not kept for a reload
  offline; finance prints "admin" for a posting with no poster
  (`folios.ts:206`, `billing.ts:98`); the lane setup — `load-demo` needs the
  suite's fixtures first, `migrate.sh --with-dev-identities` ticks green after
  an ERROR, and Vite refuses the Inter font through the linked `node_modules`.

**Proved** — in `D:\fidato-front-desk`, 16 September:
- `npx tsc -b --force` — exit 0.
- `npx vitest run` — 216 passed, 21 files, exit 0 (212 before + 4).
- `cd api; npm test` — 370 passed, 29 files, exit 0.
- `bash db/tests/run.sh` — all 622 assertions passed, exit 0.
- `npm run build` — exit 0, "✓ no test sign-in in dist".
- Each new test seen to fail: the old `StayView.tsx` fails both; with only
  the error branch removed, test 1 fails at "The rooms did not load"; with
  only the kept window removed, test 2 finds no strip; with the literal back,
  the FD-2 guard names `WalkInFlow.tsx:27` and both `user: string` lines.
- In the browser, signed in as Test Reception on `fidato_front_desk`, API on
  8790: loaded (17 tiles) → API stopped → Next week: strip shown, 17 tiles
  kept, names readable → reload: "The rooms did not load" + Try again, no
  skeleton → Try again with requests held 12s: the tile-shaped skeleton, then
  the error again (not stuck) → API started → Try again: 17 tiles, 7 names,
  no strip. At 375×812: strip 105px, Try again 44px, no sideways scroll.
  Console after a clean reload: no React warnings; one 403, the Inter font.

**Left open**
- The owner: FD-2's fix differs from the entry's (removed, not replaced);
  FD-5's empty-hotel words; whether Rooms is kept on the device for an offline
  reload (the `PERSISTED` request).
- Not seen: the strip's red tone for a server that answers with an error
  (rather than not answering). It is built, but neither a test nor the browser
  check reached it — both stopped the server.
- `api/src/modules/front-desk/operations.ts` still declares an unused
  `user?` on the check-in body — off-limits this round.

**Commits:** the commit that adds this entry, on `front-desk/stay-error-branch`.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner, 15 September — one folder per hotel service, so
one agent can be given one service and several can work at once
(`docs/SERVICE-FOLDERS-PLAN.md`).

**Shipped**
- Step 3 (`e9dd6b1`): the menu entries in `nav.ts`, the screen addresses in
  `routes.tsx`, the front door `index.ts` and a stub `MODULE.md`; on the
  server, `api/src/modules/front-desk/index.ts`, at first mounting
  `stays.ts`, `operations.ts` and `stayExtras.ts` whole from
  `api/src/routes/`.
- Step 4a (`23cd2e4`): the mixed data files cut in place — `operations.ts`
  kept check-in and check-out, walk-ins, room moves and void, and handed
  finance's charges and cash drawer and housekeeping's board to files of
  their own; `stays.ts` handed its folio reads to finance's `folios.ts` and
  its groups to reservations' `groups.ts`.
- Step 4 (`880a5b6`), moved into this folder:
  - pages — `Arrivals.tsx`, `InHouse.tsx`, `StayView.tsx`, `WalkIns.tsx`
    (from `src/pages/`)
  - thirteen flows — `AmendStayFlow`, `AssignRoomFlow`, `CheckInFlow`,
    `ExchangeRoomFlow`, `HouseFloor`, `InclusionsFlow`, `LateCheckOutFlow`,
    `MoveRoomFlow`, `StayActions`, `StayDrawer`, `StayMarks`, `VoidFlow`,
    `WalkInFlow` (from `src/components/flows/`)
  - `components/StayTable.tsx` (from `src/components/lists/`)
  - data — `operations.ts`, `stayExtras.ts`, `stays.ts`, `stayview.ts` and
    `stayview.test.ts` (from `src/data/repositories/`)
  - the door gained what finance, reservations and reports use.
- Step 5, the server: `stays.ts` and `stayExtras.ts` moved to
  `api/src/modules/front-desk/` (`3424882`); `operations.ts` moved and
  handed its money half to finance's `postings.ts` and `cashier.ts`
  (`b772047`).
- Step 7 (`f02c781`): the tape chart's tests moved out of `src/App.test.tsx`
  into `front-desk.test.tsx` in this folder.
- This brief (`MODULE.md`), this log and `DEFECTS.md`, written from the code
  at `c804aa2`.

**Found**
- The move had silently narrowed a guard: rule 2b of `repositories.test.ts`
  (no exported data function without a caller) read only
  `src/data/repositories`; it was widened to every data folder and to door
  imports (the `880a5b6` commit; root MEMORY 272 — a project-wide lesson,
  kept in the root file).
- Writing the brief: `flows/WalkInFlow.tsx:27` holds `const USER = "front
  desk"`, a third copy that MEMORY 256 and `HANDOVER.md` § 6 do not name.

**Proved**
- The move commits report web types clean and 204 web tests.
- For the brief, at `c804aa2`: `npx vitest run src/test/boundaries.test.ts`
  — 4 passed, exit code 0. The whole web suite in this worktree, which has
  no copy of the untracked root `.env`: 173 of 204, exit code 1 (19 failures
  in `src/App.test.tsx`, 10 in this folder's `front-desk.test.tsx`, 2 in
  reports'); with `VITE_ALLOW_DEV_AUTH=1` and `VITE_DEMO_MODE=1` set, 200 of
  204 (the 4 left in `src/App.test.tsx`, not investigated). This change is
  Markdown only.

**Left open**
- Where `GET /:code/groups` belongs: the split left it in this service's
  `stays.ts` (see `MODULE.md`).
- The `WalkInFlow.tsx` literal above.

**Commits:** `e9dd6b1`, `23cd2e4`, `880a5b6`, `3424882`, `b772047`,
`f02c781`, and the commit that adds this file.

---

## Before the move — entries in the root CHANGELOG.md

Read them there. Date · title:

- 2026-09-15 (plan) · One folder per service
- 2026-09-15 (deploy) · Everything since 10 September is live
- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (step 3) · A menu for each person, and the search it depends on
- 2026-09-15 (step 2) · One main action per screen
- 2026-09-15 · An audit, a front-end pass, a usability critique, one vocabulary, and this handover
- 2026-09-14 · The walk-in bug, n8n webhooks, the stay panel, test sign-ins, and staff-first phase 1

Before 8 September the root file records nothing: `git log` and
`PROGRESS.md` are the record for that time (the root file's own note).
