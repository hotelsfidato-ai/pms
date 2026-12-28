# Guest messages

**What this system sends a guest by itself, and the record of every attempt.**
The owner's D18-11 and D18-12; `docs/BUILD-PLAN-2026-09-18.md` § 4.

```
src/modules/guest-messaging/          the screen, its menu entry and its address
api/src/modules/guest-messaging/      the reading route, and the sweep
db/migrations/126_what_the_guest_is_owed.sql   the sweep's ways in, and the
                                      switch-on record (refer to it as "what
                                      the guest is owed")
db/migrations/131_a_groups_lead.sql   app.group_lead, the one answer to "who
                                      leads a group" (D22-52), and the due list
                                      asking it (the master renumbers at merge;
                                      refer to it as "a group's lead")
db/tests/modules/guest-messaging.sql  those functions, called directly
```

**The record of what was sent is not this service's.** `messages_sent`
(migration 117) is, and the sender writes it - see below. The one table this
service adds is **`guest_messaging_began`**: one row, ever, the moment sending
was first switched on (D22-42), written once by the sweep.

---

## The one door out, and the one writer

Everything this hotel sends leaves through **`api/src/sending.ts`** and through
nothing else. This service calls `send()`; it does **not** call n8n, and it does
**not** write `messages_sent` - `send()` records its own attempt.

- **Ask `canSend()` before offering anything.** It is false until the owner
  finishes their n8n steps (`docs/briefs/n8n-sending.md`), and every screen says
  so plainly rather than offering a button that was never going to work.
- **Nothing is recorded when nothing was attempted.** A table of "not
  configured" is a log of the system's own unfinished state.
- **The wording lives in n8n**, where the owner changes it without a deploy
  (D17-87). This service sends named values and no prose.

## One sender: the CRS's n8n (D27-186, 30 September)

`api/src/sending.ts` still decides nothing about WHAT goes. Since 30 September
every guest message leaves through ONE workflow; nothing changed for its
callers. (29 September's two senders, D27-98, lasted a day: the owner keeps
the live-inventory app separate, and the PMS only shows its leads.)

