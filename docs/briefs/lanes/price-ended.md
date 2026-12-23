# Lane price-ended · When an approved pricing rule stops applying (D23D-2) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/price-ended" -b lane/price-ended cp6`, then work only
there; check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and `api\node_modules` from
**`D:\fidato pms\.claude\worktrees\release-r46`** (it has the updated packages; the main folder still has the old ones).
Read them only: NEVER npm install, never touch that release copy or `release/r46`: it is about to be launched.
Never copy `api\.env` (yours holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy the root `.env` for the web tests.
Your database: `fidato_lane_ended` (set up as in `docs/briefs/lanes/price-rules.md`, first section); NEVER write to `fidato`; never start or
stop Postgres. EVERY migrate or API test run goes through `bash "/d/fidato pms/.local/dbq.sh"`. Ports: API 8872, web 5372; stop
your servers by your own pid. Claim: `npm run claim -- revenue-management "D23D: price-ended"`.

**Read first:** `docs/briefs/decisions-2026-12-23.md`; `D:\fidato pms\.local\lanes\price-rules-report.md` (question 2);
`docs/briefs/lanes/price-rules.md`; `docs/briefs/revenue-management.md`; `src/modules/revenue-management/MODULE.md`, CHANGELOG, DEFECTS.

**Build:** with the hotel's "Pricing rules" switch ON, a night whose price was approved from a rule, where that rule no longer
applies (its condition is no longer met, or it was switched off, changed or deleted), gets a suggestion to go back to the hotel's
own rate for that night, naming the rule that ended. The own rate is the one that stood before the rule's approval, read from what
the system recorded at approval. If it is not on record there is NO suggestion: a dash, never a guess (no default prices).
- A person approves it like any other suggestion. Nothing is ever written on its own.
- If somebody changed that night's price by hand after the approval, leave it alone: no suggestion back.
- If another rule now applies, its suggestion starts from the own rate, not from the raised one. Several rules in turn
  must not climb on each other; test two and three in a row.
- With the switch OFF everything is exactly as today; prove it.
- Bookings already made keep their nights' prices.

Migration 354 is yours if you need one (353 is another lane's; replay-safe); if not, say so in the report.

**Proof:** each rule has a test seen FAILING on the old code first. Run the touched API and web tests, and after them the whole
folder of each service you touched, in one run (MEMORY 524: a test must not leave rows that break the files after it), with
`--maxWorkers=2 --minWorkers=1`; `db/tests/run.sh` and `rerun.sh` if you add a migration; `npx tsc -b --force` and the API typecheck;
then `bash scripts/gates.sh price-ended quick` (one gate run on this PC at a time: check `.local/gates` in every copy, and wait). This PC
has 16 GB, a slow disk and other helpers working. Open each changed screen before claiming it works; pictures in
`D:\fidato pms\.local\lanes\price-ended\`. The server checks permissions, not only the screen. A missing figure is a dash, never 0.

**Manual (D27-293):** the screen's chapter and pictures move in the same commit; build with `node docs/manual/tools/build.mjs`.
Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Small commits, each ending
"Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>". Never merge, push or deploy, and never touch the live server.
At the end take the two junctions out (AGENTS.md; the junction itself, never through it) and leave the copy for the master.

**Decide nothing new.** Build the safest version and put the question in the report with a recommendation. Report:
`D:\fidato pms\.local\lanes\price-ended-report.md`. Progress lines in `D:\fidato pms\.local\lanes\progress.log` (start, each piece, every
30 minutes, end), the time taken from `date`.
