# Changelog — Online check-in

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits — and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`. **This service is live** since the launch of 2 October
(adc8e846; `MODULE.md`).

---

## 2026-12-18 · The new guest ID rules are one switch per hotel, off (D18-2; migration 344, 332 edited)

**Asked for:** the owner's D18-2 (`docs/briefs/decisions-2026-12-18.md`): "Don't change old things, keep it like this. Implement the new feature, but keep it as a setting." Every guest ID behaviour added since release 44 behind ONE per-hotel setting, off for every hotel, so a hotel works exactly as at release 44 until the owner switches it on after the lawyer's review (LW-1 to LW-6). The notices (OCI-13, LW-1) not reworded.

**Shipped**
- **The switch.** `hotels.new_guest_id_rules` (344), default false, with who and when; `app.new_guest_id_rules_on(hotel)`; `app.set_new_guest_id_rules(hotel, on)` is the only writer and the guard (`app.manages_hotel`: the owner, the GM or an Admin at that hotel, or a group administrator; the API has no update grant on the column). A test hotel copies its real hotel's switch. `PUT /api/hotels/:code/new-guest-id-rules {on}` and the GET of the data protection contact (`guestDataContact.ts`, roleGate line); Settings, People and security, **Data protection** (`pages/DataContact.tsx`): the switch "New guest ID rules (Aadhaar by its QR code)" and what it does, "Leave it off until the lawyer has reviewed the guests' notices."; the page is now the GM's too (the contact stays the owner's and an Admin's). The desk reads `deskRules.newGuestIdRules` (`/api/hotels`), the guest's page the opening answer's `newIdRules`.
- **Off = release 44:** "Verify your Aadhaar" not drawn (the QR's GET says `ready: false, canKeep: false`; DigiLocker in that card only with the rules on; a kept copy can still be withdrawn); the QR's POST, the kept copy and the desk's QR refused (409); an Aadhaar kept as typed (the guest's details, the desk's `saveIdentity`, backfill); the confirm keeps a fuller number on file (D27-247); an Aadhaar photo taken with no "Which ID is this?", the desk's line back to "Aadhaar: cover the first 8 digits...", the removal reason "Aadhaar not masked" and its old words on the guest's page; no "This guest is under 18", no Children in the room, no under-18 refusal, no child check on the desk's photo; a DigiLocker ID waits for the desk whatever its name (344 redefines `app.guest_digilocker_verify`); the ID photo year sweep removes and deletes nothing at that hotel (344 redefines `app.id_photo_year_sweep`).
- **On = cp6 of 15 December**, unchanged.
- **332 edited** (it never ran in production, which is at 310): it no longer cuts the Aadhaar numbers already kept in `guest_documents`, `guest_detail_submissions`, `backfill_stays` and the audit log, and no longer adds the three checks that refused a full number (dropped for databases that ran the old text). 344's trigger `app.aadhaar_last_four_where_on` keeps a NEW Aadhaar as its last four on submissions and backfilled stays at a hotel with the rules on; `saveIdentity` does the same for the guest's record (no hotel on it). `keptIdNumber` (validate.ts) removed: no caller left.
- Not behind the switch (nothing a guest is told changes): OCI-15, D15-8, DigiLocker spec 2.4 and its no-Aadhaar refusal, the data protection contact, K-8 (one of passport, licence, voter ID always on), the kept QR copies' year (335; a copy exists only where the rules were on), the desk's export column "Verified by Aadhaar QR" (reads No).
- Manual: A3.3, A3.8, A2 (the walk-in), A17.13 (the switch), B2, B6; built. MODULE.md.

**Found**
- 332 as merged would have cut every full Aadhaar number on the live database (71, D14-1) and in its audit trail the moment release 45 migrated: it replays on every deploy. Now it cuts nothing. The local and test databases that ran the old text already had their numbers cut; that is not undone.
- `src/components/app/spaces.test.tsx` "groups the console as the plan does" fails on cp6 248b3e81 itself (Data protection in People and security, not in its list); seen with this change taken out too. Not this lane's.

**Proved** (18 December, this copy, 2 workers)
- Types: web `npx tsc -b --force` exit 0; `api/ npx tsc --noEmit` exit 0.
- DB (dbq): `bash db/tests/run.sh` "all 2421 assertions passed", exit 0 (online-checkin 62, guest-services 48, test hotels 89); `bash db/tests/rerun.sh` "all 344 migrations are re-runnable", exit 0. The run before failed three: a check reading the switch in the same statement that set it (split), the D14-24 check with the rules off (now switched on first, and an off check added), and the test-hotel column list (344 section 5).
- API (dbq, `with-test-db.sh`): newGuestIdRules (new), guestAadhaarQr, guestIdPhoto, guestDataContact, guestDigilocker, guestDoorBehindTheCode, idScanCheckIn, guests/companions, front-desk/deskChecks, front-desk/expressCheckIn, admin/backfill, roleGate, guestDoor, guests/formIII, admin/ownerReset, resetOrder, admin/groupSettings: 17 files, 373 passed, exit 0.
- Web: online-checkin and guests folders, front desk's idScanCheckIn and deskSettings, reservations' onePage, `src/test` (manual after the build, boundaries, migrationNumbers): 32 files, 259 passed. front-desk, reservations, admin and components/app folders: 81 files, 606 passed, 1 failed (the spaces test above, failing on cp6 too).
- **Seen failing on the old code** (cp6's source files put back, the new tests and migration 344 kept): API 8 of 8 new (newGuestIdRules 6, the switch's 2); web 5 of 5 new (idPhoto off 2, aadhaarQr off 1, companions off 1, deskSettings' off half 1). The DigiLocker-off API test passed on the old API code because its gate is 344's function; the DB checks were run with the change only.

**Pictures:** none in the manual shows a screen that comes only with the rules on; A3's check-in pictures are from before 14 December, which is the switch off. A17.13 has no picture of Data protection or the switch (the master's retake).

**Left open:** the questions in the report (the kept copies' year where a hotel switches off; K-8; whether the full numbers may be kept at all).

## 2026-12-15 · 120 opens a minute for a phone holding a valid unlock, 30 without (D15-8)

**Asked for:** the owner's D15-8: the guest link's limit is 120 opens a minute for a phone holding a valid unlock, 30 for anybody without one (one load of the page asks about eighteen routes, so two reloads passed 30, OCI-15).
**Shipped:** `knockToOpen(hash, unlock)` in `guestDoorKit.ts`: under 30 "fine"; past 30 "if verified" only when an unlock is sent and the count is at most 120, else "busy". `openedHere` and the opening route `GET /:token` use it: "busy" answers 429 with no database question (a stranger past 30 with no unlock header costs nothing); "if verified" asks `app.guest_link_open` as before and lets a verified phone through, anything else gets the same 429. A stranger sees exactly what they saw before: 404 NOTHING_HERE under 30, 429 past it, even with a made-up unlock. The Google sign-in route and DigiLocker's GET keep the plain 30 (no unlock there).
**Found:** nginx's `fidato_guest` zone (`deploy/nginx.conf`, the master's and owner's) is 30 a minute a source with a burst of 10, so nginx itself refuses a phone long before 120 (and refuses part of a single eighteen-route page load that arrives at once). Not changed here.
**Proved** (15 December, this copy, 2 workers): API (dbq, `with-test-db.sh`) guestDoorBehindTheCode + guestDoor + stores/store2: 94 passed of 94 (the D15-8 test, with the clock held in one minute: 120 verified opens all 200, the 121st 429 at the opening route too; a stranger's first 30 404, the 31st 429; a made-up unlock past 30 429; the real phone in the same minute 200). `npx tsc --noEmit` (api) and `npx tsc -b --force` exit 0. Not run on the old code.
**Left open:** nginx's guest zone (above), for the master and the owner.


## 2026-12-15 · "Verified by DigiLocker" (D15-5), and a busy reload is not a dead link (D15-7, OCI-15; migration 343)

**Asked for:** the owner's D15-5 (the guest's details say "Verified by DigiLocker" when the ID came from DigiLocker, the QR wording when from the QR) and D15-7 (find and fix "This link is not usable" after a reload while the PC was loaded, which also lost the phone's unlock).

**Shipped**
- **D15-5.** `GET /:token/details` carries `sent.source` (typed, digilocker, aadhaar_qr) from `app.guest_details_source` (migration 343: the stored `guest_detail_submissions.source`, for this phone's unlock only; a function of its own because `guest_details_state` cannot change its return type on a replay of 121). The page reads "Verified by DigiLocker. Nothing more is needed." or "Verified by your Aadhaar QR. Nothing more is needed."
- **D15-7 (OCI-15).** `refused` in `guestDoorKit.ts` answers 429 "Too many tries. Wait a minute and try again." when `openedHere` stopped on the per-minute limit, 404 otherwise: every route behind the code at once, no caller changed. The page draws the opening's 429 and every 5xx as "The hotel's system is busy" / "Wait a minute, then try again." with Try again (as it did a line that is down, OCI-3); only the door's 404 says "This link is not usable". The limit (30 opens a minute), the expiry and the two phones are unchanged.
- Manual A3.8 (DigiLocker's details line; "A busy minute is not a dead link"), built. DEFECTS OCI-15.

**Found**
- One load of the page behind the code asks about eighteen door routes, each counting against the link's 30 opens a minute, so two reloads in a minute reach the limit by themselves (question to the owner in the report).

**Proved** (15 December, this copy, 2 workers)
- **Seen failing on the old code** (the four source files put back, the new tests kept): web onlineCheckin + aadhaarQr: 5 failed of 60 (the four busy statuses drawn as a dead link; the DigiLocker wording); API guestDigilocker + guestDoorBehindTheCode: the two new tests failed (statuses included 404; no `source`), plus the bill test once with "Body is unusable" (passed on the next run, not touched).
- With the fix: web `src/modules/online-checkin` + `src/test/manual.test.ts` + `migrationNumbers.test.ts`: 16 files, 125 passed (manual after `node docs/manual/tools/build.mjs`). API (dbq, `with-test-db.sh`) guestDigilocker, guestDoorBehindTheCode, guestDoor, guestAadhaarQr: 119 passed. `npx tsc -b --force` exit 0; `api/ npx tsc --noEmit` exit 0.
- DB (dbq): `db/tests/run.sh` "all 2415 assertions passed", online-checkin 57 (two new: the source not read with the link alone; the stay's latest), exit 0; `db/tests/rerun.sh` "all 343 migrations are re-runnable", exit 0.

**Left open:** the questions in the report (migration number 343; the 30-a-minute limit against a page of eighteen routes).

## 2026-12-15 · Verify your Aadhaar: the QR or DigiLocker, side by side (D15-2)

**Asked for:** the owner's D15-2 (decisions-2026-12-15.md): on the guest's self check-in, two choices for verifying the Aadhaar, side by side: scan the Aadhaar QR, or verify with DigiLocker, DigiLocker only while it is switched on. D15-1: nothing of the Aadhaar App or the face check is shown.

**Shipped**
- `AadhaarQrSection` is now "Verify your Aadhaar" (behind the code, after the notice's yes, above the details): the QR scan as before and, while the opening answer says `digilocker`, **Verify with DigiLocker** in the same card. The lead adds "Or verify with DigiLocker, signed in with the booking's mobile number."; the K-8 sentence is unchanged. Shown where either is offered (or a copy was kept); DigiLocker alone where the server has no UIDAI key.
- `DigiLockerButton` takes `given`: the stay has already agreed to this notice, so its words and tick are not drawn again; the same version goes with the press, as the server requires. The code screen's "Continue with DigiLocker" (with the notice and tick) is unchanged.
- No server change: the start needs no unlock (`POST /:token/digilocker`), and the finish binds the same phone through its device secret, rewrites the stay's card and records the yes as from the code screen (`guest_digilocker_answer_on`, 302 and 335). The return lands on the page with a new unlock; the earlier one still opens.
- Manual A3.8 ("Verify your Aadhaar") rebuilt; MODULE.md.

**Found**
- The details section says "Verified by your Aadhaar QR. Nothing more is needed." for a DigiLocker-verified card too: the guest's details answer carries no source. Seen on screen; left as it is (asked).

**Proved** (15 December, this copy, 2 workers)
- Web: aadhaarQr, guestWays, consentAndPhones, onlineCheckin: 67 passed. `src/test/manual.test.ts` and `migrationNumbers.test.ts`: 4 passed. `npx tsc -b --force`: no errors.
- **Seen failing with the old layout**: the three old files put back (`AadhaarQrSection`, `DigiLockerButton`, `GuestPage`), aadhaarQr.test.tsx: 3 failed of 11 (the heading, DigiLocker alone, both in one block with the yes carried); then restored.
- API: API (test only, no server change): `test/guestDigilocker.test.ts` gains "verifies from a page already open on this phone, still one phone (D15-2)": the same device secret, one phone, the card verified, the earlier unlock still opens; through dbq and `with-test-db.sh`, 10 passed. A first run failed "switched off" because this copy's screen-check `api/.env` set the DigiLocker settings; the file removed, 10 of 10. `api/ npx tsc --noEmit` exit 0.
- Opened on the copy's own servers (web 5189, API 8799 with made-up DigiLocker settings and the code on screen, database fidato_d152 from the demo; stopped after): Lata Bhosale's page at 375 px, in by the code, the notice agreed: "Verify your Aadhaar" with the lead above, Scan with the camera, Choose a photo of the QR and Verify with DigiLocker in one card, no second tick. The start answered DigiLocker's sign-in address (read, not followed). A DigiLocker-verified card stood in on that database: the details read "Aadhaar ending 4321, Verified by your Aadhaar QR".

**Pictures to retake:** none in the manual shows the guest's Aadhaar section (A3's guest pictures come from the videos' day-check run, C:\videos\day).

**Left open:** the questions in the report to the master (the details line after DigiLocker; the code screen's DigiLocker way in kept).

## 2026-12-14 · Lane guest-id-rules: no Aadhaar photo, the alternatives always offered, ID photos a year, children by name and age, the data protection contact (D14-30 K-7 to K-10, K-12; migration 338)

**Asked for:** the owner's D14-30, as recommended in `.local/dec13/audit-kyc-questions.html`: K-7 (no Aadhaar as a photo once the QR works; passport, licence and voter ID photos stay), K-8 (Aadhaar never the only choice), K-9 (ID photos deleted a year after check-out; the register line stays), K-10 (ID only from adults; children by name and age), K-12 (one data protection contact on the guest's page), through the master.

**Shipped**
- **K-7.** Both photo routes take `document` (passport, driving_licence or voter) and refuse anything else before a byte of the photo is read; an Aadhaar reads "An Aadhaar is not taken as a photo. Verify it with the Aadhaar QR, or send a passport, driving licence or voter ID." (`photoIdProblem`, `PHOTO_IDS`, `api/src/validate.ts`). "Which ID is this?" (`WhichPhotoId`, `IdPhotoInputs.tsx`) on the guest's page, the desk's add (`ChooseIdPhoto`, `AddIdPhotoAtDesk`) and so the check-in, the stay panel and the walk-in; the page's line says where to go instead. The check-in by photo refuses the type Aadhaar (`idAtCheckInProblem`, the server's and the screen's one rule; guests' `GuestIdFields` leaves Aadhaar out of Document in the photo way). The desk's removal reason "Aadhaar not masked" reads "An Aadhaar (not taken as a photo)" and the guest is told to use the QR. Aadhaar photos already kept are not deleted (K-9 takes them). A member of staff's own ID photo (304) is not a guest's: unchanged.
- **K-8.** Checked every place that asks for an ID: the guest's details form, the guest's photo, the check-in (Document, Photo or scan, the Aadhaar QR), the other adults, New booking's walk-in, Form III's Complete details. Each offers passport, driving licence and voter ID unless the hotel switched them off, and that setting could switch all three off (OCI-14): front desk's `lists.ts` now refuses it ("Keep a passport, a driving licence or a voter ID on: a guest is always offered one instead of an Aadhaar."), and Settings, ID types greys the last switch with the reason. The QR section says "Aadhaar is your choice: you can give a passport, driving licence or voter ID below instead." (s.8A(3)(c)).
- **K-9.** `app.id_photo_year_sweep` / `app.id_photo_swept` (338), run by `deleteKeptAfterAYear` in the same hour as the kept Aadhaar copies (no change to admin's timer): every stored photo a year and a day after its stay's `check_out` is `removed`, 'kept a year after the stay', `removed_by` empty, its file deleted; a failed delete (anybody's) is tried again each hour. A no-show or a cancellation counts from its booked departure (the same column); a stay still checked in is never swept. `guest_documents` untouched.
- **K-10.** The guest's page: "This guest is under 18" per person takes the photo boxes away ("No ID is taken from a guest under 18. The desk notes their name and age when you arrive."). The desk's photo route refuses a name that is a child on the stay (guests' `stay_children`). The rest is guests' (their entry).
- **K-12.** `group_settings.data_contact_name / _email / _phone` (338); Settings, People and security, **Data protection** (`dataContact.settings.ts`, `pages/DataContact.tsx`; owner and Admin), `GET/PUT /api/hotels/:code/data-protection-contact` (`routes/guestDataContact.ts`, `app.keeps_amenities()` for the write, roleGate lines); the opening answer's `dataContact` (`app.guest_data_contact`, the link alone) drawn in the privacy notice's tile: "Questions about your personal data: ...". Nothing while blank.
- Manual: A3.3 (no Aadhaar by photo, Which ID, a year, children), A3.8 (the guest's page), A2 (the walk-in), A17.10 (ID types), A17.13 (Data protection), B2 (security). Built.

**Found**
- OCI-13 (open): the ID photo notice still names Aadhaar and its masking, and the consent notice says nothing is deleted by itself. The lawyer's words; not changed.
- OCI-14 (fixed): a hotel could leave Aadhaar the only ID.

**Proved** (14 December, this copy, judged by exit code; logs in `.local/gates/gir-*`)
- Types: web `npx tsc -b --force` exit 0; `api/ npx tsc --noEmit` exit 0 (after the last code change).
- DB: `bash db/tests/run.sh` (scratch, 338 migrations): "all 2411 assertions passed", exit 0; online-checkin 55. The run before it failed one: test hotels, "in no class: stay_children" - 338 now classes it as trading. `bash db/tests/rerun.sh`: "all 338 migrations are re-runnable", exit 0.
- API (`with-test-db.sh` through dbq, 2 workers): guestIdPhoto, idScanCheckIn, guestDataContact (new), guests/companions, front-desk/deskSettings, roleGate, validate, guestDoor, guestDoorBehindTheCode, guestAadhaarQr, admin/ownerReset, admin/staffRecord, front-desk/deskChecks, identity: 14 files, 325 of 327; the two failures were a test pinning the old removal sentence and a future date of birth meeting the under-18 rule first (the date's own check now runs first). Those two files again: 57 passed, exit 0.
- Web (2 workers): the online-checkin and guests folders, front desk's idScanCheckIn, companionsCheckIn, deskSettings, reservations' onePage, `src/test` (boundaries, manual, migrationNumbers), navigation, primaryAction, repositories: 36 files, 293 passed, exit 0.
- **Guards seen failing with the fault put back**, then restored (git clean after each):
  - API (`gir-api-guards.log`, 8 failed of 76): `photoIdProblem` passing everything (the Aadhaar test); Aadhaar by photo allowed at check-in (idScanCheckIn); a child sent with an ID taken; the under-18 rule off; the desk's child-name check off; the ID types rule off (deskSettings); the GM let set the contact; the ID photo sweep left out of the hourly run (the year test).
  - DB (`gir-db-guards.log`, 6 failed): the sweep at a day instead of a year and a day (5 online-checkin checks), a child of 18 allowed ("a child is under 18").
  - Web (`gir-web-guards.log`, 7 failed): Aadhaar offered in Which ID (guest and desk), under 18 hiding nothing, the last ID type switch not greyed, the contact not drawn, Aadhaar in the desk's photo way, a child of 18 allowed.
- Opened on the copy's own servers (web 5211, API 8811 with a made-up ID photo password and the disk store, database fidato_gir from the demo; stopped and dropped after): the guest's page at 375 px for Ganesh Patil - "Questions about your personal data: Privacy Desk, ..." beside the notice before the code; after the code, the QR section's "Aadhaar is your choice..." line, the photo section with "This guest is under 18", the no-Aadhaar line and Which ID (Passport, Driving licence, Voter ID); ticking under 18 took the boxes away with its sentence. As the Owner: Settings, Data protection (the three fields, Save); ID types with Voter ID and Driving licence off: Passport greyed with "Stays on: ..." (and the PATCH turning it off too answered the sentence); the stay panel: "Children in the room", Aarav Patil, 7 added and listed "· 7 years", and the desk's photo box with the Aadhaar line and Which ID.
- Manual built (`node docs/manual/tools/build.mjs`). Pictures not retaken: A17 has no picture of Data protection; A3's check-in pictures and A17-33 lack the new lines (the master's full retake).

**Left open**
- OCI-13, the notices' words (the lawyer).
- New booking's walk-in enables "Check in now" without "Which ID is this?"; the server then refuses the photo in its own words and the booking stands. One condition in reservations' `BookingPage.tsx` (`idFrom`): asked of reservations, not done here (claimed by another lane).
- The activity log names the new table by its raw name (`stay_children`): admin's `activity.ts` label list (claimed by another lane).

**Commits:** branch `worktree-agent-a0ebd248849076bb1`.

---

## 2026-12-14 · Lane dec14-followups: DigiLocker skips the desk; the kept copy goes after a year (D14-24, D14-22, migration 335)

**Asked for:** the owner's D14-24 (a guest verified through DigiLocker skips the desk too, as a QR-verified one) and D14-22 (the kept Aadhaar copy is kept 1 year, then deleted), through the master.

**Shipped**
- **DigiLocker verified (D14-24).** `guestDigilocker.ts` finish: after the unlock, `app.guest_digilocker_booking_name` (the booking's name by the new unlock) and the QR's own rule (`sameName`, D14-20); a match calls `app.guest_digilocker_verify`: the stay's waiting DigiLocker card becomes `verified` and goes to `guest_documents` with `captured_by` empty, as 332 does for the QR. 335 lets `verified` be 'aadhaar_qr' or 'digilocker' (`gds_verified_is_signed`). `app.guest_digilocker_answer` (182) now takes the stay's waiting card, else the verified one not yet seen, and makes it wait again (no second card for a second sign-in; a QR card it takes over loses its `verified_at`). The desk's card: "Verified by DigiLocker", "Kept without the desk. Look at the guest's Aadhaar when you hand over the key.", "Seen at the key handover" (`QrLines`, Desk.tsx's button already followed `verified`).
- **Kept a year (D14-22).** `deleteKeptAfterAYear` (guestAadhaarQr.ts) on the API's hourly timer (admin's ownerReset jobs): `app.guest_aadhaar_year_sweep` withdraws records a year after `consented_at` ('kept a year') and hands back every withdrawn record whose file is still held; each file is deleted (`idPhotos.remove`) and `app.guest_aadhaar_swept` writes when, or that it failed (tried next hour). New column `withdrawn_why` ('the guest', 'replaced', 'kept a year'; the guest's withdraw and a replacement now say theirs). `owner_reset.drive_files` lists the kept files, so the owner's full reset deletes them with the ID photos.
- Manual A3.8: the year, and "A guest verified by DigiLocker". Built.

**Proved** (14 December, this copy; the lane's whole proof, admin's, pos's and finance's entries point here)
- Types: web `npx tsc -b --force` exit 0; `api/ npx tsc --noEmit` exit 0 (run again after the last change).
- DB: `bash db/tests/run.sh` (scratch, from zero, 335 migrations): "all 2393 assertions passed", exit 0 (`.local/gates/dec14-followups-db2.log`); online-checkin 45, guest-services 47, hotel stamp 18, room dining 28. The run before it found one test of mine reading a row in the same statement as the function that wrote it (a statement's snapshot); split in two.
- API on a scratch database (`with-test-db.sh`, through dbq, 2 workers): guestDigilocker 9, hotelStamp 12, roomDining 11, groupSettings 28, guestAadhaarQr 19, ownerReset 18, roleGate 80, guestDoorBehindTheCode 54: 8 files, 231 passed, exit 0 (`.local/gates/dec14-followups-api.log`).
- Web (2 workers): groupSettings + aadhaarQr 22/22; onlineCheckin, consentAndPhones, idPhoto 71/71; migrationNumbers, manual, boundaries 8/8; admin, invoiceLayout, testHotel 61/61.
- **Guards seen failing with the fault put back**, then restored:
  - DB (on the kept scratch database, `.local/gates/dec14-followups-guards-db.log`): the sweep without its year and `drive_files` without the kept files: 5 online-checkin checks failed (handed back "f-1" only; not withdrawn; 0 files listed); 149's `hotel_people`: "room dining | the account is not an active person" failed; `gds_verified_is_signed` dropped: "only the QR and DigiLocker make a submission verified" failed ("kept"); the PNG trigger made a no-op: admin.sql's stamp block stopped on the SVG it then let in.
  - API (`.local/gates/dec14-followups-guards-api1.log`, `-api2.log`): DigiLocker matching `given_name` first: "judges the full name" failed (verified, not waiting); `readStamp` letting an SVG through: JPEG, SVG and script-SVG refusals failed (the SVG reached the database and its trigger refused it, 500); People and the directory unfiltered: "its account is nobody's name in a list of people" failed on `people`; the verify call removed: "verifies the booking's own name" failed.
  - Web: the picker's accept back to PNG and SVG, and the "Verified by DigiLocker" line removed: 2 tests failed.
- Opened on the copy's own servers (web 5197, API 8797, database fidato_dec14f from the demo; stopped and dropped after): the stamp upload took a 520 px PNG and refused an SVG with the new sentence; Online check-in as the Owner showed a verified DigiLocker card ("Verified by DigiLocker", "Kept without the desk...", "Aadhaar ...4321 · from DigiLocker", "Seen at the key handover"). A17-05 retaken there ("PNG only, 200 KB at most"); the manual built.

**Left open**
- The year counts from the guest's tick (`consented_at`), not from check-out: the owner's D14-22 says "1 year", no start. Question in the report.
- The guest's page and the desk's card say "You withdrew" / "The guest withdrew" for a copy the sweep deleted; a year on, the stay is over and neither shows it, so the words were left.

**Commits:** branch `worktree-agent-a556feb759c356a9d`.

## 2026-12-14 · The Aadhaar App (OVSE): researched, not built (lane aadhaar-app)

**Asked for:** the master's brief for D14-3, D14-6, D14-12, D14-18, D14-20, D14-22: the Aadhaar App flow YCS has, behind a switch that stays off until Kyadou's OVSE registration is approved; built only if UIDAI's public specification is specific enough, else a design document and the list of what to ask UIDAI.

**Shipped**
- `docs/architecture/aadhaar-app.md`: every public source with its address and date (UIDAI's developer docs at docs.uidai.gov.in, the OVSE page and FAQ, an integrator, OpenID4VP 1.0, RFC 9901), ten gaps, thirteen questions for UIDAI, the build (about 6 to 7 days, migration 338, reusing the Aadhaar QR lane's pieces) and three questions for the owner. No code, no migration.

**Found**
- UIDAI publishes no address or file for the key that signs the Aadhaar credential ("the JWKS endpoint"; "available at www.uidai.gov.in"); the certificate details page answers 404.
- UIDAI's SD-JWT spec and its own sample disagree (ES256 `vc+sd-jwt` `iss` https://uidai.gov.in with `kid`, `cnf`, `exp`, against RS256 `sd-JWT` `issuer` "UIDAI" with none). The spec's digest formula is not RFC 9901's; the sample is (its disclosure hashes to an entry of its `_sd`, checked here with node).
- Two request protocols are published (OpenID4VP cross-device, UIDAI's own `credential-req+jwt`); the second's callback reads "to be looked into". An integrator's QR uses a third address.
- No field in the credential says the face check passed (D14-12 needs one); `MaskedUID` (the last four) has no bit in the request's claim bitmap.
- The request is signed per guest with the registered certificate's private key, so the key must be usable by the server; the owner's steps (`.local/dec14/steps-kyadou-uidai.html`) say "send me the public part only", right for the form, not enough for the build. Put to the owner with a recommendation.
- A printed desk standee cannot carry a request that expires in minutes; the desk shows a live QR instead (proposed).

**Proved**
- Nothing to run: no code changed. The sample-digest check above was run with node on UIDAI's published sample.

**Left open**
- UIDAI's answers (section 5 of the document); the owner's three questions (section 7). The OVSE Playbook PDF, OVSE Handbook and TSP list were not read (downloads).

**Commits:** branch `worktree-agent-a1aadd48e6f1a4101`.

---

## 2026-12-14 · Aadhaar: the last four only, and Verify with Aadhaar QR (lane aadhaar-qr, migration 332)

**Asked for:** the owner's D14-1 (an Aadhaar's last four only, everywhere; the 71 full numbers on live cut by a migration), D14-2 (scan the Aadhaar Secure QR on the guest's page and at the desk; UIDAI's signature checked on our server), D14-6 (a guest verified by the signature skips the desk's confirm; the desk still sees them and the QR's photo at the key handover) and D14-18 (the signed record kept encrypted only with the guest's consent; withdrawn, deleted with an acknowledgement).

**Shipped**
- **Last four only (D14-1).** `keptIdNumber` (`api/src/validate.ts`) for the guest's details and backfill; `saveIdentity` (guests) masks in SQL, also when the type is the one on file; `app.aadhaar_last_four` and checks `gd_aadhaar_last_four`, `gds_aadhaar_last_four`, `backfill_stays_aadhaar_last_four` (332). 332 cuts every full number already in those three tables and in the audit log's copies of their rows, with the tables' own triggers stood aside for it. The confirm's DigiLocker rule ("a fuller number on file is kept", D27-247) is gone: every number is the last four, so the confirmed ID replaces the one on file. `aadhaarProblem` accepts a number already cut ('xxxxxxxx1234').
- **The Secure QR (D14-2).** `api/src/aadhaarQr.ts`: the decimal → bytes → decompressed → the last 256 bytes verified (RSA, SHA-256) against every `api/certs/uidai-offline-*.cer` (a certificate, DER or PEM, or a PEM public key) → the 255-delimited fields (the first Secure QR, and V2 onwards with its version mark and the mobile's last four). No key: "Aadhaar QR checking is not set up yet", 503, never a pass. Only the reference id's first four digits are read of the number. The browser only reads the QR to text (`ReadQr.tsx`: BarcodeDetector, else jsQR 1.4.0, Apache-2.0, added to package.json and loaded with `import()`, its own chunk).
- **The guest's page.** `AadhaarQrSection.tsx`, one line in `Behind` above the details, behind the notice's yes: Scan with the camera, or Choose a photo of the QR. `POST /api/guest/:token/aadhaar-qr` (`routes/guestAadhaarQr.ts`): the booking's name (`sameName`: every word of the shorter name in the longer, a title aside) → `verified`, written to `guest_documents` at once by `app.guest_aadhaar_qr_submit` with `captured_by` empty; another name → waiting for the desk, with the QR's name. A waiting typed submission takes the QR's ID, as DigiLocker's does. The details section reads "Verified by your Aadhaar QR. Nothing more is needed." Hidden where the server has no key.
- **The desk (D14-6).** Online check-in lists verified ones until "Seen at the key handover" (the existing confirm, now for `waiting` or `verified`) or the stay is over; the card says "Verified by Aadhaar QR <time>", "Kept without the desk. The QR's photo cannot be shown here: look at the guest's Aadhaar when you hand over the key.", and the QR's name where it differs. Express check-in takes a verified submission as it takes a confirmed one (front desk's `expressDocument`, one line). The check-in's ID step: "Verify with Aadhaar QR" (`VerifyAadhaarQrAtDesk`, through the front door, drawn by guests' `GuestIdFields`; `POST /api/hotels/:code/aadhaar-qr`, roleGate CHECK_IN) fills the document, the last four, gender, date of birth and address.
- **The kept copy (D14-18).** A tick with the server's words (`keepWords`), offered only where the hotel's ID photos can be kept; the signed QR text and its details sealed with the hotel's ID photo password into one bundle (`putFiles`, split out of idPhotos.ts's `put`), stored in Drive or the file store; `guest_aadhaar_records` keeps where, the words and the time; one kept per stay (a new one replaces and deletes the old). "Withdraw my consent and delete the copy": `app.guest_aadhaar_withdraw`, the file deleted, `app.guest_aadhaar_deleted` records when; the page says "You withdrew your consent on …" and "The copy was deleted on …" (or "could not be deleted just now" with Try again). The desk's card says kept or withdrawn and deleted.
- Manual: A3.3 (By the Aadhaar QR; the last four kept), A3.8 (the guest's QR, the kept copy, the desk's verified card), B2, B5, B6 (the decisions).

**Found**
- The audit log held a copy of every full Aadhaar number written since 016 (`before`/`after` of `guest_documents`, `backfill_stays`): cutting the tables alone would have kept 71 numbers in the trail. 332 cuts them there too.
- JPEG 2000 (the QR's photo) is drawn by no current browser and no installed library decodes it: the photo is not shown, at the desk or anywhere.

**Proved**
Run 14 December, in this copy, judged by exit code.
- Types: `npx tsc -b --force` exit 0; `api/ npx tsc --noEmit -p .` exit 0.
- Web, `--maxWorkers=2 --minWorkers=1`: the online-checkin and guests folders (with the new `aadhaarQr.test.tsx`, 6 tests), front desk's checkInChecks, idScanCheckIn, deskSettings, frontDeskRules, reservations' onePage, `boundaries`, `migrationNumbers`, `manual`: 31 files, 238 passed, exit 0.
- API on scratch databases (`with-test-db.sh`, through dbq): the new `guestAadhaarQr.test.ts` (UIDAI is the test's own key pair: a V2 and a first QR read; a stranger's key, a changed byte and no key at all REFUSED; the details refused before the code and with the link alone; verified with the booking's name and on the record with `captured_by` empty; another name waiting; no key 503 "not set up yet" and nothing written; the kept copy only on the tick, in the file store, withdrawn and deleted, the desk sees both; the desk's check for reception, not housekeeping) with deskChecks: 2 files, 34 passed, exit 0. Then guestAadhaarQr, expressCheckIn (a verified submission is express), roleGate, validate, guests/formIII, admin/backfill, guestDigilocker, guestIdPhoto: 8 files passed; guestDoorBehindTheCode alone: 53 of 54, the one failure the bill test's `toCome` (a field finance added in release 42 that the test does not strip; this lane touched no bill code). guests/companions: its room-move test fails on "No price for the room on 15 December 2026" (the demo's rates for tomorrow; not this lane's).
- Guards seen failing before their fix: the old door tests that pinned a full Aadhaar (D21-17) failed against 332's checks and were turned to the last four; `roleGate.test.ts` named the two new door routes until they were listed; the DB suite stopped at guests.sql's full-number fixture (`gd_aadhaar_last_four`) until it was cut.
- DB: `db/tests/run.sh` exit 0, all 2352 assertions, online-checkin 38 (19 new: the cut, the three checks refusing a full number, every new definer function with the link's hash and a wrong unlock, verified vs waiting, a second scan the same card, one kept per stay, withdraw and delete); `db/tests/rerun.sh` exit 0, "all 332 migrations are re-runnable". 332 also replayed over the copy's demo database.
- Screens opened on the copy's own servers (web 5206, API 8806, database fidato_aqr; stopped after): the guest's page at 375 px - the notice, "Verify with Aadhaar QR", a photo of a signed test QR chosen through the page's own file box and read by jsQR (no BarcodeDetector in that browser), "Verified by Aadhaar QR ... Aadhaar ending 0123", the details section "Verified by your Aadhaar QR. Nothing more is needed."; Online check-in as Reception - the card "Verified by Aadhaar QR", the photo sentence, "Seen at the key handover"; the check-in window of an arrival - "Verify with Aadhaar QR", the photo read, Document Aadhaar and Number xxxxxxxx0123 with no red line. Found there and fixed: a second scan made a second card (now the same card), and refreshing every section after a scan was a burst of calls (now the two it changes).
- `npm run build` exit 0, "no test sign-in in dist"; jsQR in its own chunk (`jsQR-*.js`), none of it in `index-*.js`.
- Pictures not retaken: A3's are made by the videos' day-check run (C:\videos\day) on its own staged demo; the check-in window's pictures now lack the "Verify with Aadhaar QR" button.

**Left open**
- The QR's photo for the key handover (D14-6): not shown, see Found. Needs the owner's word on a JPEG 2000 decoder (a library) or doing without.
- The consent words of the kept copy are a draft for the lawyer (D14-12 names the lawyer for the consent words).
- How long a kept copy is kept: until withdrawn; nothing deletes it at check-out. The owner's full reset does not yet list these files for deleting from Drive (only ID photos).
- Pictures: A3's check-in window pictures (A3-02, A3-T2, A3-T3, A3-T13, A3-T20, A3-T6, A3-T7) are stale by one button; the master's full retake.
- jsQR (the guest's page reads a QR with it) is in package.json and package-lock.json and was placed in the shared node_modules from npm's own tarball (integrity checked); a fresh `npm ci` installs it. The service worker precaches its chunk, as it does qrcode's (the open request above).

**Commits:** branch `worktree-agent-afb84927040bd88ae`.

## 2026-12-14 · Room service straight to the kitchen (lane room-service, D14-7, migration 333)

**Asked for:** the owner's D14-7 through the master: room service from the guest's page, priced, straight to the kitchen ticket and the room's bill; off until a hotel switches it on and picks the outlet; no spending limit.
**Shipped (this folder):** `RoomDining.tsx` follows each order as the kitchen has it ("Sent to the kitchen", "Being prepared", "Delivered", "Cancelled" with the reason, or "You cancelled this order."), read again every 30 seconds; "Cancel order" only while it is "sent" (a refusal is shown). `data/roomDining.ts`'s status type. The door (`api/src/routes/guestDining.ts`) stores the basket and rings it through the POS's front door in one transaction as the hotel's guest's-page service account, named by `app.guest_room_service_as` (both hashes). `GuestPage.tsx` unchanged: the section was already its own file and line (rule 8). The POS CHANGELOG has the rest.
**Left open:** the questions in the POS entry.
**Commits:** see the POS entry.

## 2026-12-14 · DigiLocker brought to spec 2.4, Kyadou's API Setu steps (lane digilocker)

**Asked for:** D14-5 (direct on API Setu, no integrator) and D14-3 (Kyadou is the registered party): check the DigiLocker door against the current official specification, bring it up to date with tests, say whether its Aadhaar data is UIDAI-signed (for D14-6), and write the owner's registration steps.

**Shipped**
- The door now follows *Requester - Meri Pehchaan API Specification* v2.4 (9 September 2026, apisetu.gov.in/digilocker). Since 2.4 the sign-in requires `purpose` and `service_name` (letters, digits, spaces, underscores; shown on DigiLocker's consent screen): `purpose=verification` (also one of 2.3's fixed values), `service_name="<hotel name, cleaned> online check in"`. PKCE, the token call (`/oauth2/2/token`, credentials in the form body) and the id_token claims (`masked_aadhaar`, `given_name`, `phone_number`) were already as the spec says.
- A DigiLocker that hands back no masked Aadhaar is refused at the door with "DigiLocker gave no Aadhaar for that account. Add your Aadhaar in DigiLocker and try again, or ask for a code." (401), not the misleading "not the one on this booking"; nothing is kept.
- `OWNER-STEPS.md` Part 4 rewritten for Kyadou: what to have ready (blanks for Kyadou's legal details and the authorised person), the official-domain email rule, the Indian mobile, the server-in-India rule (the Oracle region to be confirmed by the owner), the Terms' duties, the sign-up fields, the client, the redirect URI and where the three keys go, each step labelled with where it runs.

**Found**
- The FAQ's "Aadhaar login flow - we do not support this anymore" is about signing a person in by their Aadhaar number (sign-up through Aadhaar details removed in 2.3; `amr aadhaar` is sign-up only in 2.4). Fetching the masked Aadhaar with `acr aadhaar` is still in 2.4. No effect on us.
- The masked number comes in DigiLocker's id_token (signed by DigiLocker, read straight from its token endpoint over TLS), not in a UIDAI-signed document; only the eAadhaar XML carries UIDAI's signature, and we never fetch it.
- Terms of Use clause 17: use by affiliated entities needs NeGD's prior written approval. Kyadou registers, Fidato uses it: put to the owner.

**Proved (run 14 December)**
- API, `with-test-db.sh test/guestDigilocker.test.ts --maxWorkers=2`: 1 file, 7 of 7 passed (1 new: no Aadhaar refused; the sign-in test now checks `purpose` and `service_name` from a hotel name with `-`, `&` and `.`). The first run stopped at "018_api_access.sql failed" with no error line; the second, unchanged, migrated 331 files and passed.
- API `npx tsc --noEmit`: clean. No web file touched.

**Left open**
- Whether DigiLocker shows "verification" well as the purpose; the 2.4 text allows free words such as "Hotel guest check in" but 2.3 had a fixed list. Kept the value valid under both.
- The new refusal was not seen failing with the check taken out (its test expects the new words, which the old path never gave).

**Commits:** branch `worktree-agent-affcabbbcc76c9ebc`.

---

## 2026-12-07 · Consent before the ID, two phones only, messages to the room (lane GP, migration 302)

**Asked for:** the owner's D7-2 and D7-3 (`.local/dec07/guest-page.md`): a notice and an "I agree" before any ID, recorded with time, version and how the guest came in, and the door refusing without it; "We have your ID" with a reference, by email too; DigiLocker kept off, with the owner's API Setu steps; the page on two phones at most, the desk's Reset phones; the desk's messages to the room now or later, and a departure-day reminder.

**Shipped**
- **Consent (D7-2).** The notice's words and version live in ONE place, `api/src/routes/guestConsent.ts` (`CONSENT_VERSION = "2026-12-07"`), and reach the page in the door's opening answer (`notice`). Behind the code, `ConsentSection.tsx` shows the notice and the tick before the details and the ID photo; once agreed, "You agreed to the notice on …" with the words one tap away. `GET/POST /api/guest/:token/consent`; `guest_consents` (302) keeps the stay, the guest, the link, the version, the way in (code / google / room / digilocker) and the time. `POST details` and the guest's `POST id-photo` answer 409 "Read the notice and tick I agree before you give your ID." without a yes to the current version; DigiLocker's start refuses (400) unless the page sends that version, and the yes is recorded once the guest is back and let in (`app.guest_digilocker_answer_on`). The desk sees "Consent given <time>" on each waiting card (Online check-in) and on the stay panel.
- **Acknowledgement.** `POST details` answers `{receipt, at}` - the booking's reference and four letters of the submission (`app.guest_details_receipt`) - and `GET details` repeats it; the page says "We have your ID. Reference …". The same goes by email through `sending.ts` as kind `guest-id-received` where the booking has an address and the hotel can send; its words are in `deploy/n8n/pms-send-crs.json` (a new EMAILS entry, with its dry-run test).
- **Two phones (D7-3).** `guest_devices` (302): a phone is a device secret the page keeps (`guest-device`, localStorage) and sends with every answer; only its sha256 is kept. `app.guest_code_answer_on`, `_google_answer_on`, `_digilocker_answer_on` answer and count the phone in one statement; a third phone's unlock is deleted and the door says "This page is already open on two phones. Ask the desk to reset it." (409, only after a right code). The raw answers are taken from pms_app, so no way in can skip the count. `app.guest_unlocked` refuses an unlock whose phone was reset; the unlocks live before 302 are ended once by the migration. The stay panel's new `GuestPhonesAtDesk` (one line in front desk's `StayDrawer.tsx`): consent, "Open on N of 2 phones", Reset phones (`GET .../stays/:id/guest-page`, `POST .../stays/:id/guest-phones/reset`, DESK_ROLES, `api/src/routes/guestPhones.ts`, two `roleGate.ts` lines).
- **Messages to the room (D7-3).** The desk's reply box (Guest messages, one booking) also writes to an in-house guest who has not written, now or at "Show it on their page at" (up to 30 days; `guest_desk_replies.show_at`); a message for later marks nothing handled and is listed "Shows on their page …". `app.guest_desk_thread` (same signature) shows it from its time, and adds "Check-out today at <hotel's check-out time>" from 07:00 on the hotel's clock on the departure day while checked in. Wake-up calls unchanged; nothing on WhatsApp.
- **DigiLocker** stays off; `OWNER-STEPS.md` Part 4: registering on API Setu, the redirect address, where the three keys go (names only). No Aadhaar OTP or e-KYC (D7-2).
- Manual: A3.8 (the notice, the receipt, two phones, Reset phones, the consent line on the card) and A10.8 (messages to the room).

**Found**
- Every new app function is executable by pms_app through the database's default privileges (`pg_default_acl`), so "internal, not granted" needs an explicit `revoke ... from pms_app` - `guest_device_bind` has one. (121's `guest_link_stay` and `guest_unlocked` are in fact granted the same way; left as they are.)
- Tests across five files answered one stay's code many times as different phones; they now name one phone each (`device`).
- **A revoke that only held on an old database (found by the fresh API run):** 302 first took the raw answers from pms_app only; on a fresh build `db/ownership.sql` (which hands pms_app every definer function public can still run) gave `guest_code_answer` straight back. Now revoked from public too; the test "leaves the door no way to make an unlock without a phone" caught it.
- The receipt email has a stable id per receipt (`messageIdFor`), so sending the details again does not send a second email.

**Proved (run 7 December)**
- API, `npm test` on a fresh scratch database, `--maxWorkers=2`: guestDoor, guestDoorBehindTheCode (16 new tests), guestIdPhoto (1 new), guestDoorByRoom, guestDigilocker (1 new), roleGate, admin/gallery, admin/property, pos/tableBookings, guest-services/wakeAndLost, guests/guestCare, pos/roomDining, sending: 13 files, 313 of 315 passed - the privilege test (the revoke above, fixed) and a tableBookings test timed out at 20 s under load; after the fix, a second fresh run of guestDoorBehindTheCode, guestIdPhoto and pos/tableBookings: 3 files, 105 passed.
- Web, `--maxWorkers=2`: the online-checkin folder (with `consentAndPhones.test.tsx`, 8 new), front desk's three stay-panel tests, boundaries, migrationNumbers, manual, `deploy/n8n/dryrun.test.mjs` (1 new): 19 files, 136 of 138 passed - `manual.test.ts` (manual.html is built by the master at merge) and `migrationNumbers.test.ts` (the gap at 301 until that lane merges). `npx tsc -b --force` and the API's `tsc --noEmit` clean.
- DB: `db/tests/modules/online-checkin.sql` (new, 19 checks) on the lane's database; each guard seen failing with its fault put back (a third phone let in, a reset phone still open, consent for any version, consent without the unlock, a message reaching another stay, a message for later shown at once), and the API's consent refusals on details, the ID photo and DigiLocker likewise. 302 replayed twice on the lane's database.
- Screens opened on the copy's own servers (5194/8794): the guest's page at 375 px (notice, tick, form, receipt, the check-out line), Online check-in's card, the stay panel's Reset phones (both signed out, the page asked for the code again), Guest messages' "Show it on their page at".

**Left open**
- Under D27-396: the reminder from 07:00; the notice's words (the lawyer reads them); a stay's yes covers both of its phones; a message for later at most 30 days ahead; the consent is the booking's, not each person's.
- The owner re-imports `pms-send-crs.json` for the receipt email; until then that email is refused by the workflow and the page still shows the reference.
- `migrationNumbers.test.ts` reads a gap at 301 until the other lane's 301 is merged.

**Commits:** branch `worktree-agent-a982e8152a7886b18`.

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Online check-in desk: PDF and Excel in the `exports` slot (no change on screen). The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

## 2026-12-02 · An ID by photo or scan, at the desk (lane V)

**Asked for:** the owner, 2 December: "For the ID there needs to be the option to upload each photo or scan - not take the number." **Shipped:** the desk's add (`AddIdPhotoAtDesk`, the check-in and the stay panel) takes a PDF scan as well on a PC (the camera on a phone or tablet); the server keeps it as `front.pdf`/`back.pdf` inside the same encrypted bundle (`api/src/routes/idPhotos.ts`, `photosFrom(form, scan)`), and the guest's own page still takes a JPEG or PNG only. A kept scan opens in the browser's PDF viewer from a blob in memory (`IdPhotosAtDesk`). New exports for front desk and New booking: `useIdPhotos`, `ChooseIdPhoto`, `sendIdPhoto`. **Proved (run 2 December):** web `idPhoto.test.tsx`, `front-desk/idScanCheckIn.test.tsx`, `reservations/onePage.test.tsx` - 3 files, 54 passed; API `idScanCheckIn.test.ts` 6 passed (its long first test given 90 s: at 20 s on a busy disk it timed out and its late check-in took the next test's room), `guestIdPhoto.test.ts` + `deskChecks.test.ts` passed (55 with the first run). The desk sends a PDF as it is, never through `shrinkPhoto`. **Left open:** live has no ID photo password or store - the owner's steps are `.local/dec02/release28-id-steps.md`. **Commits:** branch dec02/id-scans.

---

## 2026-12-02 · Print through the Fidato Printer app (lane W)

**Shipped:** the hotel card's and the desk's QR Print calls `src/lib/printPage.ts`: silent on the A4 printer in the Fidato Printer app 1.2.0, the browser's print screen elsewhere, as before. **Proved:** `src/lib/printPage.test.tsx`. **Commits:** branch dec02/print-a4.

---

## 2026-12-02 · The wake-up section only where wake-up calls are on (lane O, the owner's 2 December)

- `GET /api/guest/:token/wake-up` answers `offered` (`app.guest_wake_up_offered`, 287); the POST refuses when off. `WakeUpSection` draws nothing when `offered` is false.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Online check-in in the Front office's Guests group. Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.

## 2026-12-02 · Fits a small monitor: less bulk, clearer headings (lane U)

**Asked for:** the owner, 2 December, on the hotel's 1280-1366 PC: "its size is big ... the menus are too big and the
headings are not very clear" (lane U, the small-monitor step).

**Shipped** (the step itself is in `src/styles/theme.css`, the shared core; the master's root entry has it whole)
- The guest's four public pages (`/g/:token`, `/g/h/:hotel`, the DigiLocker and Google returns) carry `data-roomy`
  on their `<main>`: the small-monitor step never changes the guest's layout.

**Proved** web `npx tsc --noEmit -p .` clean; `npx vitest run --maxWorkers=2` on the 88 test files that import a touched file (the ui kit, the app shell, this service's flows, manual.test.ts): 88 files, 566 tests passed. Measured in headless Chrome at 1280x720, 1366x768, 1440x900 and 1920x1080 (lane U report): at 1280 the top bar 56->49, nav rows 36->32, title 28->24, table rows 63-67->60; at 1920 unchanged.

**Left open** pictures: every manual picture of this service's screens is stale (the master's one full retake).

**Commits** on the lane U branch.

---

## 2026-12-02 · An ID for each person staying; the file store (lane S, the owner's 2 December)

**Asked for:** "storage for the invoices and vouchers ... the online check-in ID section: they need to upload their ID ... and the guest can also do many."

**Shipped**
- Migration **285** `db/migrations/282_file_store_and_many_ids.sql`: `guest_id_photos.person_name` and `.store` ('drive' default, or 'disk'); `app.id_photo_room_for` (one ID per PERSON, up to the stay's adults); new definers `app.guest_id_photo_begin_named`, `app.guest_id_photo_stored_in` (the replace narrowed to the same person), `app.guest_id_photos_mine`; the owner's full reset clears the kept copies' rows (`owner_reset.steps`, patched in place). 167's functions unchanged (MEMORY 317).
- The guest's page: each ID listed by name; "Whose ID is this?" (the booker's name first); "Add another guest's ID"; "Send a different photo" per person; the cap said in words.
- The desk: every ID sent with the details, each with its person (`photos` beside the old `photo`); "ID photos kept" names the person; Add the photo takes a name; the server holds the desk to the same cap.
- `api/src/routes/idPhotos.ts`: `ID_PHOTO_STORE=drive|disk` (default drive, D27-209 unchanged). With disk, the SAME encrypted bundle goes to the file store as `id-photos/<CODE>/<row id>.zip`; fetched, hash-checked and deleted where its row says.

**Proved:** api/test/guestIdPhoto.test.ts (several bundles per stay, cap, desk lists, disk and drive side by side in a temp UPLOAD_DIR, tamper fails closed); src/modules/online-checkin/idPhoto.test.tsx (add another, names, cap message). Counts in the lane's report.

**Left open:** pictures A1-18, A3 (check-in's ID photo box) and the guest page's ID section are stale (one retake after every lane merges). The owner's full reset refuses a hotel with ID photos when Drive's settings are unset, even if all its photos are on disk.


---

## 2026-12-02 · Online check-in only where switched on; the code by email only (the owner, 2 December; lane F)

**Asked for:** "make this a toggle option ... set this online check-in only to selective hotels" and "remove the WhatsApp code ('get code on WhatsApp')".

**Shipped**
- The door (`guestDoor.ts`): the opening answer carries `onlineCheckIn` (`app.online_checkin_on`, OFF unless switched on since migration 281); `POST details` and the guest's `POST id-photo` refuse with "This hotel does not offer online check-in. The desk takes your details when you arrive." (409) where it is off; DigiLocker is not offered there. `POST code` takes `{by: "email"}` only: anything else is 400, "The code goes by email only, not on WhatsApp. Ask for it by email, or ask the desk.", nothing counted or issued. `guestDoorByRoom.ts`: the room and the phone still have to match; the code goes to the booking's email (`app.guest_email_code_make`), never WhatsApp.
- The page (`GuestPage.tsx`): only "Send the code by email"; no email on the booking reads "There is no email address on this booking, so no code can be sent. Ask the desk."; off, one "Online check-in" section with the sentence above in place of the details and the ID photo (and "Your booking is behind a code" before the code). `sendCode(token)` sends `{by: "email"}`.
- Not deleted: the feature, the desk's Online check-in screen (room cards, requests), `app.guest_code_make` (no caller now).

**Proved:** see the root report of lane F (tests, counts).

---
## 2026-11-25 · The six-digit code counted one try at a time (SEC-06, the council's wave 1, D27-400)

**Asked for:** SEC-06: `app.guest_code_answer` read the live code with `attempts < 5` and no lock, so guesses sent together were all compared.

**Shipped**
- Migration **277** `db/migrations/277_one_code_try_at_a_time.sql`: the same function with `for update of c` on the code's row. Re-runnable; grants kept.
- `api/src/routes/guestDoor.ts` (`POST /:token/verify`) and `api/src/routes/guestDoorByRoom.ts` (`POST /by-room/open`): a burst cap, `tooOften("verify:<hash>", "open")`, 30 a minute per link, answered 429. Its own key and the "open" budget, not "code": on the link's own hash the guesses would have spent the guest's five codes an hour, and the sixth try would have become 429 (see Left open).

**Proved**
- `guestDoor.test.ts`: eight guesses held on the code's row until all eight wait, then let go: attempts 5, all 401, the right code then dead. With 158's function put back the same test fails, attempts 8. A burst test: 30 answered 401, the 31st 429, and the guest can still ask for a code.
- `db/tests/run.sh`: 2119 assertions passed.

**Left open**
- The council wrote `tooOften(hash, "code")`. Taken as a separate key on the 30-a-minute budget for the reason above; the master or owner may want the stricter 5 an hour.

**Commits:** see the master's merge of the wave 1 security lane.

## 2026-11-07 · Two sections behind the code: the survey after check-out, and the guest's own preferences (D27-383 item 10, built under D27-396)

**Shipped, by rule 8 (nothing earlier widened):** `SurveySection.tsx` + `api/src/routes/guestSurvey.ts` (`GET/POST /api/guest/:token/survey`, definers `app.guest_survey` / `app.guest_survey_answer`, migration 273) and `PreferencesSection.tsx` + `api/src/routes/guestPreferences.ts` (`GET/PUT /api/guest/:token/preferences`, definers `app.guest_preferences` / `app.guest_preferences_save`, migration 272), each mounted with one line in `guestDoor.ts` and placed with one line in `Behind`, each hiding itself when it has nothing. Data calls in `data/guestCare.ts`. The survey is first on the page (only after check-out, where the hotel's `feedback_survey` module is on, once); the preferences after the ID photo, with guests' own `PreferenceFields`.

**Decided under D27-396:** both behind the code (the door's rules, not a link-alone write); the preferences go straight to the guest's record (not the legal register, so D21-8's desk confirmation does not apply); `api/test/roleGate.test.ts`'s pin of the person-less doors gains `POST /api/guest/:token/survey` and `PUT /api/guest/:token/preferences`.

**Proved:** OCI-5 for all four definers in the database (`db/tests/modules/guests.sql`, `reputation.sql`: the link's hash with no unlock, and another stay's unlock); the door in `api/test/modules/guests/guestCare.test.ts`; the sections in `guestCare.test.tsx`. Seen at 375px in the headless shots A5-F1 to A5-F3: the survey sent through the real door with the page's unlock, then "Thank you".

---

## 2026-10-26 · The guest's proforma bill is the desk's, whole (the owner's D27-365 (5))

**Asked for:** "make the guest's proforma identical to the desk's" - the stay's facts, the payments and the HSN/SAC, which the guest's page left out because it reads through a no-session function (root CHANGELOG, 19 October, "Left open").

**Shipped**
- Migration **241** (`241_guest_proforma.sql`; numbered 241 by the master, 239-240 are theirs on cp6): finance's own reads moved into the database, not copied - `app.stay_facts` (was `stayFacts`'s query), `app.bill_payments` (was `paymentsOn`'s), `app.stay_proforma` (`app.stay_bill` with those, the hotel's contacts, PAN and FSSAI number, and each line's HSN/SAC - was the desk's bill route). All three invoker rights, like `app.stay_bill`. `app.guest_bill` (124) replaced in place, same signature: `app.stay_proforma` for the stay `app.guest_unlocked` answers.
- Finance's API reads the same functions: `stayFacts` and `paymentsOn` (the tax invoice, the registration card) are now one query each; the desk's `/stays/:id/bill` reads `app.stay_proforma` and adds only `nightsToCome` and `tonight` - which stay off the guest's copy (D27-205).
- The door and the page are unchanged: `/bill` already called `app.guest_bill`, and finance's `BillPrint` already drew the facts, the payments and the HSN/SAC when they came.
- Manual: B6.7 and B3's proforma row say so; book rebuilt. No picture shows the guest's bill.

**Proved**
- `guestDoorBehindTheCode.test.ts` 39/39: the desk's bill less `nightsToCome`/`tonight` now EQUALS the guest's (was "contains"); a new test takes a payment, then: the facts are this stay's, the payment is there, every line has its HSN/SAC; another stay's link with this phone's unlock, and this link with theirs, are refused; theirs shows their own reference; a link nobody was given and an unlock past its day get the one sentence. With the finance tests run beside it: 55/55, then 63/63 (invoices, stayBill, registrationCard, invoicePdf, billSac) after the renumber, and 199/199 across twelve more files that read the bill or the stay's facts.
- `onlineCheckin.test.tsx` (with the module, `billPrint`, `manual`): 94/94 - the page shows the G.R. card number, the room, the arrival, "Reception (C/I)", the payment and the line's HSN/SAC.
- **Guards seen to fail:** `app.guest_bill` put back to the plain `app.stay_bill` (2 failed); `app.guest_bill` reaching the stay by the link alone (OCI-5's database test failed); the page dropping the facts, payments and HSN/SAC (the web test failed).
- `db/tests/run.sh` 1,780 assertions passed; `rerun.sh` every migration re-runnable. Types: web and api, exit 0. `migrationNumbers.test.ts` reports the gap at 239-240 in this copy - expected, the master's numbers.

**Left open** - the owner's: the guest's copy prints "Reception (C/I)" and "Cashier (C/O)" with the staff member's name, as the desk's print does.

**Commits:** this commit


**Shipped** The guest's own page shows the desk's **proforma bill** (the interim bill until D27-344), drawn by finance's `BillPrint` as before (`pages/GuestPage.tsx`). **Proved** `onlineCheckin.test.tsx`. The root `CHANGELOG.md` has the whole entry and the gate numbers.

## 2026-10-15 · The guest's room-and-phone page takes a letter (the owner's D27-335)

`pages/ByRoom.tsx`: "Your room number" is a text keyboard that starts in capitals (`autoCapitalize="characters"`), not a number keypad, so 111A can be typed. The match itself is guest services' function (GS-2, migration 226). The whole change: inventory's `CHANGELOG.md`, 15 October.

## 2026-10-02 · DigiLocker at the desk, and asked for before the code (D27-247, D27-210) - the master, at merges

**Asked for:** the owner's D27-247 - a DigiLocker ID never replaces a fuller number on file.
**Shipped:** the desk's confirm keeps a fuller ID number already in guest_documents when the
submission is DigiLocker's masked Aadhaar ('xxxxxxxx' and the last four, 182); with nothing on
file the masked number fills in. The desk's Online check-in card says "· from DigiLocker"
(`fromDigilocker` on GET /online-checkin). At the messaging merge: the door's opening answer
says `digilocker`, so Continue with DigiLocker no longer asks the server before the code.
**Proved:** guestDoorBehindTheCode's new D27-247 case (desk list flag, fuller number kept,
masked fills an empty file); guestDigilocker's opening-answer checks off and on; web
online-checkin 79/79; both type checks.
**Left open:** DigiLocker stays off until the partner keys and the lawyer's answers (D27-235).

---

## 2026-10-02 · Google with no script of Google's (OCI-10, D27-239 8.4); 5 Elements takes ID photos (D27-235 2.6); the module is live

Branch `messaging/both-channels-2oct`, from cp6 3336a219.

**Asked for** (the master, from D27-235 and D27-239):
- 8.4: Google's script off the guest's page, with the D27-207 rules kept.
- 2.6: 5EL in the ID-photo workflow and in every note that lists AMR and GLM.
- 8.5: MODULE.md says the module is live.

**Shipped:**
- **OCI-10, fixed.** "Continue with Google" sends the whole tab to Google's own sign-in (OpenID Connect, `response_type=id_token`, a nonce and a state; `googleRedirect.ts`). Google answers at `/g-return` (`pages/GoogleReturn.tsx`, outside the session gate) in the URL fragment.
  - The guest's link, the state and the nonce wait in this tab's sessionStorage, and the link never goes to Google.
  - The return checks the state, takes Google's answer out of the address and posts it with the nonce. The door checks the nonce too.
  - `googleSignIn.ts` is deleted.
  - The button is its own component, so another way in (DigiLocker) sits beside it as one line.
  - New owner step, OWNER-STEPS 2b step 9: the redirect URI `https://pms.fidatohotels.com/g-return`.
