# Changelog — guest messages

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits — and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`.

---

## 2026-12-28 · Why Send invoice is off is its own line (lane rest-47)

**Shipped:** `SendInvoice` is the button alone; `WhyInvoiceNotSent` is the sentence, for finance's Invoice page to give a full row. `settings.test.tsx` mounts both.

## 2026-12-22 · Email templates each hotel can edit, and Send email on the booking (D22D-11), migration 350

**Asked for:** the owner's D22D-11, "Build now", under "Add all the options, but don't make it default right now. Don't break the current system."
**Shipped:** one switch per hotel, Our own email wording, off (Settings, Messages, Email wording). On: the hotel's own subject and message for the confirmation, cancellation, hold, hold reminder and thank you, with fields from a list, a preview on a real booking, and Back to the standard wording; Send email in the booking's More options, to the booking's own email, in the clerk's name. MODULE.md has the shape. `sending.ts` (core) posts `wording`; the workflow's two nodes use it (owner's paste: `deploy/n8n/OWNER-STEPS.md`, part 8). Core touched besides: `roleGate.ts`, `routes/hotels.ts`, `src/lib/api.ts`. Reservations' `holds.ts`: one line. Front desk's `StayActions.tsx`: the menu item.
**Found:** MSG-8 (open): an older migration refuses a newer message switch when it is replayed.
**Proved:** `emailTemplates.test.ts`, `workflows.test.ts`, `emailWording.test.tsx`, the database's "email wording" checks; the numbers are in the lane's report.
**Left open:** the owner's paste; the questions in the lane's report.
**Commits:** branch lane/email-templates.

---

## 2026-12-14 · The group voucher by email, and in the organiser's name (D14-34, migration 342)

**Asked for:** the owner's D14-34: a group's voucher also goes by email to the organiser while room 1 is unnamed, and its PDF names the organiser as its guest.
**Shipped:** `app.guest_messages_owed` (342, 341's with one change): the lead room awaiting its name takes the organiser's email, else the lead guest's. `voucherDocument.ts voucherFacts`: while the voucher's booking awaits its name, `facts.guest.name` is the organiser's (`app.voucher_organiser`, a definer: the sweep has nobody signed in), so the PDF, the voucher email's "Dear ..." and "Your details", and the WhatsApp template's fields all say the organiser. Named, the guest's own.
**Proved:** api `groupBooking.test.ts` 8/8 (the voucher owed by email and WhatsApp to the organiser, and the voucher's guest the organiser, then the named guest); with the name override removed, 1 failed. Details in the reservations CHANGELOG, same date.
**Left open:** the voucher's guest Email and Phone rows stay the lead room's (empty until named).
**Commits:** branch worktree-agent-aa0bca3266a84c4c6.

---

## 2026-12-14 · Lane hotel-stamp: the e-mailed invoice prints the hotel's stamp (D14-15, D14-16)

**Shipped:** `invoicePdf` draws `f.stamp` (finance's `invoiceFacts`: the stamp in force when the invoice was issued) as a PNG, fitted in 85 pt (30 mm), its foot at the signatory label's, 4 mm in from the right, over the authorised-signatory line, after the text, so nothing moves. An SVG stamp is not drawn (pdfkit draws no SVG, the logo's rule). The kept copy is drawn at issue, so it carries the stamp of that moment.
**Proved:** `invoicePdf.test.ts`: the worst ordinary bill with a stamp is still one A4 page, every text run where it was without one, two images (logo and stamp), none with no stamp, an SVG stamp not drawn. On this copy's server: the kept PDF of an invoice issued after the stamp has it (1 page), one issued before has none (1 page).
**Commits:** branch `worktree-agent-a44a905c167ca7e57`.

---

## 2026-12-04 · The hotel's legal name on the e-mailed invoice and the booking voucher (migration 296)

**Asked for:** the owner, 4 December: each hotel its own entity, named on its documents by the name on its GST certificate.
**Shipped:** `invoicePdf`: "Legal name: ..." above "GSTIN No" and over the hotel's signature when the invoice was issued with one (finance's `invoiceFacts`, frozen at issue); unset, as before; none on a test hotel's. The voucher: `app.voucher_legal_name` (296, a definer as voucher_company: the sweep has nobody signed in); printed in the footer before the hotel's GSTIN, or as a "Legal name" row beside the GSTIN row when the group's office takes the footer; none on a test hotel's.
**Proved:** API `legalName.test.ts` (finance's folder): the voucher's lines carry it, and lose it when cleared.
**Commits:** see the master's merge.

## 2026-12-03 · The tax invoice: delivered, never silently lost; on WhatsApp too (lane EQ, migration 291)

**Asked for:** the owner, 3 December: "a transaction system, so that nothing gets dropped and everything that must be sent is in a queue"; the invoice on WhatsApp too (reversing D27-284), safe before Meta approves the template.
**Found:** the CRS workflow already answers only AFTER its email / WhatsApp step (webhook in "responseNode" mode, Answer the PMS after Remember it; the email node's error output answers 502), so a 2xx was already the mail server's yes - but the PMS ignored the answer's body, a mail server that refused the address still counted as sent, and after three failed tries an invoice vanished from every screen and the desk's Send invoice refused it ("gone already").
**Shipped:** `sending.ts` reads the answer (`ok:false` in a 2xx is failed; `mail` / `whatsapp` / `duplicate` written as the proof); a no-answer says it may have gone and is retried with the same id. `invoices.ts`: `invoiceStates` (queued / retrying / delivered / failed, each way), the desk's Send invoice no longer capped at three tries (a person's press), `GET /:code/invoice-pdf/:number` (Save PDF: the kept copy, else drawn by invoiceDocument.ts). Guest messages lists "Tax invoices to guests" with the states (Failed red). The daily report email adds "Tax invoices not delivered" for the day. The WhatsApp invoice: switch `invoice-whatsapp` (off), migration 291's `guest_invoices_owed`; the n8n paste in `.local/n8n/paste-3dec-invoice/` (Read the message, Remember it, Build the voucher message) and META-TEMPLATE.md.
**Proved:** see the lane's report (API invoiceDelivery 10, messagesAndReports 20, workflows 37, demoAndRecordOnly 14, messages 19, sending 15, roleGate 80, deskSettings 9; web guestMessaging 13).
**Left open:** a bounce after the mail server accepted (wrong address at the guest's end) reaches the CRS mailbox, not the PMS.

---

## 2026-12-03 · Daily report emails: the console's Save (lane R30)

**Shipped:** Daily report emails' Save is the Settings console's sticky one at the bottom right: it waits for a change, and leaving unsaved asks first. Guest messages, Reviews and Online check-in left the Settings list (the day's screens, their own places').
**Proved:** `settings.test.tsx` (Save disabled until a change; the PUT as before).

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Guest messages: PDF and Excel in the `exports` slot (no change on screen). The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

## 2026-12-03 · After midnight, and the sweep's kept copy (release 29, items 1 and 2)

**Asked for:** two faults found on live. (1) Viman Nagar's FH-FXVM-2612-5004..5007, arriving 2 December and booked 1:27-2:20 am IST on the 3rd (the night audit not yet run), were never sent their voucher. (2) The API log, 2 Dec 15:59 UTC: `[kept-copy] not kept: reservations <id>: new row violates row-level security policy for table "attachments"` - the sweep, signed in as nobody, could not keep its voucher copy.
**Shipped:** migration "after midnight, kept copies, first day" (289). `app.guest_messages_owed`: a booking is owed when it arrives on or after the EARLIER of the calendar date and the business date, and its check-out is not before the calendar date (a stay already over - a hotel entering its past - is never sent a voucher by itself), both places; nothing else changed. `app.keep_copy(...)`: a definer that writes the one `attachments` row for an invoice or booking of THAT hotel only (another hotel's id, or any other table, refused), and for a signed-in caller only at a hotel of theirs; `api/src/keptCopies.ts` calls it instead of inserting. The attachments policy is not widened. Send voucher's refusal now says "..., or the stay is over" (manual A10 with it).
**Decision taken:** the business date in the rule is `app.business_date(h.id)` (the day after the last closed day), not the column `hotels.business_date` the brief named: that column never moves once an audit has run (FD-16), so it would have reached back to the hotel's first day.
**Proved:** `api/test/modules/guest-messaging/afterMidnight.test.ts` (new, 6): after midnight the business date's arrival owed, two days before not, a stay over never; the sweep sends and keeps both copies with nobody signed in (`uploaded_by` null); a desk Send voucher keeps its copy under the clerk; another hotel's booking and another table refused, nothing kept. `keptCopies.test.ts` now keeps against a real 5EL booking (the function refuses an id that is no booking). `sampleVoucher.test.ts` counted every message sent in the last minute anywhere, and failed when another file's desk sends at 5EL fell inside it; it now compares the count before and after its own request. Run through dbq: all of guest-messaging + keptCopies + admin ownerReset, firstDay, trainingHotel (the replay from 212 over DEMO, 289 included) + reservations newBooking + front-desk lateDeparture: 19 files, 291/291. `npx tsc --noEmit -p .` clean; `-p api` shows only the two TS2769 errors in voucher.ts's PDF responses that were there before this lane (lines 219/276 at cp6's head).
**Left open:** the invoice sweep emails a guest their tax invoice where the hotel's invoice switch is on - for past stays entered afterwards, keep FXVM's invoice switch off (or each booking record only) while catching up.

## 2026-12-02 · The e-mailed invoice polished as the printed one (lane Z2)

**Asked for:** the e-mailed PDF to follow the printed sheet's polish (the owner, 2 December).
**Shipped:** `invoicePdf`: one logo (the hotel's PNG, else the group's); ORIGINAL FOR RECIPIENT one small quiet line; the hotel's address and contacts wrapped in 60% of the page, GSTIN No and PAN on the right; fact labels bold in their column, values regular, 2 pt more between rows; the ladder's labels bold, figures regular; Remark's label bold; the Company row only on a guest's own bill, never repeating the Bill To; an 8 mm margin on all four sides (23 pt, the Particular column takes the width) and one step, G = 6 pt, between blocks; the office line the page's full width.
**Found:** the tests' PDF readers (`invoicePdf.test.ts`, `admin/testHotels.test.ts`) trimmed a stream's final newline before inflating it; when the compressed data itself ended in 0x0A the inflate threw and the whole page's text vanished (the audit-3 test failed on page 2 though the page was right). They now inflate with `Z_SYNC_FLUSH`.
**Proved:** api `invoicePdf.test.ts` + `testHotels.test.ts` through dbq: 87/87 (one logo though both are set, the group's when the hotel has none; the company named once; nothing under the 23 pt margin). Sample PDFs: one night, the worst company bill, eight lines, a credit note 1 page each; twenty lines 2.
**Commits:** branch dec02/invoice-polish.

---

## 2026-12-02 · The release-28 audit: the training hotel's DEMO marks, and the record-only default (lane F2)

**Shipped:** (10) Settings › Guest messages on/off reads the hotel list again after a save, so New booking's record-only switch starts on the hotel's new default without a reload. (11) n8n "Mark DEMO": a body carrying the PMS's `<!--pms:banner-->` marker gets the DEMO line in the marker's place and before `</body>`, inside the document; any other email is wrapped as before. `IMPORT.md` and `.local/dec02/release28-email-steps.md`: both nodes (Read the message, Mark DEMO) pasted in one step, BEFORE the API of release 28 (`.local/n8n/paste-2dec-email/mark-demo.js` new). (12) The training hotel's sign-in code is refused on WhatsApp in a sentence (`TRAINING_CODE_BY_EMAIL`; the authentication template holds the code alone, unmarked); by email it goes, marked DEMO. Every caller already sends it by email. The PDF (items 1-7): see finance's entry.
**Proved:** `settings.test.tsx` (10), `deploy/n8n/dryrun.test.mjs` (11), api `demoAndRecordOnly.test.ts` (12; its record-only test already holds that an absent `messagesOff` takes the hotel's default).
**Commits:** branch dec02/audit-fixes.

---

## 2026-12-02 · The training hotel sends, marked DEMO; record only (lane X, migration 288)

**Asked for:** the owner, 2 December: "The demo can also send the booking for this, like on WhatsApp and mail - so the booking can go, but it needs to be marked as demo." And, 21:15: "Add an option for not sending mail or WhatsApp - it's just for recording the data."
**Shipped:** `api/src/sending.ts` decides both, once: `app.is_training_hotel` (a test hotel of itself) lets a booking's own messages go (`DEMO_KINDS`: the voucher both ways, the sign-in code, the invoice email) and marks them - `demo` in the POST (the n8n workflow's new **Mark DEMO** node wraps the email at send time: "[DEMO] " subject, the DEMO line top and foot), "DEMO · not a real booking — " in the WhatsApp template's first field (the guest's name), "DEMO-" on the PDF's name; a test copy of a real hotel and every other kind stay refused. Record only (`reservations.messages_off`): `send` refuses a message about such a booking without the clerk's `anyway`; the voucher sweep (`owedNow`) and the invoice sweep pass it by; Send voucher, Send check-in link and Send invoice answer 409 "This booking was saved as record only. Send anyway?" and go on `{ anyway: true }`. The test hotels' gate lets the training hotel's three send buttons through (`DEMO_MAY`). Settings > Guest messages: "New bookings send nothing unless switched on" (`record-only`, off). Web: `SendAnyway` (Yes, send / No) in the three buttons; the training hotel's buttons are on (`useSendsNothing`).
**Proved:** `api/test/modules/guest-messaging/demoAndRecordOnly.test.ts`; `deploy/n8n/dryrun.test.mjs` (Mark DEMO); `src/modules/guest-messaging/testHotel.test.tsx`.
**Left open:** the owner adds the **Mark DEMO** node in n8n (`deploy/n8n/IMPORT.md`, 2 December); until then a DEMO email goes with its DEMO- PDF but an unmarked subject and body.
**Commits:** branch dec02/demo-messages.

---

## 2026-12-02 · The e-mailed invoice on one A4 page for the same bills as the printed one (lane Z)

**Asked for:** the owner, 2 December: the printed invoice came out half on one sheet, half on the next (finance's CHANGELOG, lane Z); the PDF is the same document and must fit the same.
**Shipped:** `invoicePdf` tighter (logos 22 pt high, the facts 1.4 : 1 with their values at 8 pt, rows, small tables, the ladder, 15 mm to sign, the group's office in one run). Everything under the lines - their Total, words, payments, tax details, the ladder, remark, strip, signatures, office - is one block (`tail`), measured first without drawing (`dry`) and kept together: the last line goes over with it when the two do not fit, so no page holds the block alone, and the strip no longer splits from the ladder.
**Proved:** `invoicePdf.test.ts`: a company with a long name and a three-line address, eight lines at two rates and three payments is 1 page; twenty lines are 2 pages, the second with the lines' header again, the last line, then the totals. Before → after with the samples in `.local/z/`: one night 1 → 1, the worst 2 → 1, eight lines 2 → 1, credit note 2 → 1, twenty lines 2 → 2.
**Commits:** branch dec02/invoice-one-page.

---

---

## 2026-12-02 · The voucher email shows the whole booking, laid out (lane E)

**Asked for:** the owner, 2 December: "Show the body of the mail which is sent for the booking voucher - properly aligned and show all the details", on the model of the hotel's eZee confirmation email.
**Shipped:** `voucherEmail.ts` - one renderer from `VoucherFacts` (the PDF's facts, `voucherFigures`, `voucherBlocks`; nothing worked out anew): the header box (CONFIRMED BOOKING, the reference, the hotel's address, email, phone), Dear …, Booking details, Your details (email `v***@***.com`, phone `******1234`), Rooms, Inclusions and Extras only when there are any, Rates (a dash for a figure the system has not got), Booking amount beside Booked & payable by (the company with its GSTIN, 286), Conditions & policies (`voucherTerms`, split out of `voucherPolicies`), the Check in online button while the message carries a link, the foot with the group's office. Tables and inline styles, system fonts, 640 px; a plain-text part from the same rows; every value escaped; `<!--pms:banner-->` first in the body for lane X's DEMO line. `withVoucher` (the sweep, Send voucher, Send check-in link) sends it as `data.html` / `data.text` with the PDF, from one reading of the facts (`confirmationEmail`). `pms-send-crs.json` Read the message sends `data.html` as it came, else its old letter (either half may go first); `IMPORT.md` the 2 December paste. `GET /:code/documents/sample-email.html` (the sample voucher's facts, `sampleFacts`), roleGate as the sample voucher.
**Proved:** API (through dbq): voucherEmail 6/6, voucherDocument 46, sampleVoucher 4, checkinLink 7 (the sent email carries data.html and data.text), workflows 36, jobs 22, sweep 12, roleGate 80 - 213 passed after one fix to the new test; `deploy/n8n/dryrun.test.mjs` 15/15. Sample HTML, text and screenshots (720 px, 375 px) in `.local/e/`.
**Left open:** the guest's country (needs `guests.nationality` in `app.guest_voucher`: a migration); the logo in the body (mail clients block embedded images; the PDF carries it).
**Commits:** branch dec02/voucher-email.


## 2026-12-02 · The e-mailed and kept tax invoice in the eZee invoice's structure (lane I)

**Asked for:** the owner, 2 December: the invoice follows the structure of the hotel's eZee invoice, our design kept; the printed and the e-mailed one the same document.
**Shipped:** `invoiceDocument.ts` draws what finance's `InvoiceSheet` now prints, in its order: "GSTIN No: … , PAN: …", the address, "Phone: …; E-mail: …; URL: …"; the facts in eZee's order (Folio No. / Res No … TA Voucher No); "Sr No" and "HSN/SAC" heads; left the amount in words, the payments and the tax details, right the ladder (Total charges … Balance, a dash for balance transfer and flat discount); Remark; the strip with "This invoice is in", Reception, Cashier, Issued by, Printed (`printedAt`, the hotel's clock); "Page n of m" at every page's foot (`bufferPages`). The payments table's rules no longer cross the ladder. A credit note: Credit Note No, its reason as the Remark, its stored figures printed as stored (FIN-39).
**Proved:** `invoicePdf.test.ts` (the sections in order, one A4 page, the credit note); PDFs in `.local/i/`.
**Commits:** branch dec02/invoice-structure.

---

## 2026-12-02 · The e-mailed and kept tax invoice matches the printed one (lane W)

**Shipped:** `invoiceDocument.ts`: Company and GSTIN rows always (blank when none, never "not registered"; no GSTIN on a test hotel's), and 58 pt (about 20 mm) to sign over each line, labelled "Guest's signature" and "For <hotel> - Authorised signatory". **Proved:** `invoicePdf.test.ts` (2, one A4 page). **Commits:** branch dec02/print-a4.

---

## 2026-12-02 · The message switches at the front door (lane O)

- `index.ts` exports `getMessageSwitches` and `setMessageSwitch`: Setup → Modules draws Online check-in's switch, saved through this service's route.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Guest messages in the Front office's Guests group. Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.

---

## 2026-12-02 · A hidden hotel does nothing on its own (release 27, lane T)

See `src/modules/admin/CHANGELOG.md`, 2026-12-02.

- The guest-message sweep (`jobs.ts`, `dueFromDatabase`), the invoice sweep (`invoices.ts`, `invoicesOwed`) and the daily report emails (`reportEmails.ts`, `reportsOwed`) now act only for an open hotel: each query asks `app.hotel_is_open(hotel_id)` (migration 285), so a hotel hidden with `is_active = false` sends and pushes nothing. Proved in `api/test/modules/admin/trainingHotel.test.ts`.

## 2026-12-02 · Every voucher that goes is kept (lane S, the owner's 2 December)

See `src/modules/online-checkin/CHANGELOG.md`, 2026-12-02, and `deploy/STORAGE-VOLUME.md`.

- `jobs.ts` `sendVoucher`: the one door out for a voucher (the sweep, Send voucher, Send check-in link), and the PDF that went is kept against the booking (`api/src/keptCopies.ts`). `invoiceToKeep` (index.ts) draws an invoice or credit note for finance to keep.

---

## 2026-12-02 · Online check-in is a switch per hotel, OFF unless switched on (the owner, 2 December; lane F)

**Asked for:** "Remove this online check-in and make this a toggle option ... set this online check-in only to selective hotels."

**Shipped**
- Migration **282** (`281_online_checkin_off_by_default.sql`): `app.online_checkin_on` answers OFF where a hotel saved no switch (205's function, one word back). `SWITCHES` says `on: false` and its words name the guest's page link and the "not offered" page.
- Send check-in link (`POST /stays/:id/checkin-link`) is refused where it is off: "Online check-in is off at this hotel, so there is no check-in link. The owner or the GM switches it on in Settings > Property > Online check-in." The button was already hidden (`onlineCheckIn` on the guest-messages read); the voucher already carried no link when off (`linkFromDatabase`).
- Settings > Property > **Online check-in** (`messages.settings.ts`, order 55, before Documents): the one switch, `OnlineCheckIn` in `pages/MessageSwitches.tsx` (the same rows, filtered). Guest messages on/off keeps the row.

**Proved:** see the root report of lane F (tests, counts).

---

## 2026-11-07 · The sweep sends no voucher to a booking brought in from an old system, unless its import said so (D27-383 item 7, by the build-all helper)

The master's decision under D27-396: admin's Bring in old data sends the guests of the bookings it brings in nothing
at import time - their old system confirmed them - unless the import ticked "Send each guest our booking voucher".
`owedNow` (the sweep's door, `jobs.ts`) asks `app.quietly_imported` (migration 280, security definer: the sweep has
no staff session) and drops those bookings; `dueFromDatabase`, which the desk's Send voucher and the unreachable list
read, is unchanged, so the desk can still send one. The front door exports `owedNow` and `LIMITS` for admin's test.
The whole account: admin's `CHANGELOG.md`.

## 2026-11-02 · A cancelled day's daily reports, sent again marked Corrected (the owner's D27-390)

**Asked for:** the owner, through the main chat: "when a cancelled day is run again, SEND IT AGAIN, marked Corrected in the subject and at the top, to the same addresses."

**Shipped**
- Migration 256: `app.daily_reports_due`, which the sweep now reads, answers 204's `daily_reports_owed` and `about_id`, `undo_id`, `corrected`. A run completed after a cancel of its day (`night_audit_undos`) is owed under `<date>/<report>/<address>/corrected/<cancel id>`, once per cancel, three tries; `corrected` when an email went for that day before. A function of its own because 204 makes `daily_reports_owed` again on every deploy: changing its answer stopped the second run at 204 (`db/tests/rerun.sh`, "1 of 256 abort on a second run"). `db/tests/modules/guest-messaging.sql` reads the new one.
- `reportEmails.ts`: written down under that key; the message id names the cancel (n8n would drop the old id as a retry); `data.corrected` "yes"; each PDF says "Corrected: sent after the night audit was run again".
- `deploy/n8n/pms-send-crs.json`, Read the message: the subject begins "Corrected:" and the first line says so. `IMPORT.md` says what to paste.

**Proved**
- `messagesAndReports.test.ts` "go again, marked Corrected…": the first email, a cancel and the day closed again, then one email to the same address, marked, a new message id, both rows written, and nothing more on the next sweep. `workflows.test.ts`: the subject and first line. Guest messages and night audit API folders 237 of 237.
- Fail-first: the key without its `/corrected/` suffix - that test failed alone; restored, hash equal.

**Left open:** the owner pastes Read the message (IMPORT.md); until then the corrected email goes unmarked.

---

## 2026-10-28 · The daily reports in one email (the owner's D27-371)

**Asked for:** "one email has all the reports in one message and all 5 PDFs ... with the date as the subject": one email per address after the night audit, subject '<Hotel> daily reports - <date>', each report's key figures in the body, each report its own PDF.
**Shipped:** `reportEmails.ts` `runReportEmails`: each report built once; then ONE email per hotel, business date and address, its reports in `DAILY_REPORTS`'s order, a PDF each (named as before), `data.keyFigures` as a title line then "Label: value" lines per report, `data.reportTitle` the titles joined (for the old workflow); message id from the hotel, date, address and the reports. A report that cannot be built is left out and stays owed. `api/src/sending.ts`: `Message.files` (posted as `files`, the first also as `file`) and `Message.abouts` (one `messages_sent` row per entry, with the file at the same place, all sent or failed together); every other caller unchanged. No migration: `app.daily_reports_owed` already keys per report and address. `deploy/n8n/pms-send-crs.json` "Read the message": attaches every one of `files` (`data`, `data1`, …), else `file`; the `daily-report` email has the subject "<hotel> daily reports - <date>", each report's title and its table; an email from the API before this still reads right (title from `reportTitle`). The owner's paste: `deploy/n8n/OWNER-STEPS.md` part 6 (`.local\n8n\paste-28oct\read-the-message.js`, written in this copy's `.local` for the master to copy). Manual: A7.6, A17.12, B5, B6; built.
**Proved:** `messagesAndReports.test.ts` 18/18 (two new: one email per address with both PDFs in order; a refused email retried with both reports, the same message id, three tries each), `sending.test.ts` 15/15 (one new: several files, the first as `file`, a row per report with its own PDF), `workflows.test.ts` 33/33 (its daily report's subject), the 13 send-related API files 288 of 289 (the one is below), `api` tsc clean, `deploy/n8n/dryrun.test.mjs` 13/13 (two new). Seen failing with each guard taken out: grouping per report (3 tests), the order (1), one row per email (3), `files` not posted (2), the first file not as `file` (1), the workflow reading only `file` (1), the old-shape title (1).
**Left open:** the questions in the helper's report (the date's form in the subject, the body's words). `sampleVoucher.test.ts` fails after `reputation.test.ts` in one run (it counts every message of the last minute) - on the base code too.

## 2026-10-19 · Guest documents like the old system's (the owner's D27-344 to D27-348)

**Shipped** **The voucher prints what the old confirmation did** (231): the arrival time, the guest's special request (its own box, never the notes) and the room promotion under the stay; the booking's extras, priced or "Included", with the room rule's GST as the desk posts them; "Extras, with GST" in the totals; **Paid** and **Due at check-in** under the grand total (`voucherDocument.ts`: `voucherFigures`' extras, `voucherBlocks`' `details` and `due`, `app.voucher_more`). **A sample voucher** for Settings › Documents, SAMPLE · NOT VALID, nothing sent (`voucher.ts` GET `/documents/sample-voucher.pdf`, gated to the settings' people). The e-mailed invoice says ORIGINAL FOR RECIPIENT and prints the G.R. card no (`invoiceDocument.ts`). **Proved** `voucherDocument.test.ts` 46/46, `invoicePdf.test.ts` 2/2, `sampleVoucher.test.ts` 2/2. The root `CHANGELOG.md` has the whole entry and the gate numbers.

## 2026-10-17 · The e-mailed invoice is the printed one (the owner's D27-343)

**Shipped** `invoiceDocument.ts`: `invoicePdf` redrawn as finance's printed invoice, section for section, in the voucher's colours, with both logos (PNG) and the group's office (`invoiceBrand`), `splitByLine`, CGST's odd paisa in `rateWise`, a long bill's headings repeated; `invoices.ts` passes the brand. **Proved** `api/test/modules/guest-messaging/invoicePdf.test.ts` (fails with the logos taken out). The root `CHANGELOG.md` has the whole entry.

## 2026-10-13 · The Tax invoice switch says who it sends to (the owner's D27-316 (5))

**Asked for:** the switch's sentence on Guest messages on/off was silent on who the invoice goes to (the open point of the D27-313 (2) entry below).
**Shipped:** `api/src/modules/guest-messaging/settings.ts`: "When the invoice is issued, by email, if it is made out to the guest. Only invoices issued after it is switched on; one made out to a company, an agent or a booking site goes by Send invoice." The page draws the server's sentence, so no website file changed. `MODULE.md` says so.
**Proved:** `api/test/modules/guest-messaging/messagesAndReports.test.ts` 16 of 16 (15 before), through `dbq.sh`. Seen failing first: "says the Tax invoice switch sends only an invoice made out to the guest" (received the old sentence).
**On screen** (my own API on 8845 and web on 5345, a kept scratch copy of the demo, dropped after; as the Owner): Settings > Guest messages on/off shows the Tax invoice row with the new sentence in full.
**Left open:** the manual on `manual-rest` quotes the old sentence: A17 line 759 (the table row "Tax invoice | When the invoice is issued, by email."), and A17 line 751 and A10 line 376 (the short "only invoices issued after it is switched on") may add "made out to the guest".

---

## 2026-10-13 · The tax invoice goes by itself only when it is made out to the guest (the owner's D27-313 (2); helper copy on cp6 d8dc8d2c)

**Asked for:** the day check's finding - Harsha Kamat's 5EL/2026-27/00001 reads "Billed to Expedia" (finance's `RECIPIENT_COMPANY`: a guest's bill carries the booking's company while the stay has no company bill), but his bill is `bill_to = 'guest'`, and the sweep emailed it to him. Rule now: by itself only when the invoice is made out to the guest; one made out to an OTA, an agent or a company only by the desk's Send invoice (D27-284 kept).

**Shipped:**
- Migration 216 "the invoice made out to the guest": `app.guest_invoices_owed`, same signature and columns; its by-itself branch tests finance's recipient expression (copied in SQL, `is null`) instead of `f.bill_to = 'guest'`. The desk's branch (`p_invoice` given) unchanged. It is the one place every automatic send reads: `runInvoices` lists through `invoicesOwed`, and `sendOne`'s re-check asks it again before each send.
- `invoices.ts`: header comment only. No screen changed.

**Found:** the recipient rule now lives twice - finance's TypeScript constant and the function. Both named in the migration and in `MODULE.md`; the API test issues through finance's route, so a drift between the two fails it.

**Proved:**
- Database (`db/tests/run.sh`, through `.local/dbq.sh`): "invoice made out to the guest", 3 assertions. Seen failing first on cp6 (215 migrations): 1 failed, owed "GMI-1 email, GMI-2 email, GMI-3 email" - GMI-2, made out to the site, owed by itself. With 216: 216 migrations, all 1689 assertions passed.
- API (through `dbq.sh`): `messagesAndReports.test.ts` "is not sent by itself when it is made out to a booking site, though the bill is the guest's (D27-313)" - issued through `POST /stays/:id/invoice`, recipient "P6MSG Expedia"; seen failing first ("expected [ '5EL/2026-27/00001', ...(1) ] to deeply equal [ '5EL/2026-27/00002' ]": the site's invoice sent by itself). With 216: guest-messaging (8 files) + finance invoices, invoiceRecipient, masterBill, perBill - 12 files, 194 of 194.
- On screen (API 8842 on the kept test database with the demo, a local n8n stand-in on 8851, web 5342, as the Owner): Guest messages on/off - Tax invoice switched on. Invoices: Vivek Thorat's stay (billed to Vivek Thorat) issued 5EL/2026-27/00014; Harsha Kamat's FH-2608-4840 (one bill, the guest's, "Billed to Expedia") issued 00015. The sweep emailed 00014 to the stand-in by itself (10:20:39 UTC); 00015 not, two sweeps later. Send invoice on 00015: "Invoice sent to the guest", the stand-in got it. Guest messages: 00014 sent by "The system", 00015 by "Group Owner". Servers stopped by pid; the kept test database dropped.
- Replay (`db/tests/rerun.sh`, through `dbq.sh`): all 216 migrations re-runnable.
- Quick gates `d27-313-2-quick` (on dbac1901): web types, API types, strip exit 0; website 1293 of 1296 - the 3 (accounting export, front-desk refused controls, POS test-hotel bill) timed out under load, no web file changed here, and pass alone (3 files, 33 of 33). Not run: the full API suite, PostgreSQL 16.

**Left open:** the switch's sentence on Guest messages on/off still reads "When the invoice is issued, by email. Only invoices issued after it is switched on." - true, but silent on who it goes to; new words are the owner's (question in the report). Manual lines on `manual-rest` that change are listed in the report (A10, B5, B6; A17 only if the switch's words change).

## 2026-10-12 · Guest messages lists guests' messages only; two kinds in words (D27-305)

**Asked for:** the master, with D27-305: hide kind `health-alert` from the Guest messages list as `daily-report` already is; words for `booking-voucher` and `health-alert`.
**Shipped:** `messages.ts`: the list's query leaves out `daily-report` and `health-alert` (their sends stay in `messages_sent`); `KIND_WORDS` gains "Booking voucher" and "Health alert".
**Proved:** `api/test/modules/guest-messaging/messages.test.ts` 19/19; its D27-305 case records a health alert and a WhatsApp voucher and asserts the first is not listed and the second reads "Booking voucher" - seen failing ("expected true to be false") with the query put back to `<> 'daily-report'`.
**Left open:** the manual's A10 (on `manual-rest`) quotes "booking-voucher" as the WhatsApp voucher's name in the list - "Booking voucher" at the book merge.

## 2026-10-05 · The tax invoice by email only; its n8n email back; report_emails dropped (the owner's D27-284 (1), (5); helper copy on cp6 bdb6937b)

**Asked for:** the tax invoice to the guest BY EMAIL ONLY - by itself when issued with the "Tax invoice" switch on, and by Send invoice; never WhatsApp, no Meta template; a company's still not by itself. The n8n `invoice` email back in the 5 October paste. Drop the unused `report_emails` and its function (D27-282 (1)).

**Shipped:**
- `invoices.ts`: `invoicesOwed` keeps only `app.guest_invoices_owed`'s email rows (`where channel = 'email'`) - the one place the sweep, the turn's re-check and Send invoice all read. The function itself is unchanged. Send invoice's refusal now says "by email already, or the guest has no email address".
- `settings.ts`: the switch reads "When the invoice is issued, by email. ..." (it said "on WhatsApp and by email").
- n8n: an `invoice` entry in `EMAILS` (subject "Your tax invoice from <hotel> (<number>)", a four-line letter, the PDF attached, from crs@) - the words of the draft the paste dropped. In `deploy/n8n/pms-send-crs.json`; every other path unchanged. The paste file `.local\n8n\paste-5oct\read-the-message.js` is written in this copy's `.local` (the copy may not write the main folder's) - byte-equal to the json's code.
- Migration 206: `drop function if exists app.report_emails_owed(integer, uuid); drop table if exists report_emails;` - nothing read either.
- Docs: IMPORT.md (the list, the templates table, part B step 5, the 5 October paste: the invoice email is in it, paste again if pasted before); whatsapp-templates.md § 6 `tax_invoice` not used (D27-284); MODULE.md.

**Proved:**
- API guest-messaging (8 files): 157 of 159; the 2 failures are `workflows.test.ts`'s check-in-link pins (D27-264), failing on cp6 since the 5 October paste (1a12d68c) put the owner's live `checkin-link` entries back - not this change (the cp6 json run directly accepts `checkin-link` both ways).
- Seen to fail: with WhatsApp put back in `invoicesOwed`, "one email, nothing else" and "no WhatsApp (D27-284)" failed (12 of 14); restored.
- `deploy/n8n/dryrun.test.mjs` 12 of 12 (the new invoice case: the email with its PDF; on WhatsApp refused). cp6's code refuses the invoice email ("No email for \"invoice\""), so the case fails on it.
- Database suite: 206 migrations applied, all 1531 assertions passed.
- Quick gates `d27-284-quick`: web types, API types and strip (214 files) exit 0; website 166 files, 1122 tests passed. Not run: the full API suite, the replay, PostgreSQL 16.

- Then (the master's yes): `workflows.test.ts`'s two check-in-link pins now check what the live code does - `checkin-link` on WhatsApp as `checkin_link` with its five fields, its email written; the reminder still refused. The entries stay (dead since D27-264, harmless).

**Left open:** copying the paste file to the main folder's `.local` (the master, doing it).

## 2026-10-05 · Daily report emails after the night audit (the owner's D27-280; helper copy, cp6 4649fd97 merged in)

**Asked for:**
- Per hotel, a list of reports, each On/Off with its own typed addresses: the Night audit report ON, the Manager report, Money owed (guest ledger and city ledger) and Restaurant and stock (the restaurant's day, closing stock, wastage) OFF. Nobody gets anything until an address is typed.
- Sent right after that hotel's night audit closes the day, once per business date per report: the key figures in the email, the whole report as a PDF. Owner, Administrator and GM manage it; the server refuses the rest. Through the existing n8n email path, a new kind.

**Shipped:**
- Migration 204 "daily report emails": `daily_report_emails` (FORCE row security, the shared `hotel_isolation` policy: read by the hotel's people, written only where `app.manages_hotel`, no delete), and `app.daily_reports_owed` (a definer: each completed audit of the last two days, each report on whose addresses were saved before that audit, each address not sent yet for that business date, under three tries; built by the saver while they still run the hotel, else whoever runs it now).
- `reportEmails.ts` rewritten: the four reports from the Reports screen's own builders (`buildReport`; Money owed = the Manager report's Guest Ledger + the City ledger; Restaurant and stock = the Night audit report's POS sections + Closing stock + Wastage and breakage for the day); the key figures read out of the same document as the PDF; one email per address, kind `daily-report`, `data.keyFigures` as "Label: value" lines.
- `settings.ts`: `GET/PUT /:code/report-emails` reshaped (the role gate's entries unchanged); addresses trimmed, lower-cased, de-duplicated, one address each, at most 20.
- Web: `pages/DailyReportEmails.tsx` at `/settings/messages/daily-report-emails` ("Daily report emails"), replacing "Night audit reports".
- n8n (`deploy/n8n/pms-send-crs.json`, Read the message): the `daily-report` draft - subject, the figures as a two-column table, the PDF attached - in place of D27-261's `report`; IMPORT.md says how to paste it into the live workflow.
- Replaces D27-261's reports to staff's own sign-in emails (never released). `report_emails` and `app.report_emails_owed` stay in the database, unread, until the owner says.

**Proved:**
- API guest-messaging (after merging cp6): 8 files, 158 tests passed (messages and reports 14, workflows 33).
- Database suite (after the merge): all 1531 assertions passed, 14 of them daily report emails.
- Quick gates `drm-quick-2` (after the merge): web types, API types and strip exit 0; website 165 files, 1110 tests passed.
- Seen to fail: the figure picker reading the first row instead of the total failed "carry the report's own key figures"; the addresses split on spaces only failed the web save test.
- Opened at 1280 and 375 (and the pane's own 279): saved four reports through the screen, a bad address refused in a sentence; a completed audit for 4 October in this copy's database sent five emails within the minute and none on the next pass. The rendered emails and PDFs are in this copy's `.local/daily-report-demo/`.

**Left open (questions for the owner, in the helper's report):**
- Drop D27-261's `report_emails` and its function?
- Which figures are "key", the wording of the email, what Money owed and Restaurant and stock hold (no server-built guest-by-guest guest ledger exists: `/reports/guest-ledger` is SQL inside its route).

## 2026-10-05 · Online check-in on for every hotel; the hotel's own phone in the message (the owner's D27-281 (3) and (4); worked under the master's exception while the D27-280 helper holds the claim)

**Shipped:**
- Migration 205 (written as 206, renumbered at merge): `app.online_checkin_on` answers ON where a hotel saved no switch (193's function, one word changed). A hotel that saved OFF stays off. Settings → Messages shows it on by default.
- `voucherFields` adds `hotelPhone`: the hotel's own phone, else the group office's, else a dash. `officePhone` is unchanged, because the CRS's template still reads it.
- The "comes later / OFF" comments, MODULE.md and `docs/go-live/whatsapp-templates.md` now say on by default.

**Proved:**
- API guest-messaging: 8 files, 154 tests passed (sweep 12, voucherDocument 38, messages and reports 10, check-in link 7).
- Database suite: all 1517 assertions passed.
- Web guest-messaging: 3 files, 18 tests passed.
- Seen to fail: `hotelPhone` without its fallback failed the new test; 205 set back to `false` failed 7 tests, the new no-saved-switch test among them.

**Left open:**
- In the helper's copy it was 206 after 203, so `migrationNumbers.test.ts` failed on the gap; the master renumbered it 205 at merge.
- The n8n side (the owner's booking_confirmation template reading `hotelPhone`) is the master's.

## 2026-10-04 · The voucher says on which days the meals are served (P3, the owner's D27-258 Q5; guest-messaging claimed by the rates lane)

**Shipped:**
- Under each room's meal plan, the voucher shows "Breakfast on stay-over and check-out days", only where the hotel has said, and still on one A4.
- The facts read the hotel's meal days through `app.voucher_meal_days` (197), because the sweep has nobody signed in.
- `voucherFields` is untouched (the CRS template's eight).

**Proved:**
- `voucherDocument` 37 (the new test failed first).
- The database check failed without the definer.
- check-in link 7, jobs 22, messages and reports 10, sweep 11, view voucher 14.

---

## 2026-10-03 · Settings phase 6: Messages and reports (D27-252, D27-261, D27-262), fewer guest messages (D27-264), re-cut to D27-266

Branch `settings/messages-3oct`, from cp6 8181f452; cp6 106e819b (the console
contract) and 16c88766 (D27-264) merged in.

**Asked for:**
- Each guest message On/Off per hotel (Q1).
- The tax invoice on WhatsApp and email with its PDF: by itself when issued, only after switch-on, plus a button (Q3, Q4). Not a company's by itself (Q5), never a credit note (Q6).
- Six reports as PDF after the night audit to chosen staff's own email (Q7, D27-262).
- D27-264: the voucher IS the confirmation, sent once both ways. No reminder.
- D27-265, our own `booking_voucher` template: built, then put ON HOLD by D27-266 and reverted.
- D27-266: WhatsApp only through the CRS's approved `reservation_confirmation`. Online check-in, the review request and the invoice's WhatsApp template come later.

**Shipped:**
- Migration 193 "messages and reports":
  - `guest_message_settings` (booking-voucher, online-checkin, invoice, review) and `report_emails`, each with row security and the activity log;
  - `app.guest_messages_owed` re-bodied with the same arguments and columns (MEMORY 317): the voucher once each way under one switch (email kind booking-confirmation, WhatsApp booking-voucher), no reminder;
  - `app.guest_invoices_owed`, `app.report_emails_owed` and `app.online_checkin_on`.
- API:
  - `settings.ts` (the switches: no row is ON for the voucher only), the invoice PDF and sending (`invoices.ts`, `invoiceDocument.ts`, from finance's `invoiceFacts`, T1), the night-audit report emails (`reportEmails.ts`).
  - Reputation's review route asks the `review` switch. It is OFF until switched on (D27-266).
- D27-266, online check-in, OFF by default:
  - while off, `linkFromDatabase` mints no page, so a message carries no link;
  - the voucher PDF prints "Check in online" with the link and a vector QR only when a link came;
  - the email's link line drops;
  - the guest-messages read says `onlineCheckIn`, and `SendCheckInLink` is hidden while it is off. When on, the button resends the voucher.
- Web:
  - `messages/switches` and `messages/night-audit-reports` registered in the Settings console;
  - Send invoice on finance's Invoice page (T2);
  - the label "Night audit reports" (the sidebar's 21-character rule).
- n8n (`pms-send-crs.json`), as the owner runs it live:
  - FROM `Fidato Hotels <crs@fidatohotels.com>`, REPLY_TO `crs@fidatohotels.com`, `VOUCHER_TEMPLATE = "reservation_confirmation"`;
  - no booking_confirmation, stay_reminder or checkin_link, and no reminder or check-in-link email;
  - the `tax_invoice` document path and the invoice and report emails.
- `docs/go-live/whatsapp-templates.md`: booking_voucher on hold, review_request later, tax_invoice pending the owner.

**Proved:**
- P6's red run failed on the old code.
- Two break builds of 193 were each caught: the switch-on moment and a report chosen after its audit; a company's bill sent by itself.
- D27-264: red 19 failed / 94 passed. Green 270/270 over 11 files.
- D27-266: red 9 failed, plus 18 skipped (their setup could not save the new switch). The web button test also failed red.
- Green: 291/291 over 12 API files (the whole guest-messaging suite, reputation, newBooking, roleGate, sending); web 205/205 over 34 files; both typechecks; strip-check 201.

**Found:** one queue run failed at fixture load: `index "hotel_photos_pkey" contains unexpected zero page`. The retry loaded fine. Told the master.

**Left open:**
- The invoice's WhatsApp template is the owner's to choose (D27-266). Its switch is off.
- The review request and online check-in are later; both switches are off.
- `docs/go-live/RELEASE-1OCT.md`, `GO-LIVE-PLAN.md` and the two prompts in `docs/go-live/` still name the retired templates. They are the master's files.

**Commits:**
- f1c86924, 51d39a3f, c008f8d2 (merge), 8cb815a2, f83bc0e4, d52f2c82 (merge);
- daa55052 and 848ff5a1 (D27-264);
- be49e772 and 9d3e0ac5 (D27-265), reverted by 4f4cbc7e and e95e6b55;
- 6cdbe1bb (tests first), 0a4e22a2, e2d9f55b (D27-266).

---

## 2026-10-02 · The voucher both ways, and the PDF on WhatsApp (D27-235 2.1 and 2.2, D27-241); CRS bookings agreed to WhatsApp (2.3); the setup notes (8.5)

Branch `messaging/both-channels-2oct`, from cp6 3336a219.

**Asked for** (the owner's answers of 2 October, through the master):
- 2.1: the voucher goes on WhatsApp AND email.
- 2.2: the PDF on WhatsApp too, by the CRS's already-approved template.
- 2.3: CRS bookings arrive ticked "agreed to WhatsApp".
- 8.5: the out-of-date notes.

**Shipped:**
- **2.1:** migration 184 (written as 180; renumbered by the master at merge) adds `app.guest_messages_owed`.
  - It has the same rules as `app.guest_messages_due`, plus `channel`, one row per way. Every try is counted per booking, kind and way.
  - The sweep, Send voucher and the "no message can reach" list ask it.
  - Each way is its own message id, record and three tries.
  - The reminder and the desk's check-in link stay one way (Q3).
- **2.2:**
  - The new kind `booking-voucher` goes on WhatsApp after the confirmation (Q1). Its eight fields come from the PDF's own facts (`whatsAppVoucher`): the whole group's rooms and guests (Q5), and a dash for an office phone nobody typed (Q2).
  - `deploy/n8n/pms-send-crs.json` gains "Upload first?", "Upload PDF to Meta", "Build the voucher message" and "Uploaded?". The template's name is an owner setting, `VOUCHER_TEMPLATE`, refused with a sentence until it is filled.
  - Nothing was written in D:idato crs.
- **2.3:** the CRS reader passes `whatsappAgreed: true`; booking sites stay unticked.
- **8.5:**
  - whatsapp-templates.md lists five templates (checkin_link added) and the reused voucher template's eight fields;
  - `GUEST_MESSAGES_PER_MINUTE` is in api/.env.example;
  - IMPORT.md: the old pms-send is switched OFF before the new one is activated, and the voucher's owner setting is added.

**Proved:**
- 11 API tests failed on the old code: the sweep 5, the jobs 2, the desk 1, the door's nonce 3.
- Then each rule was broken on purpose and caught:
  - tries counted across ways (2 tests);
  - the old workflow (4 workflow tests);
  - every channel booking ticked (the booking-site test).
- Before the merge, 215 of 216 passed. The one failure was a test bug, fixed; its file then passed 34 of 34.
- After the cp6 merge, roleGate passed 70 of 70.
- Web: tsc -b is clean, plus primaryAction, navigation, boundaries and online-checkin/guest-messaging. In one starved single-fork run 10 failed on timeouts; those three files pass 19 of 19 run on their own.

**Left open:**
- The owner fills in `VOUCHER_TEMPLATE` (and `VOUCHER_LANGUAGE` if not `en`).
- Renumbered by the master at merge: 180 -> 184.
- The workflow's Meta upload can't be run here; its first run is the owner's.

## 2026-10-01 · A day use's voucher charges its day (D27-227)

The booking and bill lane, `fix/dayuse-booking-1oct`. `voucherDocument.ts`: a day use (no night) is one day at its typed rate with its GST - it printed ₹0 and no GST - and reads "Day use" where the nights are. `voucherDocument.test.ts` "charges a day use one day at its rate" fails on the old figures.

## 2026-10-01 · The voucher, refined to the owner's reference (D27-215; the settings lane)

Branch `voucher/reference-1oct` (from cp6 3104d319; 23b10cb9 merged in), copy `.claude\worktrees\mystifying-napier-d2f754`, database `fidato_s45`, API 8903, web 5303.
**Asked for:** the owner's D27-215: the booking voucher gains what their reference (a CRS voucher) has - a payment line, bank details, the group's office in the footer, the hotel's contact, "Booked by", the hotel's house policies, extra guests - and stays one A4 page.
**Shipped:** migration 169 section 5 re-creates `app.guest_voucher` with keys added (contact, bookedBy, payment, bank, group, housePolicies; extraAdults and extraChildren in each room). `voucherDocument.ts`: `voucherBlocks` (what each block says), the four-cell top strip, the new rows and blocks, `voucherHeight` and the drawing scaled to one page (down to 82%), whole blocks to a second page beyond that. Sending by email and WhatsApp is untouched.
**Found:** `reservations.created_by` is never written (RES-14, open): "Booked by" reads the audit log's INSERT row.
**Proved:** `voucherDocument.test.ts` 24 (the block tests failed before `voucherBlocks` existed; the one-page test failed at 4 pages and then 2 before the scaling); `viewVoucher.test.ts` 14 (the nine new-fact tests could not run before 169); `db/tests/run.sh` 1323; `rerun.sh` 169 re-runnable.
**Left open:** the QR code (after the launch, a library the owner approves); the PDFs read from the real database after the migrate (see the admin CHANGELOG).

---

## 2026-09-30 · A second workflow file beside the sending one: ID photos (D27-209)

Branch `online-checkin/verify-photo-30sep`; the whole account is online check-in's CHANGELOG,
same date. Here: `deploy/n8n/pms-id-photos-crs.json` and `IMPORT.md` part D. It is NOT a
sender and `sending.ts` does not know it: its own address, its own secret
(`ID_PHOTO_N8N_URL`, `ID_PHOTO_N8N_SECRET`), and only encrypted files pass through it.

## 2026-09-30 · The check-in code by email (D27-207)

Branch `online-checkin/verify-photo-30sep`; the whole account is online check-in's CHANGELOG,
same date. Here: `deploy/n8n/pms-send-crs.json`'s `EMAILS` gains `guest-link-code` ("Your
check-in code for {hotel}", the six digits in the letter, "It works for 10 minutes"), and
`IMPORT.md` says a workflow imported before today must be imported again or a code asked for
by email is refused. `sending.ts` is unchanged: the kind is the same word on the other
channel. `workflows.test` 24/24; the new test fails on the old file.

## 2026-09-30 · One sender: every guest message through the CRS's workflow (D27-186)

Branch `connections/crs-only-30sep`, the connections follow-up lane.

**Asked for** (the owner's D27-186, the master's card): the live-inventory app stays separate,
so its sending workflow is not used for now; the voucher, every email, and the WhatsApp
check-in code, check-in link, stay reminder and review request all go through the CRS's n8n,
from the one Fidato number.
**Shipped:**
- `api/src/sending.ts` (core, delegated): one sender. `canSend()` needs `CRS_N8N_URL`,
  `CRS_N8N_SECRET` and `WHATSAPP_PHONE_NUMBER_ID`. `senderFor` is gone. The sales inbox's
  "booked guest" mark (D27-104) runs before a WhatsApp only when `M2R_N8N_URL` and
  `M2R_N8N_SECRET` are both present; otherwise it is skipped and nothing is written as failed.
  The not-connected sentence now names "the sending workflow's address, its secret and the
  WhatsApp number".
- `deploy/n8n/pms-send-crs.json`: `WHATSAPP` gains `stay_reminder`, `guest_page_code`
  (Authentication: the code in the body and the copy button), `checkin_link` and
  `review_request`, language `en`, fields as in `pms-send-m2r.json`. The retry check by
  message id is unchanged. Renamed "PMS send · email and WhatsApp (CRS)".
- `deploy/n8n/pms-send-m2r.json`: `HOTELS` gains `AMR` and `GLM`, by the leads app's own ids
  and names (read from its `src/hotels.js`). Not imported for now.
- `deploy/n8n/IMPORT.md`: part A not used for now, part B sends everything, three settings.
  `api/.env.example` and `docs/go-live/prompt-for-the-crs-chat.md` say the same.

**Found:** with the mark skipped, a booked guest's WhatsApp reply reaches the live-inventory
inbox as a new enquiry (what D27-104 prevented). Told to the master for the owner; written in
`IMPORT.md`. Tests in several files set both apps' addresses to one stand-in; with both present
a WhatsApp is two calls, so the guest door's tests now stand in for the CRS alone, and the
check-in link's "switched off" test removes the CRS address.
**Proved:** `sending.test` 14/14 (10 failed on the old `sending.ts`: `canSend()` without the
other app's settings, every kind through the CRS, the mark skipped with no failure recorded);
`workflows.test` 23/23 (5 failed on the old files: the three body templates, the code's
template, the two hotels). Then, one file at a time, each on its own scratch database:
`sweep` 6, `messages` 18, `jobs` 20, `guestDoorBehindTheCode` 31, `reputation` 28, `newBooking`
21, all passing; `checkinLink` 5 and `guestDoor` 12 after their stand-ins. The seven files this
lane changed, in one run: 107/107. **Screen opened:** Guest messages at 5EL with nothing set
reads "Nothing is sent yet - Sending is not set up yet. ... until the sending workflow's
address, its secret and the WhatsApp number are in the server's settings."
**Not proved here:** a real send. No workflow was imported and nothing left this machine.
**Left open:** the five templates' approval by Meta, and `FROM` in the workflow (the owner's).
`pms-send-m2r.json` names 5 Elements "5 Elements Akkalkot"; the leads app calls it "Hotel 5
Elements" - one word to change the day that workflow is used.
**Commits:** 2d9d5f04, d06254bf, d9aff939, 5d2b8649, and this entry's own.

## 2026-09-30 · Booking and bill (D27-187, D27-193)

Branch `fix/booking-bill-30sep`, the booking and bill lane; the whole account is reservations' CHANGELOG, same date. Here: `GET /:code/stays/:id/voucher.pdf` - View voucher, the confirmation's own PDF, sending nothing; a confirmed booking only (409), a bad id 404; roleGate the same people as Send voucher, pinned (viewVoucher.test.ts 3/3, roleGate).

## 2026-09-29 · Two senders, message ids, the inbox's booked mark, Send check-in link (D27-168, D27-169)

**Asked for** (the master's card, D27-168; the owner's D27-98, D27-101,
D27-104, D27-105, D27-169): the voucher and every email through a NEW
workflow in the CRS's n8n, every other WhatsApp through a NEW workflow in
the market-to-revenue n8n, each with its own address and key; a message id
on every send so a retry is never sent twice; every WhatsApp also marks the
guest booked in the sales inbox; a Send check-in link button; the workflows
as files for the owner to import; the one Fidato number a setting.

**Shipped** (branch `messaging/senders-29sep`):
- `api/src/sending.ts` (the master's file, on the master's card):
  `senderFor` - email and the voucher to `crs`, other WhatsApp to `m2r`;
  five settings (`CRS_N8N_URL/SECRET`, `M2R_N8N_URL/SECRET`,
  `WHATSAPP_PHONE_NUMBER_ID`), all five or `canSend()` is false;
  `messageIdFor(...)` and a `messageId` in every body; a CRS WhatsApp is
  preceded by a `"mark"` to m2r, whose failure is written into the detail.
  `N8N_SEND_URL/SECRET` retired (never set live).
- `jobs.ts`: the sweep's (and Send voucher's) message id is
  `messageIdFor(kind, booking)`. `KIND.checkInLink`.
- `voucher.ts`: `POST /:code/stays/:id/checkin-link`.
- Web: `SendCheckInLink` on the front door, `sendCheckInLink` in the seam.
- `deploy/n8n/pms-send-crs.json`, `pms-send-m2r.json`, `IMPORT.md`: Code-node
  workflows, each webhook behind Header Auth, dedupe on the message id in the
  workflow's static data (remembered only after a real send), m2r marks the
  lead BOOKED by the app's own id rule (`<number>__digits` shared,
  `<hotel>__digits` single, `UNASSIGNED__digits` unmapped) and the app's own
  field shapes, no amount; the CRS writes each email from facts (drafts at
  the top of its first node) and refuses email until the owner names the
  mailbox.

**Proved**: `api/test/modules/guest-messaging/workflows.test.ts` 16/16 (each
Code node run with made-up messages); five of its guards broken on purpose
and seen to fail (m2r and CRS dedupe, the email's HTML escape, the booked
lead's mask, remember-only-on-success, the shared number's lead id).
`sending.test.ts` 14/14 on 29 September before the hold. Web: guest-messaging
18/18 with `sendCheckInLink.test.tsx`, whose "off where nothing can send"
guard was seen to fail with `disabled` removed. API and web type checks clean.

**Later the same day - the voucher (D27-171, D27-172, the owner's V1 to
V5):** `voucherDocument.ts` draws the booking voucher in the CRS's design
from `app.guest_voucher` (added to 158); `withVoucher` attaches it to the
booking confirmation's email for the sweep and Send voucher alike; the CRS
workflow's email is a short letter in the CRS's colours ("Your reservation
voucher is attached.", the link clickable after escaping). **Proved:**
`voucherDocument.test.ts` 7/7 - the dash rule (no GST rule, no total) seen to
fail with a missing rate treated as zero; the per-night rounding matches the
audit's (2,734.25 at 5% twice = 273.42); the PDF drawn and read back: every
section, dashes for GST and both totals where no rate is set. The function
was dry-run in a rolled-back transaction on fidato_s35. `checkinLink.test.ts`
carries "the voucher's email carries the voucher PDF" for the API suite.

**Seen end to end, 29 September, 20:54** (the master re-ran 162 on
fidato_s35; a stand-in receiver on this machine, made-up secret): a booking
made in New booking in the browser (Deluxe, 2 nights, quoted ₹3,699.00 a
night + ₹184.95 tax, due ₹7,767.90), then **Send voucher** on its Booked card
- "Voucher sent 29 Sep 2026, 20:54 by Test Reception". The receiver got ONE
call, to the CRS workflow (email, so no inbox mark), carrying
`Voucher-FH-5EL-2608-5032.pdf`; the PDF read back: INR 3,699.00 x 2 = INR
7,398.00, GST 5% INR 369.90, total INR 7,767.90 - New booking's own figures
to the paisa - and "Confirmed by Test Reception, 29/09/2026 20:53". Guest
messages records it: Booking confirmation, email, the PDF's name and size,
sent. **Found (MSG-6):** the room line printed the code "EP" alone - fixed to
the owner's D27-164, the code with its words ("EP · Room only"), read from
`meal_plans` by `app.guest_voucher` after taking in cp6 (round F), tested.

**The API suite, 29 September night, on the tree merged with cp6 1612358** (one
scratch database, 157 migrations, one file at a time - the master's go):
`sending` 14/14 · `guestDoor` 12/12 · `guestDoorBehindTheCode` 31/31 ·
`checkinLink` 5/5 · `roleGate` 59/59 · `jobs` 20/20 · `messages` 18/18 ·
`sweep` 6/6 · `workflows` 17/17 · `voucherDocument` 8/8 · `reputation` 28/28 ·
`newBooking` 20/20. **Found by it:** Send check-in link was refused 403 - the
core role gate refuses an undeclared write - so it is declared, `GUEST_PAGE`
(whoever may make the guest's page may send it; the owner to confirm); and
the sweep's stand-in counted the inbox's mark as a second send - it now
keeps the marks apart and asserts each WhatsApp confirmation was marked
first. Migration replay: a second pass of all 157 files in one transaction
over the same database, exit 0.

**Left open**:
- Send check-in link's grant is `GUEST_PAGE` (reservation edit), the same as
  making the page: the owner to confirm. `checkinLink.test.ts`, the new `sending.test.ts` cases and
  every test that switches sending on (now the five names) wait for it.
- Placing `SendCheckInLink` on New booking's Booked card and the booking
  panel: other lanes' files, for the master to route.
- The voucher's own document (the CRS design, D27-171) is the CRS lane's; the
  CRS workflow attaches whatever `file` a message carries.
- Email is not marked in the sales inbox (a reply to an email never reaches
  the WhatsApp bot) - say if the owner wants every send marked.

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149), part B: a guest's message rings the bell (QA GP-5, D27-153)

**Asked for:** QA GP-5 and the owner's D27-153, in the core's notifications (delegated by the master for these two only). Branch `fix/leftovers-28sep`, copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:** `api/src/routes/notifications.ts`: "{n} guest message(s) waiting", linking to Guest messages, while a guest's message to the desk is open, for the roles holding `customer` view (D27-144); and the bell's guest names only with `customer`, amounts only with `invoice` (other roles get the alert without them).
**Proved:** `api/test/notifications.test.ts` 2 passed; both failed with the old route. On screen: Reception's bell "1 guest message waiting"; Housekeeping's rooms only, no amounts.

---

## 2026-09-27 · Touched by Phase 1, New booking (reservations session)

`POST /:code/stays/:id/confirmation` (`voucher.ts`): Send voucher from New booking's Booked card, the sweep's own confirmation now, with the clerk's name. `claimTurn` / `sendIfOwed` in `jobs.ts`: the sweep's sender takes the same per-booking turn and asks again, so a voucher never goes twice (D27-35). `getGuestMessages` on the web front door.
See `src/modules/reservations/CHANGELOG.md`, 27 September.

---

## 2026-09-24 · a group's lead, decided once (D22-52, D22-53)

**Asked for:** the owner's D22-52 - a group's lead guest is, by default, the
room booked first that still stands, and the desk can assign another; the
group's one confirmation (D22-41) goes to the lead - and D22-53: on a group's
other rooms, the desk's Guest messages shows the group's messages. (First
numbered D22-47..49 by mistake; D22-54, the "Rooms" template line, is not
part of this.) Started by a helper on `guest-messaging/group-lead` (stopped
mid-task, 23 September), finished on `front-desk/finish-24sep`.

**Shipped**
- Migration **131** (`131_a_groups_lead.sql`; the master settles the number):
  `reservation_groups.lead_reservation_id` (the desk's choice, NULL for the
  default) and **`app.group_lead(group)`**, the one answer - the assigned
  room if it still stands, else the room booked first that still stands;
  definer, granted to `pms_app` only. `app.guest_messages_due` asks it: same
  signature and return type, only its `lead` step changed (checked line by
  line against 126).
- **No foreign key on the new column** (changed 24 September): bookings point
  at their group, and a key back made a loop the property reset cannot order
  - `resetOrder.test.ts` failed in the first full API run. `app.group_lead`
  ignores a lead that is not a standing room of the group, so the key added
  nothing.
- The desk assigns the lead on the group's screen (reservations' route and
  panel, `reservations/CHANGELOG.md`).
- **D22-53 was already built** (22 September, `partyOf`): asked about any
  room of a group, Guest messages shows the group's messages. Shown on
  screen: asked about room 302 of the demo's Pancham Hall function, it lists
  the confirmation that went to its lead, 303.
- **Guest messages is in reception's menu** (the owner, 24 September), where a
  guest's message to the front desk waits (D23-14,
  `online-checkin/CHANGELOG.md`).

**Proved** - `db/tests/modules/guest-messaging.sql`, `app.group_lead` called
directly (MEMORY 318): the default, the assigned lead, its confirmation going
to that lead's guest, an assigned lead that stops standing giving way, a room
of another group ignored, no group no lead, and who may execute it
(guest-messaging 54 assertions, 0 failed, in the full database run). The API
half is in `reputation/CHANGELOG.md`. On screen:
`.local/screenshots/2026-09-24-front-desk/05-group-lead-*`,
`06-group-messages-on-another-room-*` (the message row there was written
into `fidato_s2` for the picture - nothing can send here).

**Left open** - D22-54 (a "Rooms" line in the group's confirmation) waits on
the next WhatsApp template edit, as decided.

**Commits:** `8e3c1e2` (the helper's), merged in `891790f`; numbered 131 in
`1ce2d3f`; the foreign key dropped in `3cb7c36`; the menu entry `252658c`.

---

## 2026-09-22 (later) · one message per group, and the catch-up hours

**Asked for:** by the master, after the owner answered D22-39 to D22-42: keep
the 10:00 reminder (D22-39) and the one-message rule for a booking made the day
before (D22-40), as built; build **one confirmation and one reminder per group,
to the lead guest** (D22-41), and **catch-up confirmations - for bookings made
before sending was switched on - only between 09:00 and 21:00 hotel time**, new
bookings at once, any hour (D22-42), with "made before switch-on" defined so it
cannot drift. On top of `a9625cf`, without merging cp6 again.

**Shipped** (migration "what the guest is owed" changed in place - it is not
merged anywhere yet - and still re-runnable)
- **One per group (D22-41).** `app.guest_messages_due` treats the rooms of a
  group as one party (`coalesce(group_id, id)`, the key `app.guest_visits`
  already uses). The party is owed one confirmation and one reminder, about its
  **lead booking** - the group's room booked first that still stands - to that
  booking's guest by that booking's tick. `reservation_groups` names no lead
  guest; every room of a booking made together carries the one guest who made
  it (`reservations/book.ts`), so the first room is theirs. A message sent about
  any room counts for the whole group, and so do failed attempts; the other
  rooms are never owed on their own, not even when the lead is cancelled after
  the message went. A booking in no group is its own party, unchanged.
- **The desk sees it as covered.** `?reservation=<a room of a group>` shows the
  group's messages, and the MSG-3 list names a group once, by its lead.
- **The catch-up hours (D22-42).** A confirmation owed to a booking made before
  switch-on comes back `held` outside `CATCH_UP_FROM` 09:00 to `CATCH_UP_UNTIL`
  21:00 on the property's clock. Still owed - the MSG-3 list does not change
  with the hour - and the sweep leaves it without taking a place in the pace
  (`waiting` in the sweep's result).
- **"Made before switch-on", exactly.** New table `guest_messaging_began`, one
  row by construction, written only by `app.guest_messages_begin()`, which
  inserts `now()` on the sweep's FIRST switched-on pass (`owedNow`) and never
  updates; the API's role has no privilege on the table at all. A booking is a
  catch-up when `created_at` is before that moment, or when none is recorded.
  The desk's screen reads without recording.
- `app.guest_messages_due` gained two parameters and a `held` column. It is
  dropped by both signatures it has had and made again each run (MEMORY 317 -
  the function is this migration's own).

**Found** - nothing that shipped. Two test-writing slips caught at once: an
uncorrelated `count(*)` beside a function call in one expression can be planned
to run BEFORE the call (so it counted the row the call had not written yet); and
a refused insert that is not undone stops every assertion after it (MEMORY
289). Both written the safe way round in the database file.

**Proved** - in this copy, on `a9625cf` plus this work, 22 September:

```
npx tsc -b --force                           exit 0
api  npx tsc --noEmit -p .                   exit 0
npx vitest run src/modules/guest-messaging   1 file, 12 tests passed, exit 0
api  npm test -- guest                       7 files, 121 tests passed, exit 0
bash db/tests/run.sh                         all 1012 assertions passed (47 guest-messaging), exit 0
bash db/tests/rerun.sh                       all 125 migrations re-runnable, exit 0
```

**Guards seen to fail, with the change taken out** - every new test:
- database (20 new assertions, 47 in the file): 10 new breaks - every room its
  own party, the lead by the latest room, a cancelled room able to lead, a
  message counting only for its own room, never held, every booking a
  catch-up, no record meaning nothing is a catch-up, `begin` moving the moment,
  the API role able to write the record, more than one row allowed - each failed
  the assertions that name it. The 20 earlier breaks, re-pointed at the
  rewritten function, all still fail theirs.
- API: 8 breaks - a held confirmation sent anyway, a held confirmation taking a
  place in the pace, the catch-up hours wrong, the sweep not recording the
  moment, the moment recorded when not switched on, the desk screen recording
  it, a room asked about without its group, and the database with no groups.
- A power cut stopped the first run of these; the source files were checked
  against their backups (identical) and the runs repeated.

**Not opened in a browser** - the master's rule for this job. Nothing on the
screen changed shape; the route's answers are proved by the API tests.

**Left open**
- To the owner, in `MODULE.md`: the pace (D21-34); the new list's words;
  whether a group's confirmation should say how many rooms; who the "lead
  guest" is (built: the room booked first that still stands); and what the desk
  sees for a group's other rooms (built: the group's messages).
- At merge: as before - the two `server.ts` lines, the number, `linkFor`,
  `app.guest_link_expires` in `guestDoor.ts`, the third stage-3 setting.

**Commits:** see the branch `guest-messaging/phase-1`.

---

## 2026-09-22 · phase 1 finished: what the guest is owed, and their booking's own link

**Asked for:** by the master, 22 September - finish phase 1 now the owner has
answered: D21-33 (every future booking gets the confirmation), D21-34 (soonest
arrival first, at the owner's pace), D21-35 and D21-72 (WhatsApp only to a
booking ticked "guest agreed to WhatsApp", else email, else nothing), D21-73
(English only). The migration the sweep was waiting on, the two functions behind
it, and MSG-3 if small. Sending stays off (D21-76); `server.ts` is the master's.

**Shipped**
- **Migration "what the guest is owed"** (written as 125; the master renumbers).
  `app.guest_messages_due(within_hours, most_attempts, remind_from, hotel)` -
  which confirmed bookings are owed their confirmation or their day-before
  reminder, soonest arrival first; `app.guest_booking_link_issue(reservation,
  token_hash)` - one CONFIRMED booking's own page, from the hash of a token the
  API made (named for a booking, beside 121's room cards); and
  `app.guest_link_expires(hotel, check_out)`, the link's expiry rule. The two
  are SECURITY DEFINER, `revoke all from public`, granted to `pms_app`. No table.
- **The sweep, finished and not started** - `jobs.ts`: `dueFromDatabase`,
  `linkFromDatabase`, `runOnce` and `jobs.start()` / `.stop()`, the channel
  manager's shape. `channelFor` takes the tick (D21-72); `CONFIRM_WITHIN_HOURS`
  is null (D21-33); the pace is the server setting `GUEST_MESSAGES_PER_MINUTE`
  and **nothing is sent until it is given** (D21-34: nobody guesses it).
- **MSG-3** - the screen lists the bookings no message can reach, and why, from
  the sweep's own answer and the sweep's own `channelFor`.

**Found** (in `DEFECTS.md`)
- **MSG-5 · one transaction for the whole sweep would send every message
  twice** - found by reading before it ran; proved with a real Postgres error.
- Found while designing, and built the safe way round: a booking nobody can
  reach is owed for ever, so counted against the pace it would starve everyone
  else (the pace now counts only reachable bookings); and "the day before
  arrival" with no hour is one minute past midnight (`REMIND_FROM`, asked).

**Proved** - in this copy, 22 September, on the branch merged up to cp6 `fde1e82`:

```
npx tsc -b --force                     exit 0
api  npx tsc --noEmit -p .             exit 0
npx vitest run src/modules/guest-messaging   1 file, 12 tests passed, exit 0
npx vitest run src/test                2 files, 5 tests passed, exit 0
api  npm test -- guest                 7 files, 114 tests passed, exit 0
bash db/tests/run.sh                   all 992 assertions passed (27 guest-messaging), exit 0
bash db/tests/rerun.sh                 all 125 migrations re-runnable, exit 0
```

**Guards seen to fail, with the change taken out** - every new test:
- the database file (27 assertions): 20 breaks of the migration, one clause
  each - no window, a tentative booking, a past stay, failures never stopping,
  a sent confirmation or reminder owed again, no gap after the confirmation, a
  reminder while the confirmation is owed, no hour, every property answered,
  latest arrival first, no definer, any string as a hash, a link for any
  booking, the wrong expiry, no floor of a day, the read-only role granted,
  pms_app not granted, D21-33 undone to 48 hours, the tick answered true - each
  failed the assertion that names it.
- the API (37 tests in the lane): 13 breaks - no pace needed, D21-33 undone,
  D21-72 undone (4 tests, two of them MSG-3's), no pace applied, the pace
  counted before the unreachable are set aside, a second timer, one
  transaction for the pass, the wrong hash, a refused link not noticed, and
  MSG-3's list emptied, its reasons swapped, not narrowed, and gated on sending.
- the web (12 tests): the MSG-3 card removed, and drawn when empty.

**Not opened in a browser** - the master's rule for this job: no servers on
8787 or 5173 and no browser pane. The new card is proved by the web tests only.

**Left open**
- **At merge (the master):** the two `server.ts` lines, the number, exporting
  `linkFor`, `guestDoor.ts` calling `app.guest_link_expires`, and a third stage-3
  setting - all in `MODULE.md`, Requests.
- **To the owner**, six questions with recommendations in `MODULE.md`: the pace,
  the reminder's hour, one message or two for a booking made the day before,
  several rooms for one guest, switch-on night, and the list's words.
- **MSG-4** - the date formatted twice, unchanged.

**Commits:** see the branch `guest-messaging/phase-1`.

---

## 2026-09-19 · the record of what was sent, and the deciding behind the two messages

**Asked for:** the owner's D18-11 and D18-12, through `docs/BUILD-PLAN-2026-09-18.md`
§ 4 and `docs/briefs/guest-messaging.md`: the booking confirmation with the
check-in link when a booking is confirmed from anywhere, the same link again the
day before arrival, a screen showing what was sent against each booking, and -
where nothing can send yet - screens that say so plainly rather than looking
broken.

**Shipped**
- **The screen** - `/h/:code/guest-messages`, and `?reservation=<id>` for one
  booking. Read only: no button on it sends anything in any state, and a test
  walks every button to say so. `src/modules/guest-messaging/pages/GuestMessages.tsx`,
  `data/guestMessages.ts`.
- **Its menu entry left Coming soon** for "Bookings", on the existing
  `reservation` resource - **no new section and no new resource**, because
  `reservation` is already exactly who may see a guest's name, number and
  address, so nobody gains a screen. `nav.ts`, `routes.tsx`; the Coming soon
  page is deleted.
- **The route** - `GET /api/hotels/:code/guest-messages`, in
  `api/src/modules/guest-messaging/messages.ts`, mounted through this service's
  own front door. It **reads `messages_sent` and never writes it** - the sender
  records its own attempt - and it answers `connected` from `canSend()` at the
  moment the screen is drawn, so the owner finishing their n8n steps changes the
  screen without a deploy.
- **The deciding** - `api/src/modules/guest-messaging/jobs.ts`: which bookings
  are owed a confirmation or a reminder, which way each goes, and when to stop.
  Everything leaves through `api/src/sending.ts` and nothing else.
- **`src/components/app/navigation.test.ts`** - one word: "Guest messages"
  removed from `SOON`. **Outside this lane**, the same edit the purchasing chat
  made when its service landed, and flagged for the master.

**Found** (both in `DEFECTS.md`, MSG-1 and MSG-2)
- **MSG-1 · a guard beside a cast is not a guard.** `about_id` is text and is
  not always a booking, so the lateral guarded the uuid cast with a regex
  written before it. It passed - then the row count changed and the same query
  answered **500** on a purchase order, because **Postgres does not promise to
  evaluate a `where` in the order it is written**. The regex was wrong too:
  `[0-9a-fA-F-]{36}` accepts `'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa-'`, which the
  cast still refuses. Fixed with `case` (whose arms only evaluate when their
  condition holds) and the uuid's real shape.
- **MSG-2 · "The system" for a message a person sent.** Found by **opening the
  screen as housekeeping**, not by a test. The sender's name comes through a
  join to `staff`, which is row-secured, so a reader who may not see a colleague
  got null - and null read as "nobody sent it". Fixed: the route also answers
  `byAPerson` off a column the reader can already see, so the screen says the
  name, or "A member of staff", or "The system" - three answers where there
  were two.

**Proved** - every gate run in this copy, 19 September, quoted as seen. There is
no Action and no Linux run (the owner's rule, 19 September), so this is the whole
of the proof.

```
npx tsc -b --force                   exit 0
api  npm run typecheck               exit 0
api  npm run strip-check             134 files load under --experimental-strip-types
npx vitest run                       46 files, 411 tests passed, exit 0
api  npm test                        73 files, 1149 tests passed, exit 0  (422.54s)
bash db/tests/run.sh                 all 938 assertions passed, exit 0
npm run build                        exit 0 - "no test sign-in in dist (6 files checked)"
```

**Guards seen to fail, with the fault put back**
- the role check, refusing everybody → `['owner', 403]` where 200 was expected
- `VIEW_ROLES` widened by one role (`chef`) → the matrix-copy test named the
  drift, and the door test let the chef in: `['chef', 200]` where 403 was expected
- the old `where`-guarded uuid cast → **both** non-booking tests answered 500,
  with `invalid input syntax for type uuid: "PO/2026/00017"` in the log - which
  is also how MSG-1 was found
- the `channelFor` check moved below the link minting → a link was minted for a
  booking with nowhere to send it
- the two empties collapsed into one wording → the screen stopped saying which
  empty it was, in two tests
- "Sent by" back to `sentBy ?? "The system"` → a person's message read as the
  system's

**Not broken, and said plainly rather than claimed:** the `canSend()` guard in
`runOnce` could not be removed - the harness refuses an edit that deletes a
check of it. It is pinned from both sides instead, which is the stronger form
MEMORY 304 asks for: one test proves the sweep does not even ASK which bookings
are due while nothing is connected, and the tests that send all fail unless
`connected()` has run first. A test that passed in both states would be the
fault 304 records.

**The screen was opened**, at 1025px and at 375px, signed in as Reception,
Owner and Housekeeping: the not-connected notice, the two empties, the populated
table, the `?reservation=` filter, the card list on a phone, and no console
errors. MSG-2 was found doing it.

**Left open**
- **The sweep does not run.** It has no staff session, and `reservations` and
  `guest_links` are both FORCE row-secured on `app.auth_hotel_ids()`, so it can
  neither read which bookings are due nor mint the guest's link. Both need a
  SECURITY DEFINER function, exactly as `messages_sent` needed
  `app.record_message_sent` in 117. **Waiting on a migration number from the
  master**, with `app.guest_link_issue` offered to the master instead, since it
  belongs to migration 114's family. `listDue` and `makeLink` are parameters of
  `runOnce` until then, and there is deliberately **no `jobs.start()`**: a timer
  over an empty list is machinery pretending to work.
- **One line in `server.ts`** at merge, once there is a sweep to start.
- **Two answers from the owner**, each recommended in `MODULE.md`: whether
  bookings made before sending was switched on get a confirmation
  (recommended: no, 48 hours), and which way the two messages go (recommended:
  WhatsApp where there is a number, email where there is only an address).
- **MSG-3** - a booking with no number and no address leaves no trace on the
  screen, because nothing is recorded where nothing was attempted. Phase 2.
- **MSG-4** - the date is formatted here and in the reports service; ask for the
  door rather than copy it a third time.

**Commits:** see the branch `guest-messaging/phase-1`.

---

## 2026-09-16 · its Coming soon page

**Asked for:** the owner, 16 September — "a HMS with all the requested services
which are currently missing in the current system". Asked how, they chose a
Coming soon page for every service the system does not have, one section
for the owner, admins and general managers.

**Shipped:** `nav.ts` (one entry in the Coming soon section), `routes.tsx`
(`/coming-soon/guest-messaging`, guarded), `pages/GuestMessaging.tsx` (the shared Coming soon page
with this service's words); `index.ts` and `MODULE.md` say so. No server
code.

**Proved:** in the root `CHANGELOG.md`, 2026-09-16.

**Left open:** everything the page lists under "What it needs before it can
be built".
