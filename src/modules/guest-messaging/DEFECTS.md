# Defects — guest messages

**Read this before your first edit here.** Every defect found in this service:
what happened, how it was found, whether it is fixed, **what was done about
it**, and the rule it leaves behind. A solved problem stays solved only if the
solution is written where the next person will look.

**Numbering:** `MSG-1`, `MSG-2`, … A lesson that would bite another service
too goes in the root `MEMORY.md` with a plain number instead — 276 was the
next free one on 16 September 2026; check that file before taking a number. Fixed
entries stay here: they are the reason the fault does not come back.

---

## Fixed

### MSG-1 · A guard beside a cast is not a guard: Postgres may run the cast first

**Found** 19 September, by this service's own test failing on a second run
after passing on the first.

`about_id` on `messages_sent` is **text and is not always a booking** - migration
117 joins it loosely on purpose, so a folio, an invoice and a purchase order all
land in the same column. The screen's lateral therefore guarded the cast:

```sql
where m.about_kind = 'reservation'
  and m.about_id ~ '^[0-9a-fA-F-]{36}$'
  and res.id = m.about_id::uuid
```

It passed. Then the row count changed and the same query answered **500**:
`invalid input syntax for type uuid: "PO/2026/00017"`. **Postgres does not
promise to evaluate a `where` in the order it is written**, and it had chosen to
try the cast first. The guard was decorative, and it would have been somebody
else's purchase order that took this screen down.

**The regex was the second half of the same fault.** `[0-9a-fA-F-]{36}` accepts
36 characters of hex and dashes in any arrangement:
`'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa-'` passes it and the cast still refuses it.

**What was done:** the cast moved inside a `case`, whose arms Postgres does only
evaluate when their condition holds, and the regex is the uuid's actual shape.
Two tests, one for each half; the second is deterministic where the first was
luck. Both seen to fail with the old query put back.

**The rule: a check written beside a cast in a `where` is not in front of it.
Put the cast inside a `case`, and test the shape that passes the check and
fails the cast - not only the shape that fails both.**

---

### MSG-2 · A message a person sent read as "The system" to anybody who could not see that person

**Found** 19 September, **by opening the screen as housekeeping** - not by a
test, and not on the screen I had been looking at.

The "Sent by" column showed the sender's name, or "The system" where it was
null, because migration 117 keeps `sent_by` null for the messages the system
sends by itself. But the name comes through `left join staff`, and **`staff` is
row-secured**: a reader who may not see a colleague gets null for a message that
colleague sent. So a bill the owner had sent by hand read, to housekeeping, as
nobody having sent it.

"Was it us, or was it automatic?" is the only question that column answers, and
it was answering it wrongly for everybody outside the sender's own peers.

**What was done:** the route also answers `by_a_person` - `m.sent_by is not
null`, off a column on `messages_sent` the reader can already see, so it widens
nothing. Three answers where there were two: the name, "A member of staff", or
"The system". Tests on both sides; the web one seen to fail with the old cell
put back, and the fix confirmed in a real browser as housekeeping.

**The rule: a null that came through a row-secured join means "you may not see
it", not "there is none". Do not print a fact about the world from the absence
of a row somebody else was allowed to read.**

---

### MSG-3 · A booking with no number and no address leaves no trace

