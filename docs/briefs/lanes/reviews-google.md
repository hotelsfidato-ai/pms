# Lane reviews-google · Google reviews in Fidato (D22D-5, D22D-9) · Opus

**Your copy:** from `D:\fidato pms`, in Git Bash: `git worktree add ".claude/worktrees/reviews-google" -b lane/reviews-google cp6`, then work
only there. Check `git merge-base HEAD cp6` equals `git rev-parse cp6`. Junction `node_modules` and
`api\node_modules` from the main checkout (AGENTS.md, "Nothing about this project lives outside"); NEVER npm
install; never copy `api\.env` (your copy's `api/.env` holds only NODE_ENV=development and ALLOW_DEV_AUTH=1); copy
the root `.env` for the web tests. Your own database `fidato_lane_reviews` (set it up: `DB=fidato_lane_reviews bash db/migrate.sh`; insert the staff rows `owner@fidato.in` 'Group Owner' (group
administrator), `agra@fidato.in`, `pune@fidato.in`; then `cd api && npm run demo` against it; then run
`db/dev/dev-identities.sql` and `db/dev/dev-testers.sql` on it with `.local/pg/pgsql/bin/psql` on port 55432); NEVER write to `fidato`; never start or stop Postgres. Your
ports: API 8866, web 5366; stop your servers by your own pid. Claim: `npm run claim -- reputation "D22D: reviews-google"`.

Read first: `docs/briefs/decisions-2026-12-22.md` (your rows), `D:\fidato pms\.local\yanolja-audit\REPORT.md` (what Yanolja does,
and its traps to avoid), `docs/briefs/reputation.md` (what that service owns and the files that break other chats),
`src/modules/reputation/MODULE.md`, its CHANGELOG and DEFECTS. Use the `fidato-design` skill for anything on screen, and
the owner's no-AI-look list (no pills, eyebrows, capital labels, gradients, italics, numbering).

**The owner's rule for this round:** "Add all the options, but don't make it default right now. Don't break the
current system." So every new behaviour is a per-hotel switch in Settings, OFF for every hotel (a migration
that sets nothing on), and with the switch off the screens and the API behave exactly as today. Prove that with
a test: the old behaviour unchanged with the switch off.

**Google's rules bind this lane** ("What Google allows" in the decisions file; read the pages it names, and the API pages
developers.google.com/my-business/content/review-data and .../reference/rest/v4/accounts.locations.reviews). No review text,
reviewer, rating or reply is written to our database, a log or an error message. No keywords, moods or rival comparison.

**Build**, behind a per-hotel switch, "Google reviews", OFF, on the existing Reviews screen (today's page unchanged when off):
1. **The connection:** the owner's own Google sign-in, scope `business.manage`. The client id, secret and refresh token are
   server settings, never in the repository, a screen or a log; unset, the screen says Google is not connected and what is
   needed. A small script the owner runs once on their own PC gets the refresh token. Each hotel is matched to its Google
   profile from the list Google returns, by the owner or an Admin.
2. **The list:** newest first, as Google sends it: stars, name, date, text, photo count, and the hotel's reply with its
   state. Google's own average and count, not ours. A filter "No reply yet". Read from Google when the screen opens, held in
   the server's memory a few minutes at most. A failed read says it failed.
3. **Replying:** the owner, an Admin or the GM writes, changes or deletes a reply (4,096 bytes at most, counted in bytes).
   It asks once before sending, because the reply is public. Never sent on its own, no written-for-you replies. Our record
   keeps who replied, when, and Google's review id only.
4. **Never call Google from a test or from this PC with real credentials:** stand Google in, from the documented answers.
5. **The owner's steps**, one page, `docs/go-live/google-reviews.md`: exactly what to click, each step labelled with where
   it is done. Check each against Google's current pages and give the addresses.
6. The booking sites come later through the channel manager: leave no code for them.

**Proof:** a test that fails before and passes after (seen failing first) for each rule, including "switch off =
unchanged". Your migration number is 351, and only that one; replay-safe. Run `db/tests/run.sh`, `db/tests/rerun.sh`,
the touched API and web tests only (`--maxWorkers=2 --minWorkers=1`; EVERY migrate or API test run through `bash "/d/fidato pms/.local/dbq.sh"`), `npx tsc -b --force` and the API typecheck,
then `bash scripts/gates.sh reviews-google quick` (only one gate run on this PC at a time: if `.local/gates` shows another
running, wait). Open each new thing on the screen with the switch on AND off before claiming it works; save
pictures in `D:\fidato pms\.local\lanes\reviews-google\`. Permissions are checked by the server, not only hidden on screen. No default
prices; a missing figure is a dash, never 0.

**Manual (D27-293):** the screens you change update their chapter in `docs/manual/chapters/` and its pictures in
the same commit. Update the module's CHANGELOG.md, MODULE.md and DEFECTS.md. Commit in small steps, each ending
"Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". You never merge, push or deploy. Take the two junctions
out at the end (AGENTS.md), but leave the copy for the master to merge.

**Decide nothing new.** Anything the brief does not settle: build the safest version, and put the question in
your report with a recommendation. Report to `D:\fidato pms\.local\lanes\reviews-google-report.md`: what you built, what you proved (the
numbers you ran), the pictures, the migrations' numbers, the manual lines, and the open questions.

**Progress log:** append a line to `D:\fidato pms\.local\lanes\progress.log` at the start, after each finished
piece, at least every 30 minutes, and at the end ("DONE" or "BLOCKED: why"), format in README.md; take the time
from `date`, never type it.
