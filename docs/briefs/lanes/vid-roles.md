# Lane vid-roles: "Your day", one video for each person (Sonnet)

The owner, 26 December: "make the final videos for each person's, like, GM's perspective, day to day, GM's version, front desk
version, cashier version, and other versions, general manager version, hotel manager version."

Each video follows ONE person through ONE working day, signed in as them, with only their own menu on the screen. It is for a
new member of staff on their first morning. It is not a feature tour: it is what they do, in the order they do it, and where
their job stops (what they must ask somebody else for).

Work in **C:\videos** (git worktree, branch `videos`). Read the sections of `RESUME.md` for r46, r45a and r45b first: the method,
the order of the demo's data and the traps are there. Reuse those tools (`tools\record46.mjs`, `.tmp46\` scripts, `script\r46-parts\`
as the pattern); write no new tool unless one is missing. Look at Film 2 (`script\film2.json`) and A1.11, A6.14 of the manual so
that this set does not contradict them.

**Your copy of the PMS:** `git -C "D:/fidato pms" worktree add ".claude/worktrees/vid-roles" -b vid-roles release/r46` (a6284dea, what
is being launched). Junction `node_modules` and `api\node_modules` from `.claude\worktrees\release-r46`. Read them only: NEVER npm
install, and never touch that release copy: the owner is launching from it now. Never copy or print `api\.env` (write your own:
NODE_ENV=development, ALLOW_DEV_AUTH=1, your own database). Database `vidroles`; API 8904, web 5304, CDP 9404. Every migrate goes
through `bash "/d/fidato pms/.local/dbq.sh"`. Never write to the database `fidato`, never start or stop Postgres (tell the master
if it is down), never push, never deploy, never open the live system, never start Microsoft Edge.

## The videos (chapter id `D`, ids `D-1` to `D-11`, folder "Your day, by role")

| Id | Title | Sign in as | The day (check each step on the screen; drop what is not true) |
|---|---|---|---|
| D-1 | Your day as the General Manager | dev-gm | Dashboard and the figures; approvals waiting (discount, NC, purchase); arrivals and due out; a night's price; a correction only the GM may make; staff; the Manager report; Night audit |
| D-2 | Your day as the Hotel Manager | dev-hotel-manager | the same hotel run day to day, and what goes to the GM (prices, waivers, credit notes, approvals) |
| D-3 | Your day at Reception | dev-desk | open the drawer; arrivals and check-in; a walk-in; a charge and a payment; a request to the GM; check-out and the invoice; hand over |
| D-4 | Your day as the Cashier | dev-desk, then a Waiter | there is NO Cashier role: say so in one sentence. The desk's drawer (open, take cash and UPI, pay out, count, close) and the restaurant's drawer (bills, payment, Close restaurant day), then handing the cash over |
| D-5 | Your day in Housekeeping | dev-housekeeping | the board, clean, inspected, a fault reported, guest requests, lost property |
| D-6 | Your day as a Waiter | a Waiter | tables, an order, the KOT, the bill, a discount asked of the GM, payment. One sentence: the Bar role is the same on the bar's own sections |
| D-7 | Your day in the Kitchen | dev-chef, then dev-kitchen | the pass, moving dishes on, item off; what the Kitchen Manager has besides |
| D-8 | Your day in the Store | dev-stores | deliveries, issuing, counting, what is low, raising a purchase, equipment |
| D-9 | Your day in Accounts | dev-finance | bills, invoices, company dues, bank deposits, the accounting export, the day's reports |
| D-10 | Your day as the Revenue Manager | dev-revenue | the outlook, suggestions, a night's price, restrictions; what they do not see |
| D-11 | Your day as the Owner | dev-owner | every hotel together, one hotel's day, approvals, the bank and cash, people, Activity |

A Waiter has no development sign-in: add a made-up staff row and identity in YOUR database only (as `db/dev/dev-testers.sql` does).
A role's rights are in `api/src/permissions.ts` and its menu in `src/components/app/navigation.ts`, but the screen decides: sign in
as the person and look before writing a line.

**Shape:** 2 to 4 minutes each. Start "You are the ..." and end with the day in short (at most five things) and the chapters to watch
next. Say the usual time of day where it helps. New options that are off at every hotel (release 46's switches) are not in these
videos. Never tell anybody to do something their role is refused; show the refusal once where it teaches something.

**Rules:** made-up guests and staff only (Asha, Meera, Kavya, Rohan Test); no real name, phone, email or logo. Never type or show a
password. Never name Su. Plain words, no long dashes, no AI-look titles. Say "they" for a person. Every sentence true to the
screen; where they differ, fix the line and note it. A person hears "the General Manager" or "the GM", never "he" or "she".

## Order of work
1. Set up, seed ONE day that serves all eleven, dump it, and write all eleven scripts (lines) first.
2. Record, voice and render **D-1 only**. Check it (contact sheet, audiocheck, words timed). Then STOP and report to the master with the
   paths of the video, its contact sheet and the eleven scripts. The master looks at it and tells you to go on.
3. Then the other ten, one render at a time (16 GB, slow disk), copying each to `D:\fidato\final videos\Your day, by role\` as it is
   finished and checked. No chapter join: each person watches their own.
4. Check each: contact sheet looked at, audiocheck, words timed, `npm run lint`.

Keep single commands under about a minute where you can (long ones in the background), and split independent parts to run together
without overloading the PC. Do not commit in C:\videos; the master commits. Add your section at the top of `RESUME.md`. A fault seen in
the PMS goes in the report, not fixed. Stop at 90% of the plan's usage and say where you are.

Report: `D:\fidato pms\.local\lanes\vid-roles-report.md`. Progress lines in `D:\fidato pms\.local\lanes\progress.log`, the time from
`date`. At the end stop your servers, take the junctions out (the junction itself, never through it) and leave the copy for the master.