| Message | Sent by | Its settings |
|---|---|---|
| every email; on WhatsApp the voucher (`booking-voucher`, the CRS's template), the check-in code (`guest-link-code`) and the review request (`review`); the tax invoice (`invoice`) by email only (D27-284). Since D27-264 no `booking_confirmation`, `stay_reminder` or `checkin_link` | the CRS's n8n, workflow `deploy/n8n/pms-send-crs.json` | `CRS_N8N_URL`, `CRS_N8N_SECRET` |
| the one number they go from (D27-101) | a setting, sent in every WhatsApp as `from.phoneNumberId` | `WHATSAPP_PHONE_NUMBER_ID` |
| not used for now: the sales inbox's "booked guest" mark (D27-104) | the market-to-revenue n8n, `deploy/n8n/pms-send-m2r.json` | `M2R_N8N_URL`, `M2R_N8N_SECRET`, both empty |

- **`canSend()` needs the first three.** Half a setup would send the emails
  and not the check-in code, which nobody could explain at the desk.
- **Every send carries a `messageId`.** The sweep's and Send voucher's
  messages take `messageIdFor(kind, booking)`, the same on every try, so a
  retry after a timeout (sent, answer lost) is dropped by the workflow, which
  remembers what it sent for 30 days - only what it really sent. The code
  and each press of Send check-in link (the voucher again) take a new one.
- **The sales inbox's mark runs only where its workflow is set up.** With
  `M2R_N8N_URL` and `M2R_N8N_SECRET` both present, every WhatsApp is preceded
  by a `"mark"` to that workflow, so a guest who replies is already a BOOKED
  lead in the sales inbox; a failed mark does not stop the message, and its
  sentence is added to the record's detail. With either empty (now) the step
  is skipped: nothing is asked, and nothing is written as failed. ⚠ Until
  then a booked guest's WhatsApp reply reaches the live-inventory inbox as
  an ordinary enquiry.
- **The wording lives in the workflows** (D17-87): the email drafts and the
  template names are at the top of each workflow's first Code node.
  `deploy/n8n/IMPORT.md` is the owner's steps; `workflows.test.ts` runs each
  Code node with made-up messages.

## The booking voucher (D27-171, D27-172, D27-264)

**D27-266 (3 Oct): WhatsApp goes only through the CRS's approved
`reservation_confirmation`** (eight named fields, `voucherFields`); our own
`booking_voucher` (D27-265) is on hold and was reverted. **Online check-in is a
switch, OFF unless a hotel switches it on** (the owner, 2 December, migration 281;
ON by default from D27-281, 5 Oct, migration 205; D27-266 had it
off). Settings > Property > Online check-in shows the one switch too. Off, no guest page is minted (`linkFromDatabase` asks
`app.online_checkin_on`), so the voucher prints no link or QR, the email has no
link line, the desk's Send check-in link and the Booked card's guest's page link are
hidden, and Send check-in link is refused by the server (the guest-messages read
says `onlineCheckIn`). The review request is off until switched on.

**Since D27-264 the voucher IS the confirmation**, sent once, both ways: by
email (kind `booking-confirmation`, the voucher email) and on WhatsApp (kind
`booking-voucher`, the CRS's template). One switch, `booking-voucher`. Its PDF
prints the guest's own check-in page - the link minted for that message - as
a link and a QR code ("Check in online"); the desk's View voucher has none.
There is no day-before reminder; old `arrival-reminder` and `checkin-link`
records stay and are never owed again.

The voucher email carries the voucher: a PDF in the CRS's
design (its `voucherPdf.ts`, read, not copied), drawn with pdfkit by
`voucherDocument.ts` from `app.guest_voucher(reservation)` (158, a definer:
the sweep has nobody signed in). `withVoucher` in `jobs.ts` attaches it for
both the sweep and Send voucher, so it is the same PDF whoever sends it; the
CRS workflow writes the short letter around it in the CRS's colours.

The owner's answers (D27-172), each where it lives:

| | Rule | Where |
|---|---|---|
| V1 | per room the nightly rate the audit posts x nights; room charges, GST by the per-night slab (`app.gst_rate_or_null`, rounded per night as the audit posts), the total. **No GST rule: GST and the total print "-"** (`voucherFigures`, guarded by `voucherDocument.test.ts`, seen to fail). "Complimentary" where so. (The payment line V1 left out came with D27-215, below.) | `voucherFigures` |
| V4 | the booking's own cancellation terms in the desk's words, the hotel's check-in and check-out times, then (D27-215) the hotel's house policies; bank details since D27-215, below | `voucherPolicies` |
| V5 | "Confirmed by the hotel": the PMS reference, the clerk (the audit's record of the change to confirmed) and when | `app.guest_voucher` |

### Refined to the owner's reference (D27-215, 1 October)

The facts come from `app.guest_voucher` as re-created by migration 169 - 168's
function with keys ADDED and no line changed (`viewVoucher.test.ts` holds
every line of 168's in 169's, in order). What each block SAYS is decided in
`voucherBlocks` and the PDF draws exactly that:

| Block | Rule | From |
|---|---|---|
| Payment (top strip) | "Advance INR X" with "Balance INR Y at the hotel" under it; no balance line when paid more than the total or when the total is "-"; "Pay at the hotel" with no advance; "Bill to company" when the lead's bill is made out to a company, even with an advance | `payment.received`: the booking's bills' payments, less a reversed one and its reversal (finance's own "paid"), read in the function; `payment.billTo` |
| Hotel | Contact (`hotels.reservations_contact`); the hotel's GSTIN moves here once the footer is the group's | 169 |
| Guest | Booked by: the person the audit names on the booking's INSERT; the booking source's name when that account is the channel manager's or the CRS's own; nothing where no record is kept (RES-14) | `bookedBy` |
| Rooms | "1 extra adult, 1 extra child" under a room's line, by `app.tariff_for`'s own count | `extraAdults`, `extraChildren` |
| Bank details | when the hotel has set them (Settings, Taxes and billing); the block left out when not | `hotel_bank_details` |
| Policies | after the booking's terms and the times, the hotel's house policies in its order (at most 8 of 200 characters); then "Instagram: ..." as a line of text - no QR code yet | `housePolicies`, `group.instagram` |
| Footer | the GROUP's office (name, address, phone, email, website, GSTIN) once any of the five is typed; the hotel's own, as before, until then | `group` |

ONE A4 WHERE IT CAN BE: `voucherHeight` lays it out once; more than the page,
the whole voucher is drawn smaller and centred, down to 82% (measured: three
rooms, extra guests, bank details and eight one-line house policies need 90%,
eight of 200 characters 84%). Longer than that, whole blocks move to a second
page (`room`), never a line cut. A hotel with nothing new set prints the
voucher it printed before, but for the Payment cell (`voucherDocument.test.ts`).

## View voucher (D27-187)

`GET /api/hotels/:code/stays/:id/voucher.pdf` (`voucher.ts`): the same PDF the
confirmation carries (`voucherFile`, about the group's lead), to view, print or
save; it sends nothing. Read under the clerk's session first; only a confirmed
booking has one (409), a bad id is 404. roleGate: the people who may send it
(pinned). The buttons are reservations' `viewVoucher`: the Booked card and the
booking panel's menu.

## Send check-in link (D27-105, D27-264)

`POST /api/hotels/:code/stays/:id/checkin-link` (`voucher.ts`): **resends the
voucher** (D27-264), every way the guest can be reached - WhatsApp on the tick
and a number (`channelFor`), email where there is an address - its PDF
printing a fresh page for THIS booking, the clerk's name on the record, a new
id each press. Refused, nothing written, for a waiting or unconfirmed booking
or with nowhere to send it. The button is `SendCheckInLink` on the front door;
**where it goes on the booking's screens is for the lanes that own them** (New
booking's Booked card, the booking panel) - one line each.

## Settings → Messages (Settings phase 6; D27-252, D27-261, D27-262)

- **Each guest message On/Off per hotel** (`guest_message_settings`, migration
  "messages and reports"): the booking voucher (both ways, D27-264), online
  check-in, the tax invoice, the review request. No saved switch: the voucher
  and online check-in on (D27-281); the invoice and the review request off
  until switched on. No reminder and no timing
  (D27-264). The check-in code and the desk's Send check-in link have no
  switch (Q1). The catch-up hours are shown, not changed (Q2). Routes in `settings.ts`; the page
  `pages/MessageSwitches.tsx` (`/settings/messages/switches`).
- **The tax invoice with its PDF** (`invoices.ts`, `invoiceDocument.ts`):
  **by email only** (D27-284: no WhatsApp, no Meta template; `invoicesOwed`
  keeps only `app.guest_invoices_owed`'s email rows), by itself **only for an
  invoice made out to the guest** (D27-313 (2): the function asks finance's
  recipient rule, `RECIPIENT_COMPANY`, copied in SQL by migration "the invoice
  made out to the guest" - not the bill's `bill_to` alone; a guest's bill on a
  stay booked through an OTA, an agent or a company is made out to them while
  the stay has no company bill) issued after the hotel's switch
  was last turned on (Q3, Q4); one made out to an OTA, an agent or a company
  only by the desk's **Send invoice** (the switch's own sentence on
  Guest messages on/off says so, D27-316 (5): "...by email, if it is made out
  to the guest. ... goes by Send invoice."; `SendInvoice`, on finance's Invoice page, with `WhyInvoiceNotSent` under the buttons; `POST /:code/invoices/:number/send`,
  whoever may issue one); never a credit note (Q6). ⚠ The recipient rule is
  in two places, finance's TypeScript and the function: change both
  (`messagesAndReports.test.ts` issues through finance's route and fails on a
  drift). The PDF is drawn from
  finance's `invoiceFacts` - the screen's own query - with the hotel's stamp
  in force when it was issued (`f.stamp`, D14-15, D14-16; a PNG only, 85 pt,
  its foot at the signatory label's, drawn over so nothing moves). The sweep sends each as
  the clerk who issued it. The words are the workflow's `invoice` email.
- **Daily report emails** (D27-280, 5 October; `reportEmails.ts`,
  `daily_report_emails`, migration "daily report emails"): per hotel, four
  reports, each On/Off with its own typed addresses - the Night audit report
  (on when nothing is saved), the Manager report, Money owed (the Manager
  report's guest ledger and the City ledger) and Restaurant and stock (the
  Night audit report's restaurant sections, Closing stock, Wastage and
  breakage), the last three off. **Nobody gets anything until an address is
  typed.** After each completed night audit (the sweep, within a minute): each
  report on, to each address, once per business date (`app.daily_reports_owed`),
  kind `daily-report` - the key figures in `data.keyFigures`, read out of the
  same document as the PDF attached. **One email per hotel, business date and
  address (D27-371):** every report owed to that address, in `DAILY_REPORTS`'s
  order, each built once, `files` a PDF each, `data.keyFigures` a title line
  then "Label: value" lines per report, a blank line between; the subject
  "<Hotel> daily reports - <date>" is n8n's. Still written down per report and
  address (`send()`'s `abouts`: one `messages_sent` row each, all sent or all
  failed), so never twice and three tries each. Built under the session of whoever saved
  it while they still run the hotel, else whoever runs it now. Owner,
  Administrator or GM (role gate `room_config`, `app.manages_hotel`, and the
  table's `hotel_isolation` policy). The page `pages/DailyReportEmails.tsx`
  (`/settings/messages/daily-report-emails`). Replaces D27-261's reports to
  staff's own sign-in emails (`report_emails`, `app.report_emails_owed`:
  never released, dropped by migration 206, D27-282 (1)).
- The review request (reputation's route) asks the hotel's `review` switch.
- Both passes run after the guest sweep, on its timer.

## The hotel's own email wording, and Send email on the booking (D22D-11, 22 December, migration 350)

One switch per hotel, `hotels.own_email_wording`, **OFF everywhere**. Off: no template is read, every
email is the one it was, the booking's menu has no Send email, and the routes refuse (`WORDING_OFF`).

| Piece | Where |
|---|---|
| The five emails' standard words, the fields, the filling in (one pass; no value = "-") | `emailTemplates.ts` |
| Settings' routes, preview, the booking's emails, Send | `emailWording.ts` |
| One hotel's words for one email; no row = standard; every change audited | `email_templates` |
| What the fields are filled from | `app.email_facts` (a definer, as `app.guest_voucher`) |
| The screens | `pages/EmailWording.tsx`, `SendEmailFlow.tsx` (opened by front desk's `StayActions`) |

- **Nothing new goes by itself.** The two emails that do today take the hotel's words where it wrote
  some: the voucher email in `withVoucher` (so the sweep, Send voucher and Send check-in link alike)
  and reservations' hold reminder (`runHolds`), both through `ownWording`. The cancellation, the hold
  and the thank you go only from a person's Send.
- **Beside today's data, never in place of it.** `send()` posts `wording: { subject, body }`; the
  workflow uses it before `data.html` and its own `EMAILS`, escapes every line, and answers
  `wording: true`. An older workflow does not: the send is recorded, and said to the clerk, as
  `NOT_IN_OUR_WORDS`. Kinds only the PMS has words for are refused by it (422).
- **Money** is the voucher's arithmetic (`voucherFigures`) for a booking to come, and the stay's own
  bill (`app.stay_bill`) once checked out or cancelled.
- **Send** is `reservation: create` (as Send voucher), the reading `customer: view`. Only the emails
  whose `status` is the booking's own; to the booking's own email, never one posted; a new message id
  per press. A confirmation sent so carries the voucher and counts as the sweep's.
- A new email or field: `emailTemplates.ts`, and the kind in 350's check (in a new migration).

## What is built

| | |
|---|---|
| **The screen** | `/h/:code/guest-messages` - what was sent at this property, newest first, and `?reservation=<id>` for one booking (for a room of a group, the group's messages: the room is covered by them, D22-41). Read only: nothing here sends, in any state. Above the record, **the bookings no message can reach** (MSG-3), with what to add to each |
| **The route** | `GET /api/hotels/:code/guest-messages`, in `api/src/modules/guest-messaging/messages.ts` - the record, `connected`, and `unreachable` |
| **The sweep** | `api/src/modules/guest-messaging/jobs.ts` - `jobs.start()` / `jobs.stop()`, once a minute: which bookings are owed a message, which way each goes, the guest's own link, and when to stop trying. Built and **not started** (below) |
| **Its ways in** | `app.guest_messages_owed(within_hours, most_attempts, remind_from, catch_up_from, catch_up_until, hotel)` (migration "the voucher both ways", D27-235: one row per way, with `channel`; the older `app.guest_messages_due` stays for replays and nothing asks it), `app.guest_booking_link_issue(reservation, token_hash)` and `app.guest_messages_begin()`, all SECURITY DEFINER, `revoke all from public`, granted to `pms_app`; and `app.guest_link_expires(hotel, check_out)`, the link's expiry rule |

**The rules, and where each one lives** (every one named, so an answer is a
one-line change):

| Rule | Where | Whose |
|---|---|---|
| Every future confirmed booking is owed its confirmation, however long ago it was made | `CONFIRM_WITHIN_HOURS = null` | the owner, **D21-33** |
| Soonest arrival first | the function's `order by` | the owner, **D21-34** |
| No more than the owner's pace in a minute, and **nothing at all until it is given** | `GUEST_MESSAGES_PER_MINUTE`, a server setting | the owner, **D21-34** - the number is still to come |
| **The voucher is the confirmation and goes BOTH ways, once**: on WhatsApp where the booking is ticked "guest agreed to WhatsApp" and has a number (kind `booking-voucher`, the CRS's template), AND by email where there is an address (kind `booking-confirmation`); each way is its own message, its own record and its own three tries. Its PDF prints the check-in link and a QR code | `app.guest_messages_owed` (migration "messages and reports") | the owner, **D27-264; D27-235, D21-72** |
| **The voucher on WhatsApp**: the CRS's already approved template - the PDF as its document and eight named fields from the PDF's own facts (a group's every room and guest; a dash for the group office phone until it is typed). Also `hotelPhone` for the owner's booking_confirmation (D27-281): the hotel's own phone, else the group office's, else a dash; `officePhone` stays for the CRS's template until then. Not sent without its PDF | `KIND.voucher`, `whatsAppVoucher` (voucherDocument.ts), the workflow's `VOUCHER_TEMPLATE` | the owner, **D27-235 (2.2), D27-241** |
| **The voucher email's body is the PMS's** (the one exception to D17-87's "the words live in n8n"): the whole booking laid out in eZee's order and our design - header box, Booking details, Your details (email and phone partly hidden), Rooms, Inclusions and Extras only when there are any, Rates (the PDF's own figures, "-" where none), Booking amount and who pays, Conditions & policies, the check-in button while online check-in is on, the foot - as `data.html` and `data.text`; the PDF still attached. n8n sends it as it came, else its old letter. A banner slot (`BANNER`) first in the body. Previewed in Settings › Documents | `voucherEmail.ts` (`voucherEmail`, `confirmationEmail`), `withVoucher`; `GET /:code/documents/sample-email.html` | the owner, **2 December** (release 28) |
| No day-before reminder, and no separate confirmation (D22-39, D22-40 and D27-241's Q3 are spent) | the function | the owner, **D27-264** |
| **One voucher per group, each way**, about its lead booking - the room the desk assigned on the group's screen, else the group's room booked first; either only while it still stands - to that booking's guest, by that booking's tick. A message about any room covers them all, so no other room is ever owed on its own, even if the lead is cancelled or changed after it went. A booking in no group is unchanged | the function (`coalesce(group_id, id)`, the key app.guest_visits uses); the lead is `app.group_lead`, which the review request asks too | the owner, **D22-41, D22-52** |
| **A catch-up confirmation** - a booking made before sending was first switched on - goes only from 09:00 until 21:00 on the property's clock; a booking made after is confirmed at once, any hour. Outside those hours it is still OWED (the MSG-3 list does not change with the clock), and the sweep leaves it without spending a place in the pace | `CATCH_UP_FROM`, `CATCH_UP_UNTIL`; the function's `held` | the owner, **D22-42** |
| Three failed attempts and it stops | `MOST_ATTEMPTS` | this service, 19 September |
| A booking's link dies at 11:00 the morning after check-out, never under a day from now | `app.guest_link_expires` | D18-9, as the desk's route has it |

**"Made before switch-on", exactly (D22-42).** The first pass of the sweep
that finds sending switched on - n8n's two settings AND the owner's pace - calls
`app.guest_messages_begin()` (`owedNow` in `jobs.ts`), which records `now()` in
`guest_messaging_began`. A booking is a catch-up when its `created_at` is before
that moment, or when nothing is recorded yet. It cannot drift: the table holds
one row by construction (a boolean primary key that can only be true), the
function inserts and never updates, and the API's role has no privilege on the
table at all - only the function. The desk's screen reads the due list WITHOUT
recording anything: looking is not switching on. A restart, a second pass or a
later settings change leaves the moment where it is.

English only (D21-73): nothing is built for a second language (D21-74). n8n
sends the WhatsApp voucher by the CRS's template and the voucher email with its
PDF (`docs/go-live/whatsapp-templates.md`). Every field either reads is in `data`.

**The bill after check-out is not here and is not going to be** (D17-34,
D17-91): it stays a button the front desk presses, on the front desk's screen.
A review request belongs to the reputation service.

## The sweep is built and not started - and does nothing until switched on

`server.ts` is the master's, so the two lines that start and stop the sweep are
a merge-time step (below). Even started, it does nothing at all until **both**
are in the server's settings: the owner's n8n steps (the five settings of the
two senders below - `canSend()`), and the owner's pace
(`GUEST_MESSAGES_PER_MINUTE`, D21-34). Without either it does not even ask which
bookings are due, and no row is written. Stage 3 is a switch-on (D21-76), so the
pace is a setting beside the other two, not a constant that would need a
release.

**Nobody is signed in when it runs**, and `reservations`, `guests`,
`messages_sent` and `guest_links` are all FORCE row-secured on
`app.auth_hotel_ids()`. So it reads and mints only through the two definer
functions, the shape 117 gave `app.record_message_sent`.

**One transaction per step, not one for the pass.** In one transaction the first
failed statement aborts every statement after it, and the rollback takes the
record of every message already sent that pass - so the next minute would send
them all again. `sweep.test.ts` proves it with a real Postgres error.

## Why a sweep and not a hook in `makeBooking`

Two reasons, both deliberate.

**"Confirmed from anywhere"** (D18-12) - the desk, the CRS, a booking site - all
end at the same row, because `api/src/modules/reservations/book.ts` is the one
place a booking is created and the channel manager goes through it too. A sweep
covers every path there is, including one written next month, with no edit in
anybody else's file.

**A confirmation must never be able to fail a booking.** A send inside that
transaction either swallows its own failure or hangs a clerk's booking on an
HTTP call going out to Meta. Outside it, the worst a bad send can do is be tried
again next minute.

The cost, said out loud: the message follows the booking by up to a sweep rather
than leaving the instant Save is pressed.

## The menu entry

| Menu name | Address | Who sees it |
|---|---|---|
| Guest messages | `/h/:code/guest-messages` | whoever holds `reservation:view` |

**No new section and no new resource, deliberately.** `SectionKey` and
`RESOURCES` are the master's; laundry and spa each needed one only because
nothing existing fitted (D18-8). This fits: `reservation` is already exactly who
may see a guest's name, their number and their address, so filing the record of
what was sent to them under it gives **nobody** a screen they did not have. The
server asks the same question of the same list of roles, held to the website's
matrix by a test, because a hidden entry is still a URL anybody can type.

Its Coming soon page is gone - a Coming soon page beside a working screen is two
answers to one question.

## Requests

### To the MASTER - open, 22 September

1. **At merge, two lines in `server.ts`**, beside the channel manager's:
   `guestMessaging.jobs.start();` after `channelManager.jobs.start();`, and
   `await guestMessaging.jobs.stop();` after `await channelManager.jobs.stop();`
   in `shutdown`. Safe to add before stage 3: it sends nothing until the owner's
   settings are in.
2. **The migration number.** Written as 125, the next free one in this copy.
3. **`linkFor` in `api/src/routes/guestDoor.ts` is copied** in `jobs.ts`
   (`linkFromDatabase`), because it is not exported and that file is yours.
   Export it and this service imports it - one line each side.
4. **The link's expiry rule is now `app.guest_link_expires`**; the desk's route
   in `guestDoor.ts` still writes the same `greatest(...)` inline. Making it call
   the function puts the rule in one place (the recommendation of 19 September).
5. **Stage 3's list gains a third setting**, `GUEST_MESSAGES_PER_MINUTE`, for the
   owner's number (D21-34).

### Answered 21 September

- **Owner, 1:** **every future booking** gets the confirmation on switch-on day
  — not the 48-hour recommendation (D21-33) — **spread out, soonest arrival
  first**, at the pace the WhatsApp account allows; that pace is the owner's
  number to give, so ask for it, never guess it (D21-34).
- **Owner, 2:** WhatsApp where the booking has a number, email where it has
  only an address, neither where it has neither (D21-35) — as recommended.
- **Master, 1 (the migration number):** at merge, not before (root MEMORY 302).
  Write it as the next free number in your copy. `app.guest_link_issue` stays
  yours to write, in the same shape as 114's functions; the master reviews it
  at merge beside `guestDoor.ts`. Note the guest's page is building a second
  kind of link — a fixed card per ROOM (D21-7) — so name yours for what it is,
  a booking's link.
- **Master, 2 (`server.ts`):** at merge, when there is a sweep to start.
- **Owner, 21 September, later (D21-72, D21-73):** WhatsApp only to a booking
  ticked "guest agreed to WhatsApp" — the CRM chat adds the tick; an unticked
  booking gets email if it has one, else nothing. So `channelFor` gains one
  condition. **English only**; a second language, when it comes, is chosen on
  the booking with a hotel default (D21-74). The template names and their
  fields are `docs/go-live/whatsapp-templates.md`.

**All of the above applied, 22 September** (see "What is built"). The booking's
link function is named for what it is: **`app.guest_booking_link_issue`**, not
`guest_link_issue`, beside 121's room cards.

### Answered 22 September (D22-39 to D22-42) - all built

- **D22-39:** the reminder at 10:00 on the hotel's clock - as built.
- **D22-40:** a booking made the day before arrival gets one message, the
  confirmation - as built.
- **D22-41:** one confirmation per group, to the lead guest - built as above.
- **D22-42:** catch-up confirmations only between 09:00 and 21:00 hotel time;
  new bookings at once, any hour - built as above.

### Answered 23 September (D22-52 to D22-54)

- **D22-52:** the lead is by default the room booked first that still stands,
  and the desk can assign it - built: `reservation_groups.lead_reservation_id`,
  set on the group's screen ("Lead guest"), read only through `app.group_lead`.
- **D22-53:** the desk sees the group's messages on a group's other rooms - as
  built on 22 September.
- **D22-54:** a "Rooms" line in the group's confirmation - with the next
  WhatsApp template edit; not built here.

### To the OWNER - open, each with a recommendation

1. **The pace (D21-34): how many messages a minute?** Your number, from what the
   WhatsApp account allows; nothing is sent until it is given. It counts email
   too - one number for both. Recommended: ask what Meta allows the account,
   and give a number well inside it.
2. **The words on the new list** (22 September): "N bookings no message can
   reach", and "These guests will get no confirmation and no reminder. Add an
   email address to the booking, or tick WhatsApp on it if the guest agrees."
   Recommended: as written.
3. **An assigned lead that is later cancelled** (23 September): built so the
   default takes over again - the room booked first that still stands - and
   the desk can pick another. Recommended: as built.

## Requests from other services

None. To ask for something here, add a line below - date, your service, what you
need and why - and raise it with the owner; nothing is built here unasked.
