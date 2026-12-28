# Lane rest-47: the last small fixes of release 47

The owner, 28 December: "build everything and give me a final launch". That is the yes to the recommendations in
`docs/briefs/decisions-2026-12-23.md`; read its P, V and W sections. Everything ends in one launch, so nothing here may be
risky or half done.

1. **P-3.** A price somebody types over a pricing rule's figure becomes the hotel's own rate, even while a rule still fits.
   The rules go on from that rate. Nights typed over before this change are not altered. `api/src/modules/revenue-management`.
2. **V-1.** The night audit's automatic steps: the settings window says a time after midnight works best, and why (a paid
   guest is only past their check-out time then). Words only; no hotel's time is changed.
3. **V-2.** In the bell, a booking hold just released and an automatic audit just stopped show the real time they happened,
   not 09:00. Only those two.
4. **V-3.** The Night audit page shows what the last automatic run did, as it does after a person's run.
5. **The invoice page.** The "Sending is not set up yet" sentence is squeezed into a narrow column above the invoice. Give it
   the full width. Screen only: the printed invoice and its PDF do not change.

## Rules

- `git merge cp6` first: your copy starts on an old base. Check HEAD holds cp6's latest commit.
- Another lane, `bill-items-47`, is changing the restaurant (`pos`) and the reports' builders, and owns migration 353. Stay out
  of those files. This lane should need no migration; if it does, stop and ask the master for a number.
- Junctions for `node_modules` to `.claude/worktrees/release-r46` (read only, no npm install); take them out at the end.
- Your own database. Migrate and API tests go through `bash "/d/fidato pms/.local/dbq.sh" ...`, API tests from `api/` through
  `scripts/with-test-db.sh <paths>`. Never start or stop Postgres. Own ports, not 5173, 8787, 8797 or 5177.
- A test for each fix, seen failing on the old code. Two test workers at most. Not the full gates: the master runs them.
- Open each changed screen, desktop and phone width. Never start Microsoft Edge.
- Manual (A7, A15, A17), pictures and build in the same commit as the screen. The module CHANGELOG, MODULE and DEFECTS.
- Plain English, no long dash. Minimal code. One commit for each fix, in your copy only. No push, no deploy.

Report to `D:\fidato pms\.local\lanes\rest-47-report.md`.
