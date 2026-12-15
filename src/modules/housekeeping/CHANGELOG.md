# Housekeeping — changelog

This service's own log, newest first. One entry per working session, in the
same shape as the root `CHANGELOG.md` ("How to write an entry"): **Asked
for · Shipped · Found · Proved · Left open · Commits** — numbers you ran,
not numbers you remember. Work that spans several services, or the whole
project, still goes in the root `CHANGELOG.md`.

---

## 2026-12-15 · Room amenities start on the Main store (D15-10)

**Asked for:** the owner's D15-10: "Give to a room" opens with From on the main store, not on Bar counter.
**Shipped:** `GET /room-amenities` lists the stores with `app.main_store(hotel)` (112: the store named "Main store", else the oldest) first, then by name; the dialog still takes the first. Before, a store named like "housekeeping" came first, else the alphabet (Bar counter in the demo). The page's header comment and manual A1 and A6.12 say the Main store; manual built.
**Proved** (15 December, this copy, 2 workers): API (dbq) stores/store2 4 passed with guestDoor files, 94 of 94 (store2: the first store is `app.main_store`, the housekeeping store still offered). Web `src/test/manual.test.ts` 3 passed after the build; `npx tsc -b --force` exit 0.


## 2026-12-11 · Room amenities given on a stay (release 44, lane STORE2, migration 326)

**Asked for:** the master's decision 1 (the owner, 11 December: "build all based on your recommendations"): room
amenities given per room on a stay, from a housekeeping store, with a report by room, item and date; never charged
unless a priced minibar item (the Minibar unchanged).
**Shipped:** `api/src/modules/housekeeping/amenities.ts`: `POST /room-amenities` { room, storeId, lines, note } makes
one store document of kind `amenity` (AM-2627-0001) through the Store's door (`newDocument`, `asDocument`,
`issueFromStore`): each line an issue, department "Room amenities", on the stay checked in to the room. `GET
/room-amenities?from=&to=` gives the stores (a housekeeping one first), what each holds, the rooms and the report
(each line with the booking's reference and its cost at the running average of the moment). Both `own` in
roleGate.ts, `AMENITY_GIVERS`: the owner, an administrator, the GM, the hotel manager, housekeeping, the Inventory
Manager. A refusal after a write is thrown, so nothing is half given. Screen **Room amenities**
(`/h/:code/room-amenities`, `pages/RoomAmenities.tsx`): Give to a room, From-To, the lines and a total per item.
Menu entry in no working menu (as the Minibar): Find a screen; `navigation.test.ts` lists it in the Housekeeping
module. Manual A6.12, "Room amenities", picture A6-36a.
**Decided under D27-396:** a room with no stay checked in is refused ("Amenities are given on a stay"); two stays in
one room: the first to arrive takes the document. The address is `/room-amenities`, because `/amenities` is the
hotel's amenities list. The report shows the booking, not the guest's name.
**Proved:** `api/test/modules/stores/store2.test.ts` "room amenities given on a stay": reception refused 403, an empty
room refused, a line beyond the store refused with nothing written, no folio posting, the report, undone from the
Store. Seen on screen as Housekeeping at 1280 and 375 wide.
**Left open:** the stay's own screen (front-desk) does not list its amenities yet.

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Work orders, Minibar, Checklists: the main action, then PDF and Excel. Work orders' Open | Closed counts through `Segmented`'s `count`. Housekeeping board: the Online pill, then PDF and Excel. The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

## 2026-12-02 · Minibar, Checklists and Work orders each a per-hotel module (lane O, the owner's 2 December)

- `minibar.ts`, `checklists.ts`, `housekeeping.ts`: `moduleGate` on `/minibar(/*)`, `/checklists(/*)` and `/housekeeping/checklist-runs`, `/work-orders(/*)` - 403 in one sentence where the module is off (283).
- `needsChecklist` asks `app.module_enabled(…, 'checklists')`: off, rooms are marked clean and inspected by a tap again.
- `nav.ts`: `module:` on Minibar, Checklists, Work orders. The board's Minibar button goes with the minibar (its read is refused).

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Housekeeping, Work orders, Checklists and Minibar are the Front office's Housekeeping group, in the owner's order. Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.

---

## 2026-12-02 · The board's live test feeds every open stream (lane A)

**Shipped** test only: the app shell now opens its own stream for a desk role (a booking arriving, lane A), so
"reads the rooms again the moment the live channel says housekeeping" sends its frame to every stream the
page opened, not to the last one. The board's code is unchanged.


## 2026-11-25 · Back to dirty on the Inspected message; Out of order and Repair refresh only the board (D27-400 wave 3, front desk lane)

**Shipped.** `pages/Housekeeping.tsx`: "Room … is inspected." carries Back to dirty for the same four the server allows (owner, Admin, GM, hotel manager) - the same rule, not widened. `data/housekeeping.ts`: `BOARD_KEYS` and `refreshBoard(qc)`, used by the board, `flows/OutOfOrderFlow.tsx` and `flows/RepairFlow.tsx` instead of `invalidateQueries()`.

**Proved.** `housekeeping.test.tsx` (new: the GM's message has it and sends dirty; the desk's has none).

## 2026-11-25 · Back to dirty, a manager's (UXF-22, D27-400 wave 2, front desk lane)

**Asked for.** The council's question 8, the owner's answer "go with the council": allow back to dirty, for the supervisor and the GM.

**Shipped.** `api/src/modules/housekeeping/roomStatus.ts`: PUT `rooms/:number/housekeeping` with `dirty` on a clean or inspected room is refused (409, "Putting a cleaned room back to dirty is for the owner, an administrator, the general manager or the hotel manager. Ask one of them.") unless the person's role here (`repairRoles.roleAt`) is in `BACK_TO_DIRTY`: owner, admin, gm, hotel_manager. A room already dirty is left as it is for anybody. The board (`pages/Housekeeping.tsx`) shows **Back to dirty** under a clean or inspected room's buttons to those four only; `markRoom` takes `dirty`.

**Decided under the master's instruction:** there is no housekeeping-supervisor role, so the hotel manager stands for the supervisor; the owner and an administrator, above the GM everywhere else, are included. Not an Undo on the toast: the link stays as long as the room is clean or inspected.

**Proved.** `api/test/modules/housekeeping/backToDirty.test.ts` 3 of 3 (a housekeeper and the desk refused on inspected and on clean, the room unchanged; the GM and the hotel manager allowed; the forward taps unchanged) - fails with the check removed, tried once; `care.test.ts`'s first checklist test now puts the room back as the GM. Web: `housekeeping.test.tsx` (not on the board for the desk; the GM's tap sends dirty and says "Room 201 is dirty.").

