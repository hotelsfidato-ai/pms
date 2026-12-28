# Lane bill-items-47: item discount, other charges, free items in Item sales

The owner, 28 December, in their words:

- "Need to apply discount on specific item in the bill"
- "Need to some additional charges in the total billing like Service Charges etc. Please add option in the billing"
- "NC Items also should be included in itemised sale"

For release 47. **Not in the launch in progress**: never touch `release/r46` or its copy.

## Read first

`CLAUDE.md`, `docs/briefs/pos.md`, `src/modules/pos/MODULE.md`, `CHANGELOG.md` and `DEFECTS.md`; the same for reports
(`builders/itemSales.ts`, `builders/ncBills.ts`). Earlier decisions that still bind: D27-351 (NC), D27-352 (who may
discount), D27-394 (an NC bill's value is never a sale), D27-396 (build with the recommendation, record it).

## What exists already

- The bill's own discount, for the owner, an Admin and the GM (D27-352). Others ask, and the GM decides (`posRequests.ts`).
- The voluntary service charge (264): a rate on Restaurant setup, put on a bill only with the guest's yes (CCPA, 4 July 2022).
  Never make it automatic.
- A parcel's packing charge. On a guest's room bill, Add charge takes any category, words and amount.
- The NC bills report, with "Items given free, by item". Item sales leaves NC out.

## Build

1. **A discount on one item of a restaurant bill.** Till, Terminal and the Tables panel. Percentage or rupees, always with a
   reason, up to that line's value. The same three may give it; anybody else asks, as for the bill's discount.
   - Order of the arithmetic: the item's discount first, then the bill's discount or coupon on what is left, then the
     service charge, then GST or VAT by each line's own scheme and rate. The one place for this is the database function the
     till, the bill paper and the reports already share. Do not compute it twice.
   - Work through and test: add-ons on the line, quantity changed after, line struck, Part, Separate bills, Move, Join, NC,
     the owner's allowance, coupons and promotions, charge to a room, round off, paid bills (never changed).
   - The bill paper and PDF show it under the item. Every report that reads a discount must still tie: Manager report, Item
     sales (that item's own discount on that item), GST registers, day book, Bill history, Close restaurant day.
2. **Other charges on a restaurant bill.** A named charge with an amount, for example Decoration or Cake cutting: Add
   charge, words and rupees. On the bill, never on a KOT. Taxed as the restaurant's food. Not offered as a way round the
   service charge: refuse the words "service charge" and point to the service charge. Recorded with who added it; taken off
   while the bill is open. Its own line in Item sales, under "Other charges". No default names or amounts.
3. **NC items in Item sales.** A third section, "Items given free (NC)", by outlet, category and item: quantity and value at
   menu prices, with a total. The report's filters apply where they can. **Never added into Gross, Discount, Net or % share**,
   and the notes say so. Group view shows the categories only. In the PDF, Excel, CSV and scheduled file too.

An existing bill must come out the same to the paisa: prove it by comparing totals for every bill in the practice data
before and after the migration.

## Rules

- Your copy starts on an old base: `git merge cp6` first and check HEAD holds the latest cp6 commit. `node_modules` are
  junctions to `.claude/worktrees/release-r46` (read only: no npm install). Take the junctions out at the end.
- The next migration is 353: additive, re-runnable, with its RLS and grants, and tests in `db/tests/modules/pos.sql`.
- Your own database, never `fidato` or production. Every migrate and API test goes through
  `bash "/d/fidato pms/.local/dbq.sh" ...`; API tests from `api/` through `scripts/with-test-db.sh <paths>`. Never start or
  stop Postgres: if it is down, say so. Own ports, not 5173, 8787, 8797 or 5177.
- Two test workers at most. Split independent checks and run them together. Do not run the full gates: the master does.
- Follow `.claude/skills/fidato-design`. Plain English, no long dash. Minimal code.
- Open every changed screen at desktop and phone width and look at it before saying it works. Never start Microsoft Edge.
- The manual moves with the screen: chapters A8 and A11, pictures, then `node docs/manual/tools/build.mjs`.
- Records: the modules' CHANGELOG, MODULE and DEFECTS. Mistakes for `MEMORY.md` go in your report; the master numbers them.
- Commit in your copy only, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. No push, no deploy.

Commit each of the three separately, the simplest first (3, then 2, then 1). Report to
`D:\fidato pms\.local\lanes\bill-items-47-report.md`: what was built, what was decided, what was proved and how, what was not.