- **5EL takes ID photos:** added to the workflow's `HOTELS`, to IMPORT.md part D, to OWNER-STEPS Part 3 (folders and passwords) and to `api/.env.example`.
- MODULE.md says the module is live (adc8e846) and lists `/g-return`.

**Proved:**
- The page's Google tests, 7 of 7. They failed first on the missing module.
- Then each rule was broken on purpose and caught:
  - the state check skipped;
  - the nonce not posted;
  - a script added to a file of this module (a test reads every file).
- The door: 3 nonce refusals failed on the old door; `guestDoor` now 34 of 34.
- The 2.6 test failed on the shipped workflow, then 9 of 9.
- `npx tsc -b` and the API typecheck are clean.

**Left open:**
- The owner's redirect URI. Until it is added, Google refuses with "redirect_uri_mismatch" and the guest uses a code.
- A real Google sign-in can't be tried on this machine.

## 2026-10-01 · The guest's in-stay page: step 0, the desk replies, the hotel's logo (D27-223 to D27-225)

Branch `guest/in-stay-1oct`, from cp6 1dc9c483.

**Asked for** (the master, D27-225; the launch waits for it):
- Step 0 first: the door's kit, so each in-stay feature has its own route file and section file.
- B: two-way messages (D27-224).
- The hotel's logo on the guest's page (D27-223).

