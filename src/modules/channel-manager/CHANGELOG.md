# Changelog — channel manager

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits — and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`. **The SU connection is built (D17-66, D27-178, 30 September);
nothing is sent to SU or any booking site until the owner has put SU's keys in
the server's settings and the hotel is switched on.**

---

## 2026-12-11 · A booking from a site keeps each night's price (release 44, lane CHAN, D17-82)

Branch `r44/chan`.
**Asked for:** a booking SU pushes keeps each night's price as the site sent it, on lane STAY's per-night table (migration 313); a night sent without a price takes the Rates calendar's, or it is refused in words.
**Shipped:** `inbound/handle.ts`. `planBooking` prices every night of each room: SU's `pricebeforetax` for that night; with none, `app.tariff_for` for the room type, the mapped meal plan and the party; with neither, the booking waits for a person, the night named ("SU sent no price for <date> of the room, and Rates has no price for the extra adult that night either"). A price of 0, a night priced twice or a night outside the stay also wait. `agreedRate` is the arrival night's (313's meaning). `keepNights` writes `reservation_nights` in the booking's own transaction, right after `createChannelBooking`, one room a line in order (a mismatch throws and nothing stays). The "nights priced differently wait for the desk" rule (D27-183 Q2) is gone; a night missing from SU's list now takes the calendar's instead of waiting. A change SU sends ("modified") now shows the booking's kept night prices, not only its arrival night's.
**Decided under D27-396:** (1) the channel manager writes `reservation_nights` itself, because reservations' channel door takes one rate a line and this lane is channel-manager only; MODULE.md item 7 asks reservations for a `nights` field so this can go. (2) A night with no price from SU takes the calendar's price for the party SU sent (adults and children), as a desk booking would, before GST, because SU's prices are before tax too. (3) The calendar's 0 is treated as no price: a room is never booked at nothing. (4) No migration was needed; 323 is unused.
**Proved:** `api/test/modules/channel-manager/suInbound.test.ts`: an SU sample booking with two prices (4500, 5200) is booked, `agreed_rate` 4500, the two nights kept and `app.night_rate` charging each; a night sent with no price takes `app.tariff_for`'s; three adults with no extra adult's price on Rates waits, the night named, nothing booked; a night at 0.00 waits.
**Manual:** B6.3 and B6.17 (`docs/manual/chapters/b6.html`), no pictures (no screen changed), built.
**Left open:** not seen in the browser: an end-to-end push needs SU's settings, and the door would then call SU; the proof is the API test.

## 2026-12-03 · In Settings (lane R30)

**Shipped:** Channel manager is a Settings page, Modules and connections → Channel manager (`channels.settings.ts`); /h/:code/channels sends there (`ToConsole`). The page takes the top bar's hotel where the address names none.

## 2026-12-02 · A hidden hotel does nothing on its own (release 27, lane T)

See `src/modules/admin/CHANGELOG.md`, 2026-12-02.

- The SU push (`jobs.ts`, `dueHotels`) now acts only for an open hotel: each query asks `app.hotel_is_open(hotel_id)` (migration 285), so a hotel hidden with `is_active = false` sends and pushes nothing. Proved in `api/test/modules/admin/trainingHotel.test.ts`.

## 2026-10-12 · "Rates", not "the rate calendar" (the owner's D27-307 (4))

**Shipped:** `pages/ChannelManager.tsx`: "The prices and closures on Rates go
to SU as they change." and "... Still to be decided, and it shapes Rates."
**Proved:** no test asserted the old words; opened as the GM on a scratch copy
of the demo - both read as above.

---

## 2026-09-30 · The postcode and the map point are the hotel's, set in Settings (D27-214; the settings lane)

Branch `settings/one-place-30sep`, copy `.claude\worktrees\mystifying-napier-d2f754`.
**Asked for:** D27-214 Q9: the map point read-only on the SU setup, set in Settings; SU reads the hotel's own and what was already typed is not lost.
**Shipped:** `content/store.ts`: `hotel.postalCode`, `latitude`, `longitude` are `coalesce(the hotel's, the SU row's)`; they left `ChannelHotel`. `content/payloads.ts` reads them from the hotel and says where they are set. `content/routes.ts`: `PUT /hotel` no longer takes or writes the three. `SuSetup.tsx`: the three inputs are gone; one line shows the PIN and the map point with "Set in Settings, on the Property tab". Migration 168 (the settings lane's) copied what each hotel had typed into `hotels`.
**Proved:** `api/test/modules/channel-manager/suContent.test.ts` 14: a hotel with only the old SU row still sends its point and postcode; a postcode 168 could not copy (not six digits) is still read, and saving the SU details again does not wipe it; the hotel's own wins and the PUT writes none of the three. Two fail with either fallback taken out. The six channel-manager API files 72 passed; `channelManager.test.tsx` 6.
**Left open:** the three `channel_hotels` columns stay as the fallback; retiring them is the owner's to say, once every hotel's profile holds its own.

---

## 2026-09-30 · SU finished: a booking from a site becomes a booking (D27-178, D27-183)

**Asked for:** D27-178, "build the channel manager now", lifting D22-29's
hold: finish the SU connection (bookings, changes and cancellations in through
reservations' machine door), the mapping, error visibility, the per-hotel
switch; plan first. The owner's answers to the plan, D27-183: Q1 each site's SU
code set in the system, as options; Q2 nights at different prices wait for the
desk, each listed; Q3-Q7 as recommended (a change and a request wait for a
person, a cancellation cancels, the GM reads Channel bookings, not-rupees waits);
Q8 env names only. The master: the commission counted once, at the root.

**Shipped**
- `inbound/handle.ts`: new -> `createChannelBooking` (keyed by SU's booking id,
  refused when full -> 0 back to SU, a race answered by
  `channelBookingAlreadyHere`); cancelled -> `cancelChannelBooking` under the
  site's policy; everything it cannot book by itself waits for a person with
  every reason at once (`planBooking`, `whatChanged`).
- `inbound/door.ts`: the reservations it made are recorded; a failure while
  working it out is written on the list.
- `inbound/parse.ts`: CM-6 (DEFECTS).
- Q6: `CHANNEL_BOOKING_ROLES` (owner, admin, GM) for the list and "dealt
  with"; the page shows the list to everybody who reaches it.
- The page: no longer "Coming soon" / "Not built yet"; what it does, what it
  still needs, each booking site with its SU code or why its bookings wait.
- `data/suChannels.ts`: SU's 214 documented site codes, exported for Booking
  sources, whose Channel code is now a pick-list (an old code stays in sight).
- Reservations' `createChannelBooking`: the site's commission on the first room
  only (SU's figure is per reservation).

**Found** - CM-6 (a message with an impossible date was lost with a 500); the
commission on every room (MODULE.md request 10). SU's public documents do not
say how its push identifies itself or where it pushes from (request 12).

**Proved** - on `b4e79d2` and this entry's commit; fidato_s38 at migration 161.
- `npm test -- <file>`, one at a time (a fresh database each): suInbound 14/14;
  channelDoor 9/9; crsReader 13/13; notSamePersonAndBookingSites 11/11;
  roleGate 60/60; suLogin 19/19.
- Red without the fix: the five source files put back to cp6, suInbound 7
  failed, each on its own line (booking made: "needs_attention" for "created";
  Q1: no "SU's code 19"; Q4: no booking to cancel; Q3: no side-by-side; the
  failure line; CM-6: "expected 500 to be 200"; Q6: "expected 403 to be 200").
  Only the door's catch removed: that one test, 500. channelDoor with cp6's
  channel.ts: "[ '1234.50', '1234.50' ] to deeply equal [ '1234.50', null ]".
- Web: channel-manager 5/5, navigation, guests 7/7, boundaries 4/4. The GM test
  red with the list hidden from the GM; the pick-list test red on the old box.
- `npx tsc -p tsconfig.app.json --noEmit` 0; `cd api && npx tsc --noEmit` 0;
  `npm run strip-check` 163 files.
- Screens, in the app's browser pane on 8885/5285: as the GM the list (Booked,
  Needs somebody, Cancelled, Refused), "I have dealt with this" only where a
  person is needed, pressed -> "Dealt with"; the SU codes card; the menu entry
  without "Not built yet". As the owner the SU setup ("Not set up") with the
  list once; Booking sources: Booking.com's BDC shown as "not one of SU's
  codes", 19 picked and saved -> "19 · booking.com", and the page then read "SU
  code 19 (booking.com)". Display rows and the code were put back afterwards.

**Left open**
- The owner: SU's sandbox account, the push header and addresses, registering
  our address, the four settings; then the master's `run_as` and nginx lines.
- Addons SU sends with a room (extras) are kept in the payload, not booked.
- A per-night price (D17-82) and an amend door (Q3) are reservations' work if
  ever wanted.

**Commits:** `5de3903`, `7348cd1`, `91e9570`, `eab22ec`, `baa9ba5`,
`b4e79d2`, and this entry.

---

## 2026-09-25 · SU is never sent a closed day — CM-5 (and the branch's six checks)

**Asked for:** the master, branch `fixes/billtab-date-25sep`: B - the
availability push read `greatest(hotels.business_date, today)`;
`hotels.business_date` stops moving once a night audit has run (FD-16). Read
the business date the rest of the system uses.

**Shipped** - `ari/source.ts`: `firstSellableDate` reads
`app.business_date(h.id)`. `ari/routes.ts`: the rack-rate count asks
`firstSellableDate` instead of a second copy of the rule. The test file's
own `first` reads the same.

**Found** - the brief's second reader, `pos/till.ts` around line 1728, needs
nothing: `h` there is the order's own row and its `business_date` is
`o.business_date`, the order's day. Not changed (pos is another lane's).

**Proved**
- `suAvailability.test.ts`, "a property whose day is closed": today closed
  at 5EL, SU's first date and the screen's first rack date are tomorrow.
  With `source.ts` put back: "expected '2026-09-25' to be '2026-09-26'";
  with only `routes.ts` put back: the same, at the count.
- The six, on `bd1bca9` (cp6 `3399768` merged in; no migrations here):
  `npx tsc -p tsconfig.app.json --noEmit` exit 0; `cd api && npx tsc
  --noEmit` exit 0; `npm test` 72 files, 663 tests, exit 0; `cd api && npm
  test` 93 of 94 files, 1462 of 1464 tests, exit 1 - the two failures both
  `guards.test.ts` "void is not cancel", each "Test timed out in 20000ms"
  while every session's scratch database waited on one checkpoint; that
  file alone on a fresh database, 45 of 45, exit 0; `bash db/tests/run.sh`
  all 1154 assertions, exit 0; `bash db/tests/rerun.sh` all 138 migrations
  re-runnable, exit 0.
- An earlier full API run (on `3d5fa8e`, cut short by the stop) failed
  `invoices.test.ts` "refuses a folio with nothing on it" (200 for 409); it
  passed on `bd1bca9`. The test takes any stay with an empty bill (`limit
  1`) and the route takes the stay's first bill, neither ordered: a stay
  another file left with two bills, one empty, is invoiced on the other.
  Order-dependent; nothing here makes a bill. Left for finance.

**Commits:** `4e8722d`, `696b563`, merges `3d5fa8e`, `bd1bca9`, and these
notes.

---

## 2026-09-18 · The rack rate goes to SU, and every night says which figure went

**Asked for:** D17-92, the owner's answer to P3-b, which came back through the
master: where a meal plan has no price of its own, **send the room type's rack
rate** instead of closing the date - a closed date sells nothing at all, while
the rack rate keeps the room selling until somebody prices that plan. With two
conditions from the master, because this sells a room at a figure nobody typed:
the screen says in words where it is happening, and the record says which figure
went and why.

**Shipped**
- **The rule:** `THE_OWNERS_POLICY.sendRackRate` is now true, so a plan with no
  price of its own goes at the room type's rack rate and stays open. D17-81 is
  unchanged: a date with **no** price anywhere still goes closed, and a **typed
  zero** still goes closed with no price - nothing falls back to a zero.
- **110, which figure went and why:** `channel_ari_sent.price_source` (typed,
  derived, rack, or nothing for a cell with no price) and
  `channel_ari_pushes.rack_only` renamed `rack_dates`, which no longer means
  "held back". Rows written before today keep a null source: what SU was sent is
  known, where it came from is not, and a migration does not invent it.
- **A night whose figure has not changed but whose source has** - somebody types,
  for one night, the very figure the rack rate was already selling at - has its
  source corrected in the record and **nothing is sent to SU**, which already
  holds the right price. `sent_at` is left alone: nothing was sent.
- **In words, three places:** the answer to a push ("1,460 nights are selling at
  the rack rate, where the meal plan has no price of its own"), each line of the
  push log, and a line on the card saying how many nights are selling that way
  **right now** and from when - read from what SU is holding, not from a push
  that may be a week old.

**Found**
- **The count had two meanings.** `rack_only` counted what was held back; the
  same number now counts what goes. Renaming it was cheaper than leaving a column
  whose name says the opposite of what it holds - and the rename is guarded, so
  a redeploy replays it without touching an already-renamed column.
- **The record could have answered wrongly.** A 'changes' push compares what SU
  holds; if only the source changed, the figures match and nothing is sent - so
  the row would have kept saying "rack" for a price somebody had typed. That is
  the restamp above, and it is the guard whose red test reads
  `expected 'rack' to be 'typed'`.

**Proved** - in `D:idato-channel-manager`, on this commit's tree
- `api: npm test`: 995 passed, 59 files (3 new). `npm run strip-check`: 114 files.
- `bash db/tests/run.sh`: 818 assertions, su mapping 31 (4 new). `rerun.sh`: all
  110 migrations re-runnable, with the master's switched-on-module property.
- Website: `npx vitest run` 367 passed, 42 files (1 new).
- **Broken on purpose, seen to fail, restored:** the rack rate not going
  (`sendRackRate` false), the source not recorded (`priceSource` always null),
  the source never corrected (the restamp skipped), the screen's words removed,
  and the database's list of sources widened - five red tests, one per guard.

**Left open**
- The maximum-stay question for SU (unchanged), and the master's mount of
  `/api/channel` with the nginx limit before any booking can arrive.
- Nothing about the rack rate is open: P3-b is answered and built.

---

## 2026-09-18 · SU connection, part 4: the bookings SU pushes

**Asked for:** part 4 of D17-66, to the owner's D17-79 (SU pushes each booking
the moment it happens, to one address on this server) and the design the master
approved on 17 September.

**Shipped**
- **109 the inbox:** `channel_bookings` - one row per message SU pushes, whole,
  keyed unique on (hotel, SU booking id, notification id) because SU resends
  every ten minutes for an hour until it is told the message arrived. Row
  security per hotel, forced; insert and update for the application, never
  delete; audited. And `app.channel_hotel_for`, which answers which hotel an SU
  hotel id is - and only a hotel on SU and switched on for the channel manager.
- **The door** (`POST /api/channel/su/reservations`, not mounted yet): SU's key
  compared as a hash in constant time, a wrong one refused with 401 and no
  detail, no key on the server at all and the door is shut; a flood refused;
  **the card fields cut out before anything else touches the message**; the
  message stored; SU told we have it; then, and only then, worked out.
- **What becomes of a booking** (`inbound/handle.ts`): no room of that type free
  means **no booking is made** (D17-80), those dates go straight back to SU as 0
  rooms left, and it is listed for the GM; a room free means it waits for
  reservations' machine door, which is the master's to build; an unmapped room,
  a modified or cancelled booking, or anything missing waits for a person.
  Nothing is guessed, and no half-booking is written.
- **The screen:** *Bookings from the booking sites* - each one with the guest,
  the site, the nights, the money, what became of it and why, whether SU has
  been told, whether card details were dropped, and *I have dealt with this*.

**Found**
- **CM-4, the master's to fix, and it stops a deploy:** switching a hotel on for
  the channel manager makes the next deploy roll back. 087 re-adds
  `hotel_modules_known` with its old list on every replay, before 108 widens it,
  and Postgres checks the old list against the rows there. Seen by switching 5EL
  on in this copy and running `db/migrate.sh`: 087 raised 23514 and the whole run
  rolled back; the row deleted, 109 migrations applied clean. Reported to the
  master with the fix they used after MEMORY 284 and the gate that would have
  caught it (`rerun.sh` switching a module on between passes). Not in production:
  nothing is switched on anywhere yet.
- SU's own documents do not say what this server should answer SU with; it
  answers `{"Status":"Success"}` once the message is stored, which is SU's own
  shape and is true at that moment.

**Proved** - in `D:\fidato-channel-manager`, on this commit's tree
- `api: npm test`: 990 passed, 59 files, exit 0 (9 new). **Broken on purpose,
  seen to fail, restored:** the card scrub, the key check, the "no room free"
  check, answering a repeat with the first answer, and the switched-on condition
  in `app.channel_hotel_for` - five red tests, one per guard.
- `api: npm run strip-check`: 113 files load. `npx tsc -b --force`: clean.
- `bash db/tests/run.sh`: 814 assertions, su mapping 27. `rerun.sh`: re-runnable.
- Opened as the owner at `/h/5EL/channels` on this copy's servers: the new card
  with a refused booking, its reason, "card details were not kept", and *I have
  dealt with this* marking it dealt with and taking the button away.
- The door itself is not reachable on a running server yet: it is exported and
  unmounted until the master adds `["/api/channel", inbound]`, so its proof is
  its tests, which call the router directly.

**Left open**
- The master: mounting `/api/channel`, the nginx limit, CM-4, and reservations'
  `createChannelBooking` / `amendChannelBooking` / `cancelChannelBooking`
  (MODULE.md requests 6 and 7). Until the door exists, a pushed booking that
  could be made waits on the screen saying so.
- The owner: SU's keys, the push key, and P3-b (may a rack price go to SU).

---

## 2026-09-17 · SU connection, part 3: rooms left, prices and closures

**Asked for:** part 3 of D17-66 - push availability, prices and restrictions
whenever they change and on demand - and the owner's answers that came back
through the master while it was being built (D17-79 to D17-85).

**Shipped**
- **108 what SU was last sent:** `channel_ari_sent` (one row per room type, or
  room type and meal plan, per date, holding exactly what SU received, written
  only after SU accepted it), `channel_ari_pushes` (every push and what SU said),
  `channel_hotels.run_as` (the service account a hotel's minute job runs as) and
  `app.channel_manager_due()`, the one security-definer function that answers
  which hotels are due before anybody has a session.
- **A push:** a year from the hotel's business date or today where the hotel is,
  whichever is later; rooms left once per room type with no rate; price and
  restrictions per room type and meal plan; runs of identical days as one range;
  requests cut at 1,000 entries. Prices for one guest up to what the room sleeps.
  `all` sends the year, `changes` only what differs from what SU accepted last.
- **Two routes** (`GET/POST .../channel-manager/availability`) and a **job**
  exported from the front door as `jobs` for `server.ts` to start after listen:
  every minute, a `changes` push for each due hotel, as its service account,
  never overlapping itself.
- **The owner's answers, built in:** an unpriced date goes to SU **closed**
  (D17-81, and nothing is "opened" by sending `closed: 0` for a date with no
  price); the setup is the **owner's and an administrator's** (D17-85) - two
  lists, server and screen, held together by a test; the phone is **formatted**
  (spaces and hyphens out) when it is sent, never in the hotel record.
- The screen's **Rooms left, prices and closures** card: *Send a year*, *Send
  what changed*, and the last ten pushes with what SU said.

**Found**
- **CM-3, mine, serious:** part 1 shipped two classes using constructor parameter
  properties. The server strips types and emits nothing, so it could not have
  loaded them: the next deploy would have failed to start. `tsc` and the tests
  were green; `cd api && npm run strip-check`, which I had never run, was red.
  Fixed here (fields written out), and the gate is now in this service's list.
  The master fixed the same two constructors on cp6 the same evening.
- **A year of prices took 11 seconds** as `pms_app`: `app.tariff_for` per date
  and per guest count asks for the price and the extra-person figures again each
  time, each under row security. Reading the price and the extra figures once a
  date and working the guest counts out in the same query: 2.8 seconds.
  ⚠ That is a second copy of `tariff_for`'s arithmetic, held to the first by a
  test that compares them date by date and guest by guest. A set-based tariff in
  inventory would end the copy; asked of the master.
- **Breakfast at the room-only price.** With no dated price for a meal plan, the
  PMS falls back to the room type's rack rate, which is the same figure for room
  only and for breakfast. Sending it would have sold breakfast free. Nothing with
  source `rack` is sent, pending the owner's answer (P3-b).
- A **typed price of zero** is not sent either: on a booking site it sells the
  room for nothing.
- **`maximumstay` has no documented "none"** in SU's papers, so a maximum the PMS
  clears is not guessed at; recorded as a question for SU.

**Proved** - in `D:\fidato-channel-manager`, on this commit's tree
- `api: npm test`: 950 passed, 56 files, exit 0 (12 new: 8 for the push, 4 for
  the job). **Broken on purpose, seen to fail, restored:** the unpriced rule, the
  zero-price rule, recording a refused push as sent, sending the rack fallback,
  the per-guest arithmetic, and the "switched on" condition in
  `app.channel_manager_due()` - six red tests, one per guard.
- `api: npm run strip-check`: 97 files load. `npx tsc -b --force`: clean.
- `bash db/tests/run.sh`: 808 assertions, su mapping 21. `rerun.sh`: all 107
  migrations re-runnable.
- Opened as the owner at `/h/5EL/channels`: the new card, both buttons disabled
  with the reason ("Send the hotel, its room types and its meal plans to SU
  first"), no console error after a reload.

**Left open**
- Part 4: SU pushes bookings (D17-79). The door's design goes to the master
  first. Nothing of part 4 is built.
- P3-b (the rack price) with the owner; the reservations change for a price per
  night (D17-82); `integration` widened to an administrator in the grant matrix.
- The job does nothing until the master's switch exists and a hotel has a service
  account in `run_as`.

---

## 2026-09-17 · SU connection, part 2: the hotel, its room types and rate plans

**Asked for:** part 2 of D17-66, in order after the login: the property, its room
types and its rate plans sent to SU from the PMS, with a mapping table per hotel.
The master's answers to part 1 (17 September): migration **107** (106 is the
Store's); SU settings stay in `su/config.ts`; owner only until the owner answers.

**Shipped**
- **107 the SU mapping:** `channel_hotels` (SU hotel id, unique in the group in any
  case; postcode, country, position, contact name, description; `on_su`; the last
  send), `channel_room_types` (SU room id unique per hotel in any case, SU room type,
  children at most, `is_connected`, `on_su`, the last send), `channel_rate_plans`
  (a meal plan as an SU rate plan). Row security per hotel, forced; no delete for
  the application; audited; nothing created for any hotel.
- Routes under `/api/hotels/:code/channel-manager`: `GET content`, `PUT hotel`,
  `PUT room-types/:id`, `PUT rate-plans/:mealPlan`, `POST content/send`. Owner of the
  hotel only (`access.ts`, the `integration` grant).
- Sending: everything SU requires is checked first and every gap named at once;
  then the property (New, then Overlay, whole every time), room types (Initial,
  Modify, Deactivated, Active), rate plans (New, Overlay, Remove, Activate), one
  request each; `on_su` moves only on SU's acceptance; an SU id cannot change once
  SU has it; the live account only for a hotel switched on
  (`app.module_enabled(hotel, 'channel_manager')`, the master's switch, off today).
- The owner's SU setup on the channel manager page (`components/SuSetup.tsx`,
  `data/su.ts`): the login, the hotel on SU, room types, meal plans, *Send to SU*.
  Nothing suggested or filled in; rack rate "-" when none. Admin and GM see the page
  without it.

**Found**
- The demo 5 Elements' phone is `+91 2181 220 555`. SU refuses spaces, so the send
  names it rather than rewriting the number: the hotel record is the owner's.
- The design system's `Checkbox` gives the checkbox itself no accessible name (the
  label sits beside it). Seen with the browser's accessibility read; not changed,
  the component is the master's.

**Proved** — in `D:\fidato-channel-manager`, on this commit's tree
- `api: npm test`: 937 passed, 54 files, exit 0 (11 new in `suContent.test.ts`).
  **Broken on purpose, seen to fail, restored:** the check-before-send skipped (2
  red), `on_su` moved on a refusal (1 red), an SU id allowed to change (1 red), the
  live account allowed for a hotel not switched on (1 red).
- `bash db/tests/run.sh`: 808 assertions passed, su mapping 21. **Broken on
  purpose:** the rate plan id made case-sensitive, and "a second rate plan cannot
  take ep" went red; restored. `bash db/tests/rerun.sh`: all migrations re-runnable.
- `npx tsc -b --force`: clean. `npx vitest run`: 346 passed, 1 failed, exit 1 - the
  failure is `migrationNumbers` ("no gaps"), because 107 is here and the Store's 106
  is not yet in cp6; expected, told to the master. The 2 new screen tests: owner sees
  the setup with *Send to SU* disabled; a GM does not, and the setup is never asked
  for. **Broken on purpose:** the setup shown to everybody, and the GM test went red.
- `npm run build`: exit 0, no test sign-in in dist.
- Opened as the owner at `/h/5EL/channels` on this copy's servers: saved the hotel's
  SU details (toast "Saved. Nothing has been sent to SU."; the list of what SU needs
  shrank to the phone's format), saved Deluxe as DLX, Triple, 2 children, to SU; the
  rows are in the database and the audit log; after a reload the row reads back DLX /
  Triple, not sent; no console error after the reload.
- `npm run lane -- channel-manager`: all mine but `db/migrations/107_…` (shared core;
  the number is the master's).

**Left open**
- A real send: SU's test keys (the owner).
- Part 3, rates and availability: next. Part 4 waits on the owner's answers through the
  master.

---

## 2026-09-17 · SU connection, part 1: the token login

**Asked for:** the owner, 17 September (D17-66): build SU's mandatory set in
order (token login, content mapping, rates and availability, reservations); the
SU token only in the server's environment; ask before anything goes live; tell the
master the branch after each part. Branch `channel-manager/su-connection`, copy
`D:\fidato-channel-manager`, database `fidato_channel_manager`, API port 8801.

**Shipped**
- `api/src/modules/channel-manager/su/` — the SU client. Settings
  `SU_ENVIRONMENT` (sandbox | live), `SU_CLIENT_ID`, `SU_CLIENT_SECRET`, read from
  the server's environment at call time; the host comes from SU's two, never from a
  setting. The token holder follows SU's "Token Based Authentication": one token
  reused and renewed five minutes before its hour, one request however many callers,
  SU's 30 logins an hour counted and never exceeded, a minute's wait after a refused
  login, a live token from test keys (or the reverse) refused, the keys scrubbed
  from any message SU sends back. A call is signed `Bearer`, SU's `Status: Fail` on
  HTTP 200 is read as a refusal, "Authorization Required" gets one fresh login and
  no second, "Limit has been reached" is named as a limit.
- `connection.ts`, mounted under `/api`: `GET /api/channel-manager/su` (set up or
  not, which account, what is missing, the last login) and
  `POST /api/channel-manager/su/login` (log in now). Owner only: the `integration`
  grant is the owner's alone. No answer carries the id, the secret or the token.
- The status page says SU, "being built, and nothing is sent to any booking site
  yet", and what it still needs before it goes live (SU's test account, SU's
  certification, the room type and meal plan mapping, each hotel switched on by
  itself, one rate or a rate per channel). "within seconds" removed: nobody has
  decided how fast. The long dash left every sentence a person reads (D17-59).
- `MODULE.md` rewritten for the build; `DEFECTS.md` CM-1.

**Found**
- **CM-1:** `npm run load-demo`, run in this copy, connected to the master's
  development database (`fidato`), not this copy's, and began tearing down 5EL. The
  append-only stock guard stopped it inside its transaction; checked afterwards,
  nothing was kept. Request to the master in `MODULE.md`.

**Proved** — run in `D:\fidato-channel-manager` on 17 September, on this commit's tree
- `api: npm test -- channel-manager`: 18 passed (SU stood in for by the answers
  SU's documents give; no test reaches the internet). **Broken on purpose, seen to
  fail, restored:** the key scrubbing removed, the test/live check removed, the owner
  check removed: three tests red, one per guard.
- `api: npm test`: 926 passed, 53 files, exit 0.
- `npx tsc -b --force`: clean. `npx vitest run`: 345 passed, 38 files, exit 0.
  `npm run build`: exit 0, "no test sign-in in dist".
- `npm run lane -- channel-manager`: all inside the lane (the tests in
  `api/test/modules/channel-manager/`, nobody's in particular).
- Opened as the owner at `/h/5EL/channels` (this copy's servers): the new words,
  the four recorded OTAs. `GET /api/channel-manager/su` as the owner: not set up,
  naming the three settings; the login refused 409 for the same reason; as reception:
  403 "The SU connection is for the owner. Ask the owner."

**Left open**
- SU's test keys (the owner): nothing has logged in to a real SU yet.
- Whether an administrator or a GM should reach the SU connection (today owner only).
- Part 2, content mapping, next.

---

## 2026-09-16 · into the Coming soon section

**Asked for:** the owner, 16 September — every service the system does not have
yet in one Coming soon section, for the owner, admins and general managers.

**Shipped:** `nav.ts` — the entry moves from Inventory (`listed: false`) to
the Coming soon section, seen by the owner, admins and GMs
(`seesComingSoon`); `routes.tsx` — the page is now guarded
(`RequireAccess`), so it is refused to anybody the menu does not show it to.
Before, anybody holding the `rate` grant could find it by search and open it.
The page itself is unchanged.

**Proved:** in the root `CHANGELOG.md`, 2026-09-16.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner's request of 15 September — the code split into one
folder per hotel service, including the services not built yet
(`docs/SERVICE-FOLDERS-PLAN.md`). For this folder: its brief.

**Shipped**
- Step 3 (`e9dd6b1`): `nav.ts` — the one entry, in nobody's menu
  (`listed: false`); `routes.tsx`; `index.ts`; a first `MODULE.md`. No server
  folder — there is no server code.
- `610bee7` (the guests move): the status page reads the companies list
  through `@/modules/guests`.
- Step 4 (`a932fdf`): moved in — `pages/ChannelManager.tsx` (from `src/pages/`).
- This brief: `MODULE.md` rewritten from the code — the status, the one
  screen, what a connection would build on; this file; `DEFECTS.md` indexing
  two root entries.

**Found** — nothing.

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

**Left open**
- The owner's decision to start, and the four questions the status page
  lists (which channel manager, the account, room-name mapping, one rate or a
  rate per channel).

**Commits:** `e9dd6b1` · `610bee7` · `a932fdf`, and the commit that added this
file.

---

## Before the move — entries in the root CHANGELOG.md

- 2026-09-15 (step 3) · A menu for each person, and the search it depends on
- 2026-09-08 (phase 1) · Three gates aimed at an act, applied to a screen

Earlier than the root file: commit `72ccec5` (5 September), "The OTA
connection is named rather than omitted", made the status page.