**Commits:** this session's last two.

---

## 2026-11-25 · Wave 3, a checklist counts, and a failed item's note has its label (D27-400, UXO-23 safe half)

**Shipped** (by the restaurant's wave-3 helper): `ChecklistFlow`'s description ends "7 of 12 ticked." or "3 of 12
answered."; a failed item's note is a `Field` labelled "What is wrong with <item>" (was a placeholder and an
aria-label). **No "All OK"** (the owner, D27-400 Q13): every item is answered by itself.
**Proved** `housekeeping.test.tsx`'s inspection test: "0 of 2 answered.", then "1 of 2", no All OK button, the label
in sight; the rest of the test unchanged.

---

---

## 2026-11-25 · Wave 3, shared parts (D27-400)

**Shipped:** Checklists' Remove asks Remove it? before Yes, remove (PAT-20); an empty Checklists offers Add a checklist, an empty minibar list Add an item where the Store has items (PAT-08). **Proved:** checklistRemove.test.tsx, 2 pass (nothing deleted on the first press).

---

## 2026-11-25 · Wave 2, a mark asks only the board again (D27-400, UXO-22, PAT-14)

**Shipped:** Clean, Inspected and a checklist's mark no longer call `invalidateQueries()`: everything is marked
stale without a refetch, and only the board's own reads (`housekeeping`, `hk-assignments`, `rooms`,
`work-orders`, `item-repairs` - the live channel's list, now one constant) are asked again.

**Proved:** `housekeeping.test.tsx` 21 (new: after a mark the rooms are read again and the checklists and
minibar are not; it failed with the old bare refresh, 4 reads against 2).

**Left open:** Out of order and Repair still refresh everything (rare taps); UXF-22 (back to dirty) is
another lane's.

## 2026-11-12 · One minibar take, one record (D27-396)

