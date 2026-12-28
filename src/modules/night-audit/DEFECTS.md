# Defects — the night audit

**Read this before your first edit here.** Every defect found in this service:
what happened, how it was found, whether it is fixed, **what was done about
it**, and the rule it leaves behind. A solved problem stays solved only if the
solution is written where the next person will look.

**Numbering:** `NA-1`, `NA-2`, … A lesson that would bite another service
too goes in the root `MEMORY.md` with a plain number instead — 276 was the
next free one on 16 September 2026; check that file before taking a number. Fixed
entries stay here: they are the reason the fault does not come back.

---

## Open — not fixed

### NA-14 · The automatic check-out cannot act at an evening audit — OPEN, a question for the owner (D22D-8)

**Found** — 22 December, lane audit-timer, building the check-out step. A guest
still due out at the audit is past the hotel's check-out time whenever the
audit runs before midnight, and the desk's own check-out then asks for a late
reason and somebody to allow it (`app.departure_is_late`). The step never
answers a question a person must answer, so at a 23:30 audit every due-out is
"past the check-out time: a late departure needs a person" and the audit
stops, naming the room. After midnight (an audit at 03:00) the hotel's clock
is before its check-out time and the step acts. **What was done:** nothing
forced; the refusal names the room and why. The owner is asked whether the
audit's own check-out counts as on time (report, open questions). **28 December (V-1):**
the settings window now says a time after midnight works best, and why. The step
itself is unchanged.

### NA-4 · A web test cannot see a refusal's payload

**Found** — 17 September, building D17-12's record card. **Not this service's
to fix** — `src/test/setup.ts` is core; reported to the master.

The shared test setup replaces `ApiError` with `StubApiError`, whose
constructor takes `(status, message)` and drops the third argument. So in every
web test, `new ApiError(409, sentence, { reason, … })` arrives with **no
`body`**. The real class keeps it (`this.body=r` in the built bundle, checked).
Screens that read `error.body?.reason ?? error.message` still pass, because the
sentence is also the message — which is how nobody noticed. A screen that needs
more than the sentence (this one's record) cannot be tested through the stub
at all: its test goes green on the message and never
reaches the payload branch.

**Done here:** `nightAudit.test.tsx` attaches the body the way the real class
stores it (`refusalWith`). **For the master:** give `StubApiError` the third
parameter.

**The rule** — A stub of a class the screens branch on must keep every field
they read, or the branch it drops is untested everywhere at once.

---

## Fixed

### NA-17 · After an audit, the restaurant's total left out every discount and the service charge - FIXED 28 December

**Found** - by lane bill-items-47, reading. The green card's "Restaurant" line added the dishes at menu price, so a
discounted bill counted in full and a service charge not at all; the tenders under it did not add up to it. The screen
only: nothing was posted or kept from it, and every report was right.
**Fixed** - `restaurantTakings` adds `app.pos_order_by_tax`, as the bills and the reports do. Test: "the reports tie" in
`api/test/modules/pos/itemDiscount.test.ts`.
**Rule** - a restaurant figure comes from the shared bill sum, never from the lines again.

### NA-16 · Nobody was shown what the automatic audit did - FIXED 28 December (V-3)

**Found** in the brief for release 47 (V-3). The green card came only from the answer to a person's press, so a day closed at 03:00 left nothing on the page in the morning.
**Done:** the page reads the last automatic run from the server (`lastAutomaticRun`).
**Rule:** work done with nobody watching must say what it did where people look next.

### NA-15 · The bell said 09:00 for an audit that stopped at 03:00, and for a hold released at any hour - FIXED 28 December (V-2)

**Found** in the brief for release 47 (V-2). Every line of the bell without its own time is stamped 09:00 of the hotel's day.
**Done:** these two carry the time they happened (`tried_at`, `cancelled_at`). The others describe a state, not an event, and keep 09:00.
**Rule:** an event on the bell carries its own time.

### NA-13 · A second audit closed a day that had not begun — FIXED 2 November (D27-389)

**Found** — live, Amrapali, 1 November: 1 November closed at 23:36, and at 23:37 the audit closed 2 November too. The hotel ran on 3 November's date all of 2 November until it was put back by hand (the master's step, 2 November). The confirm window of D27-117 was clicked through. The "opens at 16:00" lock (D27-338) asked only whether the hotel's clock had passed 16:00 - and at 23:37 it had, for any date.

**Fixed** — a business date ahead of the hotel's own calendar is a blocker for everybody (`not-begun`); today's date closed under 16 hours after the last audit needs a reason from the owner, an Admin or the GM, and is refused for anyone else; the window shows the day, today's date and the last audit, with a tick box.

