# Lane audit-timer · Night audit on a timer and its automatic steps (D22D-8) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/audit-timer" -b lane/audit-timer cp6`, then work
only there. Check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and
`api\node_modules` from the main checkout (AGENTS.md, "Nothing about this project lives outside"); NEVER npm
install; never copy `api\.env` (your copy's `api/.env` holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy
the root `.env` for the web tests. Your own database `fidato_lane_audit` (set it up: `DB=fidato_lane_audit bash db/migrate.sh`; insert the staff rows `owner@fidato.in` 'Group Owner' (group
administrator), `agra@fidato.in`, `pune@fidato.in`; then `cd api && npm run demo` against it; then run
`db/dev/dev-identities.sql` and `db/dev/dev-testers.sql` on it with `.local/pg/pgsql/bin/psql` on port 55432); NEVER write to `fidato`; never start or stop Postgres. Your
ports: API 8863, web 5363; stop your servers by your own pid. Claim: `npm run claim -- night-audit "D22D: audit-timer"`.

Read first: `docs/briefs/decisions-2026-12-22.md` (your rows), `D:\fidato pms\.local\yanolja-audit\REPORT.md` (what Yanolja does,
and its traps to avoid), `docs/briefs/night-audit.md` (what that service owns and the files that break other chats),
`src/modules/night-audit/MODULE.md`, its CHANGELOG and DEFECTS. Use the `fidato-design` skill for anything on screen, and
the owner's no-AI-look list (no pills, eyebrows, capital labels, gradients, italics, numbering).

**The owner's rule for this round:** "Add all the options, but don't make it default right now. Don't break the
current system." So every new behaviour is a per-hotel switch in Settings, OFF for every hotel (a migration
that sets nothing on), and with the switch off the screens and the API behave exactly as today. Prove that with
a test: the old behaviour unchanged with the switch off.

**Build, each a separate per-hotel switch in Settings, all OFF; with all off the night audit is exactly today's:**
1. **Run the night audit at a set time** (hotel's time zone). The automatic run does exactly what a person's run
   does, as the system user "Automatic night audit" (visible as such in the audit log and on the audit report).
   If any step today needs a person (an open restaurant day, an unsettled bill, a drawer not counted, a warning
   the person must accept), the automatic run STOPS before changing anything, tells the GM through the existing
   notification path, and the business date stays. Never force a step a person would have to accept.
2. **Unarrived bookings at the audit:** a choice per hotel: leave them (today), mark them no-show, or cancel them
   with a reason the hotel picks. Any no-show fee follows the hotel's existing cancellation terms only; no new
   charge rules.
3. **Overstays at the audit** (a guest still in house past departure): leave them (today) or extend by one night
   at the stay's current rate. If the stay has no rate for that night, do NOT extend; list it for the desk. No
   default prices.
4. **Check out at the audit** only a stay due out whose bill is fully paid (balance zero, invoice issued as the
   normal check-out issues it). Anything owed: left in house and listed.
5. **Do NOT build automatic check-in** (the owner is asked: Indian hotels must see the guest and their ID).
Every automatic action is written to the audit log and to the night audit report as "done automatically", so a
person can see and undo it with the existing reverse paths. Use an existing job runner (`api/src/modules/*/jobs.ts`)
rather than a new timer; it must not run twice for one business date (lock it in the database), and it must not
run while a person's audit is running.

**Proof:** a test that fails before and passes after (seen failing first) for each rule, including "switch off =
unchanged". Database changes as replay-safe migrations with the next free numbers (look in `db/migrations`;
another lane may take one: if you collide, take the next and say so). Run `db/tests/run.sh`, `db/tests/rerun.sh`,
the touched API and web tests only (`--maxWorkers=2 --minWorkers=1`; EVERY migrate or API test run through `bash "/d/fidato pms/.local/dbq.sh"`), `npx tsc -b --force` and the API typecheck,
then `bash scripts/gates.sh audit-timer quick` (only one gate run on this PC at a time: if `.local/gates` shows another
running, wait). Open each new thing on the screen with the switch on AND off before claiming it works; save
pictures in `D:\fidato pms\.local\lanes\audit-timer\`. Permissions are checked by the server, not only hidden on screen. No default
prices; a missing figure is a dash, never 0.

**Manual (D27-293):** the screens you change update their chapter in `docs/manual/chapters/` and its pictures in
the same commit. Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Commit in small steps, each ending
"Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". You never merge, push or deploy. Take the two junctions
out at the end (AGENTS.md), but leave the copy for the master to merge.

**Decide nothing new.** Anything the brief does not settle: build the safest version, and put the question in
your report with a recommendation. Report to `D:\fidato pms\.local\lanes\audit-timer-report.md`: what you built, what you proved (the
numbers you ran), the pictures, the migrations' numbers, the manual lines, and the open questions.

**Progress log:** append a line to `D:\fidato pms\.local\lanes\progress.log` at the start, after each finished
piece, at least every 30 minutes, and at the end ("DONE" or "BLOCKED: why"), format in README.md; take the time
from `date`, never type it.