`MinibarFlow` mints a key when it opens and sends it with every tap; `minibar.ts` takes a turn on it and answers a
repeat with the first record. Record stays disabled until the answer and the window closes first. Decided under
D27-396: a repeat is answered as done, not refused, because a resend whose answer was lost must not invite a second
take; the key is the record's id, so no migration. Tests in `care.test.ts` (two taps at once) and
`housekeeping.test.tsx`, each seen failing without the fix.

---

## 2026-11-07 · The minibar, and housekeeping checklists (D27-383 item 10, built under D27-396)

**Asked for:** half of item 10 of the owner's Step 2 list (`.local/hms-audit.html`, D27-383): the minibar and housekeeping checklists. A build-all helper (`.local/build-all/RULES.md`); copy `.claude/worktrees/agent-a54fcd1af1b60cea4`, database `fidato_care`, migrations 270 and 271 (the master renumbers them; 276 not needed).

**Shipped.**
- **Migration 270 "the minibar":** `minibar_items` (a Store item, the price the hotel typed - NULL until typed, never 0 - and the store its refill comes from; switched off, never deleted) and `minibar_records` (what was taken from a room, the lines as recorded, `charged` / `waiting` (`disputed`, `after_checkout`) / `not_charged`; decided once by trigger; what was recorded never changed; no DELETE; RLS forced; audited).
- **Migration 271 "housekeeping checklists":** `hotels.checklists_required` (off), `hk_checklists` (job x room type, or every type), `hk_checklist_runs` (written once; `passed` is every item ticked; a cleaning job is never failed). Both of the test hotel's lists carry the four tables.
- **Server** (`minibar.ts`, `checklists.ts`): the list (owner, Admin, GM - the gate's room_config edit), a record (`MINIBAR_RECORDERS`: owner, Admin, GM, hotel manager, reception, housekeeping) that charges the guest in the room through finance's `postCharge` and issues the refill through the Store's new `issueFromStore`, the desk's decision (invoice create), the lists and switch (room_config edit), a ticking (`ROOM_STATE`), each room's history. `roomStatus.ts` refuses the plain tap for a room whose type has a list for the job while the switch is on.
- **Screens:** the room card's fourth button **Minibar** (only while the hotel has a list; grey with its reason for anybody else - 72x56 each at 375px, measured); **Clean** and **Inspected** open `flows/ChecklistFlow.tsx` when the switch is on and the room has a list; `pages/Minibar.tsx` (`/h/:code/minibar`: Waiting for the desk, Recorded, The list) and `pages/Checklists.tsx` (`/h/:code/checklists`: the switch, the lists, each room's record), both in the Front desk section, in no working menu.