**Shipped:**
- **Step 0** (360d110e, reported at once). No behaviour change.
  - `api/src/routes/guestDoorKit.ts` holds the door's helpers.
  - `guestKit.ts` holds the page's.
  - Each feature mounts with one line at the foot of `guestDoor.ts`, and adds one line in `Behind`.
  - MODULE.md rule 8: nobody replaces `app.guest_link_open` again.
- **B, the desk replies:**
  - Migration 173 (written as 172): `guest_desk_replies` and `app.guest_desk_thread`.
  - `guestMessages.ts`:
    - the guest's `GET /:token/messages`;
    - the desk's `POST …/messages/:reservationId/reply`, for DESK_ROLES. A reply marks the stay's unread messages handled. It is refused once the guest has checked out.
  - The guest's section, `MessageTheDesk.tsx`, moved out of GuestPage:
    - their messages, and the replies as "Front desk";
    - read again every 30 s while the page is open, and not while it is hidden;
    - no WhatsApp.
  - The desk's list, on a booking's Guest messages:
    - the replies, with who and when;
    - one reply box, or "Replies stop at check-out".
  - On the property's list, each unread message has "Reply", to its booking.
- **The logo:**
  - Migration 174 (written as 173), `app.guest_logo`: the link's hotel's own logo, else the group's (the voucher's rule; the staff reader needs a person, so the door has its own).
  - `GET /api/guest/:token/logo` (`guestLogo.ts`) answers the picture only:
    - `private, max-age=3600`;
    - a tag per picture, the same for every link to the hotel;
    - a 304 only once the link opens;
    - an SVG is served under a CSP that runs nothing;
    - the one sentence for a dead link or no logo.
  - It is drawn above the hotel's name, before the code too. It is decorative, and nothing is drawn where it does not load.