**Proved** — `api/test/modules/night-audit/guardAndUndo.test.ts`; the web's `nightAudit.test.tsx` (Close off until ticked; the GM's reason sent).

**The rule** — A guard on the time of day must also ask which day. "After 16:00" is true of tomorrow at 23:37.

### NA-12 · Closed days taxed a multi-night room line by its whole amount — FIXED 29 September (D27-162)

**Found** — the folio lane, reading the correction for D27-157 (29 September): the correction asked `app.gst_rate_or_null('room', amount)` on the line's whole new figure. A walk-in's "Room 201 · 2 nights" corrected to ₹9,000 is ₹4,500 a night - 5% - and was taxed 18%. The walk-in (front-desk operations.ts) and the night audit ask the slab on the price a night.

**Fixed** — the correction reads the line's nights (`POSTING_NIGHTS`, the reports' one definition) and asks the slab on the price a night. The correction also moved, unchanged otherwise, into `correctClosedCharge` on the front door, so a stay's Change rate (finance, D27-162) corrects closed nights through the same correction row, reversal and right charge.

**Proved** — `api/test/modules/night-audit/corrections.test.ts` "a room line of several nights, corrected".

**The rule** — A slab is a price a night; a line of several nights is divided before it is asked.

### NA-11 · "Room charges to post" counted every stay in house; the run posted none of them (QA NA-5) — FIXED 28 September