**Found** 19 September, by reading: the sweep skips a booking it cannot send to,
and it is right to - `send()` refuses it one step later anyway, and **nothing is
recorded where nothing was attempted** (migration 117's own rule). But the desk
then had no way to see that this guest will never get a confirmation: the
screen simply had no row for them. D21-72 widened it on 21 September - a
booking with a number and no "agreed to WhatsApp" tick, and no email, is now
unreachable too.

**What was done** (22 September): the screen lists **the bookings no message
can reach**, each with what to add. It is not an invented row in
`messages_sent`: the route reads the sweep's own answer
(`app.guest_messages_due`, one property) and keeps what the sweep's own
`channelFor` says has nowhere to go - so the list is exactly what the sweep
skips, and the rule is written once. Shown whether or not sending is on, so a
booking fixed now is a guest reached on the day. Tests on both sides, each
seen to fail with the change taken out.

**The rule: a thing the system decided not to do is still a fact the desk
needs. Show it from the same answer that decided it, not from a second copy of
the rule.**

---

### MSG-5 · One transaction for the whole sweep would send every message twice

**Found** 22 September, by reading, before the sweep ever ran. The channel
manager's sweep opens one `withUser` per hotel; the obvious shape here was one
for the whole pass. In Postgres the first failed statement aborts the
transaction, every statement after it fails, and the commit becomes a rollback
- which takes with it **the record of every message already sent that pass**.
The next minute finds them all still owed and sends them all again, to guests
who already have them.

**What was done:** one transaction per step - the due list, each link, each
send with its own record - so one booking's fault costs only that booking.
`sweep.test.ts` raises a real Postgres error for the middle of three bookings
and checks the other two are recorded and not sent again; with the pass put
back into one transaction, it fails.

**The rule: a loop that does something irreversible outside the database (a
message, a payment) commits its record per item. One transaction around the
loop turns one failure into a repeat of everything before it.**

---

### MSG-6 · The voucher printed a code where the desk had said a word

**Found** 29 September, by reading the first voucher sent from New booking
through a stand-in receiver: the room line read "EP - 2 adults". New booking
had offered the guest "Room only"; the voucher is the guest's copy of that
conversation, and "EP" is a word only the trade reads.

**What was done:** the owner's D27-164 - meal plans read the code WITH its words
everywhere ("EP · Room only", "CP · Room + breakfast"), as round F made New
booking say it. `app.guest_voucher` reads them from `meal_plans` (`code ·
includes`, the way inventory's pricing.ts builds its list), so there is one
list and it is the database's; the PDF keeps the middot (WinAnsi has it).
Tested (`voucherDocument.test.ts`).

**The rule: a document a guest reads uses the words the guest was offered,
not the code the database keeps.**

---

### MSG-7 · An invoice made out to Expedia was emailed to the guest by itself

**Found** 13 October, by the day check (D27-300): Harsha Kamat's
5EL/2026-27/00001 reads "Billed to Expedia" and went to him by itself. His bill
is the guest's (`bill_to = 'guest'`), but finance's recipient rule
(`RECIPIENT_COMPANY`) makes a guest's bill out to the booking's company while
the stay has no company bill. `app.guest_invoices_owed` asked `bill_to`, a
different question from "who is it made out to".

**What was done:** the owner's D27-313 (2) - migration 216 "the invoice made
out to the guest": the by-itself branch asks finance's recipient expression
(copied in SQL). Tested in the database (GMI) and through finance's own issuing
route (`messagesAndReports.test.ts`), each seen failing first.

**The rule: decide who a document goes to by the party printed on it, not by a
column that usually agrees with it.** The recipient rule is now in two places
(finance's TypeScript and the function): change both.

---

## Open — not fixed

### MSG-4 · The date is formatted twice in this repository

`asWritten` in `jobs.ts` turns `2026-09-21` into `21/09/2026` - the same rule as
`reportDate` in `api/src/modules/reports/document.ts`, which is not on that
service's front door. One line here was smaller than a request to widen a door
for a date. If a third caller appears, ask for the door instead of copying it
again.

---

### MSG-8 · A replayed migration refuses a message switch added after it

**Found** 22 December, reading 288 and 291 before adding a switch, then tried on a lane's database (rolled
back). Every deploy replays every migration in order (`db/migrate.sh`). 288 drops and re-adds
`gms_kind_known` with ITS list of kinds, which has no `invoice-whatsapp`; 291 adds that one. On a database
where any hotel has a saved `invoice-whatsapp` row - the first time somebody taps Tax invoice on WhatsApp,
on or off - 288 stops the replay: *check constraint "gms_kind_known" ... is violated by some row*. No such
row can be in a scratch database, so `rerun.sh` passes.

**The fix, when the master agrees:** give 288's list 291's kinds (an edit to an applied file, which is safe
here: 291 re-adds the same list next). Before the next deploy, look for a row:
`select count(*) from guest_message_settings where kind = 'invoice-whatsapp';`

**The rule:** a check on a list of kinds that a later migration widens must be written so that the earlier
file, replayed, still accepts the later rows. D22D-11's switch is a column for this reason.

---

---

## Adding one

Newest last, in the shape above: **Found** (when, and how — reading, a test, a
screen, production), what happens, **what was done** (or the fix when it is
done), and the rule. If it changes something a person sees, it also belongs in
`PENDING.md` until the owner has decided. If it would bite another service,
put the lesson in the root `MEMORY.md` and point at it from here.