**Found:** OCI-12. The database guard test asked about an empty stay, so the thread function, broken to take the link alone, still passed. The test now fills the stay first.

**Proved:**
- Every new test was seen failing before its code:
  - B's API, 10;
  - the logo's API, 3;
  - the logo's screen, 1.
- Then each rule was broken on purpose and seen caught:
  - the thread taking the link alone;
  - the thread being the hotel's rather than the stay's (the next guest saw "Changeover:");
  - a reply after check-out;
  - a reply leaving messages unread;
  - no 30 s re-read;
  - a reply box after check-out;
  - no Reply link;
  - the group's logo before the hotel's;
  - a tag answered before the link is asked.
- API: `guestDoor` 31, `guestDoorBehindTheCode` 37, `guestIdPhoto` 29, `roleGate` 66, so 163 of 163.
- Web: online check-in and guest messaging, 70 of 70.
- `npx tsc -b`, the API typecheck and strip-check (175 files) are clean.
- `db/tests/rerun.sh`: all 172 migration files are re-runnable.
- `db/tests/run.sh`: 1,339 of 1,339.

**Seen on screen at 375 px** (fidato_s38 migrated with the master's yes, alone; the copy's servers on 8909/5309):
- The guest's page shows the logo above the hotel's name before the code (160 × 40, at the page's 20 px edge).
- Unlocked with the development code, the guest sent a message. Reception's Guest messages for the booking showed it with the reply box.
- After the reply, the message read "Handled by Test Reception". The guest's page showed "Front desk", the words and the day; the thread's answer carried no name.
- With the booking set to checked out, there was no box, and "Replies stop at check-out" showed.
- On the property's list, a new message had "Reply" to its booking.
- No page scrolled sideways.
- The pane was hidden, so the rest was read from the page, not photographed.
- The test rows, the made-up logo and the link were removed from s38 afterwards.

**Merged:** cp6 5fc3b20a (the one-tap choices, the checklist fold). GuestPage's two new imports were kept side by side. The tiles' test now answers the thread the page asks for. MODULE.md notes the tiles.

**Left open:**
- Renumbered by the master at merge: 172 -> 173, 173 -> 174 (171 dining and 172 table booking went first).
- The master's merge lines: two mounts in guestDoor.ts, one `roleGate.ts` line, one line in `Behind`.
- The master's answer on the three choices, for the owner, who may change them:
  - only check-out refuses a reply;
  - the day only on a reply;
  - the logo shown before the code, cached for an hour.

## 2026-10-01 · A kept ID photo is never replaced (OCI-11, the pre-launch review)

Branch `online-checkin/kept-photo-1oct`, from cp6 7ada2983.

**Asked for** (the master, from the read-only pre-launch review): a replace removed every
stored photo of the stay, a kept one included - see OCI-11. The rule, already decided: a
replace only ever replaces a WAITING photo of the SAME submission; a kept photo is deleted
only by the owner, an administrator or the GM, with a reason.
**Shipped:** `app.guest_id_photo_stored` (167, edited in place: unreleased and re-runnable)
replaces only the guest's own photo of the same waiting submission. The desk's add replaces
nothing (the button after an add reads "Add another photo", and the sentence says only the
keepers can delete it). The desk's list shows a waiting submission's own photo.
**Proved:** `guestIdPhoto` 29 of 29. Seen to fail on the code before the fix: a kept photo
surviving the guest's re-sent details and new photo, surviving a desk add, and the guest's
waiting photo surviving a desk add (3). The list's own fix, seen to fail with the old query
(1). The waiting-photo replace, seen to fail when nothing is ever replaced (1). Web: online
check-in and front desk 124 of 124; `npx tsc -b`, the API typecheck, strip-check (172 files)
clean. `db/tests/rerun.sh`: all 170 migrations re-runnable. `guestDoor` 28,
`guestDoorBehindTheCode` 32, `roleGate` 64, `guards` 45: 169 of 169.
**Not done:** no database-suite file exists for this module (`db/tests/modules/` has none);
the functions are tested through the door and directly in `guestIdPhoto.test.ts`.

## 2026-09-30 · The ID photo: encrypted with the hotel's password, kept in Google Drive, never on this server; the desk adds one at check-in (D27-207 to D27-212)

Branch `online-checkin/verify-photo-30sep`. Stages C and D; A and B are the entry below.

**Asked for** (the owner's D27-207 to D27-212; the master's cards): a guest may upload a photo
of a government photo ID, Aadhaar only masked; it stays a submission the desk checks against
the real ID (D21-8). It is bundled, compressed and encrypted on this server with THAT hotel's
password and stored in Google Drive through a new workflow in the CRS's n8n, from day one:
nothing of it is kept here. The owner must be able to open a bundle on a Windows PC with a
common tool. Optional online, and the desk can add one at check-in. One ID per stay for the
launch, the booking's guest (D27-212). No new dependency (D27-211).
**Shipped:**
- `api/src/aesZip.ts`: the AES-256 zip 7-Zip opens (WinZip AE-2), written and read over
  node:crypto and node:zlib. Per file: a fresh salt, PBKDF2-SHA1 keys, AES-256 in the format's
  own counter mode, HMAC-SHA1 checked constant-time BEFORE anything is decrypted. Reading is
  strict and fails closed. The format's 1,000 rounds are few, so a hotel's password under 20
  characters, or with a symbol in it, counts as not set.
- `api/src/routes/idPhotos.ts`: the checks (JPEG or PNG by the file's own bytes; 4 MB a photo;
  a JPEG's location stripped) and the only three things that touch a photo: `put`, `get`,
  `remove`. The bundle holds the photos and an `about.txt` (hotel, booking, guest, who added
  it), all inside the encryption; the Drive file is named by the row's id alone.
- The guest's door: `GET` and `POST /:token/id-photo`. The link, the knocks and the unlock are
  checked before the body is read; the declared length must be 9 MB or less; the tick is
  required; ten an hour a link; only while the details wait. The row is written `pending`
  first, then Drive, then `stored`; Drive down takes the row back and says "try again
  shortly". A replaced photo is deleted from Drive at once. No route returns a photo.
- The desk: the photo beside a waiting submission, fetched only on "Show the photo", checked
  against the ciphertext's sha256 and decrypted in memory, `no-store`; "Remove the photo" with
  one of three reasons, which the guest's page then says. Once kept (confirmed, set aside, or
  added at the desk): "ID photos kept", for the owner, an administrator and the GM, who alone
  see and delete, with a reason. Every view is a row in `guest_id_photo_views`. A Drive delete
  that failed is recorded and shown with Try again.
- Stage D: `POST /:code/stays/:id/id-photo` (desk roles) and `AddIdPhotoAtDesk`, exported from
  `index.ts` for the master to mount: camera inputs, the masked-Aadhaar sentence, the tick "The
  guest agreed…", the chosen photo shown from the device, never fetched back.
- The guest's page: the owner-approved notice (`idPhotoNotice.ts`, version on every row), the
  Aadhaar rule and the tick before the file button; the photo shrunk to 1600 px on the phone.
- Migration 167 gains `guest_id_photos`, `guest_id_photo_views` and five definer functions,
  each asking `app.guest_unlocked` itself.
- `deploy/n8n/pms-id-photos-crs.json`: store, fetch, delete; only an AES-encrypted zip named by
  a record id is stored; a file is fetched or deleted only from the hotel's own folder.
- `deploy/nginx.conf`: three locations. The upload and the desk's view pass straight through
  (`proxy_request_buffering off`, `proxy_max_temp_file_size 0`) - see Found.
- `OWNER-STEPS.md` Part 3 and `IMPORT.md` part D: folders, passwords, the workflow, and the
  five-step check with a made-up photo, 7-Zip included, that gates switching it on.

**Found:**
- nginx writes a request body, and an answer, of this size to a temporary file by default.
  That would have been the photo, unencrypted, on this server's disk, on the way in and again
  on the way out to the desk. Not visible in any test: the tests never pass through nginx.
- `/api/guest/` is capped at 16k in nginx; the upload needed its own location.
- Windows' own tar is libarchive's bsdtar and reads and writes AES zips: an independent
  implementation on this machine, used both ways in the tests. 7-Zip is not installed here.
- A defect I nearly logged and did not: "the key login asks for a token on every read" (leads).
  Read in firebase-admin's source before writing it down: its credential keeps the token.

**Proved:**
- API, one scratch database, 167 migrations: `guestIdPhoto` 27, `idPhotoWorkflow` 8, `aesZip`
  11, `roleGate` 63, `guards` 45, `guestDoor` 28, `guestDoorBehindTheCode` 32 = 214 of 214.
  Web: online check-in 50 of 50 (`idPhoto.test.tsx` 14). `npx tsc -b`, the API typecheck,
  strip-check (168 files) clean. `db/tests/rerun.sh`: all 167 re-runnable; `run.sh`: 1,296.
- The zip, three ways: a round trip (3 MB and empty files too); bsdtar opens what `seal` writes
  and refuses a wrong password, and `decrypt` opens a file bsdtar encrypted (a 266-byte made-up
  fixture); one bundle with fixed salts pinned by its sha256. The WinZip specification
  publishes no test vectors. The third way, the owner opening one in 7-Zip, is OWNER-STEPS 3f.
- Seen to fail with the fault put back. The zip: a big-endian counter (3), the proof unchecked
  (1), 1,001 rounds (4). The door, eight faults in one run, 12 tests failing between them: the
  tick not asked for; any file taken as a photo; the hash not checked (a swapped bundle opened);
  the desk shown a kept photo; a JPEG's location kept; a database function forgetting the
  unlock; a replaced photo left in Drive; a failed store leaving its row. The workflow: any
  folder accepted (1), a plain file stored (1). The screens: no tick needed (1), the photo
  fetched on opening the desk's screen (1).
- **Screens opened** on `fidato_s38` with a stand-in for the workflow that kept bundles in
  memory (API 8909, web 5309; read as text, the pane gives no screenshot while hidden). At
  375 px: the photo section appears once the details are sent; the notice, with the hotel's
  number, comes before the two file buttons (302 x 48); Send is off until a photo and the
  tick; no sideways scroll. A made-up card drawn in the page was sent: what reached the
  stand-in was one 15.8 KB file named by the row's id, starting "PK". Reception saw "ID photo:
  front, sent …", nothing fetched until Show, then the picture at 1600 x 1067; after Confirm,
  no kept list for reception. The owner saw "ID photos kept", deleted it with a reason; the
  stand-in deleted its file; the row says who and why; the guest's page says "The hotel
  removed your ID photo."
**Not proved here, and it matters:**
- The workflow's Drive steps (the upload node and three HTTP calls) have never run. They
  cannot on this machine.
- No bundle has been opened in 7-Zip itself. bsdtar stands in for it here.
- `AddIdPhotoAtDesk` has not been opened in a screen: nothing mounts it yet (its route and its
  component are tested).
- nginx's new locations are untested: there is no nginx on this machine.
  All four are the owner's five-step check on the server (3f), which gates the upload.
**Left open:** OCI-10 (Google's script on the page). A PNG is stored as sent: only a JPEG's
location is stripped (a phone's camera makes JPEGs). A JPEG that skipped the page's shrinking
loses its rotation note with its location, and may show sideways at the desk. A guest's
photo is visible to reception only while the details wait; if the desk never confirms or sets
them aside, it stays visible to reception.
**Commits:** f3dbe2dc (the zip), d9ac8125 (the door and the table), 19d2b0b1 (the workflow),
2a9516f3 (nginx), the screens and the owner's steps after them, and this entry's own.

## 2026-09-30 · Three ways to prove it is you: the code by email, Continue with Google; nothing sent on opening (D27-207, D27-210)

Branch `online-checkin/verify-photo-30sep`. Stages A and B of four; the ID photo (C) and
the desk adding one (D) have their own entry when built.

**Asked for** (the owner's D27-207, D27-210; the master's card): the guest chooses how to
prove it is them - a code on WhatsApp as before, a code to the email on the booking, or
Continue with Google where the account's verified email is the booking's. Nothing is sent
until they choose. No account, no session, no guest role: rule 1 stands.
**Shipped, A:** migration 167, all new functions. `POST /:token/code` reads only
`{ by: "whatsapp" | "email" }`; `app.guest_email_code_make` issues the same kind of code (hash
only, ten minutes, five wrong answers, one live code a link) to the stay's email, and
`guest_code_answer` opens it unchanged. The answer shows the address masked ("a…@example.com");
a room card shows none of it (D21-14). The page shows one button per way the booking has,
"Ask the desk" with neither, and sends nothing on opening: the auto-send and its ten-minute
bookkeeping are deleted. `pms-send-crs.json` has the code's email. The cannot-send sentence no
longer names WhatsApp.
**Shipped, B:** `POST /:token/google`. Google's signed answer is checked with
google-auth-library against Google's published keys (signature, `aud` = `GOOGLE_CLIENT_ID`,
`iss`, `exp`), then here: address verified, under ten minutes old. `app.guest_google_answer`
compares the address with the stay's, letter case aside, and records the same unlock. Every
refusal is one sentence; with no client id the route answers like an unknown link and the
button is not drawn. No Firebase user is made. Google's script is fetched only when the guest
presses "Continue with Google" (`googleSignIn.ts`); Google then draws its own button, so it is
two presses. `OWNER-STEPS.md` (new): the Google client ID, and re-importing the workflow.
**Found:** `roleGate.test.ts` pins the person-less write routes by name: the new route failed
it until it was added to the list (MEMORY 351's rule, for a door). OCI-10: Google's script
on the guest's page, accepted for the launch, with the no-script redirect written down.
**Proved:** API, one scratch database, 167 migrations: `guestDoor` 28, `guestDoorBehindTheCode`
32, `guards` 45, `roleGate` 63, `workflows` 24, `sending` 14. Web: online check-in 34/34;
`npx tsc -b`, the API typecheck and strip-check clean. `db/tests/rerun.sh`: all 167
re-runnable; `db/tests/run.sh`: 1,296 assertions. Seen to fail with the fault put back: the
old door (4: the email send, no email, the masked hint, the room card's email); the old
workflow file (1); a code sent on opening (4 web) and email always offered (1 web); `email_verified`,
the age check and the database's comparison each removed (exactly those 3); Google's script
fetched on opening (1 web), offered with no email (1 web). The signature, `aud`, `iss`, `exp`
and unsigned cases are the library's own checks: they pass against a key made in the test,
and the library was not broken to watch them fail.
**Screens opened** at 375 px (`fidato_s38` at 167, API 8909, web 5309, read as text - the
pane would not give a screenshot): a booking's link shows three buttons of 302 x 44, no
sideways scroll, "We send six digits on WhatsApp to the number on the booking, ending 0011,
or by email to a…@example.com."; opening sent nothing (one GET); "Send the code by email"
made one POST and said where; the code opened the booking ("Verified on this phone"); with
neither a number nor an email, the one sentence and no box. Continue with Google was seen
drawn and was NOT pressed: the client id was made up, and nothing was asked of Google.
**Not proved here:** a real Google sign-in (the owner's client ID, a real phone) and a real
email (the owner's workflow).
**Left open:** OCI-10. Stages C and D.
**Commits:** 328c0ff4 (A), 6dab7241 (B), and this entry's own.

## 2026-09-30 · The check-in code goes through the CRS's workflow (D27-186)

Branch `connections/crs-only-30sep`; the whole account is guest messages' CHANGELOG, same
date. Here: no code of this service changed. The code (`guest-link-code`) now leaves through
`deploy/n8n/pms-send-crs.json` as the `guest_page_code` template, the six digits in the body
and in the copy button, and `canSendCodes` is true with the CRS's two settings and the number
alone. `guestDoor.test.ts` and `guestDoorBehindTheCode.test.ts` stand in for that one workflow
(12/12 and 31/31).

## 2026-09-29 · The code straight to the booking's phone; a day unlocked; Form III and requests from the guest; a development-only code on screen (D27-105, D27-169)

**Asked for** (the master's card, D27-168; the owner's D27-105, D27-169):
opening the link sends the code to the phone on the booking, showing only
its last digits; no phone: "Ask the desk"; the missing fields - arrival time,
special requests, nationality, Form III for foreign guests; a verified phone
unlocked for a day, not an hour in one tab; a development-only switch showing
the code on screen that can never reach the live build. Branch
`messaging/senders-29sep`.

**Shipped:**
- Migration **158** (was 162 until the merge):
  `app.guest_code_make(text)` replaces the two-argument one - no number is
  typed; a stay with no mobile answers a row with no code and issues none.
  The unlock lives 24 hours. `guest_detail_submissions` gains the arrival
  time, requests (500 characters), nationality and Form III's person and
  visit, with 147's gender and purpose lists; `app.guest_details_submit`
  takes them, same signature.
- The door (`api/src/routes/guestDoor.ts`): `POST /code` reads no body and
  says where the code went - "ending 0011", or on a room card "the phone on
  the booking" (D21-14); "Ask the desk" with no number; "Five codes … use the
  latest one" past five an hour. `GUEST_CODE_ON_SCREEN=1` hands the code
  back, sent to nobody, only beside `ALLOW_DEV_AUTH` (refused under
  production by env.ts). The details route checks the new fields; the desk's
  Confirm writes nationality to the guest, the arrival time and "Guest asked
  online: …" (added to the notes) to the booking, the person to
  `guest_documents` and the visit to `form_iii_stays`, a blank field changing
  nothing; the waiting list carries it (`more`).
- `scripts/check-no-dev-login.mjs` refuses `devCode` in a build.
- The page: the code asks for itself on opening, once per ten minutes
  (`codeAskedRecently`), with "Send a new code"; the unlock in localStorage;
  nationality (Indian / another country / not said - not said sends nothing,
  so a nationality on file is never overwritten); Form III only for another
  country, and dropped if the guest then says Indian. The desk's card names
  each field (`formIII.ts`, one list of words for both).

**Proved:** web online-checkin 30/30 and `devCodeNeverShips.test.ts` 2/2;
guards seen to fail with their fix taken out: the page asking by itself, the
ten-minute guard, the unlock surviving the tab, Form III dropped for an
Indian, the development code drawn, the desk's new lines, the build check's
`devCode`. Type checks clean (web and API).

**Opened, 29 September evening** (fidato_s35 at 162, the master ran it; the
app's own browser pane): the guest page at 390 px - the code asked for by
itself ("ending 0011"), the development code shown, the code typed, the
booking opened, the unlock in localStorage and a new tab still unlocked, a
foreign guest's form sent; a booking with no number; the desk at desktop as
Reception - the waiting card with every field, and Confirm, whose writes were
read back from the database (notes, arrival time, nationality, the person,
the Form III visit).

**Found by opening it (OCI-8, OCI-9):** a failed or refused send still
counted as "asked", so the page said a code had been sent; a booking with no
number still drew the code box. Both fixed, each with a test seen to fail.

**The API suite (29 September night, merged with cp6, the master's go):**
`guestDoor` 12/12, `guestDoorBehindTheCode` 31/31 - the code to the booking's
own number whatever is posted, no number issues nothing, the dev switch's
live code only when told, five an hour then a sentence, the room card's
words, 24 hours, the desk's writes. Migration 162 replays over itself.

**Left open:**
- `migrationNumbers` fails in this copy on the gap 157-161 until the master
  renumbers 162 at merge. `guestDoor.test.ts` and `guestDoorBehindTheCode.test.ts`
  carry the new server cases (the booking's own number whatever is posted,
  no number issues nothing, the dev switch's live code, five an hour, the
  room card's words, 24 hours, the confirm's writes) and wait for it.
- "New booking insists on a mobile number for online check-in" is the
  one-page lane's.

---

## 2026-09-29 · Fix round F (QA leftovers, D27-149), part C: GP-2 and FI-16 checked after round A

**Checked, nothing changed:** the guest's page reads round A's `BillPrint`, so its interim bill now prints the exact total (D27-126): Total ₹7,084.69, Paid ₹10.00, Outstanding ₹7,074.69, no round-off line (FH-2608-4858, 375 wide). The place prints once: "Akkalkot, Solapur District, Maharashtra 413216 · GSTIN …" (FI-16).

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149): the guest's page says Arrived, Change has a Cancel, Confirm says so (QA GP-3, GP-4, GP-6)

**Asked for:** QA GP-3, GP-4, GP-6. Branch `fix/leftovers-28sep`, copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:** `GuestPage.tsx`: the top card reads "Arrived" once the stay is checked in or out (GP-3); "Change what I sent" has a Cancel back to what was sent (GP-4). `Desk.tsx`: "Confirm against the ID" says "Confirmed" with the guest's name (GP-6). Wording only, no test.
**Proved:** web `onlineCheckin.test.tsx` 25 passed. On screen: a link for FH-2608-4858 (the code went to a local receiver on 127.0.0.1:8899, nothing left the machine) read "Arrived Tuesday, 25 August 2026"; Change then Cancel went back to "Aadhaar ending 0123"; as Reception, Confirm showed "Confirmed - Tanvi Bhide".
**Left open:** GP-2 (Total ₹7,085.00 against Outstanding ₹7,074.69, still on cp6) waits for round A (FI-9, D27-126). GP-5 (the bell) is a core change, asked.

---

## 2026-09-25 · Room cards: the QR code, four to a page; the check-in's line here (D21-62, D21-95, D25-1 to D25-4)

**Asked for:** the master, 25 September - finish the room cards as the brief
and D21-62 describe: a printable sheet per hotel (hotel, room number, the
card's QR), made on the desk screen only, with `qrcode` kept out of the guest
page's bundle; reprinting kills the old card; the link read from the server's
settings. Ask the owner what the brief leaves open. Branch
`online-checkin/room-cards-25sep`.

**The owner's answers in this chat (recorded by the master as D25-1 to D25-4)**
- Who prints: **as built** - owner, admin, GM, hotel manager, reception.
- **Four cards to an A4 page** (about 9 x 13 cm, the QR about 6 cm).
- **The QR only** - no link as text on the card.
- **The link from the check-in flow: build it here** - only when this
  booking's details wait, opening Online check-in **in a new tab**.

**Shipped**
- `pages/Desk.tsx`, the card sheet: each card the hotel's name (a dash if
  not loaded), "Room N", the QR of that card's link, "Scan to check in." -
  the link as text is gone. `qrcode` is loaded with `import()` on this sheet
  only, so the build puts it in its own chunk. Print stays off until the QR
  codes are drawn (the old cards are already dead); if they cannot be drawn
  the sheet says so, with Try again. On paper: four to a page, white, no
  screen padding.
- `WaitingDetailsLink.tsx`, exported from the front door: "This guest sent
  their ID details online - check them on Online check-in", in a new tab,
  only for THIS booking's waiting details and only for `DESK_ROLES` (anybody
  else: nothing drawn, nothing asked). Drawn in the check-in's ID step by two
  lines in front desk's `CheckInFlow.tsx` (the master agreed; front desk's
  CHANGELOG has its line).
- No server change and no migration: the link is still `linkFor()`, the
  server's `CORS_ORIGIN` (D21-60), and a reprint still revokes the old card
  in the same transaction as the new one (121's one-live-card index).

**Found** - OCI-6 (the sheet printed 2, 4, 4, 4, 4 and a blank page) and
OCI-7 (a "not this booking" test that could not fail), both in `DEFECTS.md`.
And for the master: the service worker precaches every JS file, so a guest's
phone downloads the QR chunk (never runs it) - `vite.config.ts` is theirs.

**Proved**
- `onlineCheckin.test.tsx`: "prints each room's card with a QR code of
  exactly that card's link" - the picture on the sheet read back module by
  module and held against the QR of that card's link and of its neighbour's
  (fails when the sheet encodes the room number instead); "keeps Print off,
  and says so, when the QR codes cannot be drawn" (fails with Print not held
  back); "points the check-in to Online check-in only when this booking's
  details wait" (fails when any booking's details show it); the non-desk role
  test now covers the line too (fails with the role gate removed).
- `front-desk/earlyCheckIn.test.tsx`: the ID step draws the line (fails with
  the line taken out of the check-in).
- `api/test/guestDoorBehindTheCode.test.ts`, "stops the old card the moment
  the desk prints a new one (D21-16)": 6 of 6 card tests pass; with the
  revoke removed from `newCards` the reprint is refused (500, the one live
  card index) and the test fails.
- On screen, this copy's own database `fidato_s9`, API 8825, web 5225, as
  Reception: 18 rooms' cards drawn; each QR matched to its own room's link
  from the server's answer; the first print's room 201 card answers 404
  after a reprint, the new one opens as room 201 with the hotel only; the
  QR library fetched only when the sheet is drawn. Screens in
  `.local/screenshots/2026-09-25-room-cards/`.
- The gates, on the tree with `cp6` merged in (`773f980`), by exit code:
  web types 0 · server types 0 · `npm test` **665 of 665**, 71 files, 0 ·
  `cd api; npm test` 93 of 94 files, 1,302 passed, exit 1 - the one file,
  `stores/stockGrants.test.ts`, lost its database connection in setup
  ("Connection terminated due to connection timeout", six sessions on one
  Postgres) and skipped its 161; run alone, **161 of 161**, 0 ·
  `bash db/tests/run.sh` **1,154 assertions**, 0 · `bash db/tests/rerun.sh`
  **all 138 migrations re-runnable**, 0 · `npm run build` 0, "no test sign-in
  in dist": `qrcode` only in `browser-BjcGmAWY.js` (25.7 kB), the main
  `index-*.js` has none of its strings and reaches it only by `import()`,
  `index.html` does not preload it.
- cp6 moved on during those runs; merged again (`c02761f`, front desk's
  CHANGELOG conflict resolved, both entries kept). On that tree: web types 0,
  server types 0, `npx vitest run src/modules/online-checkin
  src/modules/front-desk src/test` **94 of 94**, 13 files, 0 - after
  "keeps Print off" was given 5 seconds to see the failed import (it timed
  out at the 1-second default on the loaded machine, still loading).

**Left open** - the service worker's precache of the QR chunk (the
master's); the ID photo (D21-11), as before.

**Commits:** `e7f5a3a`, `9a30c90`, `530c25a`, `e802007`, `dc7beda`, and the
merges of `cp6`.

## 2026-09-24 · The guest sees what they sent the desk (D24-17)

**Asked for:** the owner's D24-17, through the front desk follow-ups session
(branch `front-desk/follow-ups-24sep`): under "Message the front desk", the
guest's own messages, each Sent or Handled, no staff names, no time beyond
the day; only their own booking's, through the proven-code door; nothing
they typed drawn as HTML.

**Shipped** - `pages/GuestPage.tsx`, `MessageTheDesk` only: it reads the
door's existing `GET /api/guest/:token/requests` (this stay's requests, with
this tab's unlock - the same read and cache entry as the spa and laundry
list) and lists the `desk` ones: the words as a text node, the day
(`dateShort`), and a pill, Sent while open, Handled once the desk marks it.
Sending refreshes the list. No server change: the door already answered
kind, words, status and the day, and nobody's name.

**Proved** - `onlineCheckin.test.tsx`, "lists the messages they sent, each
Sent or Handled, the day only, none drawn as HTML" (fails on the old page:
the words are never shown); `api/test/guestDoorBehindTheCode.test.ts`, the
handled message comes back to the guest as `done` with exactly `createdAt,
kind, status, wanted, what`. On screen, phone and desktop:
`.local/screenshots/2026-09-24-follow-ups/04-guest-page-messages-sent-and-handled-*.png`
("Could the <b>AC</b> be looked at?" printed as typed, Sent; "Two more
towels, please." Handled).

---

## 2026-09-24 · "Message the front desk" (D23-14)

**Asked for:** the owner's D23-14 - one box on the guest's own page; the
guest types anything; it lands in that booking's Guest messages at the desk
with an unread count, and the desk marks it handled (who and when kept). The
guest writes only through a definer function behind the proven code, with
length and rate limits, and nothing a guest types is drawn as HTML. Started
by a helper on `online-checkin/message-the-desk` (stopped mid-task, 23
September), finished by the front desk and guests session on
`front-desk/finish-24sep`.

**Shipped**
- Migration **132** (`132_a_message_to_the_desk.sql`; the master settles the
  number): a third kind of guest request, `desk`, in 121's `guest_requests`,
  written by the same `app.guest_request_make` behind `app.guest_unlocked` -
  the same signature and return, its body only (MEMORY 317). `desk` needs no
  module switched on; spa and laundry still do.
- The door: `POST /api/guest/:token/requests` with kind `desk`; the same 500
  characters and ten open at once for the stay (shared with spa and laundry
  requests), and the door's 30 opens a minute. **The owner, 24 September:
  these limits as built.** The desk's `GET /api/hotels/:code/online-checkin/
  messages` (one booking's, handled ones too; or every booking's unread);
  handled through the existing `POST .../online-checkin/requests/:id` with
  `done`, which keeps who and when. The desk's Online check-in screen no
  longer lists these as spa or laundry requests.
- The guest's page: "Message the front desk", always behind the code.
- `MessagesToTheDesk.tsx`, drawn inside Guest messages (the front door
  exports it): the messages, "N unread", "Mark handled", "Handled by <name>,
  <when>". Only `DESK_ROLES` see it or ask for it.
- **The owner, 24 September: Guest messages in reception's menu** - it was in
  no menu reception had, so nothing would have told the desk a message came.

**Proved**
- `api/test/guestDoorBehindTheCode.test.ts`, "a message to the front desk
  (D23-14)" (4) and the unlock test's new line: a wrong code is refused (401,
  no unlock) and neither the link alone nor an unlock nobody was given can
  write (404, nothing kept); this phone's unlock on another booking's link is
  refused at the door and by `app.guest_request_make` called directly
  (MEMORY 318), and a booking id in the body is not read; it waits unread,
  the desk marks it handled under its name, housekeeping is refused the list;
  the eleventh open is refused. In the targeted run: 8 files, 145 tests,
  exit 0.
- `onlineCheckin.test.tsx`: the box sends `{kind: "desk", what}` with this
  tab's unlock; `<img src=x onerror=alert(1)>` is shown as text and no `img`
  exists; a role that is not the desk's gets nothing and asks nothing.
- On screen, in this copy's own database (`fidato_s2`, API 8813, web 5213),
  `.local/screenshots/2026-09-24-front-desk/`: `07-guest-page-message-*` (a
  phone, sent), `08-desk-*` (reception: "2 unread", the guest's `<b>` shown as
  text), `09-desk-marked-handled-*` ("Handled by Test Reception, 24 Sep 2026,
  12:51 PM", "1 unread"). The code was planted in `fidato_s2` and answered
  through the real verify route, because nothing can send one here.

**Left open** - the guest sees "Sent" but not their past messages or
whether they were handled; nothing tells the desk outside Guest messages (no
notification, no line on the stay panel - the owner chose the menu entry).

**Commits:** `0955076` (the helper's), merged in `e938205`; numbered 132 in
`1ce2d3f`; the menu entry `252658c`; branch `front-desk/finish-24sep`.

---

## 2026-09-21 (evening) · the guest's bill, on finance's one definition

**Asked for:** the master, once `app.stay_bill` was on `cp6` (migration 123):
build the guest's bill on it, the D21-6 way — refused with the link alone,
refused before the code, works after — and show the same figures the desk's
print shows. Pick the title and say so.

**Shipped**
- Migration **124** (`124_the_guests_bill.sql`, settled at merge):
  `app.guest_bill(token_hash, unlock_hash)` — finance's `app.stay_bill` for
  the one stay `app.guest_unlocked` answers, and nothing else. No arithmetic.
- `GET /api/guest/:token/bill` in the door, behind `openedHere`.
- The page: "Your bill so far", drawn by finance's own `BillPrint` from the
  front door, titled **"Interim bill"** — an unnumbered bill before
  check-out, which a guest reading "Tax Invoice" would take for the final
  one — and "Pay at the desk before you leave".

**Found**
- **OCI-5** — breaking `app.guest_bill` to take the link alone left all 34
  door tests green: the door asks for the unlock first, so no test ever
  reached a function behind the code without one. True of all five such
  functions. Each is now asked directly in the database.
- The demo's 5 Elements row carries GSTIN `27AAAAA0000A1Z5` in `hotels` — the
  printed bill shows what the database holds, which is right; the value is
  the demo's, not code's.

**Proved** — in `D:\fidato-guests`, nothing pushed
- **The full gates, by exit code:** `npx tsc -b --force` 0 · server types 0 ·
  `npx vitest run` **564 of 564**, 61 files, 0 · `cd api; npm test`
  **1,268 of 1,268**, 80 files, 0 · `bash db/tests/run.sh` **965
  assertions**, 0 · `bash db/tests/rerun.sh` **all 124 migrations
  re-runnable**, 0 · `npm run build` 0, "no test sign-in in dist".
- **Guards seen to refuse:** `guest_bill` taking the link alone (the new
  database-level test); `guest_details_submit` taking the link alone (the
  same test, run on its own); the page's bill titled "Tax Invoice"; the page
  asking for the bill without this tab's unlock.
- **On the screen**, at 375px, against this copy's API with a stand-in sender
  (D21-29): a code to the booking's whole number, Verified, and the bill —
  Room 202 · 1 night ₹1,800.00, CGST 2.5% ₹45.00, SGST 2.5% ₹45.00, Total
  ₹1,890.00, Outstanding ₹1,890.00. Nothing wider than the screen (359 of
  375px). The guest's `/bill` and the desk's `/stays/:id/bill` for the same
  stay: the same JSON.

**Left open** — the QR code (after the master installs `qrcode`); the link
from the check-in flow (front desk's file). The claim stays held for the QR.

## 2026-09-21 (later) · the master's answers, taken in

**Asked for:** the master, after merging this branch into `cp6` (`b7fc99b`):
take `cp6`, cite the owner's answer on the unlock, and keep the claim for the
bill and the QR code.

**Shipped** — `git merge cp6` (to `d6cef4a`, where the master moved the menu
entry to Front desk and reception's menu, D21-89, and removed the Coming soon
page). Migration 121's comment on the unlock cites D21-92 instead of calling
the hour a placeholder — a comment only; nothing it does changed. `MODULE.md`:
the screens table and the waiting list say what is answered and what is not;
`pages/Desk.tsx`'s comment says the QR library is approved (D21-95) and waits
on the master's install.

**Left open** — finance's one definition of a bill (the master's, next); the
QR code (after the master installs `qrcode`); the link from the check-in flow
(front desk's file, claimed by another chat). The claim stays held.

**Proved** — see the commit message for the gates run on this change.

## 2026-09-21 · behind the code: the unlock, room cards, details, requests

**Asked for:** the master, 21 September, on the owner's answers of that day
(D21-6 to D21-19, D21-25, D21-29, D21-59 to D21-63, D21-72, D21-75): the half
behind the six digits, in the brief's order — the two open faults, the
per-phone unlock before anything else, the fixed room cards, the details as a
submission the desk confirms, the bill, spa and laundry requests. Not the ID
photo.

**Shipped** — migration 121 (numbered at merge), `api/src/routes/guestDoor.ts`,
and this folder
- **D21-25** — the door says on opening whether a code can be sent, and the
  page offers nothing when it cannot, in the door's own sentence. A knock too
  many gets exactly the right number's answer.
- **D21-6** — `verify` hands back an unlock for THIS phone, kept for the open
  tab and sent as `Authorization: Guest …`; stored as a hash against the link
  and the stay, for an hour. Every function behind the code takes both hashes.
- **D21-7, D21-14 to D21-16, D21-62** — one fixed card per room. It finds
  whoever is checked in there now; before the code it shows the hotel and the
  room only; an empty room says "This opens once you're checked in"; printing
  a new card kills the old one at once. The desk prints one room or every
  room, on a sheet shown once.
- **D21-8, D21-17 to D21-19** — the details are a submission: ID type and
  number, address, and for a passport its expiry and the visa. They reach
  `guest_documents` only when a clerk presses Confirm against the ID, under
  the clerk's name. Aadhaar is stored whole; every screen shows the last four.
- **D21-9, D21-63** — spa and laundry requests, only where the hotel has the
  module on; the desk books them on the spa's and laundry's own screens.
- **D21-61** — the privacy notice has its place before the first question, and
  shows nothing until the advisor approves its words.
- **The desk's screen** at `/h/:code/online-checkin` — waiting details,
  requests, room cards. No menu entry yet (the master's; `MODULE.md`).

**Found**
- **OCI-2** — the door handed the sender the masked "…0011" as the recipient:
  once WhatsApp was connected, every code would have gone to nobody.
- **OCI-3** — a line that was down read as a dead link, and sent the guest to
  the desk for a new one.
- **OCI-4** — the unlock's own header was blocked by the browser's CORS
  preflight the moment the code was right. Every test passed; opening the page
  found it.
- **Replaying the migrations broke.** 121 first changed the return type of
  114's `guest_code_issue`; every deploy replays from 001, so the second run
  stopped at 114 with "cannot change return type of existing function". The
  extended function has its own name now and 114's is dropped each run. For
  the root MEMORY: a migration must never change the return type of a
  function an earlier one makes.
- **A property reset would have stopped at four of this lane's tables.**
  `guest_link_codes`, `guest_unlocks`, `guest_detail_submissions` and
  `guest_requests` pointed at `reservations` with no cascade, and
  `api/scripts/reset-property.ts` does not clear them. Caught by the master's
  own guard (`api/test/resetOrder.test.ts`, "leaves nothing behind") in the
  full API run — not by this lane's tests. Each now goes with its booking
  (`on delete cascade`); the one on `guest_link_codes` is a named constraint
  dropped and made again each run, because a column added `if not exists`
  keeps whatever foreign key it was first made with.
- **The demo's room 201 holds two checked-in stays** — the guest due out,
  still checked in, and the arrival. The card finds the arrival (the latest
  assignment), with the tie broken. Front desk's data; not changed.
- **The guest's tab said "· Fidato"** (D21-27): the shared title helper adds
  the group's name for nobody signed in. The page sets its own title; the HTML
  shell's "Fidato PMS" is the master's.

**Proved** — in `D:\fidato-guests`, on `online-checkin/guest-page`, nothing
pushed
- **The full gates, run here, judged by exit code:** `npx tsc -b --force`
  exit 0 · server types exit 0 · `npx vitest run` **520 of 520**, 54 files,
  exit 0 · `cd api; npm test` **1,230 of 1,230**, 77 files, exit 0 (32 of
  them the door's) · `bash db/tests/run.sh` **951 assertions**, exit 0 ·
  `bash db/tests/rerun.sh` **all 121 migrations re-runnable**, exit 0 ·
  `npm run build` exit 0, "no test sign-in in dist". The first full runs
  were red twice, and both were right: an exported helper nobody else called
  (`repositories.test.ts`), and the reset guard above.
- **Guards seen to refuse, each with its fault put back:**
  - the server — the link alone opening anything behind the code (4 tests
    failed); an unlock not tied to its stay; a room card handing back the stay
    before the code; details reaching `guest_documents` unchecked; a whole
    Aadhaar leaving for a screen; the masked number sent to (2 tests); the
    rate-limited answer's old shape. One break did NOT show at first — a room
    card's name leaked by the database but not emitted by the door — because
    it was not a real leak from outside; the realistic one (the database
    handing back the booking) was caught.
  - the screen — the unlock in localStorage; the unlock not sent; a code
    offered when none can be sent; the privacy notice after the questions; a
    line that is down shown as a dead link.
- **On the screen**, against this copy's API and database, with a stand-in
  sender on this laptop (D21-29): a room card at 375px (hotel and room only);
  an empty room's sentence; a booking's link; the code received by the
  stand-in at the booking's whole number; Verified on this phone; an Aadhaar
  sent and shown back as its last four; the submission waiting and
  `guest_documents` untouched; the desk seeing "…0123", pressing Confirm, and
  `guest_documents` written under `desk@fidato.in`; a reprinted card, and the
  old one answering 404.

**Left open**
- **The bill (D21-10)** — waits on finance's one definition of a bill.
- **The ID photo (D21-11)** — waits on the owner's rule.
- **The menu entry, the QR code, the privacy words, the HTML shell's title** —
  `MODULE.md`, "Waiting on the master".
- The unlock lasts an hour — the owner's number to change if they want.

## 2026-09-19 · the guest's own page, as far as the six digits

**Asked for:** the master, 19 September — the guest page lane
(`docs/briefs/guest-page.md`), on the owner's D18-9 to D18-13. The door
itself (`api/src/routes/guestDoor.ts`, migration 114) was already built and
audited; this is the screen in front of it.

**Shipped** — all inside `src/modules/online-checkin/`
- `pages/GuestPage.tsx` — `/g/:token` at 375px: the hotel, the guest's own
  name, their dates and reference, and the last four digits of the number the
  booking carries. Then the number, and the six digits. Nothing else is shown
  and nothing else is fetched.
- `data/guestPage.ts` — the three calls the door answers, and no fourth. The
  token is passed on each call and kept nowhere.
- `routes.tsx` — the address is exported as `publicRoutes`, SEPARATELY, so
  `App.tsx` can mount it outside `RequireSession`. **It is not mounted yet:
  that line is the master's** (MODULE.md, "Waiting on the master").
- `onlineCheckin.test.tsx` — seven tests, three of them the guards below.
- `MODULE.md` rewritten for a service that is now partly built; `DEFECTS.md`
  carries OCI-1.

**Found**
- **OCI-1, fixed** — the guest was shown "Request failed (503)." where the
  door had written them a sentence telling them what to do instead. Found by
  opening the screen against this copy's own API, not by a test. Full entry in
  `DEFECTS.md`; the root cause is in `src/lib/api.ts` and is the master's
  (MODULE.md item 3).
- **`ApiError` has two shapes.** Its optional `body` survives in the dev
  server and is dropped by the transform under vitest — measured both ways,
  19 September. A screen reading `error.body` cannot be tested here with a
  real `ApiError`, which is why the OCI-1 guard builds the object the browser
  actually hands over. For the master (MODULE.md item 4).

**Proved** — in `D:\fidato-guests`, on `online-checkin/guest-page`
All four run here, on this machine, and nothing was pushed (the owner,
19 September). Judged by exit code:
- `npx tsc -b --force` — exit 0.
- `npx vitest run src/modules/online-checkin src/test` — 3 files, **12
  tests passed**, exit 0.
- `cd api; npm test -- guestDoor` — 1 file, **10 tests passed**, exit 0.
- `bash db/tests/run.sh` — **938 assertions passed**, exit 0.
- **Guards, each seen to refuse** (the whole point, per the brief):
  1. *asks the server for nothing else* — with a `GET …/bill` added to the
     page before the code is answered, it failed; the assertion is the exact
     list of calls.
  2. *a wrong number and a right one look the same* — with the screen
     recognising a number ending in the four digits the hint showed, it
     failed. The first version of this test used two numbers that BOTH missed
     the hint, so it passed with the tell in; that hole is closed and named in
     the test.
  3. *the door's refusal, not its status code* — with the OCI-1 fix removed,
     it failed.
- **On the screen**, at 375px, against this copy's API and database: the
  booking; a link that does not exist reading "This link is not usable. Ask
  the desk for a new one." and nothing else; the send refused while n8n is off,
  in the door's words; a wrong code refused in the door's words; and — with a
  code issued straight into the database — **Verified**.

**Left open**
- Everything behind the code: the bill, the check-in details and the ID photo,
  the spa and laundry requests. Blocked on the master's mount line and a
  migration number.
- **The spa and laundry front doors export no function a guest request could
  call** — only their HTTP mounts and role lists, and those need a staff
  session. So "a spa or laundry request" (brief, item 3) needs a decision
  before it is built: recorded as a question, not guessed at.
- The Coming soon page and its menu entry are untouched, so the menu tests
  are untouched.

## 2026-09-16 · a folder and a Coming soon page

**Asked for:** the owner, 16 September — "a HMS with all the requested services
which are currently missing in the current system". Asked how, they chose a
folder and a Coming soon page for every missing service, one Coming soon
section for the owner, admins and general managers, on a branch after the
service-folder move.

**Shipped** — this folder: `MODULE.md`, this file, `DEFECTS.md`, `index.ts`
(an empty front door), `nav.ts` (one entry in the Coming soon section),
`routes.tsx` (`/coming-soon/online-checkin`, guarded), `pages/OnlineCheckin.tsx` (the shared
Coming soon page with this service's words). No server code, no table.

**Proved:** in the root `CHANGELOG.md`, 2026-09-16 — the gates and the
screens opened.

**Left open:** everything the page lists under "What it needs before it can
be built".
