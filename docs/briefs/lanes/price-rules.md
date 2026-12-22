# Lane price-rules · Pricing rules that make suggestions (D22D-4) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/price-rules" -b lane/price-rules cp6`, then work
only there. Check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and
`api\node_modules` from the main checkout (AGENTS.md, "Nothing about this project lives outside"); NEVER npm
install; never copy `api\.env` (your copy's `api/.env` holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy
the root `.env` for the web tests. Your own database `fidato_lane_price` (set it up: `DB=fidato_lane_price bash db/migrate.sh`; insert the staff rows `owner@fidato.in` 'Group Owner' (group
administrator), `agra@fidato.in`, `pune@fidato.in`; then `cd api && npm run demo` against it; then run
`db/dev/dev-identities.sql` and `db/dev/dev-testers.sql` on it with `.local/pg/pgsql/bin/psql` on port 55432); NEVER write to `fidato`; never start or stop Postgres. Your
ports: API 8864, web 5364; stop your servers by your own pid. Claim: `npm run claim -- revenue-management "D22D: price-rules"`.

Read first: `docs/briefs/decisions-2026-12-22.md` (your rows), `D:\fidato pms\.local\yanolja-audit\REPORT.md` (what Yanolja does,
and its traps to avoid), `docs/briefs/revenue-management.md` (what that service owns and the files that break other chats),
`src/modules/revenue-management/MODULE.md`, its CHANGELOG and DEFECTS. Use the `fidato-design` skill for anything on screen, and
the owner's no-AI-look list (no pills, eyebrows, capital labels, gradients, italics, numbering).

**The owner's rule for this round:** "Add all the options, but don't make it default right now. Don't break the
current system." So every new behaviour is a per-hotel switch in Settings, OFF for every hotel (a migration
that sets nothing on), and with the switch off the screens and the API behave exactly as today. Prove that with
a test: the old behaviour unchanged with the switch off.

**Build:** pricing rules per hotel that feed the existing Suggested rates (`api/src/modules/revenue-management`),
never a price on their own. Rule kinds: by month, by weekday, by a season (date range), by occupancy band, by
lead time (days before arrival) and last minute. Each rule: which room types and rate plans, a change in percent
or an amount up or down, a floor and a ceiling, and an order when rules overlap (the report says how overlaps
combine: recommend one, build it, say so). A rule changes the hotel's OWN rate for that night; where there is no
rate there is no suggestion (no default prices). Every suggestion says which rule made it. A person approves each
one as today. The switch: "Pricing rules", per hotel, OFF; off = Suggested rates exactly as today.

**Proof:** a test that fails before and passes after (seen failing first) for each rule, including "switch off =
unchanged". Database changes as replay-safe migrations with the next free numbers (look in `db/migrations`;
another lane may take one: if you collide, take the next and say so). Run `db/tests/run.sh`, `db/tests/rerun.sh`,
the touched API and web tests only (`--maxWorkers=2 --minWorkers=1`; EVERY migrate or API test run through `bash "/d/fidato pms/.local/dbq.sh"`), `npx tsc -b --force` and the API typecheck,
then `bash scripts/gates.sh price-rules quick` (only one gate run on this PC at a time: if `.local/gates` shows another
running, wait). Open each new thing on the screen with the switch on AND off before claiming it works; save
pictures in `D:\fidato pms\.local\lanes\price-rules\`. Permissions are checked by the server, not only hidden on screen. No default
prices; a missing figure is a dash, never 0.

**Manual (D27-293):** the screens you change update their chapter in `docs/manual/chapters/` and its pictures in
the same commit. Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Commit in small steps, each ending
"Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". You never merge, push or deploy. Take the two junctions
out at the end (AGENTS.md), but leave the copy for the master to merge.

**Decide nothing new.** Anything the brief does not settle: build the safest version, and put the question in
your report with a recommendation. Report to `D:\fidato pms\.local\lanes\price-rules-report.md`: what you built, what you proved (the
numbers you ran), the pictures, the migrations' numbers, the manual lines, and the open questions.

**Progress log:** append a line to `D:\fidato pms\.local\lanes\progress.log` at the start, after each finished
piece, at least every 30 minutes, and at the end ("DONE" or "BLOCKED: why"), format in README.md; take the time
from `date`, never type it.
