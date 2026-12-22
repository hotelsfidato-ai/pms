# Lane email-templates · Email templates each hotel can edit, and Send on the booking (D22D-11) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/email-templates" -b lane/email-templates cp6`, then work
only there. Check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and
`api\node_modules` from the main checkout (AGENTS.md, "Nothing about this project lives outside"); NEVER npm
install; never copy `api\.env` (your copy's `api/.env` holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy
the root `.env` for the web tests. Your own database `fidato_lane_email` (set it up: `DB=fidato_lane_email bash db/migrate.sh`; insert the staff rows `owner@fidato.in` 'Group Owner' (group
administrator), `agra@fidato.in`, `pune@fidato.in`; then `cd api && npm run demo` against it; then run
`db/dev/dev-identities.sql` and `db/dev/dev-testers.sql` on it with `.local/pg/pgsql/bin/psql` on port 55432); NEVER write to `fidato`; never start or stop Postgres. Your
ports: API 8865, web 5365; stop your servers by your own pid. Claim: `npm run claim -- guest-messaging "D22D: email-templates"`.

Read first: `docs/briefs/decisions-2026-12-22.md` (your rows), `D:\fidato pms\.local\yanolja-audit\REPORT.md` (what Yanolja does,
and its traps to avoid), `docs/briefs/guest-messaging.md` (what that service owns and the files that break other chats),
`src/modules/guest-messaging/MODULE.md`, its CHANGELOG and DEFECTS. Use the `fidato-design` skill for anything on screen, and
the owner's no-AI-look list (no pills, eyebrows, capital labels, gradients, italics, numbering).

**The owner's rule for this round:** "Add all the options, but don't make it default right now. Don't break the
current system." So every new behaviour is a per-hotel switch in Settings, OFF for every hotel (a migration
that sets nothing on), and with the switch off the screens and the API behave exactly as today. Prove that with
a test: the old behaviour unchanged with the switch off.

**Build**, behind one per-hotel switch in Settings, "Our own email wording", OFF:
1. **The templates:** booking confirmation (the voucher email), cancellation, hold (Waiting booking), hold reminder
   (lane booking-form's), and thank you after check-out. Each has a subject and a body the owner, an Admin or the GM edits
   in Settings, plain text with paragraphs and fill-in fields chosen from a list (guest's name, booking number,
   arrival, departure, room type, hotel name, phone, address, total, paid, balance). A field with no value prints a
   dash. An unknown field is refused when saving, with its name. Preview on a real booking of this hotel. "Back to the
   standard wording" on each one. Every change goes in the activity log.
2. **Send email on the booking:** pick a template, see the finished subject and body, change them for this one email,
   then Send, to the booking's own email only. Every send is recorded where sends are recorded today, with who sent
   it. Refused in a sentence: no email on the booking, a record-only booking, sending not set up.
3. **Nothing goes by itself that does not go today.** A cancellation, hold or thank you email is sent only by a
   person, from the booking.
4. **How it leaves:** only through `api/src/sending.ts`. The wording lived in n8n (D17-87); D22D-11 changes that for an
   edited template only. The PMS sends the finished subject and body beside today's data; the workflow
   (`deploy/n8n/pms-send-crs.json`) uses them when present and its own wording when not. The body is escaped, never raw
   HTML, and no line break may reach the subject. The owner pastes the new workflow: write that step in
   `deploy/n8n/OWNER-STEPS.md`.
5. **WhatsApp is not in this:** Meta approves each WhatsApp template, so a hotel cannot change one here. Say so on the
   screen in one line. Send no real message to anyone while testing.

**Proof:** a test that fails before and passes after (seen failing first) for each rule, including "switch off =
unchanged". Your migration number is 350, and only that one; replay-safe. Run `db/tests/run.sh`, `db/tests/rerun.sh`,
the touched API and web tests only (`--maxWorkers=2 --minWorkers=1`; EVERY migrate or API test run through `bash "/d/fidato pms/.local/dbq.sh"`), `npx tsc -b --force` and the API typecheck,
then `bash scripts/gates.sh email-templates quick` (only one gate run on this PC at a time: if `.local/gates` shows another
running, wait). Open each new thing on the screen with the switch on AND off before claiming it works; save
pictures in `D:\fidato pms\.local\lanes\email-templates\`. Permissions are checked by the server, not only hidden on screen. No default
prices; a missing figure is a dash, never 0.

**Manual (D27-293):** the screens you change update their chapter in `docs/manual/chapters/` and its pictures in
the same commit. Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Commit in small steps, each ending
"Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". You never merge, push or deploy. Take the two junctions
out at the end (AGENTS.md), but leave the copy for the master to merge.

**Decide nothing new.** Anything the brief does not settle: build the safest version, and put the question in
your report with a recommendation. Report to `D:\fidato pms\.local\lanes\email-templates-report.md`: what you built, what you proved (the
numbers you ran), the pictures, the migrations' numbers, the manual lines, and the open questions.

**Progress log:** append a line to `D:\fidato pms\.local\lanes\progress.log` at the start, after each finished
piece, at least every 30 minutes, and at the end ("DONE" or "BLOCKED: why"), format in README.md; take the time
from `date`, never type it.
