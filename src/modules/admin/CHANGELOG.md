# Changelog — administration

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits — and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`.

---

## 2026-12-23 · Three password rules (lane passwords-47, D23D-3 to D23D-5, no migration, for release 47)

**Asked for:** the owner's answers of 23 December: whoever sets their own password goes to the sign-in page (ADM-26); a first password typed for a user ID is temporary; the longer password is asked for by the server.

**Shipped**
- **Your own password ends in the sign-in page**: "Your password is set. Sign in with it." From "Set your own password", "Set a longer password", Change my password, and one's own card on People and the property page (`useSignInAgain`). The server says `signedOut` when it was the caller's own and this sign-in's; a Google sign-in is another account and goes on. Somebody else's leaves you signed in.
- **The first password with a user ID is temporary** (`POST /api/admin/staff`), as a reset is. With an email only it is not, as a reset is not. Nobody already added is touched. The Add boxes say "They choose their own when they sign in."
- **A longer password that is due is refused by the server too**, by the same function as a temporary one (`signInRefusal`), with the same few routes open.
- Held offline work: kept at sign-out as before, and now also when the sending finds the sign-in ended (401), where it was marked refused (`src/lib/offline.ts`).

**Found**
- ADM-27: somebody taken off a manager's role was asked for 8 characters while 10 was owed, for ever. Fixed.
- Dozens of server test files add a GM by SQL, which leaves "long password" unknown, so the new refusal stopped them. `api/scripts/with-test-db.sh` marks its scratch people as having a long one.

**Proved:** 9 server and 9 web tests seen failing on the old code first; then a real sign-in in a browser against Firebase's own emulator on this PC, through every door above.

**Left open:** the mobile app (its box cannot send the current password and has no Sign out). See the lane's report.

---

## 2026-12-22 · The 18 December audit's five low points (lane audit-low, migration 352, for release 46)

**Asked for:** the owner's "fix all the findings as recommended" on `docs/audits/2026-12-18-owasp-security-audit.md`: the smaller points left after release 45.

**Shipped**
- **A temporary password is refused by the server** (`api/src/modules/admin/twoStep.ts`, `signInRefusal`, was `twoStepRefusal`; asked by `server.ts` for every person's request). While `staff.password_temporary` stands: `GET /api/hotels`, `GET /api/me/password`, the two-step routes and `POST /api/admin/staff/<own id>/password`, nothing else; 403 with `passwordDue`. A manager setting one stops a signed-in person at their next request. Web: `src/lib/api.ts` says so (`PASSWORD_DUE`) and `PasswordDue` opens even where nothing was due before; every screen is read again once it is set; the outbox keeps held work waiting (`src/lib/offline.ts`), where the refusal would have marked it refused. "Set a longer password" is as it was.
- **A list taken as a file is in the activity log** (`app.note_file_taken`, `api/src/filesTaken.ts`; Activity, Kind "List as a file"): who, which, PDF/Excel/CSV/Tally/GSTR-1, how many rows. Nothing recorded report downloads before, so the reports are in too. On the server: every report (`routes/reportFiles.ts`), group reports (a line at each property), list screens with `holds` or a right of their own (`reports/listFiles.ts`), the rooming list, the day book, the Tally files, GSTR-1. In the browser: `src/lib/listCsv.ts` is the one way to save a list as CSV, and tells `POST /:code/exports/noted`.
- **Repeated failed sign-ins** (`sign_in_failures`, 90 days; `app.sign_in_alerts`; `api/src/signIns.ts` `noteSignInFailure`): five for one account or twenty from one address in 15 minutes. The bell, for a day: the owner for anybody, an Admin for the people `app.may_see_sign_ins` gives them. One email through Connection health's alert, naming nobody. Seen: the email door, a wrong two-step code, a token that is not ours or is nobody's here. Not seen: anything Google refuses itself.
- **`/health`** answers `{"ok":true,"database":"reachable"}` and nothing else. When it started was already on System health; "Live updates" is new there.
- **Two-step keys encrypted** (`api/src/twoStepKey.ts`, AES-256-GCM, `v1:<which key>:...`, tied to the person) once `TWO_STEP_KEY` is on the server; a plain one at its next right code. Connection health's row "Two-step sign-in keys". The key lost: codes refused in a sentence and not counted, recovery codes work. Owner's steps: `docs/go-live/two-step-key.md`.
- The log line for a wrong code names the person's id, no longer their email.

**Found**
- A right two-step code gave its sign-in a free minute without asking anything else, so a temporary password would have been let through for that minute. Closed; its test failed first.
- ADM-26: after "Set your own password" the website says "Signed out" within a minute, as before. The owner's question.
- The first password typed on People > Add is not marked temporary (only a later reset is, 287). Not changed.

**Proved** (22 December, this copy, 2 workers)
- On the old code: temporary password 2 API and 3 web tests failed; the exports, failed sign-ins, `/health` and two-step key 26 of 102 API tests failed; the free minute 1.
- On the new: db/tests/run.sh 2,522 checks (17 new), all 352 migrations re-runnable; API 1,026 of 1,027 in 67 files. The one, `ncAndItemSales` "filters by till", depends on the order the files run in: alone 21 of 21, and lane packages met the same without this code. `gates.sh audit-low quick`: types and stripping 0, web 2,205 of 2,205 in 321 files (only this file's words changed after it).
- On screen, own database and ports: the box on a desktop and a phone with every request behind it refused, and My shift filling in once it was set (Firebase stood in for: the local sign-in has no password); Notifications, Activity, Connection health, System health; a CSV made in the browser arriving on Activity.
- NOT seen: a real Firebase password change, the alert email leaving, the mobile app.

**Left open:** the questions in `.local/lanes/audit-low-report.md`; the owner's steps (`TWO_STEP_KEY`, the n8n paste); the mobile app reads its refused screens again only on Try again.

---

## 2026-12-22 · The forced password box asks for the current password (D18-9, for release 46)

**Asked for:** the owner's D18-9: "Set your own password" and "Set a longer password" skipped the fresh sign-in rule (D18-5), so whoever sat down at a desk left signed in could set it.
**Shipped:** `PasswordDue.tsx` has a Current password box and a Sign out; `POST /admin/staff/:id/password` takes `current` and asks Firebase about it (`passwordFits`, shared with the email sign-in), 10 tries in 10 minutes. No current sent (somebody signed in with Google), or no `FIREBASE_WEB_API_KEY` on the server: a sign-in under 5 minutes old instead. No migration.
**Found:** checking it in the browser, as Change my password does, makes a new sign-in, and two-step sign-in then owes a code before the password can be set; so the server checks it.
**Proved:** API passwordRules on the old code: 2 new tests failed, 6 passed; on the new code passwordRules, signInByEmail, attachments and twoStep together 47 passed of 47. Website changePassword.test: 2 new tests failed on the old box, 7 of 7 on the new; admin.test 46 of 46. Both typechecks exit 0, oxlint 0. NOT seen on a screen: the local demo signs in without a password, so the Current password box never shows there. Full gates not run.
**Left open:** without `FIREBASE_WEB_API_KEY` in the server's `api/.env` the current password is not checked (the sign-in's age is). It has been an owner's step since the email sign-in; not looked at on the server.

---

## 2026-12-14 · The activity log names a child on a stay (lane small-fixes-dec14)

**Asked for:** the master: the activity log showed migration 338's `stay_children` by its raw name; a plain label.
**Shipped:** `api/src/modules/admin/activity.ts`: "Child on a stay" in KINDS; and `stay_children` among the GUEST_RECORDS, so the child's name is never the entry's record nor shown as a change (found while doing it; as `stay_companions`). ADM-25.
**Proved:** api `test/modules/admin/activity.test.ts` 6/6 on a scratch database; with the label taken out, "expected false to be true"; with GUEST_RECORDS put back, "expected ... not to contain 'ACT Child ...'". api `tsc --noEmit` clean.
**Left open:** nothing.

---

## 2026-12-14 · A person's record: the notice, every ID photo view written down, the Aadhaar tick tested (D14-30 ST-1 to ST-3, migration 340; lane staff-barcode-holiday, branch `worktree-agent-ae05b26bb5b6db0f4`)

**Asked for:** D14-30, "as recommended": ST-1 a short notice on the record page (what is kept, why: employment; who sees it), no consent tick; ST-2 every view of a staff ID photo logged as a guest's is; ST-3 the Aadhaar photo needs the tick that the first 8 digits are covered (check; build if missing).
**Shipped:** ST-1: `pages/StaffRecord.tsx` shows `STAFF_NOTICE` under the heading, for everybody who opens the record; no tick. Marked in MODULE.md as a draft for the lawyer. ST-2: `staff_id_photo_views` (340): person, viewer, when; read by `app.manages_person`, written only by the viewer for a record they may read, never changed or deleted; test-hotel class `group`. `staffRecord.ts` writes the row in the session that reads the photo's place, before fetching it, so a refused look writes nothing (the person's own look is written too). ST-3: already built (the page's tick and the server's `masked=yes` refusal) but untested; now tested.
**Proved:** API, the six touched files on a scratch database: 136/136 (staffRecord 13, barcodes 5, engine 12, suggestions 16, deskSettings 10, roleGate 80); web staffRecord + deskSettings + manual 12/12; `bash db/tests/run.sh` from zero: all 2403 assertions; `npx tsc -b --force` and api `tsc --noEmit` clean. On screen (own database, the Test GM): the notice under Agra Clerk's name, no tick. Guards seen failing with the fault put back (14 Dec): the view insert taken out, "expected [] to deeply equal [gm, clerk]"; the masked check taken out, "expected 200 to be 400"; the notice emptied, "expected '' to match /kept for this person's employment/".
**Left open:** the notice's words for the lawyer. No screen lists the views (as for guests); say if the owner wants one.

---

## 2026-12-14 · Lane dec14-followups: the stamp is a PNG only; service accounts out of People (D14-27, D14-26, migration 335)

**Asked for:** the owner's D14-27 (the hotel stamp: PNG only) and D14-26 (hide `@service.invalid` accounts from people lists and pickers).
**Shipped:** `readStamp` (groupSettings.ts) refuses anything not a PNG, an SVG too, in one sentence: "The stamp must be a PNG picture. An SVG or any other file cannot be used: save the stamp as a PNG." (empty and over 200 KB keep the logo's own sentences). 335: a trigger on insert (`hotel_stamps_png`) refuses a new non-PNG stamp; not a check, so an SVG stamp kept from before can still be ended. `HotelStampCard`: accept `image/png`, the advice "PNG only, 200 KB at most", the SVG sentence gone from its (i). People (`GET /admin/staff`), the directory (`GET /:code/staff`) and a property's team (`GET /admin/hotels/:code`) leave out `app.is_service_account` accounts; `app.hotel_people` answers them not active (see pos). Manual A17.3 and A4.11, built.
**Proved:** admin.sql "hotel stamp" 18/18 (a new SVG refused 23514, a kept SVG ended); `hotelStamp.test.ts` 12/12 (an SVG and a script SVG refused in the new sentence, a second PNG replaces the first, invoices print each); `groupSettings.test.tsx` (the picker's accept and the advice); roomDining's people lists. Every number and guard: online-checkin's CHANGELOG, this lane's entry. A17-05 retaken.
**Left open:** none of the stamp's; the master's root CHANGELOG and HANDOVER.
**Commits:** branch `worktree-agent-a556feb759c356a9d`.

---

## 2026-12-14 · Lane hotel-stamp: the hotel's stamp on its bills (D14-14 to D14-17, migration 334)

**Asked for:** the owner's decisions of 14 December (`docs/briefs/decisions-2026-12-14.md`): a hotel stamp uploaded in Settings beside the hotel's logo (PNG or SVG, 200 KB, a PNG at least 500 px), printed bottom right, about 30 mm, over the authorised-signatory line of the tax invoice, the proforma bill and the VAT bill, not the till's slips (D14-14, D14-15); each issued bill with the stamp in force when it was issued, none if none, never rewritten (D14-16); no signature picture (D14-17).
**Shipped:** Migration 334: `hotel_stamps` (every stamp a hotel has had, `from_at`/`until_at`, `set_by`/`ended_by`; PNG or SVG, 1 byte to 200 KB; one in force per hotel; the app may insert and may update only `until_at`/`ended_by` of a stamp in force - column grants and the update policy - and never delete; read by everyone at the hotel, written by `app.manages_hotel`; audited; 'never' copied to a test hotel) and `app.hotel_stamp_at(hotel, at)` (`{ type, data }` or null). `groupSettings.ts`: `PUT`/`DELETE /:code/stamp` (`readLogo` with "stamp" in its refusals, and `readStamp`: a PNG's IHDR at least 500 px on its shorter side, else "The stamp is W x H px. A PNG stamp must be at least 500 px on its shorter side, so it prints sharp. Scan the stamp again at a higher resolution."); PUT ends the stamp in force and starts the new one at the same moment, DELETE ends it. `GET /:code/group` answers `stamp` (in force now). roleGate `HOTEL_STAMP` (the logo's three). Web: `HotelStampCard` (components/GroupCard.tsx) on Logo and photos (and its console stand-in) under the logo card: the advice, the stamp in force on a sample bill corner, Upload/Replace opening "Check the stamp before saving" (finance's `StampMark` over a sample signatory line; nothing sent until Save; Cancel), Remove; `useGroupSettings().stamp`; `setHotelStamp`/`removeHotelStamp`; `logoSrc` exported by the door; Settings › Documents' sample tax invoice carries today's stamp; "stamp" in the page's search words. Finance and guest-messaging: see their CHANGELOGs (the sheets, the VAT bill, the PDF).
**Decided under the brief:** a credit note (drawn by the invoice's sheet) prints the stamp in force when IT was issued, like any issued GST document; the guest's own page's proforma has no sign-in and prints no stamp, as it prints no logo; a test hotel never copies the stamp. These are in the report as questions.
**Proved:** `bash db/tests/run.sh` (scratch, from zero, 332 migrations): all 2349 assertions, "hotel stamp" 16/16 (set by the Admin, one in force, reception reads and cannot set, ended once and never moved again, the picture and from_at never updated and no delete - 42501, PNG/SVG and order checks, the moment rule at its edges, never copied to a test hotel). API (scratch database, 2 workers): `hotelStamp.test.ts` 11/11 (the three people; refusals in sentences - under 500 px, 201 KB, JPEG, PNG with no IHDR, script SVG - with nothing kept; a 500 px PNG under the owner's name; replace ends the old at the new one's moment; Remove; invoices and VAT bills issued before, during the PNG, during the SVG and after Remove each print theirs) with groupSettings 28, hotelProfile 26, invoicePdf 13, roleGate 80, apiGate 10, legalName 6, invoices 14, alcoholVat 18: 206/206. Broke `invoiceFacts` to ask now() instead of issued_at: hotelStamp failed (HST-PNG null), restored. Web (2 workers): groupSettings 25 with invoiceLayout, then 14 files 171/171 (testHotel's snapshots, vatBill, documents, printedBills, perBill, printPage, taxInvoiceAtCheckOut, voucherSettings, admin, navigation, boundaries, manual). `tsc -b --force` and api `tsc --noEmit` clean. Opened on this copy (fidato_hstamp, 8834/5234): uploaded a made-up 600 px stamp through the card, previewed, saved; a 400 px PNG refused in the sentence; the invoice, VAT bill and proforma (see finance) and the kept PDF (see guest-messaging). Manual A17.3 and A4.11 text, A17-05 retaken, built.
**Left open:** the questions in the lane's report (credit notes, the guest's page, an SVG stamp in the e-mailed PDF, the test hotel and the Documents samples). Root `CHANGELOG.md` and `HANDOVER.md` are the master's. `src/test/migrationNumbers.test.ts` fails on this branch alone (332 and 333 are other lanes'); it passes once they are merged.
**Commits:** branch `worktree-agent-a44a905c167ca7e57`.

---

## 2026-12-11 · Import data: the Companies template (release 42, lane FIN item 3)

**Shipped:** Settings › Import data has a `Companies` line: `COMPANIES_SPEC` in `api/src/importFiles.ts` (Company*, GSTIN, Address, City, Contact person, Phone, Credit allowed, Credit limit, Old bill no., Bill date, Amount - one row per opening bill), the template `docs/templates/companies-template.xlsx` (`npm run templates`; the other six unchanged and not re-saved), `ImportKind` "companies" → finance's `POST /companies/import` (core `src/data/repositories/importReport.ts`, two lines). `importTemplates.test.ts` checks the new heading. The import itself is finance's (`openingBills.ts`); see finance's CHANGELOG.
**Commits:** branch r42/fin.

---

## 2026-12-11 · Release 42, lane REP: Change my password (pan-old-soft build 12)

**Asked for:** `.local/r42/P1-LANES.md`, lane REP item 3: the account menu's "Change my password", Firebase's own change asking for the current password first; at least 8 characters and not the old one; nothing for a Google sign-in.

**Shipped:** `components/ChangePassword.tsx` (`ChangePasswordDialog`, `signsInWithPassword`, `newPasswordProblem`), exported by the door. Current password checked by `reauthenticateWithCredential`, then `updatePassword`: the session stays signed in. The minimum is the server's for this person (`GET /api/me/password` `min`: 8, or 10 for the owner, an Admin or a GM, D27-243), never below 8. Firebase's refusals in words ("That is not your current password.", too many tries, no connection). **Frozen core touched:** `src/components/app/AccountMenu.tsx`, one state, one dialog, one item shown only when `signsInWithPassword()`.

**Decided under D27-396:** the stricter length (10 for owner/Admin/GM) because the server already demands it of them; the item hides when the account has a Google provider at all, as the brief says a Google sign-in sees none. Firebase's own change does not tell the server (`app.note_password_set`): nothing is due for a person who reaches the menu, and the length is checked on the screen only - a person bypassing the screen could set a shorter one on their own account (Firebase's floor is 6).

**Proved:** web `changePassword.test.tsx` (5: offered to a password sign-in and not a Google one; the same password and one short of the server's 10 refused before Firebase is asked; a wrong current password refused in words; the right one reauthenticates then updates). Not seen on screen: development sign-in has no Firebase user, so the item does not show there (checked: absent from the dev owner's menu); manual A0 text written, no picture.

---

## 2026-12-08 · Sign in with the email OR the user ID (lane SI, SI-1, migration 309)

**Asked for:** the owner, 8 December: "when they enter via mail or user ID, both work". Proved on live (read-only): a person with a user ID (287) has one Firebase account at the user ID's internal address, so typing their email always failed.
**Shipped:** `app.sign_in_by_email(text)` (309, SECURITY DEFINER, pms_app only, revoked from public): the user ID and firebase_uid of an ACTIVE person whose email matches (citext) and who has both; nothing else. `api/src/routes/signInByEmail.ts`, `POST /api/sign-in/email {email, password}`, a door with no person (server.ts gate exemption at a path boundary, roleGate `DOORS`): strings only, email <= 254, password <= 1024; 10 tries per email and 30 per address in 10 minutes, counted before any lookup (429 "Too many tries. Wait a few minutes and try again."); the password checked by Identity Toolkit `accounts:signInWithPassword` with the SERVER's `FIREBASE_WEB_API_KEY` (env.ts, .env.example; never a key from the request) on that person's own address, success only on 200 AND `localId === firebase_uid`, 10 s timeout; then `createCustomToken(firebase_uid)`. Everything else is the one 401 sentence, not answered before 1.5 s (a known email is not slower than an unknown one); the missing key logged once, the body and the password never. Web `src/lib/session.ts`: Firebase first, exactly as before; only if it refuses AND the typed value has "@", the API; a token -> `signInWithCustomToken` then `load`. People: the email hint and Edit's user-ID hint say either works. Manual A0.1, A16 (the two hints), rebuilt.
**Found:** a custom-token sign-in is the same uid, so nothing else changes: two-step reads `auth_time` (set at the custom-token sign-in), "Set your own password" reads `staff.password_temporary` on the server and sets it with the Admin SDK (no `currentUser.email`, `providerData` or `reauthenticate` anywhere in the web). Edit's hint "From now on they sign in with this, not with <email>" had become untrue and was changed.
**Proved:** API `signInByEmail.test.ts` 13/13 (finds by email any case; refuses wrong password, unknown email without asking Google, `localId` mismatch, no user ID, deactivated, no web key without asking Google, Google unreachable, non-strings and over-long; the two limits; the floor; the request's `key` never sent; no person needed, `/api/sign-ins` still gated). Guards refusing: `localId` check and the limiter removed -> 2 of 13 failed; restored 13/13. With roleGate (door list now five), apiGate, identity, userIds, twoStep, signIns: 146/146. Web `signInUserId.test.tsx` 7/7 (3 new), session, signOut, `src/modules/admin` and the manual test: 182/182 + 11/11. `bash db/tests/run.sh`: all 2162 assertions, "sign in by email" 8/8. API and web tsc clean. Opened on my own servers (fidato_si, 8833/5233): the door answers the one sentence (1.5 s) for a user-ID person's email with no key set and logs the key once; People's Add somebody shows the new hint. The real Firebase round trip is not provable here (no service account, and nothing goes to the live project). After merging lane GS (35af7338): the custom token is for `staff.firebase_uid`, which `app.staff_of_uid` (310) resolves by its first branch, and 309 never returns a `staff_logins` uid; API with `googleSignIn.test.ts` 154/154, web with `signInGoogle.test.tsx` and the manual test 17/17, `run.sh` all 2179 (by email 8/8, Google 17/17), tsc clean.
**Under D27-396:** the limits (10 per email, 30 per address, 10 minutes) and the 1.5 s floor; a 429 shows its own sentence (it is counted before any lookup, so says nothing about who is staff).
**Left open:** the owner adds `FIREBASE_WEB_API_KEY` (the same value as the website's `VITE_FIREBASE_API_KEY`) to the server's api/.env before the release. Firebase's own per-address limits on signInWithPassword from the server's one address were not checked (no web access from this lane). nginx has no `limit_req` for /api/sign-in (deploy/nginx.conf is the master's). The limiter is per process. No picture changes.
**Commits:** see the master's merge.

## 2026-12-08 · Sign in with Google (lane GS, migration 310)

**Asked for:** the owner, 8 December ("yes do google sign in also", SI-2 with its recommendations): a Sign in with Google button for every hotel; the first Google sign-in joins the person when Google's verified email equals exactly one active person's email on People; the PMS's own two-step still applies; nobody may lose their password sign-in.
**Shipped:** `staff_logins` (310): a person's Google logins beside `staff.firebase_uid` (the password one); forced row security, written only by definer functions, audited (`app.write_audit`), test-hotel class `group`. `app.staff_of_uid` is the one answer to "whose uid is this" (active people only) and `app.current_user_id`, `app.note_sign_in`, `app.sign_out_device` and `app.signed_out_sign_ins` read it - so a Google sign-in is in the sign-in history and "Sign out this device" refuses every login of the person at that sign-in. `app.join_google_login(uid, email)`: nothing for a uid already somebody's; else exactly one active, non-test person with that email (citext) or nothing. A trigger drops a person's Google logins when their email changes or is removed. `api/src/auth.ts` `joinGoogle`: asked with the once-a-minute check, so before a new token's first request is answered; only for `firebase.sign_in_provider === "google.com"` with `email_verified === true`; a join that cannot be written is logged and the person is refused. The device sign-out route marks every uid returned. `GET /api/admin/staff` answers `googleToo`. Web: `signInWithGoogle` beside `signIn` in `src/lib/session.ts` (popup with "choose an account"; redirect where a popup is blocked or unsupported; a closed popup is not an error); on any refusal it signs out of Firebase and says "This Google account is not linked to anybody at this property. Ask your manager to put this email on your record in People." - the redirect's return goes through `restore()`, which does the same for a Google user. Sign-in page: a secondary "Sign in with Google" button under Sign in, text only. People: "Signs in with Google too" under the person. Manual A0.1 (To sign in with Google; the refusal) and A16 (the People line).
**Found:** THE TRAP, proved on the Firebase Auth emulator (`.local/gs-emu/trap.mjs` in the lane's copy, project `demo-gs`): with "one account per email" and the password account's email unverified (how `identity.ts` makes every account), a Google sign-in with that email keeps the uid and REMOVES THE PASSWORD - the password then fails `INVALID_PASSWORD`. The emulator did this for a fidatohotels.com address too, not only Gmail (Google's docs say Google is trusted only for Gmail; the emulator is harsher). With the email verified, Firebase links Google to the same account and keeps the password. With "multiple accounts per email", Google gets its own uid and the password account is untouched. Also: with one account per email Firebase merges by the ACCOUNT's email, which is the email a person had when their account was made - People's email may have moved on since, so a merged Google login would bypass this lane's join rules. The fix is a Firebase console setting, the owner's: see Left open.
**Proved:** db `run.sh` all 2171 assertions, "sign in with google" 17/17 (join in any case; resolution and the session through the Google login; audited join; no second join; a password uid never joined; nobody / switched off / test-only / empty email refused; a Google sign-in in the history; signing its device out hands back both uids and both are on the signed-out list; switched off resolves to nobody; another change keeps the link; a new email drops it, audited), test hotels 89/89. API `googleSignIn.test.ts` 8/8 (Firebase stood in for: join and let in; later sign-ins through the table; refused unverified, non-Google, no match, switched off, test-only; a manager still owes the two-step code; email change drops the link and the old email joins nobody) - with the provider and verified-email checks removed, 2 of 8 failed, restored 8/8; with neighbours googleOnceAMinute, identity, twoStep, signIns, signInSwitch, userIds, lastSeen, adminWrites: 71/71. Web `signInGoogle.test.tsx` 3/3 (the button opens Google; the refusal sentence and the Firebase sign-out; redirect when the popup is blocked), with signInUserId and admin: 53/53; manual test 3/3; web and API tsc clean; manual rebuilt. Opened at 1280x720 on my own servers (fidato_gs): the button under Sign in; People showing "Signs in with Google too" for a person with a joined login. Not proved anywhere: real Google and real Firebase (the provider is off on poms-fad05); two people with one email cannot exist (staff.email is unique) so that refusal is untested.
**Under D27-396:** no "Disconnect Google" on People - with the approved auto-join, the next Google sign-in would join it again; changing or removing the email stops it and deactivating stops everything. The Google mark is not on the button (Google's usage rules); text only. "Last seen" on the staff list still reads the password account only.
**Left open:** THE OWNER'S CHOICE BEFORE GOOGLE IS TURNED ON (the lane report): recommended - Firebase console › Authentication › Settings › User account linking › "Create multiple accounts for each identity provider", THEN Sign-in method › Google › Enable. Until then Google must stay off. Picture A0-1 and A0-2 (the button), A16-09 (the People line).
**Commits:** see the master's merge.

## 2026-12-07 · A person's record page; Add person needs a property and a role (lane ST, migration 304)

**Asked for:** the owner, 6 December: a page per person - photo, date of birth, address, designation, joining date, emergency contact (name, relation, phone), ID type and number (Aadhaar the last 4 digits only), an ID photo kept as a guest's is. The GM edits their own property's people, the owner everybody, each person sees their own; on the server and by row security. Add person: property and role always required, the owner included.
**Shipped:** `staff_records` (304): one row per person (`id` = staff.id), forced row security - read by the person or `app.manages_person` (133), written by the latter only; a check refuses an Aadhaar number of anything but 4 digits; audited (`app.write_audit`), and Activity shows its fields as "changed" only (`activity.ts`); test-hotel class `group`. `api/src/modules/admin/staffRecord.ts`: `GET`/`PUT /api/admin/staff/:id/record` (Aadhaar stripped to its last 4 before the write), `POST`/`GET /api/admin/staff/:id/record/photo|id-photo` through `routes/idPhotos.ts` (`put`/`get`/`remove`, the first hotel of theirs with the photo password and store; a replaced photo's file deleted; an Aadhaar photo needs "masked=yes"); roleGate rules `own`. `idPhotos.ts`: the bundle's about.txt may name itself (`title`). `POST /api/admin/staff` refuses no property ("Which property do they work at? Choose one.") and no role ("Which role at that property? Choose one."), for everybody; the group-level branch is gone. Web: `pages/StaffRecord.tsx` at `/people/:id` (your own for anybody, another's behind People's guard), Edit (date boxes, Aadhaar box of 4), photos shown only when asked; names on People link to it; account menu "My record"; Add somebody always asks Where they work and Doing what (People and the development Console). Manual A16.6-A16.8, A0.
**Proved:** API `test/modules/admin/staffRecord.test.ts` 11/11 (GM own property yes; GM other property refused by the route and, without the route, by row security; owner anybody; the person reads their own read-only and never a colleague's; Aadhaar 12 digits stripped to 4 and absent from the audit row, under 4 refused, 12 refused by the database; Add without property / without role refused in words, nothing made). Each guard failing with its fault put back: the route's three checks removed (manager, read, Aadhaar strip) - 4 of 11 failed; the row policies opened to `true`, the Aadhaar check dropped and the no-property guard removed - 5 of 11 failed (row security without the route, own read-only, a colleague's, twelve digits, Add with no property); restored, 11/11. With the neighbours (propertyAdmin, addPerson, testHotels, userIds, passwordRules, everyRole, roleGate): 233/233. Web `staffRecord.test.tsx` 2/2, `testHotels.test.tsx` (two tests updated to the new rule), accountMenu, testHotel, signOut, admin, propertiesD27308, twoStep and the manual's own test: 100/100. Web and API tsc clean; manual rebuilt. Opened at 1280x720 on my own servers (fidato_staff, ID_PHOTO_STORE=disk with a development password): the GM's view of Reception's record, Edit and Save, Show the photo (stored as an encrypted zip, no PNG bytes in it); Reception's own record read-only from My record, and Reception refused another's; the owner's Add somebody asking Where they work and Doing what.
**Under D27-396:** the person's own photo is kept the same encrypted way as the ID photo (and so offered only where that is set up); an Aadhaar photo is taken only with the first 8 digits covered (as for guests); somebody the caller cannot see is answered with the same refusal as one they may not read (it tells nothing about who exists); a GM edits their own record (People already lets a GM edit their own name and phone); no consent tick for staff (employment, not consent - see Left open).
**Left open:** pictures A16-09, A16-10, A16-11 (Add as the owner now asks the place), A0-5 (My record in the account menu), and new pictures for the record page. Viewing a staff ID photo is not written to a view log as a guest's is. Questions for the owner: in the lane report (consent wording for staff, view log, the portrait kept encrypted).
**Commits:** see the master's merge.

## 2026-12-05 · Import data: a standard Excel template per kind (migration 297; crosses stores, pos, places)

**Asked for:** the owner, 5 December: a hotel's data loadable from Excel, one standard template per kind, filled before uploading.
**Shipped:** Settings › Property › Import data (`importData.settings.ts`): suppliers, inventory items, opening stock, menu, guests, bookings and past stays; each with Download template and Import (Check, then Import). Templates are .xlsx made on the server (`api/src/importFiles.ts`, `admin/importFields.ts`; `GET /:code/import-templates/:kind`): the data sheet first, one example row starting "Example:" never imported, an Instructions sheet. The website sends the file as it is (no spreadsheet library in the bundle). New routes `POST /stores/opening-stock` (receipts, reference "Opening stock", once per item and store) and `POST /suppliers/import`; `stores/import` and `till/menu/import` take the file too, with the new columns (code, sub-category, par level per store, default cost, GST, HSN, supplier, crockery; Kitchen station and Course). Bring in old data: its template download, headings matched by label, Amount/Nights/Status kept on a past stay (history only). Stores list: category, then sub-category. The Store's and the Menu's own Import now take Excel. Blank templates in `docs/templates/` (`npm run templates` in api/). Manual A17.2, A9.
**Left open:** no screen shows the par level, item code, default cost, GST or HSN yet; no Undo for the four new kinds beyond undoing a delivery in the item's history.
**Commits:** see the master's merge.

## 2026-12-04 · The legal name, as on the GST certificate, in Settings › Property (migration 296)

**Asked for:** the owner, 4 December: each hotel is its own entity; its tax invoice names it by its registered legal name.
**Shipped:** `hotels.legal_name` (296). `PATCH /api/admin/hotels/:code` takes `legalName` as a profile field (blank clears, over 200 characters refused) - the same permission as the GSTIN (app.manages_hotel); `GET /api/admin/hotels/:code` answers it. Profile card: "Legal name (as on the GST certificate)", a dash until set; the Edit window: the field under GSTIN. The PAN's hint said "it prints on no document"; it prints on the tax invoice (D27-342), and now says so. The setup checklist: "The legal name, as on the GST certificate", not blocking, not asked of a test hotel. Manual A17.2 and A4.11.
**Proved:** API `legalName.test.ts` (6, finance's folder: the settings route, the read, the 200 limit, the checklist); web `admin.test.tsx` (the row's dash, the field, the PATCH): 46/46.
**Left open:** pictures A17-02 (the checklist and the card) and A17-03 (the Edit window) do not show the legal name.
**Commits:** see the master's merge.

## 2026-12-04 · A person's shift at a hotel (the owner, 4 December; migration 294)

**Asked for:** after Viman Nagar's drawer left open overnight: each person's shift at each hotel they work at, optional, set under People by whoever may edit that roster line.
**Shipped:** `PUT /api/admin/staff/:id/access/:code/shift` ({start,end} HH:MM, both null clears): `app.require_hotel_admin`, the line's role among the caller's grantable roles (as taking it away), never your own; 133's update policy holds it in the database too. `GET /api/admin/staff` answers `shift` on an access line that has one. People: the chip reads "5EL · Reception · 21:00–09:00", and a clock on each line the signed-in person may edit opens "…'s shift at 5EL" (Starts, Ends, Save, No shift). Manual A16.6.
**Proved:** API `drawerShifts.test.ts` (set, read back, cleared; half, badly written, same-ends refused; a receptionist and one's own refused); `testHotels.test.ts` unchanged; web `admin.test.tsx` (the chip, the clock only on an editable line, the PUT).
**Left open:** picture A16-09 shows no clock.

## 2026-12-03 · Documents: the registration card sample as eZee's (lane GR)

**Shipped:** the sample card carries the new fields (Folio No. 1, pincode, arrival and departure as eZee prints them, Printed On). **Proved:** `src/modules/admin/documents.test.tsx` (the card's sample draws).

---

## 2026-12-03 · Documents: the copies check-out prints (lane EQ, migration 291)

**Shipped:** the Tax invoice tab sets "1 copy at check-out" (the default) or "2 copies", saved to the hotel's desk settings; its line says a reprint prints both and Save PDF keeps the emailed one. **Proved:** documents.test.tsx (one copy by default; the PATCH).

---

## 2026-12-03 · Settings in one shape, like eZee's Configuration (lane R30)

**Asked for:** the owner, 2 December (the Yanolja/eZee study): Configuration is its own place, sections on the left and the page on the right, every page the same shape; the setup screens moved in, not linked; reached from the user menu too; on a phone the list is a page.
**Measured first (1280x720, owner):** every console page drew without the section list (it was only in the dark rail, shut by default); eleven entries were links out: Cancellation terms, Rates, Booking sources, People, Channel manager, Integrations, System health, and Guest messages ↗, Reviews ↗, Online check-in ↗, CRS bookings ↗.
**Shipped:** `pages/Settings.tsx` draws the shape once: the section list (the Settings place's own `sidebarFor`, so exactly what this person may open; groups, Find a setting over names and keywords, the open page marked and scrolled into view) beside the page, each scrolling by itself; on a phone bare /settings is the list, and a page opens under "All settings". The rail keeps only Back to front office on /settings (`Sidebar.tsx`). `components/app/SettingsSave.tsx`: a form page's sticky Save at the bottom right with `LeaveGuard` (which now takes the question's words). Moved in, the screens unchanged: People, Integrations, System health (`people.settings.ts`); the old routes go through `components/app/ToConsole.tsx` (whoever may open the page goes there; the Hotel Manager keeps /people). A page's `replaces` (settingsConsole.ts) takes the old entry out of the menu and Find a screen for whoever opens the page (`navigationFor`). The ↗ stand-ins left `console.settings.ts`; the day's screens (Guest messages, Reviews, CRS bookings) are their own places'. Account menu: Settings, for whoever may open it. Modules: the four lines that did not say what off hides now do (Lost property, Guest requests, Work orders, Notes section). Set up this hotel step 17 opens CRS connection. Manual A17.1, A17.4, A17.6, A17.10, A17.12-14, A0.4, A2.11, B4.
**Proved:** 18 test files of what was touched (navigation, spaces, settings console, account menu, RequireAccess, the rail, LeaveGuard, Find a screen, admin, setup, system health, channel manager, CRS, guest messaging, inventory, guests, the manual): 266/266 after the fixes (2 workers); web tsc clean. New: the moved-in addresses land in Settings (7), the Hotel Manager keeps /people, the list's search and marked page, the phone's list and way back, Settings in the account menu for the GM and not reception. Opened at 1280x720 and 375x812 (owner): the list, Rates, CRS connection's Save and its Leave without saving?, Daily report emails.
**Left open:** Room systems (not built) and Design system (development only) stay links in the list's System group. The pictures of A17 and A0-6 are stale (one retake after every lane merges).

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Properties: PDF and Excel in PageHeader's `exports` slot (no change on screen). The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

## 2026-12-03 · The owner's reset to a chosen first day (release 29, item 3)

**Asked for:** the owner's choice "B", 3 December: Fidato Xpress Viman Nagar reset so its first day is its real opening date, in the past; the past bookings entered as normal bookings, invoiced at check-out, Night audit run day by day up to today.
**Shipped:** `owner_reset.clear(code, fresh, actor, backup, first_day)` (migration 289), a five-argument overload with no default (a default would make every four-argument call ambiguous): refuses a first day after the hotel's today or more than 400 days before it, then runs the four-argument clear unchanged (its refusals - a test hotel, a guest checked in - still before the first delete), then sets the business date to that day. Owned by pms_migrate, executable by pms_owner_reset only. The four-argument clear (the button, `reset-property.ts`, release 27's step file) is untouched. The owner's step file `deploy/release-29-fxvm-first-day.sql`. Manual: A16.3 "A hotel started on a past day", A7.4 and A2.2 one line each.
**Checked:** a business date weeks back already works: New booking refuses only an arrival before the business date (`book.ts`); check-in compares the arrival with `app.business_date`; Night audit catches up closed days one at a time and never holds them by the 16 hours; the line "Business date …, N days behind today" is on every screen. A tax invoice's "Date of Invoice" is `issued_at` (the day it is issued); the stay dates print as they are; nothing backdates it.
**Found, not changed:** check-in and check-out still read the CLOCK for an early arrival or late departure (`app.arrival_is_early`, `app.departure_is_late`), so a past stay checked in before the check-in time asks for a reason (and a charge where the hotel sets one), likewise a late check-out. Not changed because the demo (5EL, pinned to 25 August) and its tests rely on the hour counting while the business date is behind; the manual says to give the reason and have the GM or owner waive a charge. The owner may decide otherwise.
**Proved:** `api/test/modules/admin/firstDay.test.ts` (new, 9): refusals (future, 401 days back, a test hotel) each with nothing gone; both overloads present; cleared to today-10 with rooms, room types, rates, staff kept and rooms clean; a booking via New booking arriving that day, owed no voucher; checked in on that business date; Night audit closes that one day (business date +1); the migration run twice over itself in one rolled-back transaction. The step file on a scratch database (5EL in place of FXVM): no `first_day` → ERROR, exit 3; 2099-01-01 → refused, 83 bookings still there; 2026-11-15 → 478 rows removed, business date 2026-11-15, COMMIT.

## 2026-12-02 · A test's PDF reader no longer loses a page (lane Z2)

**Shipped:** `api/test/modules/admin/testHotels.test.ts`'s `pdfText` inflates a stream with `Z_SYNC_FLUSH`, as guest-messaging's: a stream whose compressed bytes end in a newline was trimmed and threw, and its page's text was lost. Test-only.
**Proved:** 75/75 through dbq.
**Commits:** branch dec02/invoice-polish.

---

## 2026-12-02 · Sign-in: a user-ID person is not re-added by email; a leftover account is never handed on (lane F2, audit 8, 9)

**Shipped:** (8) adding by email somebody whose row has a user ID is refused before Firebase is touched: "<email> signs in with the user ID <id>. Use their card." - before, a new account was made at the email and their row pointed at it, so the user ID signed in as nobody. (9) Edit › password for a user ID with no account makes it new, never adopts (`{ adopt: !user_id }`); an account already there is refused with the "taken" sentence. The add route deletes the Firebase account it MADE when its transaction then fails (best effort, logged; `identity.deleteAccount`); an adopted account is never deleted.
**Proved:** api `userIds.test.ts` (Firebase test double: `existing` addresses, `deleteAccount` recorded; a trigger in the run's own database makes the insert fail) - each failed before its fix.
**Commits:** branch dec02/audit-fixes.

---

## 2026-12-02 · Documents: Preview the confirmation email (lane E)

**Asked for:** the owner, 2 December: see the voucher email before any guest does.
**Shipped:** Settings › Documents › Booking voucher: **Preview the confirmation email** shows the server's email body for the sample booking in a sandboxed frame; **Show the voucher** goes back to the PDF. Manual A17 (Documents) and A10 (the voucher email) in words; no picture is stale (A17-55 shows the Tax invoice tab).
**Proved:** `documents.test.tsx` (6/6).
**Commits:** branch dec02/voucher-email.


## 2026-12-02 · A user ID instead of an email login; People by property (lane U2)

**Asked for:** the owner, 2 December: "give them a user ID instead of an email login", and People to show
the people with a login at this property, separately. **Shipped:** migration 287 (`staff.user_id`, unique,
3-32 lowercase letters/digits/dots; `staff.email` nullable, real addresses only; `password_temporary`;
`app.user_id_taken`, `app.give_user_id`, `app.last_sign_in`, 3-argument `app.note_password_set` with
an audit row; 088's `may_claim_address` also answers a user ID's internal address). A user ID is the
Firebase account `<id>@users.fidatohotels.internal` (`api/src/identity.ts`), never adopted, never mailed
(`sending.ts` refuses the domain). Add somebody / Add somebody here: User ID with Suggest, Email
(optional). Edit gives a user ID later. The sign-in box reads "Email or user ID", one refusal sentence for
all. A GM's reset of a user-ID login is temporary: "Set your own password" at the next sign-in
(PasswordDue). People: "Can sign in here", "No property yet", folded "Without a login" and "Switched
off"; the owner and an Admin also get "Every property". **Proved:** `api/test/modules/admin/userIds.test.ts`,
`src/pages/signInUserId.test.tsx`, `admin.test.tsx` (People). **Left open:** a real Firebase sign-in at the
`.internal` address is untried here (no live project from a helper) - try one user ID on staging first.
**Commits:** branch dec02/user-ids.

---

## 2026-12-02 · Print through the Fidato Printer app (lane W)

**Shipped:** Settings › Documents' sample print calls `src/lib/printPage.ts`: silent on the A4 printer in the Fidato Printer app 1.2.0, the browser's print screen elsewhere, as before. **Proved:** `src/lib/printPage.test.tsx`. **Commits:** branch dec02/print-a4.

---

## 2026-12-02 · Release 27: the six hotels deleted, not hidden (lane D)

**Asked for:** the owner, 2 December: delete the six unused hotels (permanent, confirmed). **Shipped:** `deploy/release-27-delete-hotels.sql` and `release-27-reset-fxvm.sql` (deploy/CHANGELOG.md has the detail); lane T's hide/unhide files removed; `trainingHotel.test.ts` hides the six itself for its hidden-hotel checks. No screen, route or migration changed. **Proved:** `api/test/release27Hotels.test.ts`, `trainingHotel.test.ts`.

---

## 2026-12-02 · Modules on or off per hotel: one Modules page, grouped (lane O, the owner's 2 December)

**Asked for:** "All hotels don't have minibar - that's a configuration setting." Modules on/off per hotel; off, gone from every menu and refused by the server; one Modules page in Setup.

**Shipped**
- Migration 283: six more switchable modules - `minibar`, `wake_up_calls`, `lost_property`, `work_orders`, `checklists`, `guest_requests` - in `hotel_modules_known` and `SWITCHABLE`; an absent row reads ON, and 287 writes OFF for every hotel that never used one (rules in its header). A hotel added through Add a property starts with all six OFF, as Bar stock (`admin.ts`).
- `api/src/moduleGate.ts`: one gate, mounted on each module's paths by its service; 403 `This hotel does not use <Module>. Switch it on in Setup → Modules.`
- Setup → Modules (`ModulesList`, Admin.tsx; was two `ModulesCard`s): every module in one list in four groups - Front office, Restaurant, Back office, Booking page - from `src/lib/moduleList.ts`, one line each. Online check-in's switch is drawn there and saves through guest messages' own route.
- `RequireAccess`: a page whose nav entry carries `module:` and whose module is off says the server's sentence.

**Proved** (run here, 2 December): API 11 files / 315 tests (moduleSwitches, modulesPerHotel, wakeAndLost, requests, care, repairs, live, roleGate, guards, apiGate, propertyAdmin); then 5 / 100 (moduleSwitches, modulesPerHotel with the list checks, propertyAdmin, setupWizard, notifications); then 2 / 86 (adminWrites: a new hotel has the six off; testHotels). Web 23 files / 284 tests (manual, boundaries, admin, RequireAccess, spaces, App, housekeeping, guest-services, online-checkin, permissions). tsc clean both ends. Seen at 1280: Modules with 8/4/5/2 switches; /h/5EL/minibar says the sentence; the menu has no Minibar, Work orders or Guest requests where off.

**Left open:** the page stays at `/settings/connections/modules` (Modules and connections), not moved under Property: lane N is moving places.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** People moves to Setup (the System section, linked by the console's People and security); Properties stays in Across properties, now the Back office's. Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.

---

## 2026-12-02 · Release 27: the training hotel, and six hotels hidden (lane T, the owner's 2 December)

**Asked for:** "remove all other hotels except Amrapali; leave only Amrapali and Fidato Xpress Viman Nagar. And there needs to be a test hotel with the demo data built in, for testing and training." The master: hide the six with `is_active = false`, nothing deleted.

**Shipped**
- Migration 285: a training hotel is a test hotel OF ITSELF (`test_of = id`) - every test-hotel guard asks `test_of is not null`, so it is kept out of the group's figures, sends nothing and prints TEST, without taking a real hotel's one test-hotel place. The not-itself check goes; `app.recopy_test_hotel` refuses it ("copies no hotel"). `app.hotel_is_open(hotel)` for the sweeps.
- `api/scripts/training-hotel.ts`: makes DEMO "Fidato Training Hotel" (no GSTIN, no address) through load-demo's `demoSetup` + `demoTrading` (split out of its main, 5EL unchanged) on today, its guests/companies/group on the test side (`app.hotel_code`), alcohol on with a 10% VAT rule, Soups, a Bar section (alcohol) and Cigarettes (ticked for the liquor bill), demo-history's `fillRestaurant` (now by code, tag and staff) for six open tables, then three paid bills (one split food/liquor with its VAT bill), an NC and a void. A DEMO it did not make: refused. Its own DEMO: "already there"; `--refresh`: `app.reset_test_hotel` as the first group administrator, then the trading half again.
- `deploy/release-27-hide-hotels.sql` / `release-27-unhide-hotels.sql`: the six by code, one transaction, before/after listing; refuses a real hotel with a guest checked in, as Close does.
- Hidden hotels: the SU, CRS, guest-message, invoice, daily-report and scheduled-report sweeps ask `app.hotel_is_open` (rivals' prices and health alerts already asked `is_active`); GET /api/hotels' scope lists open hotels only, so nobody lands in a hidden one.
- Properties: the training hotel is its own card with its test controls; `TestHotelControls` draws no Re-copy for it.
- `src/data/fixtures/reservations.ts` imports `./property.ts` with its extension, so the fixtures load under `node --experimental-strip-types` on the server.
- Manual A16.3 "The training hotel". Owner's steps: `.local/dec02/release27-hotels-steps.md`.

**Proved** - see the lane's report (`api/test/modules/admin/trainingHotel.test.ts`, `src/modules/admin/testHotels.test.tsx`).

**Left open:** no picture of the training hotel yet (the full retake).

## 2026-12-02 · The full reset takes the kept copies (lane S, the owner's 2 December)

See `src/modules/online-checkin/CHANGELOG.md`, 2026-12-02, and `deploy/STORAGE-VOLUME.md`.

- `ownerReset.ts` and `api/scripts/reset-property.ts`: after the clear commits, the hotel's kept copies of invoices and vouchers go from the file store (`storage.removeKept`); their rows go in the clear (migration 282).

## 2026-11-25 · Wave 3, shared parts (D27-400)

**Shipped:** the voucher's bank details Remove asks Remove them? before Yes, remove (PAT-20). **Proved:** voucherSettings.test.tsx asserts nothing is sent on the first press.

## 2026-11-25 · The sign-in history's address and the SVG logo filter (SEC-13, SEC-25, the council's wave 1, D27-400)

**Asked for:** SEC-13: the sign-in history took the first X-Forwarded-For entry, which the caller writes. SEC-25: the logo's SVG filter let `&#106;avascript:` and an href changed by `<set>` through.

