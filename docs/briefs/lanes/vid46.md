# Lane vid46 · "What is new" videos for release 46 (D23D-7) · Sonnet

Work in **C:\videos** (git worktree, branch `videos`). Read `C:\videos\RESUME.md`, its two 19 December sections, to the end first:
the method, the order of the demo's data and the traps are there. Reuse those tools and scripts; write no new tool unless one is missing.

**Your copy of the PMS:** `git worktree add ".claude/worktrees/vid46" -b vid46 release/r46` from `D:\fidato pms` (commit a6284dea,
exactly what will be launched). Junction `node_modules` and `api\node_modules` from `.claude\worktrees\release-r46`; read them only,
NEVER npm install, and never touch that release copy. Never copy `api\.env` (yours: NODE_ENV=development, ALLOW_DEV_AUTH=1, your
own database). Database `vid46`; API 8903, web 5303, CDP 9403. Every migrate goes through `bash "/d/fidato pms/.local/dbq.sh"`.
Never write to `fidato`, never start or stop Postgres, never open the live system, never start Microsoft Edge.

**What to film:** read "Release 46" in `D:\fidato pms\.local\LAUNCH-ALL.md` ("Everything that is new") and the pages of
`docs/manual/chapters/` for each. Each video starts by showing where the switch is, and says it is off until the hotel turns it on.
1. Dragging on the Calendar (move a booking, change its dates, drag empty nights to start one; each opens a window to confirm).
2. Waiting bookings with a release date (the date, the reminder email, releasing by itself; a booking with money is never released).
3. Required fields, for bookings and for walk-ins.
4. Night audit: automatic steps (a set time after midnight; what each step does; it stops and says why).
5. Pricing rules (one rule, its suggestion on Rates, a person approves).
6. Our own email wording (edit one, preview, Send email on a booking; nothing is really sent).
7. For owners and managers: a temporary password must be changed first, downloads recorded in Activity ("List as a file"),
   and the failed sign-in notice.
NOT Google reviews: it cannot be shown truthfully until Google approves the connection. Say so in the report.
One to two minutes each, then the chapter join. Ids `R46-n`.

**Rules:** made-up guests only (Asha, Meera, Kavya, Rohan Test) and no real name, phone or email. Never type or show a password. Never
name Su. Plain words, no long dashes, no AI-look titles. Every sentence true to the screen; where they differ, fix the line and note it.
Render ONE first and look at it, then the rest, one render at a time: other helpers are testing on this PC (16 GB, slow disk).
Check each: contact sheet looked at, audiocheck, words timed, `npm run lint`.
Copy the finished files to `D:\fidato\final videos\R46 What is new\`. Do not commit in C:\videos; the master commits. Add your section
at the top of RESUME.md. Any fault seen in the PMS goes in the report, not fixed.

Report: `D:\fidato pms\.local\lanes\vid46-report.md`. Progress lines in `D:\fidato pms\.local\lanes\progress.log`, the time from
`date`. At the end stop your servers, take the junctions out (the junction itself, never through it) and leave the copy for the master.
