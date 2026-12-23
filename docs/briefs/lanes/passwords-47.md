# Lane passwords-47 · Three password rules for release 47 (D23D-3, D23D-4, D23D-5) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/passwords-47" -b lane/passwords-47 cp6`, then work only
there; check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and `api\node_modules` from
**`D:\fidato pms\.claude\worktrees\release-r46`** (it has the updated packages; the main folder still has the old ones).
Read them only: NEVER npm install, never touch that release copy or `release/r46`: it is about to be launched.
Never copy `api\.env` (yours holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy the root `.env` for the web tests.
Your database: `fidato_lane_pw47` (set up as in `docs/briefs/lanes/price-rules.md`, first section); NEVER write to `fidato`; never start or
stop Postgres. EVERY migrate or API test run goes through `bash "/d/fidato pms/.local/dbq.sh"`. Ports: API 8871, web 5371; stop
your servers by your own pid. Claim: `npm run claim -- admin "D23D: passwords-47"`.

**Read first:** `docs/briefs/decisions-2026-12-23.md`; `D:\fidato pms\.local\lanes\audit-low-report.md` (what release 46 built, and
these three questions); `src/modules/admin/DEFECTS.md` ADM-26; `api/src/modules/admin/twoStep.ts` (`signInRefusal`);
`src/modules/admin/MODULE.md`.

**Build:**
1. **ADM-26 (D23D-3).** After a person sets their own password (the forced box, "Set a longer password", Change my password, and
   their own on People, wherever it ends their sign-in), the website signs them out itself and shows the sign-in page with
   "Your password is set. Sign in with it." No minute of "Signed out" screens. It must not lose work: say so in the report if a
   held offline queue or an open form is at stake, and keep the queue. A person who set SOMEBODY ELSE'S password stays signed in.
2. **First password (D23D-4).** On People > Add, for a person with a user ID, the password typed for them is marked temporary,
   exactly as a later reset is, so they must choose their own. A person added with an email address only stays as today unless
   the code treats them alike; say which. Nobody already on file is changed: no backfill.
3. **Longer password (D23D-5).** The server refuses what it refuses for a temporary password while "Set a longer password" is due,
   with the same few routes left open. The same function, not a second one. Check that nobody can be locked out: the
   person can always set the longer password, the owner included, and service and n8n accounts are never caught. Prove each.

Migration 353 is yours if you need one (replay-safe, nothing switched on); if not, say so in the report.
The mobile app is not yours: write in the report what it needs.

**Proof:** each rule has a test seen FAILING on the old code first. Run the touched API and web tests, and after them the whole
folder of each service you touched, in one run (MEMORY 524: a test must not leave rows that break the files after it), with
`--maxWorkers=2 --minWorkers=1`; `db/tests/run.sh` and `rerun.sh` if you add a migration; `npx tsc -b --force` and the API typecheck;
then `bash scripts/gates.sh passwords-47 quick` (one gate run on this PC at a time: check `.local/gates` in every copy, and wait). This PC
has 16 GB, a slow disk and other helpers working. Open each changed screen before claiming it works; pictures in
`D:\fidato pms\.local\lanes\passwords-47\`. The server checks permissions, not only the screen. A missing figure is a dash, never 0.

**Manual (D27-293):** the screen's chapter and pictures move in the same commit; build with `node docs/manual/tools/build.mjs`.
Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Small commits, each ending
"Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>". Never merge, push or deploy, and never touch the live server.
At the end take the two junctions out (AGENTS.md; the junction itself, never through it) and leave the copy for the master.

**Decide nothing new.** Build the safest version and put the question in the report with a recommendation. Report:
`D:\fidato pms\.local\lanes\passwords-47-report.md`. Progress lines in `D:\fidato pms\.local\lanes\progress.log` (start, each piece, every
30 minutes, end), the time taken from `date`.