**Found** — the QA of 28 September (QA NA-5; not this file's NA-5): "Room charges to post: 6", then "0 rooms posted". The count was checked-in and not day-use; the run also asks for an open folio and skips a stay already charged for tonight (every walk-in, posted whole on arrival) and a complimentary room. MODULE.md had said so since 16 September.

**Done** — the run's predicate is one text, `POSTS_TONIGHT`, read by the run and by the count; the count also leaves out complimentary rooms and stays due out today (the run is refused until they leave).

**Proved** — `nightAudit.test.ts` (the walk-in's whole stay) asserts the count drops by one when the stay's two nights are posted; it failed with the old count ("expected 1 to be +0").

**The rule** — A count of what a job will do is the job's own query, not a description of it.

### NA-10 · The audit closed the day on one click (QA NA-1, D27-117) — FIXED 28 September

**Found** — the QA of 28 September (`docs/qa/qa-2026-09-28.md`, QA NA-1; not this file's NA-1): "Run night audit" closed the day and moved the date at once, and a closed day cannot be edited. The owner's D27-117: it asks first.

**Done** — `pages/NightAudit.tsx`: Run opens "Close {day}?", saying the date it moves to, that tonight's room charges post and no-shows are marked, and that a closed day is only corrected afterwards; nothing is sent until "Close {date}". Also (the owner's answer 4, fix round C): the run's restaurant figures list the dishes struck after the kitchen had them, with who and why, read through the POS front door (`struckAfterKitchen`, `app.pos_struck_after_kitchen`, migration 151) - READ, nothing posted.

**Proved** — `nightAudit.test.tsx`: the Run test asserts the question and that nothing is posted before it (fails on cp6's page: it posts on the first click); `api/test/modules/night-audit/nightAudit.test.ts` asserts `restaurant.struck` is `[]` for a hotel with no food. On screen (fidato_s27): Cancel left the day open; confirmed, 25 Aug closed and the two strikes were listed.

**The rule** — An act that cannot be undone asks first, in words that name what it does.

### NA-9 · A stay with two open folios (a split bill) was charged each night twice

**Found** 28 September, the deep audit (D27-89). The room-charge query joined every open folio, so a stay with a second folio came back as two rows; the "already charged tonight" check ran for both before either insert. And `app.folio_for_room_charge` took the stay's open folio with `limit 1` and no order.

**Fixed** - one row per stay (`exists` an open folio), and 056's `folio_for_room_charge` orders by `opened_at, id` - the folio the stay opened first. Corrected in place, same signature (MEMORY 317).

**Proved** - `nightAudit.test.ts`, "a stay with a second folio": one room charge, on the first folio; the old code posted two.

**The rule** - A query that posts money asks "does one exist", never joins to "each one".

### NA-8 · After the audit on one desk, every other desk still dated its writes yesterday

**Found** 28 September, the deep audit (D27-89). A device learns the business date at sign-in; only the desk that ran the audit refreshed it. Five writers took the device's `businessDate` (`resolveDate`: a charge, a payment, a check-in, a walk-in, a laundry docket), so a charge hit the closed-day trigger as a 500 and an early check-in moved the arrival back onto a closed day.

**Fixed** - `resolveDate` (`api/src/businessDate.ts`) uses the hotel's own date and ignores the device's; the five callers are unchanged. And each screen that opens re-reads the dates (`useSession.refreshDates`, from `AppShell`), moving the device when a day has closed elsewhere - the owner's choice, 28 September.

**Proved** - `api/test/modules/finance/deviceDate.test.ts` (a charge sent with yesterday lands today; old: yesterday) and `src/lib/dateMoved.test.tsx` (opening a screen moves the device; old: stayed on 24 August).

**The rule** - The server dates a write. A date the device sends is at most a question.

### NA-5 · A walk-in staying two nights or more was charged twice from the second night

**Found** 24 September, opening the correction screen on a closed day in a
service copy: the Night Audit report for 26 August showed ₹14,063.04 of room
charges for two rooms whose nights came to ₹7,031.52.

A walk-in posts its whole stay on arrival, one line: "Room 201 · 2 nights"
(front desk, `operations.ts`; the owner's D17-33). The audit's "already
charged tonight?" asked only for a room line **dated tonight**, so on the second
night it found none and posted the night again. Every multi-night walk-in, every
night after the first. The reports spread the whole-stay line over its nights
(D17-71) and counted the audit's line as well, so they doubled too.

**Fixed** (the owner's D24-14): a room line counts for every night it pays for,
read with the reports' own `POSTING_NIGHTS`. Nothing else the audit posts
changed. Test: `nightAudit.test.ts`, "does not charge a night a walk-in's
whole-stay line already paid for" - with the old condition it failed
`expected '2' to be '1'`.

**Not done:** live bills were not looked at. Any double charge already there is
taken off on Closed days by the GM, with a reason (D24-14); one on a bill that
has a tax invoice needs a credit note.

**The rule** - a guard against charging twice must ask about every line that
could already have paid, not only the lines this code writes itself.

### NA-6 · The desk's Reverse on a line of a closed day said "Something went wrong"

**Found** 23 September by the plan (`docs/briefs/closed-day-correction-plan.md`,
finding 1), read in the code. A reversal is posted on its line's own date, the
database refuses a closed date (012), and the server answered 500.

**Fixed** (D24-9, D24-13), in finance's `postings.ts`, before any write: a room
or no-show charge "This day is closed - correct it on Closed days."; anything
else "This day is closed. Only its room and no-show charges can be corrected, on
Closed days." Seen on the screen 24 September. Tests in `corrections.test.ts`.

**Changed 25 September** (D25-5, D25-11): every charge is now corrected on
Closed days, so every charge line says "This day is closed - correct it on
Closed days."; a payment, refund or discount says "This day is closed. Its
payments, refunds and discounts are not changed - put the difference right
today."

### NA-7 · MINE: a text search ran through the shared package folder

**Found** 25 September, by me, in the closed-day other charges session. A
`grep -rn` from the copy's root, to find the old Reverse sentence, walked into
`node_modules` - in a copy that folder is a junction to the main folder's
packages - and ran past two minutes. It only read files; nothing was written.
The brief says never to grep -r into node_modules, and `| grep -v node_modules`
after the search filters the output, not the walk.

**The rule** - search a copy with the Grep tool or `git grep`, which skip
`node_modules`; never a bare `grep -r` from its root.

### NA-1 · Two night-audit routes have no caller

**Found** — 15 September by the brief; confirmed 16 September by the route audit.

`GET /:code/night-audit/can-run` and `GET /:code/night-audit/runs` answer, and no screen asks. The screen shows blockers and the run; the history has no page.

**Investigated 16 September — read-only, nothing changed.** Neither route writes
anything: both are a `withSession` with `select`s only. The one that writes to
folios, `POST /run`, has a caller (the Run button). All three were born in one
commit, `2a8076e` (29 August, "Stage 5"), and **no screen has ever called either
GET** — in that same commit the screen was wired to the checklist
(`GET /:code/night-audit`, then in `billing.ts`), which was given its own
`canRun` from `blockersFor`.

- **`can-run` — superseded at birth, with one difference that matters.** Its
  blockers reach the screen already, through the checklist. But it answers for
  the **server's** business date, and the checklist answers for the `asOn` the
  browser sends. That difference is NA-2. Its "already closed" branch can never
  fire: `app.business_date()` is the day after the last completed run, so the
  server's date never has one. Callers: five assertions in
  `api/test/modules/night-audit/nightAudit.test.ts`.
- **`runs` — a missing screen.** `PROGRESS.md`, Stage 5, unit 9, *"history —
  what has been closed · /night-audit/runs ✓"*, was scored built on the endpoint
  alone; unit 10, the screen, is "blockers, run, result" and has no history. The
  page shows only "Last run: <date>". Caller: `api/scripts/capture-demo.ts`,
  into `src/data/demo-snapshot.json`, which no screen reads either.

Nothing ever writes `status = 'failed'` or `error_message` (grep, `api/src`): the
run is one transaction, so a failure rolls its `running` row back with it. A
history screen today would list completed days only.

**Fixed 17 September — the owner's D17-13:** "a history of closed days on the
Night audit screen: who ran it, rooms posted, revenue, no-shows". `runs` is now
the screen's **Closed days** list, and lists completed days only. "Who ran it"
needed no migration — `night_audit_runs.run_by` has existed since 006 and the
run never wrote it; it does now, and the name is read through
`app.colleague_name` (096), never a join to `staff` (MEMORY 283). **Every day
closed before 17 September shows a dash under "Ran by"**: nobody was recorded,
and nothing is inferred. `can-run` still has no caller; the owner did not
decide it, and it writes nothing.

Guarded by the API test "the closed days" and the web tests "lists the closed
days, with a dash where the record holds nothing" and "says what belongs in the
list when no day has been closed" — each seen to fail against the code before.

**The rule** — A route with no caller is either a missing screen or dead weight.
**A checklist unit ticked on an endpoint alone is a missing screen, not a built
feature.**

---

### NA-2 · A Night audit screen that is out of date closes the NEXT day

**Found** — 16 September, reading `can-run` for NA-1. **Proved** the same day
with a throwaway API test on the harness's scratch database (deleted after one
run, not committed).

The browser learns the business date at sign-in and on a property switch
(`src/lib/session.ts`), and only this screen's own success refreshes it. The
checklist is asked for that date (`?asOn=`), and never says whether the date is
already closed. `POST /run` takes no date: it closes whatever day the server is
on. So a screen left open while the day was closed somewhere else — another
device, another tab, or a first press whose answer never came back on a bad line
— still says "closing D, opening D+1" with Run enabled, and **Run closes D+1**.

Measured at Pune on the scratch database:

```
screen loaded       closing 2026-09-16 · opening 2026-09-17 · Run allowed
somebody else       closed 2026-09-16
stale screen        closing 2026-09-16 · opening 2026-09-17 · Run allowed
                    · "Last run: 16 Sep 2026"   ← the only sign, in small print
can-run (no caller) businessDate 2026-09-17
Run pressed         ok · duplicate: false · CLOSED 2026-09-17 · 1 no-show
tomorrow's arrival  status no_show · room released (073)
server date after   2026-09-18
```

It posts the next night's room charge for every stay in house, marks the next
day's confirmed arrivals as no-shows (with retention where their terms say so),
and releases their rooms. **It needs nobody to be due out on D+1** — otherwise
`blockersFor` refuses, with a reason about departures that does not say the day
is already closed. The run's own comment says a retried request gets the first
run's answer ("Answer with what that run did, rather than an error"); that
branch cannot be reached, for the reason given under NA-1.

**Production, read-only, 16 September:** 5 Elements closed **9 September and
10 September in the same minute** (both started and completed 10 Sep 16:01 IST,
0 rooms posted, 0 no-shows). Whether that was a deliberate catch-up or this
defect, only the owner knows. The property has closed nothing since: its
business date is **11 September**, and the 17 postings dated 11 September were
made between 10 and 16 September.

**Fixed 16 September** (`91f7bb7`), on the owner's decision of the same day,
relayed by the master: **refuse a stale close.** The Run button sends the day
the heading names (`runNightAudit(hotelId, closing)`); `POST /run` asks, before
anything is written, whether that day already has a completed run, and if so
answers 409 — *"16 September was already closed. Reload to see today."* — and
changes nothing. A date that is not a date is a 400. A caller that sends no
date is answered as before (none does: the screen always sends one). What the
audit posts, marks and moves is unchanged.

Guarded by, each run against the code before the change and seen to fail:

```
api  "a stale screen › refuses to close a day that is already closed,
     and changes nothing"          old code: 200, closed 2026-09-22, 1 no-show
api  "… refuses a date that is not a date"          old code: not a 400
web  src/modules/night-audit/nightAudit.test.tsx    old page: "Run sent no date"
```

The existing test "answers a re-run of a day already closed with what that run
did" never sent a request — it read the run row — so the branch it named had
never been exercised. Renamed to what it checks.

**The rule** — An action that moves something forward must say which step it
expects to move from. A comment promising idempotence is a claim: find the
state in which its branch runs, or it is not there. **And a test's name is a
claim too: read what it sends.**

---

### NA-3 · Two presses at the same moment leave the day's record at zero

**Found** — 16 September, by reading the run while fixing NA-2. **Proved** the
same day with a throwaway API test on the harness's scratch database (deleted
after one run, not committed): two `POST /run` for the same day, fired
together.

```
press A           200 · ok · closed 2026-09-16 · roomsPosted 0 · revenue 0
press B           200 · ok · closed 2026-09-16 · roomsPosted 1 · revenue 2500
actually posted   1 room charge, ₹2,500 — the guest charged ONCE
business date     2026-09-17 — moved ONE day
night_audit_runs  completed · rooms_posted 0 · revenue_posted 0.00 · no_shows 0
```

**No money is wrong** — the charge is guarded per stay, the no-shows are
already marked, and the date moves once. **The day's record is wrong**, and one
of the two people is told "0 rooms posted". Why: neither transaction can see the
other's uncommitted run row, so both pass every check; the second waits on the
unique index, and when the first commits, `on conflict … do update set status =
'running'` takes the COMPLETED row back to running, finds nothing left to post,
and completes it again with its own zeros. `006_folio.sql` describes a
`pg_advisory_xact_lock('night_audit:' || hotel_id)` for exactly this; the route
never takes it.

NA-2's fix does not reach it: both presses send the same, not-yet-closed day.
The Run button is disabled while its own request runs, so it takes two devices
(or two tabs) in the same second.

**Fixed 17 September — the owner's D17-12:** "a day already closed is not run
again: a second press — at the same moment or later — changes nothing and shows
the record that was made. Any correction to a closed day's record needs the GM."

- **The lock.** `POST /run` takes `pg_advisory_xact_lock('night_audit:' ||
  hotel)` first, so a second press waits for the first to commit and then meets
  the check that follows.
- **The record.** A day already closed answers 409 with the sentence NA-2 gave
  it *and* `alreadyClosed: true, record: { ranBy, completedAt, roomsPosted,
  revenuePosted, noShows }`. The screen shows it in a plain card, not the red
  one: "Nothing was run again. The record that was made: …".
- **The day is required.** A press that names no day would be answered with
  whatever day the server is on — tomorrow, a moment after somebody else closed
  today — so it is a 400. A day the property is not on is refused too ("This
  property is on 17 September, not 18 September. Reload to see today."). No
  screen sends either: the Run button has sent its day since NA-2.
- **The GM.** Migration **099** refuses any change to a COMPLETED run from
  anyone who does not manage the property (`app.manages_hotel`: the property's
  owner or GM, or a group administrator). The audit completing its own run, a
  run still running, and filling a `run_by` nobody recorded are not
  corrections. There is no screen for correcting a record; this is the rule
  for whatever writes one.

Guarded by, each run against the code before the change and seen to fail:

```
api  "closes a day ONCE when two presses arrive together, and the second sees
     the record" — both presses held at a table lock until BOTH are seen
     waiting, then let go. Old code: both answered 200.
api  "refuses to close a day that is already closed…" — now also the record
api  "refuses a run that does not say which day…" — old code: 200, closed a day
api  "refuses to close a day the property is not on…" — old code: 200
db   db/tests/modules/night-audit.sql, "closed day record" — 11 assertions;
     without 099 a clerk's four corrections all went through
web  "sends the day it shows, and shows the record of a day already closed"
```

**The rule** — A uniqueness constraint stops a second row, not a second
writer. `on conflict do update` on a row somebody else just finished is an
overwrite, not a retry. **And a race test that relies on two requests
happening to overlap proves nothing: make them meet.**

---

## Project-wide entries about this service

Their bodies are in the root `MEMORY.md`; where the entry ends in a rule,
it is quoted here so the lesson is visible without opening the file.

- **19** · The wall clock standing in for the business date, on four write paths
- **26** · The date moved and the interface never found out
- **27** · Fixtures that test the audit, and the audit that ate the fixture
- **78** · I wrote a folio posting from memory, again
- **81** · A feature that could never fire
- **102** · A new column with a name the join already had
- **103** · The backfill only fixes rows that already exist
- **114** · The leak was load-bearing
- **169** · The dashboard said 5 arrivals due; the night audit said 2
- **171** · A moved guest was charged for the night TWICE
- **176** · Every no-show took a room out of sale, silently
- **177** · The fix moved the fault instead of removing it

---

## Adding one

Newest last, in the shape above: **Found** (when, and how — reading, a test, a
screen, production), what happens, **what was done** (or the fix when it is
done), and the rule. If it changes something a person sees, it also belongs in
`PENDING.md` until the owner has decided. If it would bite another service,
put the lesson in the root `MEMORY.md` and point at it from here.
