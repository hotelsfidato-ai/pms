# Defects — reservations

**Read this before your first edit here.** Every defect found in this service:
what happened, how it was found, whether it is fixed, **what was done about
it**, and the rule it leaves behind. A solved problem stays solved only if the
solution is written where the next person will look.

**Numbering:** `RES-1`, `RES-2`, … A lesson that would bite another service
too goes in the root `MEMORY.md` with a plain number instead — 276 was the
next free one on 16 September 2026; check that file before taking a number. Fixed
entries stay here: they are the reason the fault does not come back.

---

## Open — not fixed

### RES-19 · A hotel's required fields hold only the desk's two forms (D22D-7, 22 December)

**Found** by reading every statement that makes a booking (MEMORY 242's rule),
lane booking-form. `missingField` (groups.ts) sits in `POST /:code/bookings`
only, so New booking and Quick booking are held for the hotel's lists (and,
since 347, a walk-in source reads the walk-in list). Not held, by the brief's
choice for this lane: the channel manager (`channel.ts createChannelBooking`
from `channel-manager/inbound/handle.ts`), the CRS reader (`crs/reader.ts`),
an old system's import (`admin/oldSystem.ts`), and the guest's own page (it
makes no booking; it fills a booking's details later). **What was done:**
nothing refused there; the paths and a recommendation are in the lane report
(`.local/lanes/booking-form-report.md`). **The rule:** a required field is a
rule about a person at the desk; a machine's booking is never refused for a
field its sender does not have.

### RES-6 · A group's lead can be a waiting room

`app.group_lead` (131) picks the room booked first that still stands, a
waiting one included, and the confirmation sweep asks only confirmed rooms;
a group whose first room waits while others are confirmed gets no voucher.
New booking makes every room of one booking waiting or none, and Confirm
confirms the whole group, so it cannot happen from the desk today.
**Noted, not fixed.**

---

## Fixed

### RES-20 · Automatic release would have cancelled a Waiting booking whose advance was paid - FIXED 22 December, before release (347)

**Found** - by the master, reading 347 before the merge: `app.release_due_holds()` asked the status and the time, not the
money. An advance may be taken on a Waiting booking (315), so the guest's money would have sat on a cancelled booking.
**Done** - never released while a payment is held on its bill, on another room of its group or on the group's bill; it stays
marked past its release. Checked in a rolled-back transaction: the old function released four, three with money; the
new one only the unpaid one. Two database tests added.
**Rule** - anything that cancels by itself asks the bill first.

### RES-17 · New booking took an advance from a box it had hidden - FIXED 14 December (lane small-fixes-dec14)

**Found** 14 December, reviewing lane bookings-answers: on New booking,
Host pays all and Bill to company "Entire bill" hide the advance box and clear
it when chosen, but the advance was still worked out from the box. An amount
typed before the box was hidden some other way (Group booking switched off,
typed, switched on again with Host pays all; or Entire bill kept from before
and Bill to company picked again under Who pays) was posted to the first
room's bill. **Fixed** in `pages/BookingPage.tsx`: one `paying` (no Host pays
all; the guest pays, or the company pays Room + taxes, with or without travel)
draws the box and gates the amount and its problem, as Quick booking's
`paying` does. **Proved** by `onePage.test.tsx` ("takes no advance typed
before Host pays all hid the box", "... before the entire bill went to the
company"), both seen failing with the old amount put back.
**Rule:** a box that is not drawn sends nothing; gate the value by the same
condition that draws the box, not by clearing it on the way in.

### RES-18 · Check in now went with an ID photo whose type was not chosen - FIXED 14 December (lane small-fixes-dec14)

**Found** 14 December, reviewing lane guest-id-rules (K-7): a walk-in's photo
with "Which ID is this?" left at "Choose one" let Check in now go; the booking
was made, then the server refused the photo ("Choose which ID the photo is
of: ..."). **Fixed** in `pages/BookingPage.tsx`: with a photo to be sent,
Check in now is grey until the type is chosen, "Choose which ID the photo is
of.", as the check-in window's Add is. **Proved** by `onePage.test.tsx` ("a
walk-in's ID by photo or scan"), seen failing with the condition taken out.
**Rule:** what the server refuses after the booking is made, the page asks
before.

### RES-16 · The Booked message's Balance counted the company's part - FIXED 14 December (QB-1, the owner's D14-30)

**Found** 8 December by lane QB (`.local/dec08/decisions.md`, QB-1): after a
booking with Bill to company and a Guest's own advance, the Booked message said
"Balance ₹…" worked out against the whole total, the company's room and tax
included, on Quick booking and on New booking alike. The guest owed none of it.
**Fixed** on both screens together: with a company billed, the advance's
`total` is null (`flows/QuickBooking.tsx`, `pages/BookingPage.tsx`), so
`paidWords` says "Advance of ₹… taken, held as the guest's credit." and no
Balance. Room + taxes (+ travel) puts the booking's whole known total on the
company's bill; the guest's own share is their extras, not known at booking.
**Proved** by `quickBooking.test.tsx` and `onePage.test.tsx` ("says no balance
against the company's part"), both seen failing with the old `total` put back.
**Rule:** a figure said to the guest is the guest's own share; a company's part
is never in it.

### RES-15 · All bookings' search found no room with a letter - FIXED 15 October (the owner's D27-335)

**Found** 15 October, sweeping for D27-335. `pages/Reservations.tsx` lowered
what was typed but compared the room as it is, so a search for 111A (lowered
to "111a") never found room 111A. The front desk's lists had the same line
(FD-36). **Fixed** - `s.roomNumber.toLowerCase().includes(q)`. No test (a
one-liner, the same as the guest and reference beside it).

### RES-14 · A booking's created_by is never written - FIXED 2 October (D27-239; numbered for now)

Found 1 October building the voucher's "Booked by" (D27-215): `book.ts`
inserts reservations without `created_by`, so every row holds NULL (all 778 in
the demo). Who made a booking is only in the audit log's INSERT row (016),
which is where `app.guest_voucher` (169) reads it. **Open, not fixed here**
(the master, 1 October).

**Fixed, 2 October** (the owner's D27-239 8.2): `book.ts` writes
`created_by = app.current_user_id()` on every booking it makes. Rows made
before stay NULL; the audit log still holds who made them. Proved:
`api/test/modules/front-desk/feesAndDayUse.test.ts` "records who made it".

### RES-11 · A booking made with real dates vanished from Arrivals - FIXED 30 September (D27-187, D27-193; numbered for now)

The owner's walk-through booked 1-3 October on the master's demo, whose business date was 25 August. Arrivals shows the business date and the fourteen days after it, so the booking was in neither view, and nothing said why. It was not the cache (the page invalidates every query on save) and not a status. **Fixed** at the cause: `npm run demo` passes `--today` and the demo's dates move onto today (`api/scripts/demoDate.ts`); the API test harness keeps 25 August. **Rule:** a demo whose day is not today makes every date the owner types look like a bug; reproduce with the owner's own rows before theorising.

### RES-12 · A cash advance refused at booking was one amber line under "Booked" - FIXED 30 September (D27-187, D27-193); the hold REMOVED the same day (D27-200)

**Since D27-200:** the drawer opens by itself on the first cash (the Cash lane's 165), so cash is never refused and the hold below was taken out again. What follows is the record of the fix as first made.

D27-118 refuses cash without the clerk's own open drawer, and the master's demo had never had one: the booking saved and the advance did not, and the owner read the bill as missing it. A UPI advance did reach the bill. **Fixed:** with Paid by Cash and no drawer of yours open, the reason shows under the Advance field and the three buttons are held (`getCashierDrawer`, finance's front door). D27-118 is unchanged.

### RES-13 · The GST section could only say "no GSTIN" - FIXED 30 September (D27-187, D27-193)

The fold was there (switched on) but read-only by D27-163, and no demo company has a GSTIN. **Fixed:** GST folded into Company - the chosen company's GSTIN, or "no GSTIN on its record", under the picker; the summary says GST. The GST and Extras switches left Settings with their sections.

### RES-9 · A confirmed booking could only be voided, and the guest page link always said "No link" - FIXED 28 September (QA BK-1, BK-2)

BK-1: StayActions offered Cancel only on a booking waiting for the hotel, so a
guest's cancellation and its fee had nowhere to go. Now `POST /stays/:id/cancel`
takes a confirmed one too - this room only, under its frozen terms (036/037),
the retention on its bill, waivable by owner/admin/GM. BK-2: the guest-link door
answers `{ status: 200, link }` with no `ok`; `send` read that as a refusal.
Every 2xx is the yes now. Tests: api cancelConfirmed.test.ts, web guestLink.test.ts.

### RES-10 · A booking could arrive in the past, from "ZZ", and its month was the clock's - FIXED 28 September (QA BK-3, BK-4, BK-12)

makeBooking refuses an arrival before app.business_date (below the repeat check,
so a channel's retry is still answered); nationality must be an ISO country
(validate.ts); migration 153 makes app.next_reference take the business month.
Tests: newBooking.test.ts, bookingReference.test.ts.

### RES-5 · A booking waiting for the hotel could not be cancelled until it was confirmed — FIXED 27 September

**Found** 27 September, opening a waiting booking's panel (Phase 1): "Void
this booking" was greyed ("Only a booking that has not arrived can be
voided") and nothing else took the booking off. **The owner (D27-64): cancel
it directly** - no charge (it was never confirmed), every waiting room of the
booking, a short reason kept. **Fixed:** `POST /:code/stays/:id/cancel`
(`desk.ts`, the gate's reservation-cancel grant), "Cancel this booking" in
place of Void on a waiting booking's panel (`CancelWaitingFlow`). The room is
free at once (044 counts no cancelled booking; 073 releases any room given).
Rule: a new state a booking can be in needs its way out, not only its way in.


### RES-7 · Mine: a repeated booking answered without the ids the first answer had — FIXED 27 September

**Found** by the full API suite (RES-3's own tests, `bookings.test.ts`): Phase 1
added each booking's `id` to the answer by zipping `reservationIds` in the
route, and a repeat has none, so the repeat was no longer the first answer.
**Fixed** at the source: `makeBooking` and `answerRepeat` both carry the id in
`bookings`. Rule: a field added to an answer is added on every path that
gives that answer.

### RES-8 · Mine: the discount CHECK let a promotion through with no percent — FIXED 27 September

**Found** by the new database check in `db/tests/modules/reservations.sql`
("a promotion with no percent is refused" — the statement succeeded).
`discount_percent > 0` on a NULL is unknown, and a CHECK that comes out
unknown passes. **Fixed** in 146: `discount_percent is not null` spelled out.
Rule: every branch of a CHECK that means "this must be present" says
`is not null`; a comparison alone lets NULL through. (For the root MEMORY.)

### RES-4 · The booking summary added each night's calendar price; the booking keeps the first night's — FIXED 27 September

**Found** reading `book.ts` for Phase 1: `makeBooking` stores the FIRST
night's `app.tariff_for` as `agreed_rate` and the night audit posts it every
night, while New booking's summary summed `getTariff`'s nights. On a stay
crossing a price change the screen and the bill disagreed. **The owner, 27
September: show what the bill will carry.** The line and the summary now use
the first night's price for every night and say so when the calendar differs
later. Rule: a figure on a booking screen is the one the posting will use.

### RES-2 · The booking reference is generated without a lock, in two copies — FIXED 16 September

**Found** — 16 September, the readiness audit, by reading.

`groups.ts` and `front-desk/operations.ts` each compute `max(suffix)+1` from 5000 with no advisory lock, and stamp a hard-coded `FH-` prefix with the server's calendar date. `app.next_reference` (005) is advisory-locked and has no caller. Two bookings in the same second collide on `unique (hotel_id, reference)` and one becomes a 500.

**The fix, when it is done** — One generator, locked, prefix from `hotels.code`, called by both doors. `app.next_reference` already exists — give it the callers.

**Where it stands, 16 September — half the doors.**
- **Part 1, the master:** migration **092** made `app.next_reference` the one generator, in the owner's format `FH-<hotel code>-<YYMM>-<number>` (the month on the hotel's own clock), under a per-hotel lock held to the end of the transaction, and fixed a third fault found on the way: `lpad(n, 4, '0')` CUTS a number past four digits. Old bookings keep their references.
- **Part 2, this door — done** (branch `reservations/res-2-reference`): `POST /:code/bookings` asks `select app.next_reference($1)` for every room, inside the same `withSession` transaction as the insert. Proved in `api/test/modules/reservations/bookings.test.ts`: every room's reference is `FH-5EL-<YYMM>-<n>` with consecutive numbers, and two different bookings held and released at the same moment both land with four different references.
- **Still open: the walk-in door**, `front-desk/operations.ts` — front desk switches it after its current job. Until then the walk-in's inline copy takes no lock, so a walk-in and a booking at the same moment can still build one reference (a 500, nothing kept).

**The rule** — Two copies of a number generator are two chances to hand out the same number.

**Closed, 16 September — the walk-in door, by the master.** `front-desk/operations.ts`
`POST /:code/walk-ins` now asks `select app.next_reference($1)` inside its
transaction, before the insert, like the booking door. The inline copy is gone.
Proved in `api/test/guards.test.ts` ("a walk-in records where it came from"):
the walk-in's reference matches `FH-5EL-<YYMM>-<number>`; run against the old
code it failed with `FH-2609-5031`. **No inline generator is left.**

---

### RES-1 · A refused booking kept what it wrote before the refusal — FIXED 16 September

**Found** — 15 September, reading `POST /:code/bookings` against `withUser`; confirmed and widened by the readiness audit of 16 September (PMS-4). **Reproduced 16 September** by the tests below, against the unfixed route: every refusal was answered `409` and still left the guest; a refused channel left the guest (and, for several rooms, an empty group); an unpriced line, a room type not here and a party too large each left the guest **and the first line's two rooms confirmed with open folios**.

The route inserted the guest, then the group, and only then could refuse. `withSession` commits a refusal like any other return, so what was written stayed — and guests can never be deleted (015). The caller saw `ok:false` and retried, adding more each time.

**What was done** — branch `reservations/res-3-res-1`, the walk-in route's shape (root MEMORY 243), front desk's folder untouched. In `api/src/modules/reservations/groups.ts` the transaction now reads and checks everything first — the repeat (RES-3), the channel, then every line's room type, fit and price, collected into a plan — and only then writes the guest, the group, the rooms and their folios. A marked line, *"Nothing below this line refuses"*, sits between the two halves.

**Proved** — `api/test/modules/reservations/bookings.test.ts`, "RES-1 · a refused booking leaves nothing behind": each of the four refusals on a booking's SECOND line, counting guests, bookings, groups (by name too, so an empty one is found) and folios afterwards — all zero; and the same booking with the reason put right goes through whole. Four of the five failed against the unfixed route and pass now.

**The rule** — A refusal written below an insert keeps the insert. The transaction ends where the function returns, not where the reason is written. Check everything, then write — and put a line in the code where the checking stops.

### RES-3 · `POST /:code/bookings` had no idempotency — FIXED 16 September, migration 091

**Found** — 16 September, the readiness audit; 062's `idempotency-key` is honoured by work orders and banquet events only.

A timed-out request, retried by any machine caller, made a second guest, a second group, a second set of confirmed bookings and folios. A booking cannot be deleted, only voided with a reason (042). The channel manager (SU) is waiting on this.

**What was done** — branch `reservations/res-3-res-1`.
- The door takes `externalRef`, the SENDER'S own reference. Optional: the desk sends none and nothing changes for it. Present but not text, blank, or over 100 characters is refused before anything is written.
- **091** stamps every room of the request with `ota_reference` (005's dormant column), `ota_line` (its place in the request, 1 to n) and `ota_fingerprint` (a sha256 of what the sender said, after the route's defaults). `reservations_ota_line_idx` is unique on (hotel, booking source, reference, line), partial so the desk's NULLs never collide. A line number alone — without its reference, channel or fingerprint — is refused by a CHECK.
- **Why a line number:** `ota_reference` could not be unique by itself, because one request for a wedding makes nine rows carrying the same reference. Line 1 is what two racing copies collide on.
- **A repeat is asked about before any write** — and before the channel is checked, so a source switched off since the first request does not turn a retry into a refusal of a booking that exists. Same fingerprint: `200`, the first answer, marked `duplicate: true`. Different fingerprint: `409`, naming the references on file — a changed booking is not taken by this door (integration plan step 1.3; amendments stay at the desk, CRS-22).
- **Two copies at once** both pass that check; the second waits at the index and fails. The route catches ANY unique violation, looks again in a fresh transaction, and answers as the repeat if the earlier request is there — otherwise the error stands. Any unique violation, not only 091's index: two identical copies also compute the same booking reference (RES-2's unlocked generator), and that older index is reported first.

**Proved** — `api/test/modules/reservations/bookings.test.ts` (8 tests, counting rows in the database, not trusting the answer) and `db/tests/modules/reservations.sql` (14 assertions). Broken on purpose and seen to fail: rooms not stamped → 5 API tests red; the early check skipped → the switched-off test red; the race handling removed → the held-race test red with the loser's 500; the index made non-unique → 2 database assertions red.

**The rule** — A door a machine can knock on twice must answer the second knock with the first answer. And a key that one request writes several rows under needs a position, or it cannot be unique.

---

## Project-wide entries about this service

Their bodies are in the root `MEMORY.md`; where the entry ends in a rule,
it is quoted here so the lesson is visible without opening the file.

- **28** · A constraint the schema documents at length and does not have
- **81** · A feature that could never fire
- **106** · An empty list reduces to zero, and zero is a claim
- **118** · A route that could never run, under one that could
- **144** · A booking with nowhere to put money
- **159** · Links that had never opened anything
- **219** · Five copies of one label, and the fifth said "Walk-in" about Agoda
- **242** · "Required" went on one of the two doors a booking comes through — The rule, again: "required on every X" starts with finding every statement that makes an X
- **249** · A fix made in one of ten places: departed group rooms read "Room —" — The rule: when a fix lands in one query, grep for its siblings before calling it fixed.

---

## Adding one

Newest last, in the shape above: **Found** (when, and how — reading, a test, a
screen, production), what happens, **what was done** (or the fix when it is
done), and the rule. If it changes something a person sees, it also belongs in
`PENDING.md` until the owner has decided. If it would bite another service,
put the lesson in the root `MEMORY.md` and point at it from here.
