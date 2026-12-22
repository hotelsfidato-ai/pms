# Lane booking-form · Holds with a release date (D22D-6) and required fields per hotel (D22D-7) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/booking-form" -b lane/booking-form cp6`, then work
only there. Check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and
`api\node_modules` from the main checkout (AGENTS.md, "Nothing about this project lives outside"); NEVER npm
install; never copy `api\.env` (your copy's `api/.env` holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy
the root `.env` for the web tests. Your own database `fidato_lane_book` (set it up: `DB=fidato_lane_book bash db/migrate.sh`; insert the staff rows `owner@fidato.in` 'Group Owner' (group
administrator), `agra@fidato.in`, `pune@fidato.in`; then `cd api && npm run demo` against it; then run
`db/dev/dev-identities.sql` and `db/dev/dev-testers.sql` on it with `.local/pg/pgsql/bin/psql` on port 55432); NEVER write to `fidato`; never start or stop Postgres. Your
ports: API 8862, web 5362; stop your servers by your own pid. Claim: `npm run claim -- reservations "D22D: booking-form"`.

Read first: `docs/briefs/decisions-2026-12-22.md` (your rows), `D:\fidato pms\.local\yanolja-audit\REPORT.md` (what Yanolja does,
and its traps to avoid), `docs/briefs/reservations.md` (what that service owns and the files that break other chats),
`src/modules/reservations/MODULE.md`, its CHANGELOG and DEFECTS. Use the `fidato-design` skill for anything on screen, and
the owner's no-AI-look list (no pills, eyebrows, capital labels, gradients, italics, numbering).

**The owner's rule for this round:** "Add all the options, but don't make it default right now. Don't break the
current system." So every new behaviour is a per-hotel switch in Settings, OFF for every hotel (a migration
that sets nothing on), and with the switch off the screens and the API behave exactly as today. Prove that with
a test: the old behaviour unchanged with the switch off.

**1 · Holds with a release date and time (D22D-6).** Fidato's hold is the "Waiting" booking (status `tentative`).
- On a Waiting booking (new or amended): "Release on" (date and time, in the hotel's time zone) and "Remind the
  guest N days before" (blank = no reminder). Both optional. Shown on the booking, in the lists and on the
  calendar bar (Yanolja did not draw holds on their room: Fidato does, as today).
- A list or a tile of holds past or near their release, for the desk.
- **Automatic release is a switch, OFF.** With it on, at the release time a still-Waiting booking is cancelled
  with the reason "Hold released", no fee, its room freed, the desk told (the existing notification path).
  With it off, nothing happens on its own; the booking is only marked "past its release".
- **The guest reminder is a second switch, OFF.** It goes through the existing guest messaging path (email, and
  WhatsApp only where the hotel already sends WhatsApp), never a new sender, and never for a booking without
  the guest's consent fields the system already checks. Use an existing job runner (`api/src/modules/*/jobs.ts`)
  rather than a new timer. A confirmed, cancelled or checked-in booking is never released or reminded.
- Yanolja also had "a release term in percent"; its meaning was not clear. Do not build it; ask in the report.

**2 · Required fields per hotel (D22D-7).** Settings, "Required on a booking" and "Required on a walk-in": a hotel
ticks extra fields to require (phone, email, address, nationality, company, GSTIN for a company bill, purpose of
visit, arrival time, and any other existing optional field on those forms). The fields the law or the code already
requires stay required and are shown ticked and locked. Nothing extra is required until a hotel ticks it. The
server refuses a save that misses a required field with a sentence naming the field, and the form marks it.
Imports, the CRS, the channel manager and the guest's own page are NOT refused by these rules in this lane: list
each path you found and say what you recommend.

**Proof:** a test that fails before and passes after (seen failing first) for each rule, including "switch off =
unchanged". Database changes as replay-safe migrations with the next free numbers (look in `db/migrations`;
another lane may take one: if you collide, take the next and say so). Run `db/tests/run.sh`, `db/tests/rerun.sh`,
the touched API and web tests only (`--maxWorkers=2 --minWorkers=1`; EVERY migrate or API test run through `bash "/d/fidato pms/.local/dbq.sh"`), `npx tsc -b --force` and the API typecheck,
then `bash scripts/gates.sh booking-form quick` (only one gate run on this PC at a time: if `.local/gates` shows another
running, wait). Open each new thing on the screen with the switch on AND off before claiming it works; save
pictures in `D:\fidato pms\.local\lanes\booking-form\`. Permissions are checked by the server, not only hidden on screen. No default
prices; a missing figure is a dash, never 0.

**Manual (D27-293):** the screens you change update their chapter in `docs/manual/chapters/` and its pictures in
the same commit. Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Commit in small steps, each ending
"Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". You never merge, push or deploy. Take the two junctions
out at the end (AGENTS.md), but leave the copy for the master to merge.

**Decide nothing new.** Anything the brief does not settle: build the safest version, and put the question in
your report with a recommendation. Report to `D:\fidato pms\.local\lanes\booking-form-report.md`: what you built, what you proved (the
numbers you ran), the pictures, the migrations' numbers, the manual lines, and the open questions.

**Progress log:** append a line to `D:\fidato pms\.local\lanes\progress.log` at the start, after each finished
piece, at least every 30 minutes, and at the end ("DONE" or "BLOCKED: why"), format in README.md; take the time
from `date`, never type it.
