# Lane cal-drag · Drag and drop on the room calendar (D22D-2) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/cal-drag" -b lane/cal-drag cp6`, then work
only there. Check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and
`api\node_modules` from the main checkout (AGENTS.md, "Nothing about this project lives outside"); NEVER npm
install; never copy `api\.env` (your copy's `api/.env` holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy
the root `.env` for the web tests. Your own database `fidato_lane_cal` (set it up: `DB=fidato_lane_cal bash db/migrate.sh`; insert the staff rows `owner@fidato.in` 'Group Owner' (group
administrator), `agra@fidato.in`, `pune@fidato.in`; then `cd api && npm run demo` against it; then run
`db/dev/dev-identities.sql` and `db/dev/dev-testers.sql` on it with `.local/pg/pgsql/bin/psql` on port 55432); NEVER write to `fidato`; never start or stop Postgres. Your
ports: API 8861, web 5361; stop your servers by your own pid. Claim: `npm run claim -- front-desk "D22D: cal-drag"`.

Read first: `docs/briefs/decisions-2026-12-22.md` (your rows), `D:\fidato pms\.local\yanolja-audit\REPORT.md` (what Yanolja does,
and its traps to avoid), `docs/briefs/front-desk.md` (what that service owns and the files that break other chats),
`src/modules/front-desk/MODULE.md`, its CHANGELOG and DEFECTS. Use the `fidato-design` skill for anything on screen, and
the owner's no-AI-look list (no pills, eyebrows, capital labels, gradients, italics, numbering).

**The owner's rule for this round:** "Add all the options, but don't make it default right now. Don't break the
current system." So every new behaviour is a per-hotel switch in Settings, OFF for every hotel (a migration
that sets nothing on), and with the switch off the screens and the API behave exactly as today. Prove that with
a test: the old behaviour unchanged with the switch off.

**Build** (on the room calendar / Stay View the desk uses; find it from the front-desk and reservations briefs):
1. **Drag across empty nights on a room's row** opens New booking with that room, arrival and departure filled
   in. Esc or Cancel leaves nothing behind.
2. **Drag a booking's bar to another room's row** opens the existing Move room dialog with the booking, the new
   room and the booking's OWN dates (Yanolja's trap: it took the dates from the column you grabbed, so grabbing
   the middle of a bar shifted the stay by a day; never do that). A move to a room that is taken, dirty or out
   of order is refused the same way the dialog refuses it today. Any rate difference is shown by the dialog as
   it is today.
3. **Drag the end of a bar** to make the stay longer or shorter opens the existing Amend stay (or the current
   change-of-dates path) with the new departure filled in. The same refusals as today.
4. Nothing is saved by a drop; only the dialog's own confirm saves. A drop on a checked-out, cancelled or
   group-master bar does nothing and says why in one line.
5. Works with a mouse; on a touch screen a long press starts the drag; the keyboard path stays the existing
   buttons. The calendar keeps scrolling while dragging near its edge.
6. **The switch:** Settings, "Drag on the calendar", per hotel, OFF. Off: the calendar is exactly today's.
   Roles: whoever may already create, move or amend a booking may drag to do it; nobody gains a permission.
Use the browser's own drag events or pointer events; add no drag-and-drop package unless the pointer-events
version is clearly worse, and then ask in the report first.

**Proof:** a test that fails before and passes after (seen failing first) for each rule, including "switch off =
unchanged". Database changes as replay-safe migrations with the next free numbers (look in `db/migrations`;
another lane may take one: if you collide, take the next and say so). Run `db/tests/run.sh`, `db/tests/rerun.sh`,
the touched API and web tests only (`--maxWorkers=2 --minWorkers=1`; EVERY migrate or API test run through `bash "/d/fidato pms/.local/dbq.sh"`), `npx tsc -b --force` and the API typecheck,
then `bash scripts/gates.sh cal-drag quick` (only one gate run on this PC at a time: if `.local/gates` shows another
running, wait). Open each new thing on the screen with the switch on AND off before claiming it works; save
pictures in `D:\fidato pms\.local\lanes\cal-drag\`. Permissions are checked by the server, not only hidden on screen. No default
prices; a missing figure is a dash, never 0.

**Manual (D27-293):** the screens you change update their chapter in `docs/manual/chapters/` and its pictures in
the same commit. Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Commit in small steps, each ending
"Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". You never merge, push or deploy. Take the two junctions
out at the end (AGENTS.md), but leave the copy for the master to merge.

**Decide nothing new.** Anything the brief does not settle: build the safest version, and put the question in
your report with a recommendation. Report to `D:\fidato pms\.local\lanes\cal-drag-report.md`: what you built, what you proved (the
numbers you ran), the pictures, the migrations' numbers, the manual lines, and the open questions.

**Progress log:** append a line to `D:\fidato pms\.local\lanes\progress.log` at the start, after each finished
piece, at least every 30 minutes, and at the end ("DONE" or "BLOCKED: why"), format in README.md; take the time
from `date`, never type it.