**Shipped**
- `api/src/signIns.ts`: the address is X-Real-IP only (nginx sets it to the address it saw); X-Forwarded-For is no longer read.
- `api/src/modules/admin/groupSettings.ts`: `SVG_ACTIVE` also refuses `&#` and any `href`/`xlink:href` that does not start with `#`.

**Proved**
- `signIns.test.ts` 6/6: X-Forwarded-For starting with another address, X-Real-IP recorded.
- `groupSettings.test.ts` 25/25: two new refusals (an encoded javascript link; a link out of the picture).

**Left open**
- An SVG with an embedded picture (`<image href="data:image/png...">`, as Canva and Illustrator often export) is now refused too. Letting `data:image/` through, or PNG only (the council's alternative), is the owner's choice; not decided here.

**Commits:** see the master's merge of the wave 1 security lane.

## 2026-11-07 · Bring in old data: an old system's guests and bookings (D27-383 item 7, D27-396)

**Asked for:** item 7 of the owner's approved list (D27-383, `.local/hms-audit.html` Step 2): onboard a hotel with
history in another PMS (IDS, WinHMS, eZee, a spreadsheet). Guests from a file, columns matched on screen and kept per
hotel, duplicates shown for keep/merge/skip, every row's problems listed, all or nothing; future bookings as ordinary
confirmed bookings, refused where the room type is missing or the nights full, an advance a payment and never an
invoice, past stays history only; the owner and an Admin; each import recorded and undoable while untouched. Built
without asking (D27-396), helper copy `agent-aa96a3641a5fcd3a2`, migrations 280 (281 unused).

**Shipped**
- Migration **280** "old system import": `app.imports_old_data` (owner or Admin at the hotel, or a group
  administrator); `data_imports` (who, when, system, file, the column match, rows in, rows refused and why; pms_app
  inserts and counts its refused rows, never its undo), `data_import_items` (each guest made or filled, booking,
  advance), `imported_stays` (a past stay: no money); `reservations.agreed_rate` may be null on a booking still to
  arrive or that never did (`reservations_rate_by_arrival`); `app.undo_data_import` (security definer); patched in
  place: `app.forbid_mutation` and `app.forbid_guest_delete` (let exactly an undo's rows go, `app.import_undo_allows`),
  `app.guest_visits` and `app.guest_360` (a past stay is a visit and is listed "imported", nothing charged),
  `app.test_hotel_classes` (the three are trade), `owner_reset.orphans` (a guest brought in, or with a past stay
  brought in, is kept).
- Server `oldSystem.ts`: `GET /:code/imports`, `POST /:code/imports/:kind/check`, `POST /:code/imports/:kind`,
  `POST /:code/imports/:id/undo`; roleGate `own` for all four. The check is the save inside a savepoint, rolled back.
- Screen: Settings › Property › **Bring in old data** (`oldData.settings.ts`, `oldData/OldDataPage.tsx`,
  `data/oldSystem.ts`): the kind of file, the old system's name, Choose the file; the columns; every row and what it
  becomes; Check again and Bring in; Bookings with no rate yet; Brought in here with rows refused and Undo.
- Outside admin, named in the report: reservations' `book.ts` (`rateNotKnown` on a line: no price looked up, kept
  empty) and front door (`makeBooking`, `fileRows`, `fileDate`); front desk's check-in refusal (`operations.ts`) and
  `stays.ts` (`offeredTariff` null); the core's `types.ts` (`offeredTariff: number | null`) and `fixtures`; every
  screen that printed the nightly rate (`StayTable`, `StayDrawer`, `StayView`, `CheckInFlow`, `AmendStayFlow`,
  `MoveRoomFlow`, finance's `FolioPanel`) shows a dash for none; crm's Guest 360 says "Brought in"; activity's label;
  `roleGate.ts`.

**Decided under D27-396** (the owner reviews later)
- Who: the owner and an Admin, as the module switches - not the GM: an import writes a hotel's whole history at once.
- A file fault (a bad date, phone, email, GSTIN, plan or payment method, the same guest or reference twice, a guest
  to choose for) saves nothing; what the hotel cannot take (no such room type, nights full, a source not on its list,
  a guest in the house today, a booking already brought in) is refused, listed and recorded, and the rest saved in
  the same transaction - so "rows refused" means something on a saved import.
- Merge fills only empty fields (phone, email, notes, and the address and date of birth only where the guest has no
  ID-papers row); nothing on file is overwritten (book.ts's rule). One guest is merged into by one row only.
- The company, GSTIN and the ID's last four go in the guest's notes ("ID in IDS: Aadhaar ending 0123"): a guest record
  has no company field, and an ID nobody here has seen does not belong in the identity register (Form C, Form III,
  the registration card read it). The whole ID number is never kept or sent back (UIDAI; D25-37's last four).
- A booking's guest is the one guest on file with its phone or email (`app.guest_suggestions`, the desk's own
  suggestion), else a new record; two on file: a new record, said on the row.
- A rate is per night before GST. A plan left blank is EP (New booking's own). No rate: a dash (`rateNotKnown`),
  listed until the desk sets it, and check-in refuses it - in words on the server, and the database's constraint.
- An advance is a payment posting dated the day it was paid, `source_type` 'import', with its payments row; only from
  before the hotel's first day (`app.backfill_first_day`), so no drawer, no day's takings and no Night audit here
  count it, and no invoice. It is on the GST on advances report of the month it was paid (CGST Act s.13(2)), and in
  11B when its invoice is issued; **for the CA:** an advance the old system reported in the go-live month must be
  counted once.
- **The master's decision, under D27-396 (replacing my first choice, the voucher as for every booking):** an import
  sends its guests no message at all at import time - the old system confirmed them. A tick on a bookings import,
  "Send each guest our booking voucher", off by default and recorded with it (`data_imports.send_vouchers`), sends
  the hotel's voucher by email as for any booking. The sweep (guest messaging's `owedNow`) asks
  `app.quietly_imported` and skips the others; the desk's Send voucher still sends one when somebody chooses to, and
  later messages follow the hotel's settings. The list of imports says Sent or Not sent. Tested: an import sends
  nothing by default, the tick makes it owed (`oldSystem.test.ts`), the database's answer both ways (`admin.sql`),
  the tick starts off (`oldData.test.tsx`). Touched outside admin: `guest-messaging/jobs.ts` (`owedNow`) and its
  front door (exports `owedNow`, `LIMITS` for the test).
- A past stay is any row that ended by the business date; one in the house today is refused (checked in at the desk).
- Undo is all or nothing and deletes (as the owner's full reset does, through the guards' own allowance), refused
  once anything it brought in is later than the import or has anything hanging off it.
- The owner's full reset keeps a guest an import brought in, and one with a past stay brought in.

**Proved** (numbers in the report): `api/test/modules/admin/oldSystem.test.ts`, `src/modules/admin/oldData.test.tsx`,
`db/tests/modules/admin.sql` ("old system import"). Screens opened at 5189 as the owner (desktop and phone) and the GM.

**Left open**
- `src/test/migrationNumbers.test.ts` fails in this copy on the gap 270-279 until the master renumbers 280.
- Excel's old .xls is not read (save as .xlsx or CSV), as the rooming list.
- The hotel's Guests list counts bookings only; a guest brought in with no booking is on Guest 360 and the desk's
  suggestion, not on that list.

## 2026-11-07 · Backfill data: what happened before a hotel's first day (D27-398, D27-396)

**Asked for:** the owner's "option to backfill data for all the key parameters ... bookings, POS and cash", a Settings
section of its own that takes the essentials and the guest, with an option to send or not (`.local/build-all/backfill.md`).
Built without asking (D27-396).

**Shipped**
- Migration "backfill data" (written 264, renamed **266** on the master's word; refer to it by name):
  `backfill_stays`, `backfill_restaurant_bills`, `backfill_cash` - each with row security (read
  `app.reads_backfill`: owner, Admin, GM, and the Accountant; write `app.manages_hotel`), no delete for pms_app, the
  audit trigger, and one guard (`app.backfill_guard`): the date rule, the room or restaurant is the hotel's own, a
  correction needs its reason, a removed row is frozen, who and when are the database's. One room a night is an
  exclusion constraint. `app.backfill_first_day` (the earlier of `hotels.business_date` and the first night audit)
  and `app.backfill_refusal` (the one date rule, in words). Patched in place: `app.test_hotel_classes` (the three as
  a test hotel's trade, 262's way). Replaced whole: `owner_reset.orphans` (253's, plus one line: a guest with a
  backfilled stay is kept, or the full reset would stop on the new key), `app.guest_visits` (122's, plus the
  backfilled stays) and `app.guest_360` (212's, plus the backfilled stays in its list as `backfilled`; its nights and
  charged stay the live stays'). No column on `hotels`.
- `api/src/modules/admin/backfill.ts`: `GET /:code/backfill`, `POST /:code/backfill/:kind`, `PUT
  /:code/backfill/:kind/:id`, `POST /:code/backfill/:kind/:id/remove`; roleGate rules `BACKFILL` (`reservation`
  approve) and `BACKFILL_READ` (`invoice` approve). Activity names the three tables.
- The page: Settings › Property › **Backfill data** (`backfill.settings.ts`, `backfill/BackfillPage.tsx`,
  `backfill/summary.ts`, `data/backfill.ts`); the Accountant's read-only address `/h/:code/backfill` ("Backfilled
  records" in Find a screen; anybody with Settings is sent to the Settings page). Guest 360 says "Backfilled", and a
  dash for a stay with no figure (crm, two lines).
- The CRS workflow's email `backfill-bill` (`deploy/n8n/pms-send-crs.json`, one draft added; **the owner re-imports
  the workflow before a backfilled bill can go**; until then n8n refuses the kind and the stay says "Not sent").
- Manual A17.2, "Backfill data: what happened before the first day", pictures A17-57 to A17-59.

**Decided under D27-396** (the owner did not say):
- **Where:** Property group, after Set up this hotel, because it is part of bringing a hotel onto the system.
- **The first day:** the earlier of `hotels.business_date` and the first night audit's day (any run), because the
  night audit never moves `hotels.business_date` and a day must be live or backfilled, never both. The D27-393
  step S6 sets `hotels.business_date`, so it is read through it.
- **Message order:** "Only days before the hotel's first day ..." is said before "A date in the future ...", which
  is reached only when a hotel's first day is still to come.
- **A stay is at least one night** (departure after arrival); a day use is entered as its night.
- **ID is required** (type and number) for every stay, because the register is the hotel's guest record; a foreign
  guest's ID is the passport, with the visa or OCI number (none for Nepal and Bhutan, as Form III).
- **The ID lives on the register row only:** `guest_documents` is not written, so a past stay's paper never
  overwrites a returning guest's current document.
- **The guest:** the desk's own suggestion (`ReturningGuest`, "Same person" is the person's choice, D21-2) checked
  by `app.use_returning_guest`; otherwise a new guest record (name, phone, email, nationality). A correction changes
  the register only; the guest record is corrected on Guest 360.
- **A backfilled stay is a visit:** `app.guest_visits` (the desk's "Stayed with the group N times", Guest 360's
  Visits) counts each backfilled stay not removed, because Guest 360 said "Has not stayed with the group yet" above
  the guest's backfilled stay (seen in the pane), and the owner asked that a returning guest be recognised. Nights,
  Charged, First and Last stay stay the live stays' alone.
- **One payment per stay** (amount and method), because the brief asks "what was paid and how"; the method is one of
  the hotel's payment methods, stored by its word.
- **Restaurant bills:** amount, GST and total are typed as on the paper bill and not checked against each other
  (round-offs and service charges exist).
- **Cash:** amount, what for and who are required.
- **The summary:** rooms sold each night of a stay; a stay's room charges, GST, other charges and payment on its
  LAST NIGHT, because the paper bill is one document made at check-out and the last night keeps every figure on a
  backfilled day; a restaurant bill's total under its payment method; removed lines left out; a Total line.
- **The send tick:** by email only, because WhatsApp goes only through the CRS's approved templates (D27-266) and
  the live tax invoice goes by email only (D27-284); on Add only, so it is sent once and a correction never sends;
  greyed with the reason when sending is not set up (`canSend`), at a test hotel, or with no email typed. The
  hotel's guest-message switches are not asked, because this is sent only when a person ticks it, as the desk's
  Send invoice ignores them. A ticked save that cannot send is refused; one whose send fails is saved, and says so.
- **Who sees ID numbers:** the writers only (D25-38: the people who check guests in), so the Accountant reads the
  register without them; an Aadhaar shows its last four (D25-37).
- **The Accountant's screen:** a Front office address found by Find a screen, because the Settings space is closed
  to the Accountant and opening it is a change of role the owner has not made.

**Proved** (run here, 7 November)
- DB: `.local/dbtest.sh` - migration applied twice on `fidato_backfill`, the "backfill data" block of
  `db/tests/modules/admin.sql`: 23 of 23, FAILED=0, exit 0.
- API: `bash scripts/with-test-db.sh test/modules/admin/backfill.test.ts test/roleGate.test.ts test/resetOrder.test.ts
  test/modules/admin/activity.test.ts`: 100 of 100, exit 0. Workflow: `workflows.test.ts` 35 of 35.
- Web: `backfill.test.tsx` 7 of 7; navigation (25), settings console, spaces, admin, setup wizard, crm, boundaries.
- Seen in the browser pane (page text; screenshots time out while the pane is hidden): the Owner's page, the four
  tabs, the Day by day figures by hand, the refusal of a stay still in on the first day, phone width as cards with
  no sideways scroll, the Accountant's read-only page without ID numbers, the Owner sent from `/h/5EL/backfill` to
  Settings.

**At the master's merge of cp6 (7 November)**
- 266 now follows cp6's 265, so there is no gap.
- The guard's removal is frozen as it stood. It is `new := old`, plus the removal's reason, who and when. Before
  this, a removal could change a figure in the same write. The test now tries that write and expects the rate kept.
- The pictures are now A17-57 to A17-59, because cp6's A17-56 is "Several rooms".
- The `backfill-bill` email now sits after cp6's `report` email in `pms-send-crs.json`.

**Left open**
- The owner re-imports `deploy/n8n/pms-send-crs.json` before a backfilled bill can be emailed.

---

## 2026-11-06 · Two-step sign-in; Shimla and Amrapali can never be reset; staging and standby steps (D27-384, D27-396)

**Asked for:** the safety work the owner put before every feature (D27-384), the parts that cost nothing, built
without asking (D27-396): (1) two-step sign-in with an authenticator app in our own API; (2) the server itself refuses
a full reset of SHI and AMR (D27-381); (3) staging server and standby database as steps only.

**Shipped**
- Migration 257: `group_settings.two_step_required` (off); `staff_two_step` (key, hashed recovery codes, last step
  taken) and `two_step_log` (every code typed; a right one is that sign-in's pass), both closed to pms_app;
  `app.two_step_state/my_two_step/has_two_step/two_step_begin/two_step_try/two_step_passed/two_step_off/
  set_two_step_required`; the test hotel's classes (`group`).
- `api/src/modules/admin/twoStep.ts`: RFC 6238 with `node:crypto` (SHA-1, 30 s, one step either side, never a step
  twice), the five routes, and `twoStepRefusal`, which `server.ts` asks for every person's request (403 with
  `twoStep: "code" | "setup"`, the two-step routes excepted; a sign-in owing nothing is not asked again for a minute).
  People's list says `twoStepOn` / `mayTwoStepOff` (`app.has_two_step`, `app.may_see_sign_ins`).
- Website: `components/TwoStep.tsx` - the code page after the password (`TwoStepGate`), the account menu's
  `TwoStepDialog` (set up: QR code by `qrcode`, the key as text, one code, ten recovery codes shown once), Settings →
  Signing in's `TwoStepRequiredCard`, People's "Two-step on" pill and "Two-step off" with a reason.
- Migration 258: `hotels.reset_locked`, true for SHI and AMR on every replay; `owner_reset.refusal` refuses it first
  (so the button's dry run and clear, and `reset-property.ts`, all refuse, naming why); a trigger refuses lifting it;
  `test_hotel_hotels_columns` (not copied).
- `docs/go-live/STAGING.md`, `docs/go-live/STANDBY.md`: what each is for, what Oracle's public pages say it costs
  (no price could be read: said so), numbered steps by where they run. Nothing run, nothing read on the server.
- Manual: A0.1 (two-step: set up, sign in, recovery codes; A0-15 to A0-17, A0-5 retaken), A17.13 (requiring it,
  switching somebody's off; A17-46 retaken), A16.6 (the pill and the button).

**Decided under D27-396** (the owner reviews later)
- The key is kept like the sign-in history and the guest's codes: a table no policy opens, reached only through
  definer functions; the API is handed it only inside a try already counted. Not also encrypted with a server key,
  because that adds a setting a lost copy of locks everybody out; add one if backups ever leave the bucket unencrypted.
- The limit counts only wrong codes, 5 in any 15 minutes, per person; the sixth try is refused before it is checked
  (429), with the reason. Every try is kept in `two_step_log`; a wrong one is also a line in the server log.
- Who switches somebody's off: the owner anybody's, an owner or Admin the people at their hotel - the same people who
  read and sign out their devices (`app.may_see_sign_ins`), so no new rule. By that rule an owner or Admin may also
  switch their own off; nobody else can switch off their own.
- The group setting is the owner's or an Admin's, and **switching it on is refused until their own is on**, so it
  cannot lock out the person switching it. It applies from each person's next request, not only their next sign-in
  (a desk sign-in lasts until signed out); the gate's minute means up to a minute late.
- "Required" covers the owner (a group administrator or owner at a hotel), Admin, GM and Accountant (`finance`)
  roles anywhere.
- The authenticator's label is the group's name from Settings (`Hotel PMS` when none), never a name in code (D21-27).
- The development sign-in names each sign-in (`x-dev-sign-in`, kept in the tab like the dev subject), so two-step is
  asked once per dev sign-in exactly as for a real one; the API tests name theirs.
- The reset lock cannot be lifted at all, by anybody, without a migration that drops its trigger.
- Staging gets its own Firebase project and no live data, not even "anonymised" (DPDP Act 2023: personal data only
  where needed); standby promotion is a person's decision, never automatic.

**Frozen core files touched** (the smallest edits): `api/src/auth.ts` (`subjectFor` became `signInFor`, which also
returns `auth_time`), `api/src/server.ts` (the gate after sign-in, `authTime` on the context, `x-dev-sign-in` in
CORS), `src/lib/session.ts` (status `two-step`), `src/lib/api.ts` (the dev sign-in's time), `src/App.tsx` (the gate
screen), `src/components/app/AccountMenu.tsx` (the menu item and its dialog). Also `api/src/roleGate.ts` (five rules)
and `scripts/check-no-dev-login.mjs` (one marker).

**Found:** React's development double start made two keys at set-up; the screen showed one and the server kept the
other, so the app's code was refused (the manual's picture run). `SetUp` now starts once (a ref).

**Proved** - fidato_safety at 258; a scratch database for every test run.
- API (`with-test-db.sh`, six files): twoStep 13/13 - no code, a wrong code, the same code twice, a used recovery
  code, the limit (429 with the right code), reception and the GM refused, a reason required, the setting refused to
  the GM and to an Admin without their own, and when on an Admin sent to set up while reception goes on; ownerReset
  18/18 (3 new: the button's dry run and clear and the script refuse ORL, the lock cannot be lifted); roleGate,
  apiGate, signIns, resetOrder: 127 of 127 in all.
- Database (`db/tests/run.sh`): two-step sign-in 15/15, reset lock 4/4; the whole run 1,911 assertions, exit 0.
- Whole gates in this copy (7 Nov): `npx tsc -b --force` no output, exit 0; web `npx vitest run` 232 files,
  1,543 tests, exit 0; API all 242 files: the full run reached 198 before Postgres stopped (6 Nov, 22:25), 195
  green and 3 timed out under load (guestDoorBehindTheCode, suAvailability, chargeDoor; the PC at 97%), which passed
  alone with my six files (9 files, 186 tests, exit 0); the 44 not reached passed in one run (119 tests, exit 0).
- On my own database: fake SHI and AMR made after 258 were locked by the next replay; `reset-property.ts SHI` and
  `AMR --fresh-start --yes` both printed "... can never be reset: the owner locked it (D27-381). Nothing was changed."
  and exited 1; lifting the lock by hand was refused.
- Browser (5181): set up from the account menu as the GM (QR, key, code, ten codes), the code page on the next
  sign-in, a wrong code's sentence, a recovery code let in and the dialog then said 9 left; People as the owner showed
  "Two-step on" and "Two-step off"; Signing in showed the card, and switching on was refused with the reason.

**Left open**
- The Connection health screen does not watch a standby yet (STANDBY.md says to check weekly by hand).
- Staging and standby: the owner's account type and the Oracle prices are unknown until STAGING.md S1.

---

## 2026-11-02 · Cancel a night audit, on a property's page (the owner's D27-390)

**Asked for:** the owner: the owner or an Admin cancels a night audit from the Admin section, recorded as a mistake.

**Shipped:** `pages/Property.tsx` shows the night audit service's `CancelAudits` card (its front door) to `can(role, "view", "role")` - the owner and an Admin, the server's `UNDO_DAY`. The card, its data and its routes are the night audit's; see that service's CHANGELOG.

**Proved:** see the night audit's entry (the API refuses the GM and reception; the card opened on the local demo).

---

## 2026-10-29 · A photo Drive would not delete is tried again every hour (D27-380; release 16)

**Asked for:** the owner, D27-380: a photo Drive refused at a clear is retried automatically, not only at the hotel's
next clear (which a live hotel never has).
**Shipped:** `ownerReset.ts` `retryListed()` asks Drive again for the whole `owner_reset.id_photos_in_drive` list
through `removeListed` (the same `remove`), striking each off once deleted; nothing without the photo store, nothing
when the list is empty. `jobs` runs it every hour, started and stopped by `server.ts` like the other timers (never
under the tests). The window's, the script's, the README's and A16.3's sentences say "every hour".
**Proved:** `ownerReset.test.ts`: refused stays listed; no store asks nothing; then deleted and struck off.

## 2026-10-29 · The full reset deletes the cleared guests' ID photos in Google Drive (D27-379; release 15)

**Asked for** (the owner, D27-379: a cleared hotel keeps no IDs; the backup keeps the records, the photos go for good): the dry run and the window say how many ID photos go; the clear collects exactly its own photo rows' Drive files and has Drive delete them only AFTER the commit, the way a removed photo's file is deleted; a Drive failure said by count and not forgotten; the script either deletes them too or refuses; the reset login no wider; counts only on any screen.

**Shipped**
- **Migration 250 edited in place** (unshipped, release 15): `owner_reset.id_photos_in_drive` (the file's id, its hotel, its code - nothing of a guest); `owner_reset.drive_files(hotel)` - of the photo rows the clear removes, those whose file Drive still holds (kept, or removed with `drive_delete_failed_at`), plus any an earlier clear listed; `counts()` gains `idPhotos`; `clear()` lists the files before its deletes, in its own transaction (undone with it), hands them back as `idPhotos`, and the audit line gains `idPhotos` (how many). pms_app gets USAGE on the schema and SELECT, DELETE on the list only; the reset login still counts and clears and nothing else.
- **`api/src/routes/idPhotos.ts`**: `removeListed(db, files)` - each file through the existing `remove` (the n8n workflow, its 30 s wait), struck off the list once Drive says deleted; 8 at a time, none started after 20 s (inside nginx's five minutes even after a four-minute backup); returns `{ deleted, notDeleted }`. `photoStoreSet()`.
- **The route**: after `commit`, `removeListed` on the API's own pool; the answer carries `idPhotos: { deleted, notDeleted }` and never the list. The dry run is refused, before the backup, for a hotel with ID photos when the photo store is not in the server's settings.
- **`reset-property.ts`**: prints the count; refuses, before anything, a hotel with ID photos when this run cannot reach the photo store (run as postgres it cannot read `api/.env`); otherwise deletes them after its commit and prints counts only, exit 1 when any is still in Drive.
- **The screen**: "Also deleted, for good: N ID photos of guests, from Google Drive. The backup keeps the records, not the photos." before the code is typed; afterwards "N ID photos deleted from Google Drive." and, if any, "N could not be deleted from Google Drive now: written down, and tried again at this hotel's next clear."
- **Docs**: manual A16.3 (built), `deploy/README.md` "The owner's full reset", `MODULE.md`.

**Proved** (scratch databases only): API `npm test -- test/modules/admin test/resetOrder.test.ts test/guestIdPhoto.test.ts test/testHotels test/roleGate test/routes` 26 files, 508/508 (ownerReset 14, was 10; the first run of the set had one failure, testHotels' voucher PDF text read empty, which passed alone 69/69 and in the rerun of the whole set); database suite 1840/1840 ("owner full reset" 24, was 20); `rerun.sh` all 250 re-runnable; web `vitest src/modules/admin src/test` 162/162; `tsc` API and app clean. **Each guard fails when taken out** (broken, run, restored from a saved copy): Drive asked before the commit (`committed: false`); the list in the answer (a Drive id on the screen); no store refusal (the refusal test); struck off whatever Drive said (the kept one gone from the list); no hotel filter (ORB's photo counted and deleted - API, and 3 database checks); no still-in-Drive filter (3 counted, not 2); pms_app without the grant (the deleted one stayed listed); the clear listing nothing (nothing deleted); the script's refusal (it cleared); the script not asking Drive (ORB's file stayed); the window's line and the answer's sentence (web); the reset login granted the list ("nor reads the list" failed).

**Left open**: a way to try again for a photo Drive would not delete, other than the hotel's next clear (a question for the owner); a pending upload whose file reached Drive without its id is not deletable by id, as today.

## 2026-10-29 · Clear this hotel and start today: the owner's full reset (D27-342, D27-365 (3); release 15)

**Asked for** (`docs/plans/owner-full-reset.md`, the owner's four answers as recommended): a button on Admin → Properties for each real hotel, for the one account whose e-mail is the server setting `RESET_OWNER_EMAIL` (not a role); the count first, from the script's own lists; the hotel's code typed; a backup first, its name shown; the clear in one transaction, as `--fresh-start`; the business date today; invoice numbers carrying on; one audit line; refused while a guest is checked in; one hotel at a time; the test hotels' own Reset left as it is; a separate, narrow database login, since pms_app cannot lift the append-only guards.

**Shipped**
- **The clearing moved into the database** (migration 250 "owner full reset"): `owner_reset.steps()` and `.guards()` are the script's CLEAR + FRESH and GUARDS + FRESH_GUARDS, in the same order (with cp6's four supplier dues tables); `.counts(code)` is the dry run - per table, the guests that go, and the refusal (a test hotel; a guest checked in, named); `.clear(code, fresh, actor, backup)` lifts the guards the way the script did (`alter table ... disable trigger` inside the transaction, back on before it commits), asks for the refusal again under those locks, deletes, sweeps the guests left with no stay elsewhere, sets rooms vacant and clean, sets the business date to today, leaves the invoice and VAT series alone, and writes ONE `OWNER_RESET` audit line (who, which hotel, rows removed, the backup's name). The booking-group clause now reads "no booking at ANOTHER hotel", so the dry run's count is exactly what the clear removes.
- **The login** `pms_owner_reset`: made with NO password; USAGE on schema `owner_reset` and EXECUTE on `counts` and `clear`, nothing else - no table, not the `app` schema, not the clear's own parts. The functions run as the tables' owner (pms_migrate). pms_app cannot reach them.
- **`api/scripts/reset-property.ts`** calls the same two functions: its dry run prints `counts`, `--yes` runs `clear` in one transaction. The script and the button cannot differ. It now refuses a test hotel and a guest checked in, as the button does.
- **The route** `api/src/modules/admin/ownerReset.ts`: `GET /api/admin/owner-reset` ({ yours }), `GET | POST /api/admin/hotels/:code/owner-reset`. Every refusal before anything is written: the e-mail (unset = nobody), `RESET_DATABASE_URL`, `RESET_BACKUP_SOCKET`, the typed code, the count's refusal; then the server's own backup through `RESET_BACKUP_SOCKET` (`deploy/fidato-backup-now.socket` + `@.service` run `fidato-backup` as postgres, which copies it off the server when the bucket is set) - a failed backup clears nothing; then the clear on the reset login, which must reach this API's own database. roleGate: three `own` rules.
- **The screen**: `components/OwnerReset.tsx` on each real hotel's card (open and closed), drawn only when the server says `yours`; the count in plain words, the code typed (`TypedConfirm`, now shared with the test hotels' Reset), then "Removed N records. The backup is <file>, copied off the server. The business date is now <date>."
- **Docs**: `deploy/README.md` "The owner's full reset" (the owner's four steps, each labelled where it runs), `api/.env.example`, the manual A16.3 (the Properties chapter; built), `MODULE.md`.

**Found** (29 October): the booking-group clause - the script's since D27-298 - took a group with no bookings whose group bill was at another hotel, and the clear stopped on the key with nothing done; found by running the script on the database suite's own data (Pune, `--fresh-start --yes`). It also took a group another hotel leads that had no bookings yet. Now a group goes only when nothing at another hotel holds it (bookings, a group bill) and no other hotel leads it; a check in `db/tests/modules/admin.sql` fails on the old clause (the clear itself errors).

**Proved** (`npm test` and `db/tests/run.sh` only, scratch databases): API `npm test -- ownerReset resetOrder testHotels inventory businessDate roleGate test/modules/admin` 37 files, 584/584 (ownerReset 10, resetOrder 5, testHotels 69, roleGate 79, businessDate 7, inventory 92); database suite 1836/1836 ("owner full reset" 20, "test hotels" 89); `rerun.sh` all 250 re-runnable; web `vitest src/modules/admin src/components/app src/test` 270/270; `tsc` API and app clean; the script on the suite's data: Pune cleared (8 rows, the audit line written), Agra refused naming its guest. **Each guard fails when taken out** (break, run, restore): the e-mail check (a group administrator's clear went through, 200 not 403); the unset setting (500 not 403); the typed code (200 not 400); the route's checked-in question before the backup (a backup was taken: 1 not 0); the database's checked-in refusal (no sentence); the business date (not today); the invoice series put back to 1; a table granted to the login (it read reservations); the dry run missing a table (the counts differed); the group clause (above).

**Left open**: the questions in the helper's report - the script now refusing a guest checked in; the per-row audit lines a clear writes (as the script always has); the socket units not yet installed by `launch.sh`; a customer's copy; the A16 picture.

## 2026-10-19 · Guest documents like the old system's (the owner's D27-344 to D27-348)

**Shipped** **Settings › Property › Documents** (D27-348): one tab per document (tax invoice, proforma bill, registration card, booking voucher, restaurant bill), when it prints and a link to where that is set, and a sample - the real component with the hotel's header and a made-up guest, SAMPLE · NOT VALID, no GSTIN - with **Print a sample** (pick the printer, or Save as PDF); the voucher's sample is the server's PDF (`pages/property/Documents.tsx`, `property.settings.ts`). **Proved** `documents.test.tsx` 5/5. The root `CHANGELOG.md` has the whole entry and the gate numbers.

## 2026-10-15 · The Roles screen names what the Waiter and the Bar do in the restaurant (the owner's D27-329 (4), POS-35)

**Asked for:** a line or rows under the matrix, in the screen's own style, naming the restaurant rights the Waiter and the Bar hold by name, true to roleGate.
**Shipped:** `pages/Admin.tsx` (`RolesPage`): under the footnote, a second line with the restaurant glyph: "The restaurant is not in the matrix: the server lets the Waiter and the Bar in by name, for ringing up an order, printing the kitchen's KOTs, answering a table booking and closing the restaurant's day, and for reading the restaurant's orders, the menu, the kitchen's KOTs, the restaurant's outlets and the restaurant's day. Ringing up an order includes sending the KOT, giving a discount, printing the bill and taking payment. The Bar orders only the dishes on the menu's Bar tab." The phrases are roleGate's own (`doing`), kept in `restaurantRights.ts`; `api/test/modules/pos/barRole.test.ts` fails if they differ from every roleGate rule naming `pos` or `bar`. No second table: the matrix stays the screen's one table.
**Proved:** `admin.test.tsx` "D27-329 (4)" failed on the old screen (no line), passes; the roleGate check passes for both roles. Opened as the owner on the scratch copy (`/settings/people/roles`): the line under the matrix.
**Left open:** the chef's and the kitchen manager's by-name rights (the pass, the day end) are not on the line - not asked for. Figure B2-01 does not show the line yet.

## 2026-10-14 · Waiter and Bar on People and the Roles screen; the GM managing people (the owner's D27-324 (2), (3), (5))

**Asked for:** "Till Operator" read as "Waiter" with a true description; a new Bar role, given on People like any role; the Roles and permissions screen to show the GM managing people, not "View".
**Shipped** (by the POS helper, whose entry in `src/modules/pos/CHANGELOG.md` has the rest): `pages/People.tsx` `ROLE_WHAT` - Waiter "Orders, KOTs, bills and payment; the restaurant's day end", Bar "The waiter's work, on the bar's menu only"; the labels and descriptions come from `src/lib/permissions.ts`. The Bar is offered wherever the waiter is (`app.grantable_roles` follows `app.assignable_roles`, migration 223). The GM's `user` grant is view, create, edit (`api/src/permissions.ts`), so the Roles screen's Users row reads "View, Create, Edit" for the GM, as for an Admin; the server's people routes were already the database's to decide (`own` in roleGate).
**Proved:** `admin.test.tsx` "offers the restaurant's roles as Waiter and Bar" and "the Roles screen shows the GM managing people" failed on the old code ("Waiter" and "Bar" missing) and pass.
**Left open:** the Roles screen shows only the matrix, so the restaurant roles' by-name rights are not on it (POS-35, the owner's question).

## 2026-10-14 · Add a property says a new hotel has no room types yet (the owner's D27-322)

**Asked for:** after Add a property the message read "0 room types from the template" - correct (a new hotel starts with none, D27-263) but it read like a failure.
**Shipped:** the reply's `next` and the message after Add a property: "No room types yet - add them in Set up this hotel." (the count is no longer printed). The key panel, the grey line under the cards and the missing-key refusal no longer say a property is made with its room types: "Creating a property makes the hotel and its invoice series; its room types and rooms are added in Set up this hotel." The manual's A16 says the same (rebuilt). Wording only; what happens is unchanged.

## 2026-10-14 · A test hotel's code is "T" + the real code (the owner's D27-320)

**Asked for:** D27-320: a new test hotel's code is "T" + the real code (TSHI, TAMR), not the real code + "T" (SHI's became "SHIT" on live); existing test hotels keep theirs; and the steps for the owner to remove SHIT and make TSHI after the release.
**Shipped:**
- Migration `221_test_hotel_code_starts_with_t.sql` (written as 220; renumbered at merge after 218-220): `app.create_test_hotel` re-created, same signature, `security definer` and `search_path`, its body word for word but the code: `'T' || left(code, 9)`, or the first free `'T' || left(code, 9 - digits) || n` for n = 2 ... 99 (ten characters at most, `hotels_code_format`). Create or replace, so its grants and comment stay; re-runnable.
- `db/tests/modules/test-hotels.sql`: THR's test hotel is TTHR (and its invoice series); SHI's is TSHI; with a real TAMR in the way, AMR's is TAMR2.
- `api/test/modules/admin/testHotels.test.ts`: its test hotel is TTHA (was THAT) throughout; `src/modules/admin/testHotels.test.tsx`: the stubbed answer is TAGR. No screen or manual text names the code's shape, so no wording changed. `src/test/app.ts`'s `TEST_HOTEL = "5ELT"` (core, a fixture no rule reads) left alone.
- `MODULE.md` (the rule, and that no screen removes a test hotel), `DEFECTS.md` ADM-23.
**Found:** no screen removes a test hotel: D27-296 gave make, reset and re-copy only, and taking a property out of service keeps its code and its place as SHI's one test hotel, so Properties never offers Make a test hotel for SHI while SHIT is there. Removing SHIT is a database step on the server (below).
**Proved:**
- Database, `db/tests/run.sh` through `dbq.sh`: without 220, 5 failed, all in test hotels and all this change's (THR's made THRT and its series THRT; SHI's made SHIT; AMR's made AMRT); with 220, all 1697 assertions pass. `db/tests/rerun.sh`: all 218 files re-runnable.
- API (`dbq.sh`, `with-test-db.sh`): `test/modules/admin/testHotels.test.ts` 69 of 69 (not run without 220).
- Web: `src/modules/admin/testHotels.test.tsx` 15 of 15 (the stub's code is read by nothing, so it passes either way). `bash scripts/gates.sh d27-320 quick`: web types, API types and stripping exit 0; web tests 185 of 188 files: `migrationNumbers.test.ts` (the 218-219 gap, Left open (1)), and `admin.test.tsx` ("the group administrator sees the switches") and `reservations/newBookingFields.test.tsx` (20 s timeout), both under load only: run alone, 39 of 39.
- The owner's steps 3 to 5 rehearsed on a kept scratch database (`fidato_gate_4327`, dropped after): SHI with SHIT made by 212's rule and two people on it, then 220; the look listed them and "Group Owner" as maker; the removal reset it (the audit's `TEST_RESET` by Group Owner), cleared 27 setup rows, took 2 people off and deleted it; then `app.create_test_hotel` (what Make a test hotel calls) made TSHI. With no SHIT the removal stopped at its first check, nothing changed. The keys to `hotels` that could stop the delete are all on group or trading tables, which the reset empties for a test hotel.
- Not opened on screen: no screen changed.
**The owner's steps, after the release that carries this migration** (rehearsed on a scratch copy of the database, never on `fidato`; nothing was run on the server):
1. *The owner's PC, PowerShell:* `ssh -i "$HOME\Downloads\ssh-key-2026-09-01.key" opc@130.210.49.220`
2. *The server, in that ssh session:* a backup first, `sudo -u postgres /usr/local/bin/fidato-backup /var/backups/fidato` (a green ✓ and today's file).
3. *The server:* `sudo -u postgres psql -d fidato`, then paste the look (it changes nothing). Write down the people it lists; `made_by` must read `t` under both `is_group_admin` and `is_active`.
   ```sql
   select t.code, t.name, r.code as test_of, t.is_active,
          (select count(*) from reservations where hotel_id = t.id) as bookings,
          (select count(*) from invoices where hotel_id = t.id) as invoices
     from hotels t join hotels r on r.id = t.test_of where t.code = 'SHIT';
   select s.full_name, s.email, sh.role, s.test_only
     from staff_hotels sh join staff s on s.id = sh.staff_id
    where sh.hotel_id = (select id from hotels where code = 'SHIT') order by s.full_name;
   select s.full_name as made_by, s.is_group_admin, s.is_active
     from audit_log a join staff s on s.id = a.actor
    where a.action = 'TEST_CREATE' and a.hotel_id = (select id from hotels where code = 'SHIT');
   ```
4. *The server, same psql:* paste the removal. It acts as the person who made SHIT (the audit names them), resets it (the audit gets its `TEST_RESET`), clears its copied setup, takes its people off it and deletes it. It ends with `COMMIT` and a list showing SHI only. If it stops on an ERROR, nothing changed: send the message to the master.
   ```sql
   \set ON_ERROR_STOP on
   begin;
   do $$ begin
     if not exists (select 1 from hotels t join hotels r on r.id = t.test_of
                     where t.code = 'SHIT' and r.code = 'SHI') then
       raise exception 'SHIT is not SHI''s test hotel. Stopped; nothing changed.';
     end if;
   end $$;
   select set_config('app.user_id', (select actor::text from audit_log
     where action = 'TEST_CREATE' and hotel_id = (select id from hotels where code = 'SHIT')), true);
   select app.reset_test_hotel(id) as removed from hotels where code = 'SHIT';
   select set_config('app.test_reset', (select id::text from hotels where code = 'SHIT'), true);
   select app.test_hotel_clear(id, 'setup') as setup_removed from hotels where code = 'SHIT';
   delete from staff_hotels where hotel_id = (select id from hotels where code = 'SHIT');
   select * from app.delete_property('SHIT');
   commit;
   select code, name from hotels where code in ('SHI', 'SHIT');
   ```
   Then `\q` and `exit`.
5. *Browser, pms.fidatohotels.com, signed in as the owner:* Properties, SHI's card, **Make a test hotel**. It is made as TSHI, "<SHI's name> · TEST", with SHI's setup copied as it is that day.
6. *Browser:* People, each person written down in step 3, **Give access**, TSHI, the same role. A person added for testing has no hotel between steps 4 and 6.
**Left open:** (1) the migration's number is the master's at merge (220 leaves a gap after 217 in this copy, which `src/test/migrationNumbers.test.ts` reports until 218 and 219 are merged). (2) Removing a test hotel from a screen would need the owner's word; not built (D27-296 has no remove). (3) AMRT keeps its code unless the owner asks.
**Commits:** `e26debe0` (migration and database checks), `8d21a47a` (API and web tests), and the notes.

## 2026-10-14 · The Profile checklist does not ask a test hotel for a GSTIN (the owner's D27-319 (1))

**Asked for:** the item left open on 13 October: "What this property still needs" (`GET /:code/commissioning`) stops asking a test hotel (`hotels.test_of` set) for a real GSTIN and stops counting it as blocking, as the wizard already does (D27-316 (6a)).
**Shipped:** `api/src/modules/admin/commissioning.ts`, `commissioningChecks`: for a test hotel the "A real GSTIN" check is left out (as "menu-tax" is left out of a hotel with no menu), so it neither shows nor blocks; a real hotel is asked as before. The test-hotel question is asked once there (`isTestHotelId`) and handed to `setup.ts` as `figures.test`, which no longer asks it itself. `MODULE.md` updated.
**Proved:** API (through `dbq.sh`) `setupWizard.test.ts` 26 of 26 with the new case "the Profile checklist does not ask a test hotel for a GSTIN, or count one as blocking" (SWT: no `gstin` check, not in `blockedBy`; the real SWR: both); before, on a scratch copy of the old code, that case alone failed ("expected [ 'gstin', 'tax-rules', ... ] to not include 'gstin'"), the other 25 passed. On my copy's API (`fidato_d319`): 5EL "8 of 10", blocked by "A real GSTIN" (its dummy number); 5ELT "7 of 9", blocked by nothing, no GSTIN line; the Profile page of 5ELT showed "7 of 9 settled" and "Everything that stops a booking is settled". The wizard's profile step: 5EL "Still missing: a real GSTIN (the one set is a dummy).", 5ELT done.
**Found, not changed:** the GSTIN line's own detail still says "It PRINTS on the tax invoice" in capitals (the same kind as D27-319's "OFFERED"; not in the decision).
**Left open:** the manual's A17.2 (lines in the master's report).

## 2026-10-13 · The setup wizard's details; the provisioning key's words (the owner's D27-316 (6); the master's addition)

**Asked for:** D27-316 (6a)-(6d) and one line from the master. (6e) was left as it is on purpose: a bank-details change by someone since taken off the roster still shows no name.
**Shipped:**
- (6a) `api/src/modules/admin/setup.ts`: the profile step asks `isTestHotelId` and, for a test hotel only, skips the GSTIN (both the "done" test and the "Still missing" list); address, phone and email are still asked. A real hotel is as before. The Profile checklist (`commissioning.ts`, `GET /:code/commissioning`) is NOT changed and still lists the GSTIN for a test hotel.
- (6b) the same file: step 8 is by hand (`byHand(ok("cancellation"), "No cancellation terms yet.")`): a hand Completed is accepted, it ticks itself once a cancellation policy exists, and it still says what is missing while it is not done. `byHand` takes an optional detail.
- (6c) `setup/SetupBar.tsx`: on the setup page (`/settings/property/set-up-this-hotel`) and its hotel address (`/h/:code/setup`) the bar is not drawn and the remembered step is forgotten. The Restaurant's own `/pos/:code/setup` is another screen and keeps the bar.
- (6d) `STEP_TITLES` says "Prices" for step 5, so the bell ("Setup: Prices") and the summary ("Before the first booking: ... Prices.") name it as the page does. `STEP_TITLES` stays the API's one list (the API cannot import the website's `setup/steps.ts`); `setupWizard.test.tsx` reads both and fails when they differ.
- Master's addition: `flows/StaffAdmin.tsx` Add-a-property form, the provisioning key's placeholder "the key for this deployment" now reads "the provisioning key" (the input's `autoComplete` untouched).
- `MODULE.md`: the setup paragraphs.
- Core, with the master's exception (one line beyond `ui.ts`): `src/lib/ui.ts` `toggleSection(key, shownFolded)` and `src/components/app/Sidebar.tsx` passing `isFolded` - a menu section now opens or folds on the first click (see root report; test `src/components/app/sidebarFold.test.tsx`).
**Found:** a step the person ticked by hand because its rows could not show it done (step 8 now, like Charges before it) offers Undo even when it ticked itself from the rows; Undo then clears nothing. Left as is (not new).
**Proved:**
- Web, `setupWizard.test.tsx` 48 of 48 (44 before; 4 new). Seen failing first on the old code: "is not drawn on the setup page itself, and forgets its step there" and "is not drawn on the setup's hotel address either, though a step is remembered" (both: bar still drawn); "have the same title on the page as the server's bell and summary give them" (with the API's old "A price on every room type": expected "Prices"); a guard that the Restaurant's setup keeps the bar passed before and after. 
- API (through `dbq.sh`), `test/modules/admin/setupWizard.test.ts` 25 of 25 with `guest-messaging/messagesAndReports.test.ts` (41 of 41 together). Seen failing first: 7 - the go-live sentence (words updated to "Prices."), "Cancellation terms may be marked Completed by hand, and tick themselves once terms exist" (expected `automatic: false`), the two test-hotel profile cases (the GSTIN was named / the step stayed todo), and "names step 5 as the page does" (received "Setup: A price on every room type"); two later bell cases failed only because that one left its reminder behind.
- On screen: the Rates screen opened with `?setup=prices` showed "Setting up this hotel: step 5 of 18, Prices"; Settings > Set up this hotel (from the menu, not through Back to setup) showed no bar, and the Dashboard after it none, with `sessionStorage` empty. A test hotel made there (5ELT) read step 1 Hotel profile Done with no GSTIN, while the real hotel still read "Still missing: a real GSTIN (the one set is a dummy)"; its step 8 offered Completed, and pressing it read "Done - Marked done by Group Owner". Properties > Add a property: the key box reads "the provisioning key", `autocomplete` still "new-password". The bell's reminder title for step 5 was proved by the API test only (step 5 was done in the demo).
**Left open:** (1) the Profile checklist on the Profile page (`GET /:code/commissioning`) still asks a test hotel for a real GSTIN and calls it blocking; the owner's call whether it should skip it as the wizard now does. (2) The manual: no chapter on `manual-rest` describes the wizard yet, so no line to change; cp6's A0 line 141 ("Click a section's name to fold or open it") is now true as written.

---

## 2026-10-13 · The setup bar stays; ADM-22 fixed; the first group's note (the owner's D27-312)

**Asked for:** D27-312's two small jobs, plus one line from the master.
**Shipped:**
- `setup/SetupBar.tsx`: "Back to setup" now STAYS on every screen visited in
  that browser tab, with the last `?setup=<id>` seen for that hotel, until the
  person presses "Back to setup" or closes it (a new close button, "Close the
  setup bar" for a screen reader, which also takes `?setup` out of the address
  it is pressed on). The step is kept in `sessionStorage`
  (`fidato.setup-bar.<code>`), every read and write in try/catch: where the
  browser blocks it the bar is as it was, only while the address carries
  `?setup`. Nothing else about the bar changed.
- ADM-22: `api/src/modules/admin/bankDetails.ts` GET names who changed the bank
  details with `app.colleague_name(b.changed_by, b.hotel_id)`, not a join to
  `staff`, so a GM sees the group owner's name. `DEFECTS.md`: ADM-22 FIXED.
- `setup/steps.ts`: the first group's note now reads "These five are what the
  hotel needs before it can sell a room and bill it correctly." (the old
  sentence said a booking, a bill or the night audit would refuse; with the
  dummy GSTIN nothing refuses and the invoice prints the made-up number). No
  test asserted the old words.
**Found:** a person who was on the hotel's roster and has since been taken off
it, and is not a group administrator, now shows no name on the bank details
(the function's rule; the same as the setup steps' "chosen by"). Arriving at the
setup page by the Settings menu while the bar is remembered shows the bar on the
setup page itself until "Back to setup" is pressed (see the report's question).
**Proved:** `setupWizard.test.tsx` 44 of 44 (36 before; 8 new for the bar:
stays on the next screens in the same step; keeps the last step seen; gone
after Back to setup and not back on the next screens; gone after the close
button, on the screen that carries `?setup` and on the next ones; closes from a
screen reached without `?setup`; comes back when a screen is opened from the
setup again; remembered per hotel; as before with storage blocked). All eight
failed on the old bar first, each for its own reason ("expected undefined to be
'Setting up this hotel: step 5 of 18...'", no "Close the setup bar" button).
Then the bar broken three ways at once (Back to setup not forgetting the step,
the close not redrawing, one key for every hotel) failed exactly the three tests
named for them and the file was restored. `voucherSettings.test.ts` 37 of 37
(36 before; "name the group owner to the hotel's GM, when the group owner changed
them" failed first, "expected null to be 'Group Owner'") and the API
`setupWizard.test.ts` 20 of 20, through `dbq.sh`.
`bash scripts/gates.sh d27-312-bar-adm22 quick` on the committed tree (2eb10dbc,
clean): web types, API types and the stripping check exit 0; web tests 1,295 of
1,296 in a 1,428 s run - one timed out under load (`connectionHealth.test.tsx`,
a 15 s find), and that file passes alone, 2 of 2. The API suite as a whole, the
database, the replay and pg16 were not run (quick); the two API files above were.
Not opened in a browser (no database or sign-in was started for it); the bar is
proved in the DOM tests only.
**Left open:** nothing of mine. Not in the manual: no chapter describes the bar.
**Commits:** on the branch `worktree-agent-ad83434967ac4d714`, local only.

---

## 2026-10-13 · Set up this hotel: the data and the API (the owner's D27-311)

**Asked for:** D27-311, split by the master: this side owns the table, the
routes, every step's derived state and the bell's reminder; a second helper
builds the screens to the master's contract at the same time.
**Shipped:**
- Migration 215 (`215_setting_up_a_hotel.sql`): `hotel_setup_steps` - per
  hotel and step, `completed` (by hand) / `later` / `remind` + `remind_on`,
  `chosen_by` (defaults to the signed-in person) and `chosen_at`. A reminder
  has its day and nothing else has one. FORCE RLS, reads AND writes on
  `app.manages_hotel`; audited (`app.write_audit`); test-hotel class `never`
  (`app.test_hotel_classes()` replaced with 212's list plus this one).
- `api/src/modules/admin/setup.ts`: `GET /api/hotels/:code/setup` and
  `PUT /api/hotels/:code/setup/:step` (`completed | later | remind | clear`),
  the types (`StepId`, `SetupStep`, `Setup`, `SetupChoice`, `STEP_TITLES`).
  Done is derived: steps 1-5, cancellation and people ask
  `commissioningChecks` (commissioning.ts, its body now a function both use);
  payments asks for bank details and a way of paying switched on; charges,
  messages, branding and connections tick themselves when their rows show it
  and are otherwise by hand; front desk, booking sources, modules, policies
  and lists by hand only; go-live when 1-5 are done. "done" wins over a
  stored later/remind.
- `roleGate.ts`: GET `setting` view, PUT room setup edit (owner, Admin, GM).
- `routes/notifications.ts` (the core's, by the master's exception): for
  owner, Admin and GM, each "remind" step whose day has come at the hotel
  (its own date) and is not done: "Setup: <title>", "You asked to be reminded
  today.", `/h/<code>/setup?step=<id>` - computed in the read, never stored.
- `db/tests/rerun.sh` seeds a reminder between its passes.
**Found:** the GM read `by: null` for a choice the group owner made - a join
to `staff` hides the owner from a GM (MEMORY 283); the name now comes through
`app.colleague_name`. The bell said "in about 7 hours" at 2 am for a
reminder dated 09:00; it is dated from the start of its day. A new hotel's
business date stays where it was made (WIZ: 9 Oct on 13 Oct), so a reminder
counts the hotel's calendar date, not its business date.
**Proved:** database checks "setup steps" 14, seen failing on a scratch copy
with the guards broken (read policy widened, FORCE off, the day rule and the
who-default dropped: 5 failed), all 14 after. API `setupWizard.test.ts` 20:
the first run failed one for a real reason (the GM's `by`, above); then each
guard broken in turn and put back byte for byte (`.local/mutate.mjs`): the
bell block (3 failed), Completed on an automatic step (2), done wins (3), not
before its day (4), the route's and the gate's who together (2). On screen
(API 8836, web 5336, scratch copy `fidato_wiz` with a new empty property WIZ
and the Test GM as its GM): the reminder in the GM's bell, "Setup: Modules -
You asked to be reminded today", and gone after Completed.
**Left open:** the screens (the other helper); questions in the report.

## 2026-10-13 · Set up this hotel: the screens' half of D27-311

**Asked for:** the owner's D27-311 (13 October): a wizard that walks a hotel to go-live, 18 steps in three groups and a summary, each explaining what and why, opening the real screen with a "Back to setup" bar, ticking itself where the PMS can see it done, with four choices (Completed, Next, Later, Remind me). Two helpers: another builds the data and the API (migration, routes, derived states, the bell reminder); this one the screens, against the fixed contract `GET /api/hotels/:code/setup` and `PUT /api/hotels/:code/setup/:stepId` (the brief wrote `/api/:code/...`; every hotel route here is under `/api/hotels`, so that is what the client asks - one line in `data/setup.ts`).
**Shipped:**
- `setup/steps.ts`: the 18 steps (id, number, group, plain "what it is" and "why it matters", the real screens each opens), `setupAddress`, `screenAddress` (adds `?setup=<step>`).
- `setup/SetupPage.tsx`: the page. The open step is the address's `?step=` (default the first one still to do); each row shows its state (Done, To do, Later, Remind me <date>), what is missing (the server's `detail`), "Open <screen>" per screen, and the choices - Completed only where `automatic` is false, Next (a move, no request), Later, Remind me (Tomorrow, In 3 days, In a week, or a date after the hotel's own today), and Undo (the contract's `clear`) on a step put off or ticked by hand. A screen the role cannot open is disabled with the reason, not hidden. A refusal is the server's sentence in a toast. Step 18 is the summary: what is done, what is still to do (the put-off ones first, each opening its step), "Ready to go live" when the server says `ready`, and no button that changes anything.
- The page is a Settings page, `/settings/property/set-up-this-hotel` (`setup.settings.ts`: second in Property, after Profile, so the console still opens on Profile; the console's own rule, owner, Admin and GM). `/h/:code/setup` (the bell's link, "Back to setup") redirects there keeping `?step=` (`routes.tsx`), so the menu does not flip to the Front office and back. `navigation.ts` was not touched: a console page needs no entry of its own.
- `setup/SetupBar.tsx`, mounted once in `components/app/TopBar.tsx`: any address with `?setup=<step>` shows "Setting up this hotel: step N of 18, <title>" and "Back to setup" (to `/h/<code>/setup?step=<step>`); nothing for somebody who could not open the setup; no request.
- `setup/StillToDo.tsx`, mounted on the Dashboard under Start here (`modules/reports/pages/Dashboard.tsx`, two lines): the Later and Remind me steps, four at most and "and N more", only while one waits and only for the roles that hold `setting`; it asks nothing otherwise and says nothing if the server cannot answer.
- `flows/CommissioningCard.tsx`: "Set up this hotel, step by step" under its sentence.
- `data/setup.ts`: the two calls and `useSetup`. `index.ts` exports `SetupBar`, `SetupStillToDo`, `setupAddress`.
**Found:** the app keeps every read forever (`staleTime: Infinity`, App.tsx), so a wizard coming BACK from the real screen would have shown the answer from before the work; `useSetup` asks again each time a screen opens (`staleTime: 0`), with a test that fails without it. Rooms (step 4) has no screen of its own: it is the Rooms card on Room types, the same screen as step 3. There is no screen for group-booking policies (step 15): Policies and Group are offered. Front desk (step 7) has two pages that overlap: Times and rules, and Front desk rules.
**Proved:** `setupWizard.test.tsx`, 36 tests: the 18 steps in order and groups; every screen address real and reachable by owner and Admin; plain words; Set up this hotel in the Settings menu for the owner, Admin and GM and not for anybody else, after Profile; the page's groups, states, what is missing, the open step from the address; Completed only on a non-automatic step and its PUT; Later, Remind me (tomorrow, 3 days, a week from the hotel's today, a date never at or before today) and Undo each send the right PUT; Next moves and sends nothing; a refusal shown and nothing changed; the read asked again each time; step 18 not ready and ready, with no changing button; Back to setup on a Front office screen and a Settings screen, absent without `?setup`, for a bad step and for a role without Settings; Still to do listing, empty, long, role-gated, silent on failure; `/h/:code/setup` landing with `?step=` kept and refused to a role without Settings; the checklist link. Each guard broken on purpose and seen failing: 17 breaks (steps out of order, Completed on automatic steps, Later sending the wrong choice, Remind me a day out, a past date accepted, Next calling the server, Next skipping a step, the bar not mounted, the bar linking to the wrong step, the bar for every role, Still to do with nothing waiting, for every role, the redirect losing `?step=`, a screen opened without `?setup`, a refusal swallowed, the checklist link removed, the read kept forever) - each failed the tests named for it and the files were restored. `bash scripts/gates.sh d27-311-screens quick` on the committed tree (4438a254): web types, API types and the stripping check exit 0 (218 files); web tests 1,285 of 1,288 - three timed out under load in a 1,178 s run (App.test "gives every module a switch", newBookingFields, leads), and those three files pass alone, 36 of 36. The API suite, the database, the replay and pg16 were not run (quick, and no server code is mine).
Opened on a stand-in API (the other half is not on this branch; no database): as the owner the page, a choice (Remind me, tomorrow: the PUT, "Remind me 14 Oct", Undo), Open Profile then Back to setup (step open again), the lists step with its six screens, the summary, the Dashboard card; as the GM Modules disabled with its reason; at 390 px the page and the bar with no sideways scroll.
**Left open:** the questions in the master's report (the entry's place in the menu, Undo, whether the bar should follow the person around inside Settings, "group" in step 15, where the Dashboard card sits). No manual chapter for Settings exists yet (A0, A1, A8 only), so none changed; it needs one when Settings' is written. MODULE.md: the screens' paragraph is added; the endpoints' half is the other helper's.

---

## 2026-10-12 · The provisioning key boxes are not filled by the browser (the owner's D27-307 (2))

**Shipped:** `flows/StaffAdmin.tsx`: both provisioning key boxes (a new group
administrator on the Admin console, and Add a property) carry
`autoComplete="new-password"`, so a browser does not put a saved password in
them. Nothing else. **Proved:** opened as the owner on a scratch copy of the
demo: both boxes empty, `autocomplete="new-password"`. No test: an attribute,
nothing hidden or disabled.

---

## 2026-10-12 · Properties and a property's page: five faults and six wordings (D27-308)

**Asked for:** the owner's D27-308, from the A16/A17 video checks: (1a) another property's page reads its own business date; (1b) its average rate and RevPAR a dash when nothing is sold; (1c) month RevPAR one way everywhere; (1d) "Calendar"/"Open the Calendar" open the Calendar; (1e) Open on the card of a property a GM or Admin runs; (2) "Sign-ins and devices", Add a property without "tenant"/"folio namespace", two labels for the two room counts, Add somebody here on Reception, the GM's Add somebody line, hidden passwords with Show; (3) the locked Name's note; (4) the code note that said a group-administrator screen ships.
**Shipped:**
- `pages/Property.tsx`: average rate and RevPAR a dash unless `roomsSold` > 0 (ADM-21); Add somebody here starts on Reception (`front_desk` where offered); its password and the password window use People's `PasswordBox` (now exported from `pages/People.tsx`). Its figures go through the reports door with no date (reports' REP-17).
- `pages/Properties.tsx`: "Calendar" and "Open the Calendar" go to `/h/:code/calendar` (were `/stay`, Rooms); the ordinary card has "Open" (`/properties/:code`) where the session's scope makes the person owner, GM or Admin at that hotel (`app.manages_hotel`'s roles); "All rooms" on the group administrator's card, "Rooms sellable today" on everybody else's; the note under Add a property and the locked Name's hint ("A group administrator changes the name.").
- `flows/StaffAdmin.tsx`: the key panel says "Creating a property makes its room types and invoice series; add its rooms next."; the header comment no longer says the group-administrator option or `/admin/users` ships (only the dev Console has `NewPerson`). The two key inputs were not touched (another helper's autofill change).
- `pages/People.tsx`: a GM's or hotel Admin's Add somebody says "Set them a password, where they work and what they do, and they can sign in straight away." (the group administrator's line is unchanged).
- `components/SigningIn.tsx`: "under Sign-ins and devices".
- `api/src/modules/admin/admin.ts`: the missing-key refusal says "Creating a property makes its room types and invoice series, so being signed in is not enough on its own." (no "tenant", "folio namespace").
**Found:** (1a) confirmed on screen before the fix, on a scratch copy of the demo with a second property (SHI, business date 12 Oct; 5EL selected, 9 Oct): SHI's page asked `snapshot?date=2026-10-09` and `period?from=2026-10-01&to=2026-10-09` and showed "Rooms sold today 0", "Occupancy 0%" with one of its four rooms booked that night. After: no date asked; 1 sold, 25%, ₹5,000 month to date, ₹5,000 average rate, ₹1,250 RevPAR.
**Proved:** `propertiesD27308.test.tsx`, 8 tests, all 8 failed before the fix (each for its own reason: the dated URLs, "₹0", "owner" selected, a "text" password box, `/h/AGR/stay` twice, no Open link, the old GM line) and pass after. Screens opened in the app's pane on the scratch copy (API 8834, web 5334), as the Owner: Properties (All rooms, Open, Calendar to the Calendar, the two new key/note sentences), SHI's and 5EL's pages (own figures; Add somebody at 5EL on Reception, password hidden with Show; New password for Agra Clerk hidden with Show), All properties, Settings › Signing in; as the GM: Properties (Rooms sellable today, Open and Open the Calendar on both cards), SHI's page (its own figures; Add somebody on Reception, Show/Hide), People's Add somebody (the new line), Settings › Profile › Edit (Name locked, "A group administrator changes the name.").
Touched modules' web tests (admin, reports, revenue-management, the repositories seam, App.test): 208 of 209, the one a Settings switch timing out under load (passes alone). `bash scripts/gates.sh d27-308 quick` (uncommitted tree, same code as the commit): web types 0, api types 0, strip 0; web tests 1,241 of 1,243 - the two failures are timeouts under load in files not touched here (App.test's module switches 6.5 s, accounting's export screen 10.3 s) and both pass alone (49/49).
**Left open:** see the master's report (the sentence and D27-263, the key box's "deployment" placeholder, All properties' RevPAR for nothing sold, the owner's "SEE" line).

## 2026-10-12 · The Modules page: the spa is charged to the room (D27-305 (6))

**Asked for:** the owner's D27-305 (6): settling at the spa is not built (D18-22), so the spa's switch note says it is charged to the room.
**Shipped:** `pages/Admin.tsx`, the spa note: "Treatments, the day's diary, and each one charged to the guest's room. Off means the screens go and the API refuses them."
**Proved:** opened Settings › Modules and connections › Modules as the Owner on the local demo; the note reads as above. No test asserts the note.

## 2026-10-10 · Test hotels: the database and the API (D27-296)

**Asked for:** the master's brief for the DATABASE and API half of the owner's twelve
answers (D27-296): a test hotel per real hotel, inside the live system; test-only
people; reset and re-copy; nothing leaves; test guests kept apart; the whole setup
copied; TEST documents without a GSTIN; kept out of everything real; group admins
only. The screens are the other helper's (`test-hotels-web`).

**Shipped:**
- Migration "test hotels" (`212_test_hotels.sql`): `hotels.test_of`, `staff.test_only`,
  `test_hotel_id` on guests, companies, booking groups and the offer answers; the side in
  view (`app.hotel_code`, set by the API from the address) and every row policy and
  definer door on the group's guests rebuilt on it; the mixing guard attached from the
  catalog; the setup, trading, never and group classes; `app.copy_hotel_setup`,
  `app.create_test_hotel`, `app.reset_test_hotel`, `app.recopy_test_hotel`; the
  append-only guards' way past for a test hotel's own reset only; SU, the CRS, rivals'
  prices, report emails and loyalty refused for a test hotel.
- API: `testHotelRoutes.ts` (make, reset, re-copy), the people rules in `admin.ts`,
  `testOf`/`testOnly`/`testHotel` on the hotel, property and people answers,
  `api/src/testHotels.ts` (the desk buttons that would send or reach outside, 409 for a
  test hotel), `sending.ts`'s refusal, the guest's page (`hotel.test`, no DigiLocker, no
  ID photo), health alerts and System health and the bank-details bell without test
  hotels, and TEST · NOT VALID on the report files, the voucher, the tax invoice PDF
  and the purchase order. Shared core touched, the master's to see: `db.ts` (the
  hotel in the address), `server.ts` (two middlewares), `identity.ts` (`adopt: false`),
  `sending.ts`, `reportRender.ts`, `roleGate.ts`, `routes/hotels.ts`,
  `routes/guestDoor.ts`, `routes/guestDigilocker.ts`, `routes/notifications.ts`.

**Proved:** `db/tests/modules/test-hotels.sql`, 87 assertions (classes complete, the
mixing guard on every table, the two sides for ten people-and-place pairs, the copy row
for row with every key pointing at the test hotel's own copy, a reset of a test hotel
holding a settled bill with a struck KOT line, a closed day, an issued invoice, key cards
and stock, the re-copy); `api/test/modules/admin/testHotels.test.ts`, 69 tests. Every
guard put back the old way and seen to fail: 41 in the database (a scratch database
built from the migrations each time), 28 in the API (`prove.cjs`). The database suite
(1,665), the replay (212 migrations), PostgreSQL 16, and 114 API test files around what
was touched, all run here, all green.

**Left open:** see `MODULE.md` → Test hotels, and the report's questions for the owner
(the provisioning key for a test hotel, equipment, contracts, online check-in's code).

## 2026-10-10 · Test hotels, the screens' half (the owner's D27-296)

**Asked for:** the master's brief for the screens of D27-296 (the owner's twelve answers): a test hotel inside the live system, one per real hotel, made, reset and re-copied by the owner and group administrators; the people in it; and everything a person sees in one. The database and API are the other helper's (test-hotels-core), built against one contract: `testOf` on GET /api/hotels, and `POST /api/admin/hotels/:code/test-hotel | test-reset | test-recopy`.

**Shipped (this service):**
- `components/TestHotelControls.tsx` on each real hotel's card on Properties, for a group administrator only: "Make a test hotel" with "A practice copy of this hotel's whole setup, with no guests or money."; once made, its name with TEST, Open (switches to it, opens its Rooms), Reset (says what is deleted and what stays; the button is off until RESET is typed; "Removed N records" after) and Re-copy setup ("Brings <hotel>'s rooms, rates, menu and settings again; test activity is deleted first.", RE-COPY). A refusal shows the server's sentence. A test hotel is never a card of its own and is not counted.
- `data/admin.ts`: `makeTestHotel`, `resetTestHotel`, `recopyTestHotel` (through `call`: these answer with figures and no `ok`); `AdminProperty.testOf` read where the admin list carries it.
- `pages/People.tsx`: Add somebody's Test switch (a group administrator's; on: only test hotels, with "Works only in the test hotel, never the real one."; off: only real hotels, as before); Give a property lists test hotels with TEST for a group administrator, and only test hotels to somebody who works only in them; TEST on a person's test-hotel place. Nobody else is offered a test hotel, whatever the roster says.

**Shipped elsewhere (the core and other services; the master's brief):** the stripe in the shell and on the Kitchen and Terminal; TEST in the account menu and the Dashboard's picker; All properties without test hotels; TEST · NOT VALID and no GSTIN on the bill, KOT, folio bill, tax invoice, credit note, VAT bill, reports, Form III and the laundry docket; the four sending buttons off with "This is a test hotel: nothing is sent from it." Listed in the commit.

**Proved:** `testHotels.test.tsx` (15), and the tests beside each service; every guard seen failing first with `prove.cjs` (the commit lists them).

**Left open:** whether GET /api/admin/hotels and `rosterAt` carry test hotels (and `testOf`) is the API helper's; the screens read the session's `testOf` and work either way. The pictures of Properties and People are not taken (no written chapter has them yet).

## 2026-10-05 · System health reads the backup status line (D27-279 (5), D27-284 (5))

**Asked for:** System health reads the nightly check's new `backup-status` line, with the same meaning, so there is one reader and one format.

**Shipped:**
- `api/src/modules/admin/systemHealth.ts`: `readBackupLog` and its word-matching and admin's own `BACKUP_LOG` are gone. `backupFromLog(text, fileTime)` takes Connection health's `readBackupStatus` (through its front door) and maps the last line: ok → passed, failed → failed, the line's time; uploaded=yes → copied; ok with uploaded=no → this disk only; failed with uploaded=no → blank (a failed copy and no bucket read the same). A log from before the line → "unknown" at the log's own time. The API's shape and the page are unchanged; the page's "Failed" copy value is no longer produced.
- `api/src/modules/connections-health/index.ts`: the export, the master's one-line change (that service's CHANGELOG).

**Proved:** `api/test/modules/admin/systemHealth.test.ts`: the four combinations of the line, the last line winning over the words around it, and an old log (and an empty one) reading "unknown".

## 2026-10-04 · Deactivating switches off sign-in (the owner's D27-275 part 4)

**Asked for:** deactivating a person also switches off their Firebase sign-in; reactivating turns it back on.

**Shipped:**
- `api/src/identity.ts` (shared core): `setSignIn(uid, on)`, one `updateUser(uid, { disabled })`. `ensureAccount`'s adopt branch (the Add person form re-adding somebody) now also sets `disabled: false`, or a deactivated person added again would stay switched off in Firebase.
- `api/src/modules/admin/admin.ts`: Deactivate and Reactivate write the database, commit, then switch the sign-in (`switchSignIn`). No Firebase service account: skipped with a log line, the request still succeeds. Firebase fails: the person stays as the database has them and the answer carries a `warning` saying the sign-in could not be switched off (or back on).
- Web: `deactivateStaff` returns the `warning`; People and the console's StaffAdmin show it as an error toast instead of "can no longer sign in".

**Proved:** `api/test/modules/admin/signInSwitch.test.ts` (Firebase stood in, as `lastSeen.test.ts`): off then on, a failing Firebase leaves the person deactivated with the warning, and a re-added person is switched on. All three failed before the change. `propertyAdmin.test.ts` (no Firebase) still passes: the skip does not fail the request.

## 2026-10-03 · Sign-ins and devices: sign out one device (settings phase 7, D27-255)

**Asked for:** phase 7 of the settings plan (D27-249 to D27-254): the people pages
ready as console pages (group "people"), and devices with "sign out this device".
The owner (D27-255): one page "Sign-ins and devices"; the owner and Admin only sign a
device out; no "sign out everywhere"; no device blocking; the Audit log stays beside
Activity.

**Shipped**
- Migration 195 (190 at the merge): sign_ins.signed_out_at/by; app.may_see_sign_ins (one who-may);
  app.sign_ins_of re-made (id, status); app.sign_out_device; app.signed_out_sign_ins.
  The 90-day purge keeps signed-out rows (a Firebase refresh token never expires) and
  clears old addresses.
- api/src/signIns.ts: the signed-out list, read once per process (one systemd process),
  added to on sign-out, fail-open if unreadable. Core api/src/auth.ts: one line after
  the token check refuses a signed-out sign-in.
- POST /api/admin/sign-ins/:id/sign-out (roleGate WRITE own, pinned).
- pages/SignIns.tsx: "Sign-ins and devices", the device in words, Signed in / Signed
  out when and by whom, a confirmed "Sign out this device".

**Proved** - API through dbq: signIns 6/6, roleGate 75/75; red with the route, the
auth line, the roleGate line and 195 set aside: the 3 new assertions failed. Web: admin
42/42 (the new test red before the page), navigation, boundaries, App. tsc 0;
strip-check 197. Screens at 1280 and 375 on fidato_s48 at 195: two devices in words;
the Chrome one signed out after asking, the iPhone still signed in.

**Left open** - the console pages (group people: people, roles, audit-log, activity,
devices) wait for phase 1's registration contract. A person's own "my devices" later.

---

## 2026-10-03 · Phase 1 of the settings plan: the Settings console, its own space (D27-249, D27-254, D27-256) - the design lane's

Branch `settings/console-3oct` (cp6 1da6b02a, fbc29b75 merged), copy `.claude\worktrees\competent-leakey-110512`. Claimed pos; admin by file (the master's split with P2 and P7); the frame files cleared by the master.
**Asked for:** three spaces, one sign-in, no feature, database or permission change: the Settings console at /settings/... with its own grouped menu, the Restaurant at /pos/..., the switcher; and FIRST the registration contract P2 to P7 build on.
**Shipped:**
- The contract, its own commit a485a357: `src/components/app/settingsConsole.ts`. A service registers a console page in a file of its own, `src/modules/<module>/<name>.settings.ts` (`settingsPages`, found by `import.meta.glob`); the page is at /settings/<group>/<slug>, loaded when opened; the nine groups are the brief's; a stand-in yields to a page registered at its address.
- `pages/Settings.tsx` is the console route (`/settings/*`, `setting`, then each page's rule through `mayReach`): the page at the address, or for an old tab (`MOVED`, the five of 1 October and the eight of 30 September), a bare group or a page the person may not see, the page that answers it. `/h/:code/settings/:tab` sets the hotel and goes there (the bell's GST link); `/admin/configuration` → `/settings/rates/taxes`.
- Phase 1's stand-ins (`console.settings.ts`, `pages/ConsolePages.tsx`), the five tabs' cards unchanged: Property › Profile (with FSSAI and the commissioning checklist), Logo and photos, Policies, Group; Rates and tax › Taxes; Money › Bank details; Front desk › Times and rules; People and security › Signing in; Modules and connections › Modules (owner and Admin). The screens the tabs linked are links (↗) under the menu's own names, plus Integrations and System health (D27-256 Q1).
- `nav.ts`: Settings leaves the menu (the switcher opens it; Find a screen keeps it); the "Rates and taxes" entry went - Taxes and Bank details answer "GST" and "bank".
**Found:** (1) The checklist was above every tab; a page draws its own `<Page>`, so it is on Profile, the console's first page. (2) The till's setup offered the GM "Open Settings" for the module switch, which they cannot use (D17-36); the link now goes to Modules and is not offered to the GM.
**Proved:** see the pos entry (one run for both).
**Left open:** a phase that takes over Property › Profile should keep `<CommissioningCard>` on its page.

## 2026-10-03 · Settings, security: activity, sign-ins, passwords by role (D27-243 phase 5, D27-245)

**Asked for:** phase 5 of the settings plan with the owner's answers: 5.1 the full
activity log (owner/Admin every hotel, GM their own; a guest's details only
"changed"; Q-A: changes of no hotel to owner and Admin only, "Across the group"),
5.2 a Switched off filter on People, 5.3 passwords of 10 for owner/Admin/GM and 8
for others, plus "given a manager's role with a shorter password, set a 10-character
one at the next sign-in", 5.4 a sign-in history kept 90 days (Q-B: the owner
everybody's, an Admin the people at their hotel; the address kept, not shown).
5.5 (two-step) is after this release and not built.

**Shipped**
- 5.2: People's Everybody / Switched off (n).
- 5.3: `identity.ts` minPasswordFor (copy in `data/admin.ts`), used by the create
  and reset routes and every form. Migration 188: `staff.long_password`,
  `staff.must_change_password`, a trigger that sets it when owner/admin/gm (or group
  admin) is given to a password not known to be long, `app.note_password_set`.
  `GET /api/me/password` (SELF) and `components/PasswordDue`, mounted once in the
  core `AppShell.tsx` (one import, one line).
- 5.1: `activity.ts`, `GET /:code/activity` (scope, who, kind, from, to, paged);
  guest records and a guest's name/phone/email/address/ID, a site's payload and the
  CRS's copy are masked on the server. `pages/Activity.tsx`; the Audit log's note
  now says it is the money's.
- 5.4: migration 188 `sign_ins` (RLS forced, no policy), `app.note_sign_in`
  (once per sign-in, purges past 90 days), `app.sign_ins_of` (time and device).
  Core `api/src/auth.ts`: one import and one line after verifyIdToken, calling
  `api/src/signIns.ts` (never throws into the request; dev sign-ins aren't recorded).
  `GET /api/admin/staff/:id/sign-ins`; `pages/SignIns.tsx` (owner and Admin).
- Settings → People: Activity and Sign-ins links, the read-only `SigningIn` card.
- roleGate: three READ lines (activity own, sign-ins own, me/password SELF), pinned.

**Proved** - fidato_s48 at 188; every API run through `.local/dbq.sh`.
- API: passwordRules 3/3, activity 4/4, signIns 4/4, addPerson, adminWrites, grants
  35/35, roleGate 73/73, resetOrder 4/4 (137 tests, 8 files).
- Red: the six server files put back to cp6 and 188 set aside, the three new files
  11/11 failed, each on its own line (403/200 for 404; 409 for 200; the due check;
  sign_ins missing).
- Web: admin 41/41 then 90 with navigation and boundaries; primaryAction passes;
  the Switched off test was red before the filter. tsc web and api 0; strip-check
  193 files. migrationNumbers failed only on the gap at 187 in the copy; on cp6 187 is the
  front desk's rules and 188 keeps its number.
- Screens (8885/5285): as the owner, Settings → People with Activity, Sign-ins and
  the card; Activity by booking (who, FH reference, each field) and Across the group
  guests ("phone changed"); Sign-ins showing time and device and not the address;
  People's Switched off (39, all switched off). As the GM: no Sign-ins link, no
  Across the group, 50 rows; the "Set a longer password" prompt over the Dashboard
  when due. Display rows in s48 put back.

**Left open**
- The prompt's dialog shows the shared Dialog's close button, which does nothing
  there (closing is ignored on purpose); hiding it needs a prop on the core Dialog.
- Activity shows a staff id raw where a column holds one (e.g. late checkout by).
- 5.5 two-step sign-in, after the release and the owner's Firebase upgrade.

---

## 2026-10-03 · Phase 2, Property: numbers, highlights, amenities, policies, child ages (D27-249, D27-257)

**Asked for:** the settings plan's phase 2 (`.local/settings-plan-lanes.md`). Branch `settings/property-3oct` from cp6 8181f452, cp6 106e819b (the console contract) merged in; online-checkin claimed; admin shared by file.
**Shipped:** migration 194 (numbered for now): four more registration numbers on `hotels`, the child ages (words only, D27-257: no price reads them), `hotel_texts` (five highlights, three policy texts, plain), ONE group list `amenities` with 20 names seeded and `hotel_amenities`, audit triggers, `app.keeps_amenities`, `app.guest_about`. `property.ts` (routes above), roleGate `PROPERTY` and its reads. Console pages Photos, Highlights, Amenities, Policies (house policies, three texts, child ages, the way to cancellation terms) registered in `property.settings.ts`; `RegistrationsCard` for the Profile page. online-checkin's `AboutTheHotel` behind the code.
**Proved:** API `property.test.ts` 15 (14 failed first); web `propertyPages.test.tsx` 5 and online-checkin's `aboutTheHotel.test.tsx` 2 (failed first on no pages). The primaryAction guard caught an Add beside a Cancel with no variant - fixed.
**Left open:** Profile waits for phase 1's exported profile card; the console pages open only once phase 1's frame renders `SETTINGS_PAGES`.

---

## 2026-10-02 · A photo gallery per hotel (D27-243, D27-244)

**Asked for:** the master's gallery lane: each hotel's photos uploaded on Settings → Property, stored compressed on the PMS server, shown on the guest's in-stay page. Branch `settings/gallery-2oct` from cp6 2493407c, copy `.claude\worktrees\quizzical-bouman-ff2071`, database `fidato_gallery`, API 8911, web 5311. No claim (admin and online-checkin were held by live lanes; the master knew).
**Shipped:** migration 186 (187 in the copy, renumbered at the merge) - `hotel_photos` (bytea, RLS: read by the hotel, written by `app.manages_hotel`) and the guest door's two definers; `api/src/modules/admin/gallery.ts` (list, one photo, add, caption, order, delete; roleGate `HOTEL_GALLERY`, the logo's three); `HotelGalleryCard` on the Property tab; online-checkin's `GallerySection` in `Behind` and `api/src/routes/guestGallery.ts` (the list behind the code, each picture on the link); the door kit's own per-minute bucket for pictures; `deploy/nginx.conf`'s gallery zone and location (a release step).
**No new dependency (D27-244):** the browser redraws a photo at 1600 px as a JPEG; the server keeps a JPEG by its segments, at most 1600 px and 600 KB, without APP1/APP13/COM (idPhotos.ts's `withoutLocation`). Ceiling: pixels are not decoded, so a file with good headers and a broken picture would be kept and show as a broken image (image/jpeg, nosniff, sandbox).
**Proved:** `api/test/modules/admin/gallery.test.ts` 18 (failed first on no table; the 121st picture a minute is refused, the page's opens untouched), `hotelGallery.test.tsx` 4 and `gallerySection.test.tsx` 2 (failed first on no component). On screen at 375 px and 1280 px: three 3000×2000 pictures added through the real input were kept at 1600×1067, 22 to 32 KB; captioned and reordered on Settings; shown under the code on the guest's page. Also passed, each alone: roleGate 70, groupSettings 23, resetOrder 4, guestDoorBehindTheCode 37, tableBookings 16; web primaryAction, boundaries, navigation, admin and online-checkin 158.
**Left open:** `migrationNumbers.test.ts` fails on this branch alone - 187 leaves the gap 180-186 the master is filling; the nginx location is a release step (launch.sh rewrites fidato.conf from deploy/nginx.conf).

## 2026-10-01 · The checklist folds its reasons on a phone (D27-223)

Branch `settings/checklist-fold-1oct` (from cp6 a8b261aa), the same copy; web 5391 against the master's API 8787, read-only.
**Asked for:** the owner's yes (D27-223): on a phone the checklist above Settings' tabs folds its reasons behind a tap - one line an item, a tap shows why and the way to its fix. A real button with aria-expanded, keyboard focus visible, no new shared component. Desktop unchanged unless the fold reads better there.
**Shipped:** `flows/CommissioningCard.tsx` only. Under 640px (`matchMedia`, followed when the screen turns) each item is a 56px button (icon, label, "not blocking", a chevron that turns); `aria-controls` names the reason's region, `hidden` until the tap; the reason is the link to the fix, with its arrow, starting at the label's x. No disclosure component exists in the kit; the modules' pattern (a button with aria-expanded and a chevron) is followed. Wider screens: unchanged.
**Proved:** `admin.test.tsx` "D27-223": at phone width the item is a button, aria-expanded false and the reason inside a hidden region; a tap turns it true, shows the reason in the region it controls, linking to /settings/property - it FAILS on cp6's card (no button) and passes now; and at desktop width the row is still the link with its reason, no button.
**On screen** (owner, 375 x 812, the demo's two long reasons): before, the checklist 499px and the tabs at 674px; now 313px and the tabs at 488px, the Profile card from 549px. One item open: the tabs at 613px. Tab reaches the item (the orange ring), Enter opens it, Tab reaches the reason's link (the ring). Screenshots `d27-223-owner-375-checklist-folded.jpg` and `-open-keyboard.jpg`.
**Left open:** desktop kept as it was: there the reasons take one or two lines each and the tabs start on the first screen, so a tap would cost more than it saves - the master to confirm with the owner.

---

## 2026-10-01 · Settings: only what can be changed, five tabs, the Fidato design (D27-220)

Branch `settings/design-1oct` (from cp6 a0c5334b; cp6 0e02c352 merged in, the voucher lane's cards included), copy `.claude\worktrees\competent-leakey-110512`, no database of its own: web 5391 against the master's API 8787 and `fidato`, read-only, nothing saved.
**Asked for:** D27-220 (the owner, plan approved through the master with Q1-Q8 as recommended): Settings shows only what somebody can change; five tabs (Property · Rates and taxes · Operations · People · Connections) instead of eight; Getting started becomes a checklist at the top, shown only while something is missing; the pages refined with the fidato-design skill. Every setting still reachable; who sees what unchanged.
**Shipped:** `pages/Settings.tsx` rewritten around the cards that exist. Property: the profile as a grid of label-over-value cells (Code, Currency, Time zone gone), this hotel's logo, FSSAI, the group card (name, logo, office details, Instagram). Rates and taxes: finance's GST card, bank details, four links (Rates, Room types, Cancellation terms, Booking sources). Operations: inventory's front desk card, house policies, and for owner and Admin the Modules and New booking switches. People: People, Roles and permissions, Audit log (Users off the tab). Connections: Channel manager, CRS bookings, Guest messages, Reviews, Online check-in. The eight old tab addresses redirect (`MOVED`), `/h/:code/settings/:tab` too, so the bell's taxes-and-billing link opens Rates and taxes for its hotel. The checklist (`CommissioningCard`) above the tabs, without its "Done:" line. `Admin.tsx`: `SettingValues`/`SettingRow` (12px label over 14px value, four across where the card is 512px wide), `SettingHeader` (title, one line, the rest behind the (i)), the switches as divided rows; the bank, house policies, logo and group cards on them. The fixed "Tax and billing" and "Operations" rows went, and with them the client's `getSettings` (it also fetched the invoice series and POS outlets and drew neither). The checklist's links (`commissioning.ts`) point at the new tabs. Find a screen: "Taxes and billing" is "Rates and taxes" (GST, VAT, bank details, IFSC, UPI); Settings gains FSSAI, house policies, office details, Instagram, reservations contact.
**Found:** (1) The till's setup links `/settings/taxes-and-billing` and asks `mayReach`, which offers a link with NO menu entry to everybody - renaming the entry's address would have offered "Open Settings" to people Settings refuses. The entry keeps the old address (Settings redirects it); POS's file was not touched (claimed by another lane). Move both together. (2) The three pairs of cards I first put side by side differed by 97, 176 and ~200px in height (logo 225 / FSSAI 128; bank 255 / links 431; 7 switches / 4) - dead space; they are stacked full width. (3) The bank card's "The group's owner is told whenever they change" must stay on the page before anything is pressed (the voucher lane's test); only the rest went behind the (i).
**Proved:** web `admin` 59 (the D17-37 tax rows moved to the GM's Properties card - failed read, alcohol absent, VAT on alcohol; five tabs in order; links per role; no fixed row; nine old addresses each on its tab; the checklist above the tabs with only what is missing; the bell's `/h/AGR/settings/taxes-and-billing` lands on `/h/AGR/settings/rates-and-taxes` with AGR's bank details). Quick gates `settings-design`: api types 0, strip-check 170, web 120 files / 883 tests; web types clean on the rerun (the gate's own run caught a `replaceAll` and an unused import in the tests, fixed).
**On screen** (1440, 1024, 375; owner, GM, reception): every tab - no size off the type ladder, no sideways scroll, value rows level, 12px between cards, link rows at least 56px, no label wrapped (but one, below). Page heights at 1440 with the demo's two-line checklist: Property 1644, Rates and taxes 2507 (finance's GST card), Operations 1647, People 844, Connections 844 (before: Property 1532, Taxes and billing 2431, Modules and connections 1319). At 375 the five tabs need 504px in 335: three show, the open one is scrolled in. GM: no switch on any tab, People without Roles. Reception: refused on every address, the bell's included. Screenshots `.local\screenshots\2026-10-01-settings-design\`.
**Left open:** inventory's `FrontDeskCard`: "Rooms ready from" is 122px in a 100px cell at 375 (runs 22px into the column gap; unchanged from before). Finance's `TaxRulesCard`: 6px and 10px spacings off the rhythm. The server's `GET /:code/settings` has no screen now. `pos/pages/Setup.tsx` still links the old tab address (works through the redirect). On a phone the checklist, with two long reasons, is most of a screen above the tabs - the owner may want the reasons folded.

---

## 2026-10-01 · What the voucher prints, set in Settings; the owner's bell (D27-215, D27-216)

Branch `voucher/reference-1oct` (from cp6 3104d319; 23b10cb9 merged in), copy `.claude\worktrees\mystifying-napier-d2f754`, database `fidato_s45`, API 8903, web 5303.
**Asked for:** D27-215: bank details per hotel (the hotel's owner, GM and Admin, every change recorded), the group's office details, the hotel's reservations contact and house policies - all set in Settings and printed on the voucher. D27-216: the group owner's bell says when a hotel's bank details change, for every hotel, without the account.
**Shipped:** migration 169 sections 1-4 (`hotels.reservations_contact`, `hotels.house_policies` with the reference's four for every hotel that had none and as the default, `hotel_bank_details`, the group's office columns). `bankDetails.ts` (GET/PUT/DELETE), `PUT /:code/group/office`, the contact and the policies on the profile's PATCH, roleGate lines pinned. The bell block in `routes/notifications.ts`. Settings: Bank details (Taxes and billing), House policies (Reservations and front desk), Office details in the group card, Reservations contact (Property); `/h/:code/settings/:tab` so the bell opens the right hotel.
**Proved:** `voucherSettings.test.ts` 36 (35 failed before the routes; the bell's: the owner standing in 5EL sees Pune's change, Pune's GM who made it, reception and another GM do not; gone after seven days); `groupSettings` 23, `hotelProfile` 26, `roleGate` 63, `notifications` 2; `db/tests` 1323 (12 new: the four policies, the cap, bank details for who manages that hotel only, audited). Web: `voucherSettings.test.tsx` 7 (the named-hotel address failed with its route taken out), admin + shell + channel manager + `src/test` 115. Both `tsc` clean, strip-check 170.
**Found on the first migrate of fidato_s45:** the voucher answered 500 - "permission denied for table hotel_bank_details". 014 gives every table to pms_migrate, but only those that exist when it runs; a table made later in the same run stays the superuser's until the next deploy, and the voucher's definer (owned by pms_migrate) is refused it. 168's hotel_logos had the same gap on a database built in one run. 169 now gives both to pms_migrate at once; `db/tests/modules/admin.sql` fails without that line (1325 pass with it).
**On screen** (the app's pane, fidato_s45 at 169): as the GM, Bank details set on Taxes and billing (a wrong IFSC refused first, 409), the group's office details and name, eight house policies on Reservations and front desk, the reservations contact on Property. As the owner the bell says "5 Elements Akkalkot: bank details set - By Test GM", and its link opens `/h/5EL/settings/taxes-and-billing` on that tab; the GM's bell has no such notice. At 375 px nothing on Taxes and billing is cut and the page does not scroll sideways. Two vouchers fetched from my own API and read as PDFs: FH-2608-5005 with nothing new set (today's voucher but for "Pay at the hotel"), and FH-5EL-2608-5032, three rooms made by the GM with a UPI advance of INR 5,000 - Advance and balance, Contact, the hotel's GSTIN, Booked by Test GM, "1 extra adult", bank details, ten policies, Instagram and the group's footer, on one page.

---

## 2026-09-30 · One place for settings, phase 2: the hotel's profile, its own logo, the map point from the hotel (D27-214)

Branch `settings/one-place-30sep` (cp6 13f2a294 merged in), copy `.claude\worktrees\mystifying-napier-d2f754`, database `fidato_s45`, API 8903, web 5303.
**Asked for:** D27-214 Q4 to Q10: the hotel's GM and Admin fill in its profile (PIN six digits, PAN, website, "Reservations phone", property type from the owner's list, stars 1 to 5 or not set, the map point); a hotel's own logo, a PNG or SVG of 200 KB checked from its bytes, printed on that hotel's documents in place of the group's at the ONE place a masthead takes its logo; the map point read-only on the SU setup, set in Settings. PAN, reservations phone and website stored and printed nowhere.
**Shipped:** `PATCH /api/admin/hotels/:code` takes the nine profile fields, each with its refusal sentence; a blank clears, a key not sent is left alone; GET returns them. `PUT`/`DELETE /api/hotels/:code/logo` (roleGate `HOTEL_LOGO`, the group logo's `readLogo`). `GET /:code/group` also answers `hotelLogo`, and `useGroupSettings` hands every `DocMasthead` the hotel's where it has one - one line, no document edited; its cache is now per hotel. Settings' Property tab: the profile's rows (a dash where nobody has said), Edit with the fields, "This hotel's logo". Channel manager (claimed for this): `content/store.ts` reads the hotel's PIN and map point and falls back to what SU's setup held before 168; `routes.ts` no longer writes them; `SuSetup.tsx` shows them read-only with a link to Settings.
**The voucher (the master's answer, the same day):** the voucher PDF does not take its logo from the shared reader - it is read inside `app.guest_voucher` (158). Migration 168 gains section 5: that function re-created word for word with the one expression changed (the hotel's PNG from `hotel_logos`, else the group's PNG). The logo card says "The voucher PDF prints a PNG logo; an SVG logo shows on the bills and the group's logo on the voucher." The guest's page shows no logo and is left out (the master; the owner to say).
**Proved:** API, one file at a time: `hotelProfile` 26 (21 seen failing before the code), `groupSettings` 23, `suContent` 14 (5 failed first; 2 fail with either fallback taken out), `suAvailability` 12, the channel manager's six files 72, `propertyAdmin` 39, `roleGate` 63; strip-check 169 files; both `tsc` clean. Web: admin, channel manager, finance, pos, laundry, guests, reports, `src/components`, `App.test.tsx`, `src/test`: 341 passed. Taken out and seen to fail: the hook preferring the hotel's logo; the per-hotel cache key (one hotel borrowed another's logo); the Properties cards' Edit sending the profile.
**On screen** (the app's pane, fidato_s45 at 168, before section 5 was added): as a hotel-level Admin at 5EL (a test person, not a group administrator) the Name is locked; a PIN of five digits is refused with its sentence (409) and nothing changes; the nine fields then save (200) and read back, the PAN in capitals and the map point to six places; a PNG uploaded as the hotel's logo shows on the card with Replace and Remove. The interim bill of an in-house stay prints that logo in its masthead, for the Admin and for reception. As the owner, the SU setup shows "PIN code 413216 · map point 17.523600, 76.203600" with the link to Settings and no Postcode, Latitude or Longitude box. As the GM the same profile and logo. At 375 px the page does not scroll sideways; a long unbroken value (GSTIN, PAN, email, website) is cut at the card's edge, which is ADM-9, still open.
**Voucher proved:** `viewVoucher.test.ts` 5 (2 failed before section 5: the hotel's PNG was not used; 168 had no copy to compare): the hotel's PNG where it has one, the group's for an SVG or none, every other key of the answer equal, and 168's function text equal to 158's but for the logo. `db/tests/run.sh` 1311 assertions; `rerun.sh` 168 migrations re-runnable.
**The voucher, seen:** after the second migrate, the PDF for confirmed booking FH-2608-5005 at 5EL, fetched from my own API (8903) and read as a PDF (not in the pane, which does not draw one): the hotel's PNG in the masthead where the hotel's name was, the rest as before.
**ADM-9 closed** (the master's yes): a long value wraps in `SettingRow`; measured at 375 px and 1280 px (`DEFECTS.md`).
**Left open:** ADM-19, accepted: a PIN or map point EMPTIED in Settings comes back from SU's old row; it goes when the three `channel_hotels` columns are retired. Form III and the printed reports follow the hotel's logo (the master's yes). The guest's page carries no logo (the owner to say). At 375 px the label column of a Settings row takes 200 px, so a wrapped value breaks mid-word in about 105 px; it is whole and inside the card, and a narrower label column there would read better - not changed, not asked.
**Commits:** dd337fac, a3c64e89, 94f5dc59 and the one after it.

---

## 2026-09-30 · One place for settings, phase 1: the Settings screen and its eight tabs (D27-213, D27-214)

Branch `settings/one-place-30sep` (from cp6 7fc6b4b6), copy `.claude\worktrees\mystifying-napier-d2f754`, database `fidato_s45`, API 8903, web 5303.
**Asked for:** the owner's D27-213: settings were on about two dozen screens; one "Settings" entry with eight tabs where every one is found. D27-214: it replaces Administration; owner, Admin and GM open it; the hotel's name stays the group owner's; the hotel-level Admin's save must really write.
**Shipped:** `pages/Settings.tsx` at `/settings/:tab` (resource `setting`). It mounts what exists - the profile with its Edit and the FSSAI card, finance's `TaxRulesCard`, the read-only tax and operations rows, `GroupCard`, inventory's `FrontDeskCard`, the two `ModulesCard`s, `CommissioningCard` - and links every other setup screen through the menu's own reachability, so nobody is shown a row they cannot open. `nav.ts`: "Settings" in System; Users, Roles and permissions, Integrations, Audit log and the Console are `listed: false`. `/admin/settings` and `/admin/configuration` redirect; `pages/Configuration.tsx` is deleted. The checklist's rows open their tab (`commissioning.ts`; the invoice series row opens nothing, as no screen makes one). Server: `PATCH /api/admin/hotels/:code` asks `app.manages_hotel` and refuses a changed name from anybody but a group administrator; migration 168's first section rewrites `hotels_manage` the same way (ADM-18). Pointers: the restaurant's ready-to-open list (GST, the module switch), the GST note on Settings, a comment on Invoices.
**Found:** ADM-18 (a hotel's Admin saved nothing; a GM elsewhere who works the desk here could). The plan said the GM would not see Channel manager on Modules and connections; the GM's menu has held it all along (`seesComingSoon`), so it stays.
**Proved:** `db/tests/run.sh` 1311 assertions, the "hotel profile" block 15 (3 fail with the policy line out); `rerun.sh` 168 migrations re-runnable. API, one file at a time: `hotelProfile` 5 (3 seen failing first), `adminWrites` 10, `propertyAdmin` 39, `settings` 30, `roleGate` 63, `fssai` 6. Web: `src/modules/admin`, `src/components/app`, `App.test.tsx`, pos and finance 243 passed (4 failed first: a label over 21 characters and two entries on one `order`, both fixed in `nav.ts`; a failed-read assertion that read finance's card; a wrong expectation about the GM). Both `tsc` clean, strip-check 167 files. In the app's pane on fidato_s45 at 166: as the owner every tab, 7 + 2 switches, the old addresses land on their tab, Find a screen "gst" → Taxes and billing, "configuration" → Settings, "audit" → Audit log; as the GM no switches, no Roles, Integrations or System health, Name locked in Edit and a save answered 200; as reception "This page is not part of your role"; at 375 px the open tab is scrolled into view and the page does not scroll sideways.
**Left open:** phase 2 (the profile's new fields, the hotel's logo, the map point read from `hotels`). 168 is not yet run on fidato_s45, so the hotel-level Admin's save is proved by the tests, not on screen. The master's words: "System → Administration → Configuration" in `postings.ts`, `nightAudit.ts`, `till.ts`, `desk.ts`, `dayBook.ts` now means Settings → Taxes and billing (the old address still opens it).
**Commits:** 347a9c23, b92a3d9f, 1e7aa28e and the one after it.

---

## 2026-09-30 · Settings › Configuration, the hotel-wide settings (D27-188, D27-194; the rooms-and-rates lane)

Branch `rates/base-addons-30sep`, copy `.claudeworktreesmystifying-napier-d2f754`, database `fidato_s45`, API 8903, web 5303.
**Asked for:** the owner's D27-188 / D27-194: a new Configuration page under System › Administration for owner, Admin and GM, holding the taxes and the hotel-wide settings; Room types becomes the list of room types.
**Shipped:** `pages/Configuration.tsx` at `/admin/configuration` (`RequireAccess` resource `setting`, a menu child beside Settings, found by "GST", "VAT", "tax", "check-in time"): `CommissioningCard`, inventory's `FrontDeskCard` and finance's `TaxRulesCard` through their doors. Commissioning's "a tariff on every room type" reads `app.price_for` (EP, the business date), not the rack alone, and links to Rates; its two GST checks no longer link away (the card is on the page). Settings says GST is set under System → Administration → Configuration (`adminLists.ts`). `TaxInUse` lists the new Laundry heading.
**Proved:** in the app as the GM, Configuration shows the three cards; Find a screen "GST" offers it. `api/test/modules/admin/settings.test.ts` 7 passed, `propertyAdmin.test.ts` 39 passed.
**Left open:** the page's name matches the menu SECTION "Configuration" and `navigation.test.ts` "never gives two places the same name" fails - asked of the master (recommended: rename the section).

---

## 2026-09-29 · Settings: New booking's four sections, switched per hotel (D27-163; delegated by the master)

Branch `frontdesk/one-page-29sep` (from cp6 7980862; cp6 59df358, round F, merged in), copy `.claude\worktrees\modest-wilson-2807a1`, database `fidato_s32`, API 8873, web 5273.
**Shipped:** `api/src/modules/admin/moduleSwitches.ts` SWITCHABLE gains `booking_company`, `booking_gst`, `booking_extras`, `booking_notes`; migration 159 adds them to `hotel_modules_known` and reads an absent row as ON. `pages/Admin.tsx`: `ModulesCard` draws the switches it is given - "Modules" keeps what the API refuses when off, a "New booking" card holds the four, with their words. Owner and administrator only, as every switch (D17-36).
**Proved:** admin.test.tsx 20/20 (the new test fails with the filter taken out); API moduleSwitches on a scratch database with 159, before the stop: passed; db check in `db/tests/modules/admin.sql`: the database suite's 1263 assertions passed, admin 3/3; API moduleSwitches 20/20 again after the master's go. On screen: Notes switched off and on again, and the page followed.
**Commits:** 0ba2f49, 68195e1.

---

## 2026-09-28 · Fix round F (QA leftovers, D27-149), part B: Integrations from the server, Users' role and last seen, no Firebase in plain words, masked passwords, audit log filters, the matrix's actions (QA AD-1, AD-2, AD-4, AD-5, AD-6, AD-8)

**Asked for:** the master's part B of round F (after round B merged). Branch `fix/leftovers-28sep`, copy `.claude\worktrees\great-villani-44a38c`, database `fidato_s30`, API 8867, web 5267.
**Shipped:**
- AD-1: `GET /:code/integrations` (read rule `see("integration")`, owner and admin, pinned in `roleGate.test.ts`) says whether this server holds a Firebase service account and whether sending is set up; the SU card reads the channel manager's own `/api/channel-manager/su`. Gone: "Firebase - Connected", STAAH's price, "Sattva POS ₹1,44,849", "Fidato CRS … 32 properties", "Arrives at Stage N". Cards read "Set up" / "Not set up".
- AD-2: a group administrator reads "Group administrator" (the database cannot tell the owner from another one); Last seen is Firebase's own record (last active, else last signed in), a dash where none - nothing in the database records it.
- AD-5: with no service account, Add somebody and Password answer "Sign-in accounts cannot be made on this server: it has no Firebase service account." (409) instead of a 500 (ADM-17).
- AD-6: both password fields are masked, with Show / Hide.
- AD-4: the audit log filters By (part of a name), From and To (business date), 100 a page with Newer and Older; with no parameters the route answers as before (newest 500).
- AD-8: Roles and permissions names each partial grant's actions; the page no longer names a source file.
**Proved:** `api/test/modules/admin` + `roleGate.test.ts`: 13 files, 225 passed. New: `lastSeen.test.ts` (failed with the old route: "expected undefined"), `propertyAdmin.test.ts` AD-5 ("expected 500 to be 409"), `auditLog.test.ts` AD-4 ("expected null to be 'ADM1TEST Reception Clerk'"). One existing test used the old 500 as the proof a request reached the account step; it asserts the new sentence. Web admin tests 4 files, 30 passed. On screen: Integrations (Firebase and SU "Not set up", sending "Set up"), Users ("Group administrator", dashes), People > Add (masked, Show, the refusal as a toast), Audit log (Test Reception's one entry; Entries 101-200), the matrix.
**Left open:** RO-5 and X-6 are in the core shell (asked); the revenue manager's banquet Diary (asked).

---

## 2026-09-28 · Who may read what: every read asks the role (fix round B)

**Asked for:** QA RO-1 to RO-3 and A7 (the owner's D27-116: fix every wrong
result on roles before the release); D27-121/D27-140 (who makes an Admin);
D27-122 (the Accountant's Accounting export); D27-117 on People (ask before
removing a person's access). Branch `fix/read-roles-28sep` from cp6 631ce1f.
**The owner decided (28 Sep, D27-140 to D27-147):** only the owner makes an
Admin; no Dashboard for housekeeping, kitchen manager, chef, Inventory Manager
or the till, and no reports for the first three; the chef and the Inventory
Manager lose Rooms and the Housekeeping board; bills, balances, payments and
the guest's phone and email are not for the roles that read bookings only;
guest messages follow `customer`; the revenue manager loses Company accounts
and the City ledger, Guest ledger and Cashier shift reports and keeps the
Manager report; the Viewer is unchanged.
**Shipped:** `api/src/roleGate.ts` - a rule for every GET (148), default-deny
for an unmapped read, grants over several resources, an `anyone` rule for the
shell's harmless reads, and `WITHHELD` (fields blanked by role). The matrix
(`api/src/permissions.ts`), guest messages' `VIEW_ROLES`, the Accounting
export's `MAY_EXPORT` (+finance), the report files (City ledger asks
`invoice`). Migration 152 (`app.grantable_roles`). The website: the menus and
route guards for Rooms, Housekeeping, the Dashboard, the reports, Company
accounts, guest messages and the Accounting export; the stay panel hides the
Bill tab and totals, the Rooms board and group screens show a dash where a
balance is withheld, `getFolio` treats a refusal as no figure; People and the
property page ask "Remove X from 5EL?" first.
After round E merged (af8acbf) the function page carries its bill (BQ-1): `WITHHELD` drops its `folioId`, `bill` and `invoice` for the same roles, so no Bill card is drawn for them.
The full gates found five older tests that pinned the old answers: the Dashboard for every role (now "at least one screen", D27-141), a hotel's Admin making an Admin (D27-140), the till reading approvals, places read by anybody rostered (kept: `anyone`), and the equipment options' own sentence (kept: `own`).
**Found:** cp6 631ce1f's own roleGate test was red: System health added a
READ_RULES line and the D25-38 test listed READ_RULES whole (fixed here).
**Proved:** see DEFECTS ADM-15 and ADM-16 and the round's report.
**Left open:** notifications still carry guest names and balances to every
role that holds `notification` (not in RO-1; a question for the owner). The
Night audit screen (round C's) has no route guard, so housekeeping typing its
address sees the server's refusal rather than "not part of your role".

## 2026-09-28 · System health and telemetry on our own server (D27-91, D27-92)

**Asked for:** the owner's "a GUI for the server so that I understand what is
going on" and "telemetry to measure all the things": a System health screen
for the owner and admins, from our own data, telemetry kept 180 days
(CERT-In), no guest data ever. Branch `ops/health-telemetry-28sep`.
**The owner decided (28 Sep):** the plan as shown; a hotel's day amber when
yesterday is not closed yet, red at two days or more; the backup read from the
nightly log; no check on the live server.
**Shipped:** `api/src/telemetry.ts` (core, the master's yes): one middleware
after CORS counting every request by route PATTERN, method and status per
minute with a 10-step time histogram; 5xx by error KIND (SQLSTATE and
constraint, or class name); pool queries over 1 s by SQL name with literals
stripped; written once a minute through `app.record_telemetry()`, which also
deletes rows past 180 days. The server's error log line now writes the route
pattern and error kind with the stack frames, never the address or message.
Migration 150 "telemetry" (two tables, RLS read by
`app.reads_system_health()`, no direct writes). `GET /:code/system-health`,
roleGate READ_RULES (`role` view: owner, admin). The screen: server, database,
disk, last backup tiles; requests, errors and 95% time for hour/day/week with
sparklines; hotels' days; slowest routes; errors and slow queries. System
section, order 25.
**Found:** ADM-14 (the default privileges; first numbered ADM-11, renumbered at merge), ADM-12 (phone header), ADM-13 (query names); `pg_database_size` takes 0.77 s on
this Windows Postgres (walks every file), fine for a screen opened now and then.
**Proved:** see the root report to the master (gates, build, screens).
**Left open:** the owner sets up UptimeRobot on `/health`; the live server's
backup log readability is seen only after the release (the owner chose no
server check); the last minute's counts are lost on a restart (ponytail note
in telemetry.ts).
, one setting for every bill (D27-53, D27-65)

**Asked for:** the owner's D27-53 (one logo for the whole group, chosen in
Settings, printed on every bill; a setting, not code, D21-27) and D27-65 (the
masthead is the property's name and "by <group name>", the name from the same
group setting). Branch `admin/group-logo-27sep`. **The owner decided (27 Sep):**
the owner, an administrator or the GM may change it (against the
recommendation of group administrators only, with the risk put to them: any
hotel's GM changes every hotel's bills); the logo 200 KB at most.
**Shipped:** migration 148 "the group's name and logo" (`group_settings`, one
row: name, logo_type, logo; FORCE RLS: active staff read,
`app.sets_group_settings()` writes; audited; EMPTY in every copy);
`groupSettings.ts`: GET `/:code/group` (both), PUT `/:code/group/name`, PUT and
DELETE `/:code/group/logo`, the three writes in roleGate's WRITE_RULES (room
setup: owner, admin, GM); the name trimmed, 80 characters at most, blank
clears; the logo read by its bytes (PNG signature, or an SVG root with no
script, handler, embedded page, `javascript:` or entity) before `withSession`
opens; `GroupCard` ("Group name and logo") on Settings;
`useGroupSettings(hotelCode)` -> `{ name, logo }` from the front door for the
documents, the logo a data: URL for an `<img>`. **Found:** ADM-9 (a long
Settings value cut off at phone width, open); ADM-10 (the SVG check's pattern
backtracked exponentially, 105 s on 211 bytes; fixed and held by a test).
**Proved** (gates on `49355e2`, cp6 `95070a6` merged, 2,801 s): web types 0,
api types 0, strip 0; web 716 of 717 - the one failure is "migrations are
numbered with no gaps", because 148 waits for Form III's 147; API 1,595 passed,
13 skipped, `groupSettings.test.ts` 23 of 23, and `front-desk/cashLimit.test.ts`
timed out in its hooks at 30 s under the machine's load (see Left open);
database 1,213 assertions, "group settings" 18 of them; replay: all 147
migrations re-runnable. The script check and the insert policy each broken on
purpose and seen failing. On fidato_s19 as the GM: "Fidato Hotels" typed and
the Fidato artwork (the CRS's `logoMarkup.ts`, 5,316 bytes) uploaded through
the card, stored byte for byte (same md5), audited, shown as an `<img>` at
desktop and 375 px. **Left open:** the documents' masthead (the redesign
session wires `useGroupSettings`); the guest's own page does not show them (not
asked); ADM-9; the gap test until 147 merges.

---

## 2026-09-26 · The hotel's FSSAI licence number (the audit's A16)

**Asked for / Shipped:** the compliance lane (in full in the front desk's
changelog, 26 September; the owner's D26-11). `PUT /hotels/:code/fssai` in
`admin.ts` (roleGate: room setup - owner, admin, GM), 14 digits or refused,
blank clears; the hotel's page shows it with "Change" for those three.
**Proved:** `api/test/modules/admin/fssai.test.ts` (reception refused in the
gate's words; the shape check seen failing when taken out), `fssaiCard.test.tsx`,
screenshots D1 and D2.

---

## 2026-09-26 · ADM-4 held by a test

**Asked for:** the owner's D25-27 (a test for each fix built but held by none, then close it; no behaviour changed), in the five-tests session, branch `tests/five-25sep`. **Shipped:** `api/test/modules/admin/auditLog.test.ts`, "the night-audit checklist and the bell both link to /admin/audit-log". **Proved:** seen failing with each link put back to `/h/<code>/admin/audit-log`, one at a time; passes on the fix. ADM-4 moved to Fixed. **Left open:** nothing here. **Commits:** `ab28ef4`.

---

## 2026-09-24 · Nobody switches their own access off (D24-19), and ADM-8

**Asked for:** the master, through the front desk follow-ups session
(branch `front-desk/follow-ups-24sep`): D24-19, a GM or a hotel's Admin may
not switch their own access off on People - refused on the server before any
write, with words that say who can, the control hidden on one's own row; and
H, a refused removal that said "They did not have access to that property".

**Shipped** - `api/src/modules/admin/admin.ts`: the access delete refuses
your own and says so, then refuses a role you cannot give in those words,
above the delete; `GET /admin/staff` says `maySwitch` false on your own row.
`pages/People.tsx`: no ✕ on your own chips. Details and proof: ADM-8.

**Left open** - changing your own role is still allowed (ADM-8, Left).

---

## 2026-09-24 · A hotel's Admin runs its people; nobody runs somebody above them; adding somebody new works; ADM-3; SPA-2; PUR-1; working menus (D23-2, D22-9, D22-11, D22-19, D22-22)

**Asked for:** the master, 24 September: finish three helper branches stopped
on 23 September mid-task (`admin/hotel-admin-menus`, `marketing/mkt1-d22-17`,
`stores/issue-outlet-rooms-persist`), on `admin/finish-24sep`.

**The owner's answers, 24 September (asked in this chat):** adding somebody
new is fixed now (ADM-6); Purchasing goes in housekeeping's menu; laundry's
working-menu entry is Dockets only; a hotel's Admin also opens their own
property's page, read-only, as the GM does; **nobody edits, removes,
re-roles, switches off or resets the password of somebody whose role at that
hotel they could not give.**

**Shipped**
- **D23-2** - migration **133** (the helper's 131; cp6's front-desk merge took 130-132 while this ran):
  `app.manages_hotel` counts `admin` at the hotel, so a hotel's Admin adds,
  rosters, edits, switches off and resets passwords for that hotel's people
  as a GM does, and `app.grantable_roles` gives them Admin there (Owner
  never). A closed day's record still needs owner or GM (100's trigger names
  them itself). People's "may not add" sentence names the Admin.
- **Nobody runs somebody above them** (the owner, 24 September) - the same
  migration: `may_manage_person`, `manages_person`, `may_switch_person` and
  the `staff_hotels` update and delete policies ask "a role I could give
  there" (`role = any (app.grantable_roles(hotel))`) instead of "a hotel I
  run". The GM leaves the hotel's Admin and Owner alone - until now a GM
  could reset an Admin's password and sign in as one (ADM-7); a hotel's
  Admin leaves its Owner alone. People offers the × on a chip only for a role
  the viewer could give (`mayTake`).
- **ADM-6** - `POST /admin/staff` no longer writes the person with one
  `insert … on conflict do update … returning`, which asks staff's READ
  policies about a row a GM cannot read yet. Somebody already here is
  updated; anybody else is inserted with an id made in the route.
- **ADM-3** - `008_seed.sql` inserts `REPLACE@fidato.in` only where nobody
  else holds group access. Kept as an edit to 008 on purpose: every deploy
  replays 001 onwards, so a later migration cannot stop 008 inserting the row
  earlier in the same replay - it could only switch it off again afterwards.
- **SPA-2** - `spa` off the accountant and the viewer; the diary's menu entry
  reads the matrix again.
- **PUR-1 / D22-11** - housekeeping `purchasing: view, create`, and
  Purchasing in housekeeping's menu (the owner, 24 September).
- **D22-19 / D22-22** - Rooms in housekeeping's menu, the Store in the
  kitchen manager's, laundry's Dockets in reception's and housekeeping's (the
  GM and hotel manager see the Laundry section already). Housekeeping still
  lands on Housekeeping and the kitchen manager on Kitchen (`WORKING_HOME`).
- Also on this branch, not this service's: D22-23 (`src/App.tsx`, the
  master's file - the Rooms board kept for an offline reload), MKT-1 and
  D22-17 (marketing), D22-20 (stores), the default-policy fix (inventory).
  Each is in its own service's log.

**Found**
- **ADM-7** (fixed here) - above.
- The helper's ADM-6 was right: the add path had never run past Firebase in
  any suite. `api/test/modules/admin/addPerson.test.ts` stands in for the
  account and runs the route to the rows.

**Proved** (this copy, database `fidato_s3`, API 8815, web 5215)
- `api/test/modules/admin/addPerson.test.ts` - 3 tests; with the old route,
  all 3 fail on "new row violates row-level security policy for table staff".
- `db/tests/modules/admin.sql` - "hotel admin" 12, "above them" 11,
  "placeholder" 1. With 133's last section taken out and cp6's 008 put back:
  7 failed ("1 removed", "1 placeholder rows after a replay").
- `admin.test.tsx` "takes nobody off the hotel whose role there the GM could
  not give" - fails with the old `runs(code)`.
- A second `db/migrate.sh` over the loaded demo database: 0 placeholder rows.
- Screens: `.local/screenshots/2026-09-24-admin/` 01-06 (menus by role), 12
  (Purchasing as housekeeping), 13 (Rooms as housekeeping), 14 (People as a
  hotel's Admin: the GM's card has every action), 15 (People as the GM: the
  Admin's card has none, and no × on "5EL · Admin").

**Left open**
- On People a GM or a hotel's Admin can still switch THEMSELVES off (as the GM
  could before). Not asked.

## 2026-09-22 · The role list after PMS-2, and People for the GM (D22-2, D22-3, D22-30 to D22-36)

**Asked for:** the owner's answers of 22 September
(`docs/briefs/decisions-2026-09-22.md`), handed over by the master as one
helper task on branch `admin/roles-d22`.

**Shipped**
- **The matrix** (`api/src/permissions.ts`, which the website re-exports):
  the GM creates and edits room setup (D22-30); an administrator and the GM
  edit commission (D22-30); `approve` on an invoice - the credit note - is the
  owner's, an administrator's, the GM's and the accountant's (D22-33); a new
  resource `menu` (the restaurant's menu) held by the owner, admin, GM and
  kitchen manager, viewed by the hotel manager, reception and a viewer - never
  the revenue manager (D22-35).
- **The server's gate** (`api/src/roleGate.ts`): the by-name GM and admin
  exceptions for room setup and commission are gone; the credit note asks
  `invoice approve`; the menu asks `menu edit`; the unused `staff` rule kind is
  gone. GST stays owner, admin, GM and accountant (D22-32, confirmed); the
  night audit stays as it is (D22-36, pinned by a test).
- **Repairs** (housekeeping's files, D22-34): `REPAIR_UPDATERS` - owner, admin,
  GM, hotel manager, Inventory Manager, housekeeping - asked by PATCH
  work-orders and by POST for any repair that names no equipment. The list
  says `mayUpdate`; Work orders offers Start and Close only then, and says who
  may otherwise.
- **Credit note button** (finance's `CreditNoteFlow.tsx`): disabled, with who
  may, for anybody without `invoice approve`.
- **Menu entry** (pos's `nav.ts`): the `menu` grant, so the revenue manager's
  menu no longer lists it.
- **People for the GM** (D22-3): migration 127 adds `app.manages_person`
  (edit) and `app.may_switch_person` (switch off and on - only somebody who
  works at no hotel the GM does not run). `PATCH /admin/staff/:id`,
  `reactivate` and `deactivate` ask them instead of "group administrator
  only". `GET /admin/staff` returns `rosterAt` and three flags per person;
  People offers only what the server will take, and a GM's Add somebody names
  their property and the role.
- **No Admin from a GM** (D22-2): `app.grantable_roles` drops `admin` for a
  GM (a hotel-level owner keeps it); the manager policies on `staff_hotels`
  refuse a role outside that list; both routes that grant a role answer
  "Only the owner or an administrator can make somebody an Admin."

**Found:** the accountant holds the GST write on the server but has no way to
the GST card (it sits on Room types, a `room_config` screen). A hotel-level
`admin` role cannot manage staff at all (`app.manages_hotel` is owner and gm
only). Both are questions for the owner, in the master's report.

**Left open:** see the report - the accountant's way to the GST card; whether
a hotel-level Admin should manage staff; whether a repair to the lobby counts
as "a room repair".

---

## 2026-09-17 (evening) · The tax actually charged, and the GM's Settings without the switches

**Asked for:** the owner's second interview of 17 September, handed over by
the master — **D17-37** (ADM-2): Settings and the Properties cards show the
tax actually used, "-" where nothing is set; and the screen half of
**D17-36**: the GM may open Settings, with the module switches hidden from
the GM (the master changes the grant). `docs/NEXT-BUILD-PLAN.md` step 1.

**Asked the owner first, and answered the same evening** — all three as
recommended:
1. The switch **route** let the GM in and kept the administrator out, the
   reverse of D17-36. *Screen and server* — both, in admin's files.
2. The Settings route's server copy of the role list must move with the
   master's grant. *I add the GM on this branch*; the master merges the
   grant first.
3. The owner's own Properties cards showed no tax. *Both cards* show it.

**Shipped** — branch `admin/audit-log-who`
- `data/taxInUse.ts`, `components/TaxInUse.tsx` — the GST a property charges,
  read from finance's `GET /:code/tax` and worded once: one row per kind,
  "5% up to ₹7,500 · 18% above ₹7,500", "5%", or "-"; "Could not load" on a
  failed read, never "-".
- `pages/Admin.tsx` (Settings) — the GST rows in "Tax and billing"; the
  switches only for `MODULE_SWITCH_ROLES`; the "editable at Stage 8" pill gone.
- `pages/Properties.tsx` — both cards draw the same rows; "CGST 2.5% + SGST
  2.5%" is gone.
- `moduleSwitchRoles.ts` — owner and admin, for the screen.
- `api/src/modules/admin/grants.ts` — the GM joins the Settings read list;
  `MODULE_SWITCH_ROLES` and `maySwitchModules` for the switch route.
- `api/src/modules/admin/moduleSwitches.ts` — asks `maySwitchModules` instead
  of `app.manages_hotel`, before the write; the unused cgst/sgst copy dropped.
- `api/src/modules/admin/adminLists.ts` — Settings sends no CGST/SGST, says
  where the tax goes (`taxInUse`) and where it is set, and prints the GSTIN as
  stored or "-".
- Tests: `src/modules/admin/admin.test.tsx` (new, 11),
  `api/test/modules/admin/moduleSwitches.test.ts` (new, 17),
  `settings.test.ts` (new, 7); `api/test/firstScreen.test.ts` — "the GM can
  flip it" is now "the GM cannot flip it".
- `DEFECTS.md` (ADM-2 fixed, ADM-5 found and fixed), `MODULE.md`.

**Found**
- **ADM-5** — the switch route's rule was the decision's two roles the wrong
  way round (`app.manages_hotel`: group admin, or owner/GM at the hotel).
- **The till still tells reception "The general manager can turn it on in the
  property's settings"** (`api/src/modules/pos/till.ts:93`). After D17-36 the
  GM cannot. POS's file — for the master.
- `tax: { cgst, sgst }` in the core `GET /api/hotels/:code` now has no reader.
  The core's — for the master.
- **Mine, found by opening the card:** every test passed while a 355px
  Properties card cut the rooms line to "5% up to ₹7,500 · 18% abo…" — the
  card's `Line` truncates. Tax lines now wrap, and break only between rates;
  `admin.test.tsx` checks both, and failed both card tests with the old line
  put back.
- **Mine, and serious — MEMORY 277 again, into the master's database.** I
  started the web suite in the background as `cd /d/fidato-admin && npx
  vitest run` in the same message as a type check that ran `cd api`. The
  shell's working directory moved under it: the run's header read
  `RUN v2.1.9 D:/fidato-admin/api`, so it was the API suite without its
  scratch-database harness. The app side used this copy's `api/.env`
  (`fidato_admin`, no Firebase key — nothing reached the live sign-in
  service), but the tests' superuser fixtures default to `fidato`, **the
  master's development database**. Six files ran for about 30 seconds
  (18:42:38–18:43:07) before I saw POS test names in a "web" run and stopped
  it. Measured read-only afterwards, from `audit_log` and every table's
  `created_at`: every updated row in `fidato` — 90 reservations, 3 rooms, a
  room type, a guest, a menu item — is back exactly as it was (first `before`
  = last `after`); the rows the tests inserted and deleted are gone. **Left
  behind:** an active add-on group "VARTEST Other" with an add-on "Pickle"
  ₹10 at 5EL (`till.test.ts`), and 18 inactive fixture staff (`eqr-*`,
  `hkr-*`) with no access. Not removed: that database is the master's. Rerun
  as `npx --prefix /d/fidato-admin vitest run --root D:/fidato-admin`, header
  checked before the result was read. **The rule: a command that depends on
  its directory takes the directory as an argument, never from the shell —
  and never beside another command that runs `cd`. Read a test run's `RUN`
  line before its results.**

**Proved** — run in `D:\fidato-admin` on 17 September, judged by exit code
- `npx tsc -b --force` exit 0 · `cd api && npx tsc --noEmit` exit 0 ·
  `npm run strip-check` exit 0 (80 files) · `npm run build` exit 0, "no test
  sign-in in dist".
- `cd api && npm test` — 897 tests in 49 files: **895 passed, 2 failed —
  exactly the two that wait on the master's grant** ("'setting': exactly the
  roles the matrix lets open the screen", "'gm' reading 'setting'"), exit 1.
  With the grant applied temporarily (`gm: setting: READ`, then removed —
  `permissions.ts` is byte-identical to cp6): the admin and first-screen
  files, 112 tests in 7 files, exit 0.
- `npx vitest run src/modules/admin/admin.test.tsx` — 11 passed, exit 0; no
  React warnings in the run.
- `npx --prefix /d/fidato-admin vitest run --root D:/fidato-admin` — header
  `RUN v2.1.9 D:/fidato-admin`; 338 tests in 36 files, exit 0.
- Not run: `db/tests/run.sh` and `rerun.sh` — no migration and no database
  file on this branch since the last entry.
- **Guards seen to fail**, then restored byte for byte: switches shown to
  every role (the GM test); "0%" for an unset kind (4 web tests); dashes on a
  failed read (its test); the card line truncating (2); the GM added to the
  server's switch list (the list test and the GM's case); the "demo" GSTIN
  suffix put back (2 API tests).
- **Opened the screens** (API 8796 on `fidato_admin`, migrated to cp6; web
  5181; the master's grant applied temporarily so the GM's page is the merged
  one):
  - Over HTTP: owner and GM read Settings — GSTIN as stored, the tax marker,
    no CGST; reception 403 with the sentence. The GM and reception flipping
    Banquet hall: 403, "Switching a module on or off is for the owner or an
    administrator", the switch unmoved.
  - `/admin/settings` as the owner: Modules with 3 switches; Tax and billing
    reads GST on rooms "5% up to ₹7,500 · 18% above ₹7,500", restaurant "5%",
    bar, banquet and everything else "-", then "Financial year starts 1 April";
    nothing says CGST, SGST, Stage 8 or demo.
  - The same page as the GM, after a full reload: no Modules card, 0 switches,
    the same GST rows.
  - `/properties` as the GM (the ordinary card) and as the owner (the owner's
    card): the five GST rows, nothing cut once fixed.
  - `/admin/settings` as reception: "This page is not part of your role".
  - Console: one "403 (Forbidden)" — the Properties page asks the owner-only
    property list for every role and shows the ordinary cards on a refusal,
    by design; not from this change. The request had left the pane's buffer,
    so which call it was is inferred from the code, not seen.

**Left open**
- **Merge order:** the master's grant (`gm: setting: READ` in
  `src/lib/permissions.ts`) first, then this branch. On this branch alone
  `api/test/modules/admin/grants.test.ts` fails exactly 2 tests — the Settings
  list and the GM's Settings read — by design.
- ADM-3 (the master's), ADM-4 (night audit's and the core's) — unchanged.
- The long dash still stands elsewhere on these screens ("—" on the owner's
  card, the audit log's By column): step 2, the master's dash pass.

**Commits:** the commit on `admin/audit-log-who` that adds this entry.

---

## 2026-09-17 · The audit log names the person, and the server refuses what the screen refuses

**Asked for:** the owner's answers of 17 September (`docs/briefs/decisions-2026-09-17.md`),
handed over by the master — **D17-14** (ADM-1): the audit log records and shows
the real person, not "admin"; **D17-15** (API-2): `GET /:code/audit-log` and
`GET /:code/settings` refuse every role without the grant, exactly like the
screens, tested for every role.

**Shipped** — branch `admin/audit-log-who`
- `db/migrations/101_audit_log_names_the_person.sql` — `folio_postings.posted_by`
  defaults to the signed-in person, so the four statements that never set it
  (finance's charge, reversal and payment; front desk's walk-in room charge)
  now record who, with no change to either service's files; and
  `app.posted_by_name(posting)`, the name of whoever made a posting at a
  property the caller is at — including somebody whose access has since been
  removed.
- `api/src/modules/admin/grants.ts` — who may read the audit log (owner, admin,
  GM) and Settings (owner, admin): the screen's `canAccess` rule, copied.
- `api/src/modules/admin/adminLists.ts` — both routes ask first and answer 403
  with a sentence naming who may; the audit log returns the person's name or
  null instead of the word "admin".
- `src/modules/admin/data/adminLists.ts`, `pages/Admin.tsx` — `actor` may be
  null; the By column prints a dash, and the note under the table says what a
  dash means.
- Tests: `db/tests/modules/admin.sql` (new, 12 assertions),
  `api/test/modules/admin/grants.test.ts` (35), `auditLog.test.ts` (8).
- `DEFECTS.md` (ADM-1 and API-2 moved to Fixed), `MODULE.md`.

**Found**
- **ADM-1 was two defects, not one.** The route typed "admin", and behind it
  148 of 176 postings in the development database recorded nobody — every one
  made at the desk. Fixing the screen alone would have shown a dash on nearly
  everything reception does.
- **The GM cannot open Settings, and never could.** The matrix gives `setting`
  to the owner and an administrator only; the screen refuses the GM. The
  server now agrees. `MODULE.md` says "the module switches belong to the GM",
  and those switches are ON the Settings screen — so a GM has no screen to
  flip them from today. Not changed: that is the owner's call.
- **The server needs 101 before it serves the audit log.** Opened against a
  database migrated before 101 was written, `GET /audit-log` answered 500
  ("function app.posted_by_name(bigint) does not exist"). Not a code fault —
  `deploy/launch.sh` migrates before it restarts the API — but the API and
  101 must go out together, never the code alone.
- **ADM-4** · the night-audit checklist and a notification link to
  `/h/<code>/admin/audit-log`, which lands on the Dashboard. Not this service's
  files; recorded in `DEFECTS.md` and passed to the master.
- **Mine, caught before they cost anything:** I first gave my API port 8795,
  which the finance chat's copy already uses — found reading the other copies'
  launch configs before starting anything. And a command meant to rerun two
  failed test files built the file list from the wrong log, came back empty,
  and `npx vitest run` with no files ran the whole suite; stopped and rerun
  with the files named. The lesson for everyone: **an empty file list is not
  "no tests" to vitest, it is all of them.**

**Proved** — run in `D:\fidato-admin` on 17 September, judged by exit code
- `bash db/tests/run.sh` — 748 assertions, exit 0 (12 new: "audit log names
  the person").
- `bash db/tests/rerun.sh` — all 99 migrations re-runnable, exit 0.
- `cd api && npm test` — 799 tests in 41 files, exit 0, 99 migrations applied.
- `npx tsc -b --force` exit 0 · `cd api && npx tsc --noEmit` exit 0 ·
  `npm run strip-check` exit 0 (76 files).
- `npm run build` — exit 0, "no test sign-in in dist".
- `npx vitest run` (web, 269 tests) — **did not finish green on this machine**:
  three runs under heavy load from other chats (44 node processes; one run took
  964 s against 170 s) each ended exit 1 on a TIMEOUT in a different file —
  night audit's `nightAudit.test.tsx`, then front desk's `front-desk.test.tsx`
  and `stayViewStates.test.tsx`. Each passed run alone: 1 test exit 0; 14 tests
  exit 0. No failure was an assertion, and none is in a file this branch
  touches. The master's merge run is the one to trust.
- **Guards seen to fail**, then restored byte for byte: without the column
  default, 4 database assertions; with the name function narrowed to people
  still rostered, exactly "a person whose access was removed is still named";
  with the audit-log role check removed, 11 API tests (all 10 roles without
  the grant, and a GM elsewhere who is reception here); with the hotel manager
  added to Settings, 2; with `actor: "admin"` put back, 6.
- **Opened the screens** (API on `fidato_admin` at 8796, web at 5181):
  - As reception, a charge and its reversal through finance's own routes
    (unchanged) recorded Test Reception — checked in the table.
  - `/admin/audit-log` as the owner and, after a full reload, as the GM:
    178 rows, By = Test Reception 2 · Group Owner 18 · POS test outlet 10 ·
    a dash 148; no row says "admin"; the note under the table explains the
    dash. The GM reads the owner's name.
  - `/admin/settings` as the GM and `/admin/audit-log` as reception: "This page
    is not part of your role". Over HTTP the same people get 403 with the
    sentence naming who may; the owner gets 200.
  - Browser console: no errors.

**Left open**
- ADM-2 (the old tax on Settings and Properties), ADM-3 (the master's) — not
  touched.
- Rows written before 101 keep no person: the ledger is append-only and who
  made them was never recorded. They print a dash.
- Migration written as 099, **renumbered 101 by the master at merge** (POS and night audit took 099 and 100) — **the night-audit chat's claim named 099
  too**; the master renumbers one at merge. Nothing here refers to it by number
  except its file name.
- **The GM and the module switches** — the owner's call whether a GM should
  reach Settings (or the switches should move); nothing changed here.
- **ADM-4** — the broken audit-log links, for night audit and the core.

**Commits:** the one commit on `admin/audit-log-who` that adds this entry.

---

## 2026-09-15 · moved into its own folder

**Asked for:** the owner's request of 15 September — the code split into one
folder per hotel service, so one agent can be given one service and several
can work at once (`docs/SERVICE-FOLDERS-PLAN.md`). For this folder: its brief.

**Shipped**
- Step 3 (`e9dd6b1`): `nav.ts` — Properties, People and the Administration
  group; `routes.tsx`; `index.ts`; a first `MODULE.md`; and
  `api/src/modules/admin/index.ts`, which mounts `admin.ts` at `/api`.
- Step 4a (`23cd2e4`): the mixed data files cut by service, in place —
  `adminLists.ts` out of `directory.ts`, `commissioning.ts` out of
  `roomSetup.ts`; `admin.ts` gave its rate setup to inventory and a person's
  own preferences to the core (`me.ts`).
- Step 4b (`8a1e9a4`): `Properties.tsx` cut out of `Directory.tsx`.
- Step 4 (`17453d3`): moved in — `data/` admin, adminLists, commissioning
  (from `src/data/repositories/`); flows CommissioningCard and StaffAdmin
  (from `src/components/flows/`); pages Admin and Console (from
  `src/pages/admin/`), People, Properties and Property (from `src/pages/`).
  The door gained `CommissioningCard` for inventory's Room types.
- `7553031`: a person's own preferences take their types from the core; the
  door stopped exporting them.
- This brief: `MODULE.md` rewritten from the code — nine screens and a
  redirect, 23 endpoints, the tables and migrations, the owner's decisions;
  this file; `DEFECTS.md` with two new entries and thirty root entries indexed.

**Found** (while writing the brief, by reading the code)
- ADM-1 · the Audit log names "admin" as the person behind every entry.
- ADM-2 · Settings and Properties show the flat CGST/SGST that 067 replaced;
  Settings calls every GSTIN a demo.
- Not numbered: Integrations is a fixed list with typed figures; a stale
  module list in `src/App.test.tsx`; `ReadyPill` has no importer (details in
  `MODULE.md`, Open items).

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
- Not run for this entry: the server's gates and `db/tests/run.sh` — nothing
  here touches the server or the database.

**Left open**
- ADM-1 and ADM-2 — not fixed.
- The server code is still in `api/src/routes/admin.ts` and parts of
  `directory.ts`, `property.ts` and `inventorySetup.ts`; moving it is step 5,
  in progress elsewhere. `property.ts`'s module routes are mounted by the core
  until then.
- The admin tests have not moved (step 7); `db/tests/modules/admin.sql` does
  not exist yet.

**Commits:** `e9dd6b1` · `23cd2e4` · `8a1e9a4` · `17453d3` · `7553031`, and the
commit that added this file.

---

## Before the move — entries in the root CHANGELOG.md

- 2026-09-15 (deploy) · Everything since 10 September is live
- 2026-09-15 (step 4) · Help where the question is
- 2026-09-15 (review) · An audit, a security review, and an account takeover closed
- 2026-09-14 · The walk-in bug, n8n webhooks, the stay panel, test sign-ins, and staff-first phase 1
- 2026-09-09 → 2026-09-10 · Phase 2, and n8n on the box
- 2026-09-08 (phase 1) · Three gates aimed at an act, applied to a screen

Before 8 September the root file has no entries: `git log` and
`PROGRESS.md` (stage 17, "Commissioning a real property") are the record.