**Decided under D27-396** (the owner reviews):
- **GST on a minibar snack or soft drink: the restaurant's rule** (`taxKind: "restaurant"`), as the restaurant's food on a room bill is taxed - because the brief said "as the existing food charges are taxed". ⚠ For the CA: `docs/selling-in-india/gst.md` Unresolved 3 - minibar goods may be goods at their own HSN rate (40% for aerated drinks, tobacco at RSP) rather than restaurant service. A kind of its own (`minibar` on the tax card) is the change if the CA says goods.
- **Alcohol = a Store item with a `liquor` register row** (238) - billed on the `alcohol` rule as **VAT** (`tax_scheme 'vat'`, never GST), refused where the hotel is not switched on for alcohol or has no VAT rate, exactly as the till's bar dish on a room bill - because that is the bar's own rule already in the code. It goes on the stay's VAT bill (`app.issue_vat_bill` reads every VAT line of the folio).
- **One bill line per item** ("Minibar - Beer 330ml x 2", category `minibar`, `source_type 'minibar'` = the record) - because a line the guest can query by itself is the bill's rule.
- **The refill is issued when the take is recorded**, from the item's store, for a waiting record too (the bottle is gone either way); **a store holding too few refuses the whole record** (the Store's rule: never below zero) - the desk's Add charge (Minibar) stays for an emergency.
- **Who is charged:** the checked-in stay holding the room; two checked in refuses ("the desk records it on the right guest's bill"); nobody in it: the stay that left it last, as **waiting, after check-out** - never added to the closed bill; a room nobody ever stayed in is refused.
- **Disputed = the housekeeper's "Not sure, or the guest says not theirs"**: nothing charged until the desk (anyone who may add to a bill) chooses Charge or Not charged with a reason, once. Charge on a checked-out stay keeps finance's refusal ("This folio is closed. Reopen the stay to post to it.").
- **Prices are the owner's, an Admin's or the GM's** (room_config edit), not the hotel manager's ("may not move a rate"); **so are the checklists and their switch** (the switch is a hotel setting: `app.manages_hotel`).
- **A failed inspection sends the room back to Needs cleaning**; a failed item needs a note. A room type with no list for the job is marked with the plain tap even with the switch on. The tick is under `/housekeeping/`, so it is held offline like a tap; the lists and the minibar are refused offline.
- **No working menu changed** (the owner's lists); Minibar and Checklists are a search away, and the card opens both.

**Proved.** `npx tsc -b --force` and `cd api && npx tsc --noEmit`: exit 0, no output. `cd api && npm test` exit 0: 242 files, 3061 tests (roleGate 79 among them). `npx vitest run` exit 1: 1542 of 1544 - `migrationNumbers` (the gap 257-273, by the numbers given) and `manual.test` (A1.10 had not named the two screens; fixed after, 3 of 3 alone). `api/test/modules/housekeeping/care.test.ts` 17 of 17; three guards broken on purpose (no unpriced check, alcohol as GST, no checklist refusal) - 5 red, restored. `db/tests/modules/housekeeping.sql` 23 new checks, all passing on `fidato_care`. `housekeeping.test.tsx` 19 of 19, 4 new; two board guards broken (the checklist routing, the grey Minibar) - 2 red, restored. Seen in the browser at 375px and 1280px: a take on 204 from the phone ("On room 204's bill. The refill is out of the store."), the desk charging 207's waiting take, room 206's bill (Beer under Bar, VAT 10%; water under Other charges, GST 5%; "Test Housekeeper").

**Left open.** The bell does not yet say a minibar take waits for the desk (`api/src/routes/notifications.ts` is the core's - a request below). No idempotency key on a record: the button waits while it is sent. The tick held offline is not shown on the card as "Queued" (the card reads only `/rooms/:n/housekeeping` holds).

---

## 2026-11-02 · The board stops reading every booking (D27-387, the load test)

**Shipped.** `data/housekeeping.ts` reads the desk's rows for the business date (`fetchStays(hotel, date)`), which hold everyone checked in. It ran every 30-60 seconds on every open board and only names who is in a room.

**Proved.** `src/modules/front-desk/deskRead.test.ts`: the board asks for the day's rows and still names every guest in house.

---

## 2026-10-03 · The housekeeping switches (the owner's D27-260 Q3)

Branch `settings/frontdesk-3oct`. A room back from a block comes back dirty (as before) or, when the hotel says so, as it was before the block (`room_blocks.was_status`, 192); a room moved out of follows `hk_dirty_after_move` (192 rewrites 130's and 137's triggers); the night audit can send stay-over rooms for the daily clean (off). The block's note offers the hotel's ready reasons. Proved by front desk's `deskSettings.test.ts`.

## 2026-09-28 · "The buttons are not working" - HK-12, HK-13, HK-14

**Asked for:** the owner, 28 September: "check housekeeping because the
buttons are not working in that. I tried to click inspect and that thing is
not working." Seen on the redesign's local copy, as the owner, desk and phone.
Branch `housekeeping/buttons-28sep`, from `cp6` at `5527ab5`.

**Found** - every button on Housekeeping and Work orders pressed as the owner,
Housekeeping, the Hotel Manager and the GM, at 1280 and 390 wide:
- **HK-12** - Inspected WAS saved (PUT 200, ~30 ms); nothing said so, and the
  card waited 1.2 s for every query in the app before it moved - meanwhile
  saying "needs cleaning first" of a room just cleaned. Live code the same.
- **HK-13** - the six counts at the top (the redesign's head) looked like the
  Dashboard's and did nothing.
- **HK-14** - a Hotel Manager could give rooms to nobody but themselves, and
  saw every room as Unassigned; a housekeeper saw only themselves. Row
  security on `staff_hotels`, which 027's colleague rule never got past.
  Live code the same.
- Clean, Repair, Put back, the name chips, Raise one, Start, Put back, Close,
  Costs and the Open · Closed switch all worked for every role tried.

**Shipped** (the owner's answers, 28 September):
- A marked room moves at once and says "Room 210 is inspected." / "... is clean."
- A count jumps to its group, with an arrow; Due out and a zero stay flat.
- Migration **who works here** (149): `app.hotel_people`, names and roles of
  the people at a hotel the caller works at; the three housekeeping reads use
  it. The tables' own rules are unchanged.

**Proved** - `bash scripts/gates.sh housekeeping-fix`, exit 0 (1243 s): web
types 0, api types 0, strip 0 (147 files), web tests 729 passed / 88 files,
api tests 1628 passed / 103 files, database 1225 assertions (149 migrations),
replay 149 re-runnable. Seen failing without the fix: the two page tests (2
failed, exit 1), "moves the room the moment it is marked" with only the cache
write removed (1 failed), `roster.test.ts` on the old routes (2 failed, exit 1).
Screens: owner at 1280 and 390 (message, jump); Housekeeping at 390 (Clean
then Inspected at once, assign, Repair, Work orders Start, Put back, Close);
Hotel Manager at 1280 (every person listed, room 304 given out, Raise one,
Start); GM at 390 (Inspected, Close). Dialog fields filled through the page
where the hidden pane froze them.

**Left open** - the same staff read in `finance/cashier.ts` and `pos/till.ts`
(the master's); an assignment PUT seen once to hang, not reproduced.

---

## 2026-09-26 · HK-1: the board's own half held by a test

**Asked for:** the owner's D25-27 (a test for each fix built but held by none, then close it; no behaviour changed), in the five-tests session, branch `tests/five-25sep`. **Shipped:** `housekeeping.test.tsx`, "reads the rooms again the moment the live channel says housekeeping" (the stream stubbed, one `changed` frame). **Proved:** seen failing with `useLive` taken off the board; passes on the fix. HK-1 moved to Fixed. **Left open:** nothing here. **Commits:** `689f837`.

---

## 2026-09-25 · Two unused GST columns out of the room status routes — HK-11

**Asked for:** the master, branch `fixes/billtab-date-25sep`: C -
`roomStatus.ts` selected `hotels.cgst_rate` and `sgst_rate`, typed `string`
(nullable since 136), and used neither.

**Shipped** - both out of `resolve`'s query and `HotelRow`. No test:
nothing read them; `cd api && npx tsc --noEmit` exit 0 proves nothing does.

**Proved / commits** - with the channel manager's entry of today (the same
branch's six checks); `4e8722d`, `696b563`.

---

## 2026-09-17 (evening) · The board refreshes itself — HK-1, half live

**Asked for:** the owner's second interview, 17 September (D17-39): HK-1, the
housekeeping board refreshes itself when a room changes, the way Tables and the
Kitchen already do; if that needs the shared live channel changed, a request to
the master. D17-40: the assignee dropdown stays as it is. (D17-38 confirmed the
refusal on closing a repair while its item waits, as built.)

**Shipped** — branch `housekeeping/live-board`, from `cp6` at `766566b`:
- **`db/migrations/103_housekeeping_changes_are_announced.sql`** — triggers on
  `rooms` (cleaning state, occupancy), `room_blocks`, `housekeeping_assignments`
  and `work_orders` raise `<hotel id>:housekeeping` on the live channel. Safe
  alone: today's listener finds no watcher for that payload.
- **The board polls every 30 seconds** (its rooms, the sheet, the blocks — not
  the roster), as Tables does; not in the background.
- **The board keeps its rooms when a poll fails** (HK-10): the error state is
  drawn only when there is nothing to show.
- **The request to the master** (`MODULE.md` → Requests from this service): a
  topic on the shared channel — `realtime.ts`, `live.ts`, `useLiveOrders.ts`,
  `api/test/live.test.ts` — and the board's wiring once it lands.
- Nothing about the assignee dropdown changed (D17-40).

**Found** — HK-1's "known and small" fix is small, but two of its three halves
are the core's (`DEFECTS.md` HK-1). HK-10, prevented before it shipped: React
Query keeps data on a failed refetch and still reports the error, so a polling
board would have swapped eighteen cached rooms for "did not load".

**Proved** — on this tree, 17 September:
- In the browser, signed in as the owner: room 210 changed from outside the
  browser appeared under Needs cleaning without a reload; room 208 changed the
  same way moved **21.5 s** later (the pane was hidden, so React Query's focus
  was set by hand for the measurement — a hidden page does not poll, by
  design). API stopped: a poll failed with `ERR_CONNECTION_REFUSED`, the 18
  rooms stayed, the line said Offline.
- `api/test/modules/housekeeping/live.test.ts`: 5 passed; with the payload made a
  bare hotel id, **5 failed**; restored.
- `housekeeping.test.tsx`: 9 passed; with the old error condition, and
  separately with no poll, the refresh test **failed** each time; restored.
- `npx tsc -b --force` exit 0 · `cd api && npx tsc --noEmit` exit 0.
- `npx vitest run`: **329 passed, 35 files, exit 0**.
- `cd api && npm test`: **878 passed, 48 files, exit 0** (the exit code written
  to the log this time, not read through a pipe).
- `bash db/tests/run.sh`: **785 assertions passed**, exit 0 · `bash
  db/tests/rerun.sh`: **103 migrations re-runnable**, exit 0.
- `npm run build`: exit 0, "no test sign-in in dist".

**Left open**
- **Told the moment a room changes** — waits on the master's change to the live
  channel; then the board's few lines of wiring (the request says which).
- The requests from the earlier session (Start here words, `ROOM_TONES`,
  `migrate.sh`) — still listed.

**Commits:** on branch `housekeeping/live-board`.

---

## 2026-09-17 · Words on the room card, and repairs on equipment (phase 2B)

**Asked for:** the housekeeping brief's first task (the critique's P3: three
icons, two silently disabled), then the owner's answers of 17 September —
D17-8 ("Clean", "Inspected", "Repair" under the icons; a greyed one says why
when tapped), D17-9 (no Needs cleaning section) and phase 2B of
`docs/STOCK-AND-EQUIPMENT-PLAN.md` with D17-5, D17-6 and D17-7. Nine further
questions were put to the owner the same morning, each with a recommendation;
every recommendation was taken (`MODULE.md` → Rules).

**Shipped**
- **The room card** (`pages/Housekeeping.tsx`): Clean · Inspected · Repair,
  each a word under its icon, 98×56 at 375px; a grey one is `aria-disabled` and
  says why in the card on a tap; an out-of-service room says **Put back**.
- **Report a repair** (`flows/RepairFlow.tsx`): one dialog for the board, Work
  orders and an equipment item's page — optional tagged equipment, and taking
  the room out of service as a second, unticked choice that links the block.
- **Work orders** (`pages/WorkOrders.tsx`): Open · Closed; each order names its
  equipment and, for those who may see money, its cost; four list states.
- **Costs** (`flows/RepairCosts.tsx`, `api/src/modules/housekeeping/repairs.ts`):
  record with proof, see the proof, cancel with a reason.
- **The item's repairs** (`components/ItemRepairs.tsx`, exported from `index.ts`).
- **Migration `102_repairs_on_equipment.sql`** — `work_orders.equipment_item_id`
  (tagged, same property, fixed once raised) and `work_order_costs` (proof
  required and its own, never edited, cancelled once, no delete, RLS forced).
- **Who may** — `repairRoles.ts`, web and server copies held together by test.
- **Outside this folder, on the owner's yes, for the master's review:**
  `api/src/modules/equipment/repairs.ts` + three exports in its `index.ts` (the
  door D17-7 goes through), and `src/modules/equipment/pages/EquipmentItem.tsx`
  (renders the Repairs section).

**Found** — `DEFECTS.md` HK-3 to HK-9. Two fixed that nobody had asked about
(HK-4 a failure read as "nothing outstanding", HK-5 a closed repair re-closed
over its closer), one prevented before it shipped (HK-6), one trap avoided
(HK-8), one of mine (HK-9). The critique's "no Needs cleaning section" is half
right: the group exists and hides when empty — the owner said not to build one.

**Proved** — on this tree, 17 September, in `D:\fidato-housekeeping`:
- At 375px, before: three 44×44 icons, no words, disabled ones silent. After:
  18 cards, Clean · Inspected · Repair at 98×56, 0 controls under 44px, no
  sideways scroll, no label wraps; a grey tap wrote "Room 209 needs cleaning
  first." and sent no request. Report a repair raised on 209's AC from the
  board → the AC read `under_repair` with "Repair raised: AC not cooling" in its
  history; a cost of ₹1,850 recorded through the screen with a PNG, the proof
  opened as `image/png`; closed as Fixed → `in_use`, "Repair closed: …"; the
  Closed list and the item page both show it. Console clean.
- `npx tsc -b --force` exit 0 · `cd api && npx tsc --noEmit` exit 0.
- `npx vitest run`: first run 2 failed (night audit's known timing test, and
  front desk's `stayViewStates` file) — both passed alone (3/3); second full run
  **276 passed, 29 files, exit 0**.
- `cd api && npm test -- modules/housekeeping`: 45 passed, exit 0. With three
  guards broken on purpose (the cost role check, the automatic Under repair, the
  inbox refusal): **19 failed**, each on its own rule; restored.
- Web: with the grey-tap sentence and the old swallowing catch put back, 2 of
  the 7 new tests failed; restored.
- `bash db/tests/run.sh`: **754 assertions passed**, 18 of them new, exit 0.
- `bash db/tests/rerun.sh`: **99 migrations re-runnable**, exit 0.
- `npm run build`: exit 0, "no test sign-in in dist".
- The full `cd api && npm test`: **801 passed, 40 files**, no unhandled-error
  line, in 278 s. Its exit code was masked — I piped it through `tail` — so
  the summary is the evidence here, not the exit code.

**Left open**
- HK-1, the board's refresh — deferred by the owner; paired with the master.
- Closing a repair on a thing waiting in the approvals inbox is refused — the
  owner's rule for raising, applied to closing; the owner may want otherwise.
- The master's review of the two equipment files; the requests in `MODULE.md`
  (Start here words, `ROOM_TONES`, `migrate.sh`).
- The assignee picker in every card (the critique's second P3) — not touched;
  it changes how work is handed out, and nobody has asked the owner yet.
- The "Test GM" chips — not checked against production.

**Commits:** on branch `housekeeping/room-card-labels`.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner, 15 September — one folder per hotel service, so
one agent can be given one service and several can work at once
(`docs/SERVICE-FOLDERS-PLAN.md`).

**Shipped**
- Step 3 (`e9dd6b1`): the menu entries in `nav.ts`, the screen addresses in
  `routes.tsx`, the front door `index.ts` and a stub `MODULE.md`; on the
  server, `api/src/modules/housekeeping/index.ts`, at first mounting
  `api/src/routes/housekeeping.ts`.
- Step 4a (`23cd2e4`): the board, whose rooms are whose, and work orders
  were cut out of `operations.ts` into their own `housekeeping.ts`, in place.
- Step 4 (`b06ce9e`), moved into this folder:
  - pages — `Housekeeping.tsx`, `WorkOrders.tsx` (from `src/pages/`)
  - flow — `OutOfOrderFlow.tsx` (from `src/components/flows/`)
  - data — `housekeeping.ts` (from `src/data/repositories/`)
- Step 5, the server (`3ca215d`): `housekeeping.ts` moved to
  `api/src/modules/housekeeping/`, and room status and blocks were cut out
  of the core's `property.ts` into `roomStatus.ts`.
- `11d77a3`: the board catches a device with no offline store instead of
  leaving an uncaught error (root MEMORY 274).
- This brief (`MODULE.md`), this log and `DEFECTS.md`, written from the code
  at `c804aa2`.

**Found**
- Nothing new. Noted in the brief: room status and blocks are still called
  from the core's `src/data/repositories/rooms.ts`, while their endpoints
  now live here.

**Proved**
- The move commits report web types clean and 204 web tests.
- For the brief, at `c804aa2`: `npx vitest run src/test/boundaries.test.ts`
  — 4 passed, exit code 0. The whole web suite in this worktree, which has
  no copy of the untracked root `.env`: 173 of 204, exit code 1 (19 failures
  in `src/App.test.tsx`, 10 in front desk's, 2 in reports'); with
  `VITE_ALLOW_DEV_AUTH=1` and `VITE_DEMO_MODE=1` set, 200 of 204 (the 4 left
  in `src/App.test.tsx`, not investigated). This change is Markdown only.

**Left open**
- Defect 218, the board's missing refresh — deferred by the owner.

**Commits:** `e9dd6b1`, `23cd2e4`, `b06ce9e`, `3ca215d`, `11d77a3`, and the
commit that adds this file.

---

## Before the move — entries in the root CHANGELOG.md

Read them there. Date · title:

- 2026-09-15 (plan) · One folder per service
- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (step 3) · A menu for each person, and the search it depends on
- 2026-09-15 · An audit, a front-end pass, a usability critique, one vocabulary, and this handover

Before 8 September the root file records nothing: `git log` and
`PROGRESS.md` are the record for that time (the root file's own note).
