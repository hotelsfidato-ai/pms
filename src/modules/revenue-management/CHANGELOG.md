# Changelog - Revenue management

**This service's own log. One entry per working session on this service,
newest first.** Use the entry shape in the root `CHANGELOG.md` ("How to write
an entry"): Asked for · Shipped · Found · Proved · Left open · Commits - and
its three rules: numbers you ran, not numbers you remember; a guard is not
proved until it has refused something; "Left open" is the handover.

Work that touches the core or several services still goes in the root
`CHANGELOG.md`. **Built 18 September**, first version: the Revenue outlook screen
(`MODULE.md`).

---

## 2026-12-28 · A price typed over a rule's figure is the hotel's own rate (P-3, lane rest-47)

**Asked for:** the brief's P-3: a price typed over a rule's figure becomes the hotel's own rate, even while a rule still fits. Nights typed over before are not altered.
**Shipped:** `suggestions.ts`, the approval: a rate other than the one suggested is recorded as `own_rate`. The rule's name is still recorded. No migration, no screen change.
**Proved:** `pricingRuleEnded.test.ts`, three new tests: two failed on the old code; the third (a night typed over before) was seen failing with the reader changed. The whole folder passes. Opened on Rates: ₹4,800 typed over ₹4,509 at +10%, and the next suggestion is ₹5,280 on the own rate ₹4,800.
**Left open:** nothing.

## 2026-12-23 · When an approved pricing rule stops applying (D23D-2; lane price-ended, branch `lane/price-ended`)

**Asked for:** the owner's D23D-2: with Pricing rules on, a night approved from a rule that no longer applies is suggested back to the hotel's own rate, naming the rule; a person approves it as any other.
**Shipped:** `suggestions.ts` (`ruled`, and the ended branch), `rules.ts` (`endedLine`; `rulesOf` is null when off, a list when on, so removing the last rule still suggests back). The own rate is `rate_approvals.own_rate` (349). Not on record, or outside the floor and ceiling now: no suggestion, with the reason. Typed by hand since: left alone, even at the same figure. The next rule starts from the own rate. Approved rates say "your own rate from before the rule X". A sentence on Pricing rules. No migration; 354 is unused. Manual A15.3, A15.6, A17.6; pictures A15-23 (new) and A17-75.
**Found:** RM-6 (`DEFECTS.md`).
**Proved:** `pricingRuleEnded.test.ts`, 15: 10 failed on the code before; the others are what must NOT be suggested back or recorded so, and each fails when its own guard is taken out. Nine breaks in all, one at a time, each seen failing: the same figure typed by hand, a figure typed over the rule's, one typed over the suggestion back, an own rate not on record, rules starting from the rate now, the switch ignored, the floor and ceiling not asked, no rules left read as off, the own rate typed back recorded as the rule's end. Two web checks seen failing first. **Switch off, the old code and the new gave the same bytes** for the demo's ninety nights with a night still at a rule's rate; switch on with no rule ended, the same bytes too. The whole server folder in one run: 81 of 81. `gates.sh price-ended quick` on 0fbda6d8: green, web 2206 of 2206. `npx tsc -b --force` and the API types clean. On screen at 1280 and 375: the night, its line, Approve, the approved rates.
**Left open:** the questions in `.local/lanes/price-ended-report.md`.

---

## 2026-12-22 · Pricing rules that make suggestions (D22D-4, migration 349; lane price-rules, branch `lane/price-rules`)

**Asked for:** the owner's D22D-4, "Suggestions for now": a hotel's own pricing rules, a switch per hotel, OFF, feeding Suggested rates. A person approves every price.
**Shipped:** migration 349 (`rate_rule_settings`, `rate_rules`, two columns on `rate_approvals`; it switches nothing on). `rules.ts`: six kinds (month, weekday, season, occupancy band, days before arrival, last minute), the first in the hotel's order that fits, a % or an amount on the hotel's own rate, held by the rule's floor and ceiling and then the room type's. `ruleRoutes.ts`: the switch, add, change, remove, order. `suggestions.ts` asks `ruleFor` for each night, and nothing with the switch off. `pages/PricingRules.tsx` in Revenue's Setup. The approved rates name the rule. Manual A17.6 and A15.3.
**Found:** RM-4, RM-5 (`DEFECTS.md`), both before it shipped.
**Proved:** API, touched files (revenue-management, market-rates, roleGate, testHotels): 272/272. `pricingRules.test.ts`'s 19 on the code before: 17 failed. Seen failing on each break: the switch ignored; a rule working from the approved rate; the rule's own floor and ceiling not asked; each of the six kinds, the room types, the order and the room type's floor taken out one at a time. **Switch off, the old code and the new gave the same bytes** for the demo's ninety nights (`cmp` of the two answers). `db/tests/run.sh` all 2456 assertions (15 of them these); `rerun.sh` all 347 migrations re-runnable. On screen, switch off and on, 1280 and 375: a rule added, the night naming it, approved, "no change" after, and the approved rates naming the rule. `gates.sh price-rules quick`: types and strip clean, web 2171 of 2172, the one failure being migration 348, not merged yet.
**Left open:** the questions in `.local/lanes/price-rules-report.md`: rate plans, a rule that stops applying, how occupancy is counted.

---

## 2026-12-14 · A holiday's uplift in the suggested rates (D14-30 RM-1, migration 340; lane staff-barcode-holiday, branch `worktree-agent-ae05b26bb5b6db0f4`)

**Asked for:** RM-1 as recommended: a holiday may carry a % uplift the GM sets, one % per holiday, blank = none, in Settings where holidays are kept; the suggestions add it on that day and the reason says so. OR-1, OR-2: confirmed, no change.
**Shipped:** `suggestions.ts` reads `hotel_holidays.uplift_pct` and passes `eventUplift = 1 + % / 100` to the engine (the guide's event lift, already in `suggestRate`); no % means 1.0 as before. `reasonLine` says "Diwali that day, 20% holiday uplift priced in", or "... not priced in" with the % blank. The uplift itself: front desk's Holidays page (see front-desk CHANGELOG).
**Found:** the guide weighs an event into pickup and the base part of the target only, and the 15% step and the ceiling still hold: a 20% uplift on an empty night moves the suggestion about 12.5% (3,400 to 3,825 in the test), not 20%. Asked in the report.
**Proved:** API, the six touched files on a scratch database: 136/136 (staffRecord 13, barcodes 5, engine 12, suggestions 16, deskSettings 10, roleGate 80); web staffRecord + deskSettings + manual 12/12; `bash db/tests/run.sh` from zero: all 2403 assertions; `npx tsc -b --force` and api `tsc --noEmit` clean. On screen: Rates, Deluxe 25 Dec with a 20% Christmas uplift: the night's line ends "Christmas that day, 20% holiday uplift priced in; -15%" (an empty night: the 15% step holds it at 3,144 as on the 24th). `engine.test.ts` (uplift 1.2 on MID: 4,600, the step; the line), `suggestions.test.ts` (50% on 10 June: 3,825 against 3,400 the next night; blank: "not priced in"). Guards seen failing: the uplift not passed, "expected 3400 to be 3825"; the line ignoring it, "... not priced in".
**Left open:** the question on the weighting (report).

---

## 2026-12-11 · Suggestions inside the Rates calendar (lane RD, third pass)

**Asked for:** the owner approved the rate calendar design
(`.local/r42/rate-calendar/`) with every recommendation: suggestions in the
Rates calendar (orange at 5% or more off, a Suggestions switch), Rivals' lowest
row, floor and ceiling in the row header, a night's popover / phone bottom
sheet with Approve, nights selected with "Approve these N" / "Set one price" in
one all-or-nothing call, the add-ons folded, the outlook's list replaced by a
link, the nearby-hotels setting moved to Rival prices.

**Shipped**
- `api/.../suggestions.ts`: the approve route takes one night or a run of
  nights (`nights: [{ night, rate, seen }]`) for one room type: who first, every
  night checked (window, floor and ceiling, rate unchanged since read) before
  the first write, locks in date order, the same writer and record per night.
  One route, so `neverWritesARate.test.ts` still finds the writer once, inside
  the approve route (unchanged test).
- `data/suggestions.ts` `approveNights`; the front door exports the reads, the
  approve and two small pieces (`NearbyHotelsThatCount`, `ApprovedRates`).
- `pages/SuggestedRates.tsx` keeps only those two (approved rates as quiet
  rows, no table); `Outlook.tsx` links "Suggested rates are on Rates" and lists
  the approved rates; `market-rates/RivalsPrices.tsx` shows the setting.
- `inventory/pages/Rates.tsx` (BaseGrid, presentation and the calls above):
  everything in the brief; arrow keys move, Enter opens, Esc closes and clears.
  The date header in sentence case with an occupancy capsule; the add-on rows
  behind "Add-ons"; a phone shows one room type, 3.25 nights in view.
- `components/ui/BottomSheet.tsx` + test (approved by the master).
- Manual A15: A15-01, 02, 03, 10 retaken, A15-21 (a night opened) and A15-22
  (nights selected) new; the text moved to A15.3; A17 notes the setting; A17-48
  retaken; built.

**Proved** (copy database `r42rd`; made-up nearby prices and rivals only)
- API `npm test -- modules/revenue-management` on a scratch database: 3 files,
  32 tests passed, four new: a revenue manager refused (403), one night outside
  the floor refuses the run in words, one stale night refuses the run, a good
  run changes every night and records each; nothing moved on each refusal.
- Web: tsc clean; the touched files (inventory, revenue-management, market-rates, BottomSheet, manual, boundaries) 14 files, 85 tests passed. `bash scripts/gates.sh rd2 quick` (1103 s): web types 0, api types 0, strip 0, web tests 299 files, 2042 tests passed (quick: the API suite and database gates not run; the revenue API tests above were run on their own).

**Left open**
- The italic on a price set before stays: it carries meaning in the key.
- The kit's page title and h3 still carry negative tracking (`theme.css`).
- "under 5%" in the key is the design's wording, beside the approved
  "5% or more off".

**Commits:** on `r42/revenue-design`, not merged.

---

## 2026-12-10 · The revenue screens in the Fidato look (lane RD, presentation only)

**Asked for:** the owner, 10 December: "use the fidato design system to build a
better design for the revenue system which was developed". Revenue outlook,
Suggested rates and Rival prices (market-rates) to read like the skill's
Dashboard, Rooms and Calendar; the owner's "no AI look" list of 4 December wins
where it conflicts. No API, database, data or wording change.

**Shipped**
- `pages/Outlook.tsx`: the page at full width (was a 1024px column); a 12-column
  bento. The month on the books is the one navy anchor (the occupancy ring and
  figure, Rooms sold and Room nights beside it); Against last year and A week
  ago beside it as two figure tiles levelled by subgrid. What to consider as
  quiet rows, an orange chip only on a night to lower. Dates worth a look: one
  orange level tile per soft night (date, how full, then Days out, Rooms left,
  New 1/7/30 days as rows; on a phone one tile across with the counts in three
  label-over-value columns) and the one solid count pill; with no soft night,
  the ninety-night table as before, its reading in coloured words, not a pill.
- `pages/SuggestedRates.tsx`: a full row of the bento; the chip off the heading,
  even headings. Nothing else.
- `market-rates/pages/RivalWeek.tsx`: the week turned into a comparison grid,
  nights across: **Your rate** (new wording, see Left open) as the grey-washed
  reference row, then Lowest with its site, then Against yours; the label column
  sticky, the nights scroll inside the card on a phone.
- `market-rates/pages/RivalsPrices.tsx`: 20px between sections, 12px between
  cards, 16px headings, the rival's name as a heading.
- Manual: A15-10, A15-11 and A17-48 retaken (A15-11's arrows moved to the
  tiles; its first arrow and A17-48's first pointed at text no longer on the
  page); A15 and A17 text says what the screens now show; `manual.html` built.

**Found**
- The kit's page title and every h1-h4 carry negative letter-spacing
  (`theme.css`), and DataTable's phone cards print their labels in capitals.
  Both are the master's files; left as they are (Left open).
- On the demo, Suggested rates' line for 10 December says "now 60%" while the
  outlook says 35.29% sold that night. Not changed (figures are not this lane's);
  a question for the revenue lane.

**Proved** (this copy, database `r42rd`, servers 8911/5311, made-up rivals
"Example Hotel A/B (made up)" only, no outside site called)
- `npx tsc -b`: no output.
- vitest, the touched files (`src/modules/revenue-management`,
  `src/modules/market-rates`, 2 workers): 6 files, 43 tests passed; the rival
  test now also checks the Your rate row (a figure, and a dash for a night
  without one). `src/test/manual.test.ts`: 3 passed.
- `bash scripts/gates.sh rd quick` (589 s): web types 0, api types 0, strip 0
  (292 files), web tests 298 files, 2038 tests passed. Quick: the API suite,
  the database, the replay, PostgreSQL 16 and the restores not run.
- The skill's § 6 check at 1440, 1024 and 390 on both pages: no size off the
  ladder, no sideways scroll, no squeezed label; the only negative tracking is
  the kit's page title. Screenshots in
  `.local/screenshots/2026-12-10-revenue-design/`.

**Left open** (questions for the owner)
- New wording: "Your rate" (the reference row on Rival prices). The nearest
  existing words were "your own rate".
- The lead figure is this month's occupancy on the books; the coming 30 nights'
  occupancy is not a figure the outlook loads. Wanted?
- The master's: drop negative tracking from `.page-title`/h1-h4 and the capitals
  in DataTable's phone labels, if the 4 December rule is to hold everywhere.
- Approve stays a secondary button (one primary per page).

**Second pass (the master, same day):** Suggested rates was a 90-row table
(a 6,000px stack of capital labels on a phone). Now a module-local list: the
next 14 nights, plus any night already approved for that room type or soft on
the outlook; "Show all 90 nights" opens the rest in place. A row is night ·
now → suggested · Approve on one line, the reason under it at 12px, one line,
full text in its title; the early-bird line its own caption. On a phone: night
and Approve, then the figures, then the reason. Room type, floor and ceiling on
one line (two on a phone). New test: 14 shown, an approved 19th shown, the rest
on the button. tsc clean; the two modules 6 files, 44 tests passed; § 6 at
1440/1024/390 clean (no capitals now). The "now 60%" against the outlook's
35.29% is not a mismatch: the suggestion's "now" is that room type's own rooms
(`app.inventory_grid`, Superior), the outlook is the whole hotel.

**Commits:** on `r42/revenue-design`, not merged.

---

## 2026-12-07 · Suggested rates with one-click approve (lane RM, migration 303)

**Asked for:** the owner's D7-4 (replaces D18-15 in one way only) and the lane
brief `.local/dec07/revenue.md`: a floor and ceiling per room type; a suggested
rate per room type per night for 90 nights, ported from the owner's design
source (`AI_RMS_build_guide.pdf`: `calculate_rate_and_promo`,
`filter_rate_war_outliers`); one-click Approve by the owner, an Admin or the GM
through the inventory service's existing rate writer, recorded; the guard test
rewritten to allow that one write and nothing else.

**Shipped**
- `db/migrations/303_suggested_rates.sql`: `rate_bounds`, `rate_comp_set`,
  `rate_approvals` (insert and read only). RLS: read by the hotel's staff,
  write by `app.manages_hotel`; an approval row must carry the signed-in
  person as `approved_by`. Re-runnable (applied twice on `fidato_rm`).
- `api/.../engine.ts`: the guide's two functions, figure for figure, pure.
- `api/.../suggestions.ts`: `GET /revenue/suggestions` (worked out per request,
  nothing stored), `PUT /revenue/bounds`, `PUT /revenue/comp-set`,
  `POST /revenue/approve`. Approve: who first; a night inside the next 90;
  an advisory lock per room type and night; the room type's own (not a
  follower of the base type); inside the floor and ceiling; the rate now
  equal to `seen`; then the base writer for that one night and the record, in
  one transaction. The suggestion recorded is worked out again on the server.
- `api/src/roleGate.ts`: the three writes as `room_config` edit (owner, Admin,
  GM), the read as `PRICES`. **A shared file: four lines, for the master.**
- `pages/SuggestedRates.tsx`, `data/suggestions.ts`: the card on Revenue
  outlook (room type, floor and ceiling, nights with Now / Suggested (editable)
  / Why / Approve, nearby hotels that count, approved rates). The Revenue
  Manager sees it without Approve. `Outlook.tsx`'s words changed to match.
- `neverWritesARate.test.ts` rewritten (see MODULE.md's top rule);
  `rivalsPrices.test.tsx` now finds the market-rates call among the calls
  (the card asks first).
- Manual: A15 (the screens table, A15.6 and "Suggested rates, and Approve",
  the task table), B4.6, B6.14. Not built (the merger builds).

**Decided under D27-396** (each in MODULE.md, the owner may change it): the
guide's `base_rate` is the rate now; rivals' prices count for the base room
type, or the type priced lowest that night, and not for the others; a holiday
is named, not priced in; the sold-out ratio is nil; same time last year is 364
days back with bookings created by then; offers are the guide's three, as
words with its figures (12%, 10%, two nights), marked "not applied"; Admin
approves too (the brief's list).

**Proved**
- API, on `fidato_rm`: `engine.test.ts` 10 of 10 (worked by hand, including
  the 15% step both ways, floor and ceiling over the step, outliers, the three
  offers, the line); `suggestions.test.ts` 11 of 11 (no floor: no
  suggestion; follower; comp set narrows the middle; revenue manager reads but
  is refused Approve and bounds; outside floor/ceiling, stale rate, follower
  refused with nothing changed; a good approval changes that night only, the
  follower moves with it, the rate row carries who and the label, the audit
  row who/when/night/from/to/suggested; a second approval on the old rate
  refused).
- Web: `npx vitest run src/modules/revenue-management` 5 files, 37 of 37
  (`suggestedRates.test.tsx` 3 new); `src/test/boundaries.test.ts` 4 of 4;
  `src/data/repositories/repositories.test.ts` 18 of 18; `npx tsc -b --force`
  clean; api `tsc --noEmit` clean; strip-check clean.
- `cd api; npm test -- modules/revenue-management roleGate` on a scratch
  database built from zero (so 303 applies from nothing): 4 files, 108 of 108.
- The guard, each fault put in and taken out: all nine REFUSED - an update of
  `rates` in pickup.ts; a second call of the base writer; the writer moved
  out of approve into bounds; a new `.post(` route; a PUT to /pricing/base
  from the screen; an import of the inventory service; a delete from and an
  update of `rate_approvals`; a channel-manager import. The first run did NOT
  catch two (the moved writer, the relative `../inventory` import); both
  rules were tightened and the nine re-run.
- The route's own checks, each taken out: floor/ceiling - 5 of 11 fail;
  stale rate - 4 of 11 fail; the audit row skipped - 2 of 11 fail. The who
  check alone taken out: 11 pass, because the role gate refuses first; with
  the gate also loosened to `rate` edit: 1 fails. Three layers (gate, route,
  RLS on `rate_approvals`), each enough alone.
- Opened on my own servers (`fidato_rm`, API 8833, web 5233), 5EL: as the
  Admin (dev) - Superior "Set a floor and ceiling first"; Deluxe's 90 nights,
  rivals' ₹1,500 outlier dropped (middle ₹3,600), a holiday named; typed
  ₹3,500 on 10 Dec, Approve: Now became ₹3,500, the 9th and 11th stayed
  ₹3,699 (read back with `app.price_for`), the history row appeared; ₹2,500
  refused "outside Deluxe's floor and ceiling". As the Revenue Manager: no
  Approve, the sentence instead, floor and ceiling read-only. No sideways
  scroll at 1280 or 375; no console error but the expected 409.

**Found:** the history's "By" is a dash for the Revenue Manager: `staff` rows
of other people are hidden from that role by RLS. Left as is (a dash, not a
wrong name); the master may want a name-only read.

**Left open:** the owner's questions in the lane report (base_rate; rivals'
prices against other room types; holiday uplift; meal plan of the approved
rate is the base plan only). Pictures to retake: A15-10, and a new one of
Suggested rates. `docs/briefs/revenue-management.md` still says "no migration".

**Commits:** branch `worktree-agent-aa0025c8e5297150d`.

---

## 2026-12-03 · One page shape (lane R31)

**Shipped:** Revenue outlook: PDF and Excel in the `exports` slot (no change on screen). The order on every list is PageHeader's (the owner, 2 December): views, the one main action, PDF and Excel, the search. Layout only; nothing sent to the server changed. **Proved:** `src/components/ui/pageShape.test.ts`, web tsc. **Commits:** branch lane/r31-page-shape.

---

## 2026-12-02 · The five places: this service's menu entries regrouped (lane N)

**Asked for:** the owner's plan of 2 December (.local/dec02/structure-plan.md § 3): five places, each its own menu. **Shipped:** Revenue outlook in the Back office's Sales and marketing (Rates is Setup's now). Only `section`/`order` in `nav.ts` changed: no address, no permission. **Proved:** `src/components/app/navigation.test.ts` (the five places). **Left open:** pictures retaken with the full retake. **Commits:** branch dec02/five-places.

## 2026-10-12 · "Rates", not "the Rate calendar" (the owner's D27-307 (4))

**Shipped:** `pages/Outlook.tsx`: "Nothing here changes a price - Rates does
that." and "Rates is where a rate is changed." (the screen has been Rates
since D27-188). **Proved:** no test asserted the old words; opened as the GM
on a scratch copy of the demo - both lines read as above.

---

## 2026-10-04 · rivals' prices beside each suggestion (D27-269, D27-270)

**Asked for:** beside each night's suggestion, the nearby hotels' lowest
public prices for that night, read from the new market-rates service. Still
suggest-only (D18-15).

**Shipped**
- `pages/Outlook.tsx`: one more query, `getNearby` through
  `@/modules/market-rates` (a GET); under each suggestion "Nearby: lowest ₹x,
  middle ₹y (n hotels, checked <date>)", a native `<details>` opening to the
  hotels and their prices; "Nearby: -" for a night nobody checked, "Nearby:
  could not be read." when the read fails. Its own query, so the outlook
  stands without it.
- `rivalsPrices.test.tsx`: the dash without data, the line and the list with
  it, and only GETs.

**Proved:** `npx vitest run src/modules/revenue-management`: 4 files, 33 of
33, `neverWritesARate.test.ts` unchanged and passing. The new test failed
first (2 of 2) before the line existed. On the screen at 5EL (own database,
made-up rivals): the line under each of the five suggestions, a dash on the
unchecked night, the list opening; no sideways scroll at 375.

**Commits:** in the master's merge of the market-rates branch.

---

## 2026-09-19 · pickup, and the week-ago column of pace (RM-1 closed)

**Asked for:** the two things the first version deliberately did not build,
because the door they needed did not exist. R1 was answered on 18 September -
`api/src/modules/reports/index.ts` now exports `dailyFigures`, `sumDays`,
`firstTradingDay`, `propertyFor`, `propertyById`, `isoDateParam`, `heading`
and the **`NIGHTS`** fragment - so the reason for refusing is gone and the
work is owed.

**Shipped**
- **This service's first server route**, and its front door is no longer empty:
  `api/src/modules/revenue-management/pickup.ts`, a GET at
  `/api/hotels/:code/revenue/pickup?from&to`. For every night it answers
  `sold`, `last1`, `last7` and `last30`.
- **It counts over the reports service's `NIGHTS`**, imported through that
  service's door, not a second `stay_nights` of its own. `sold` is not counted
  here at all: it is `dailyFigures().sold`, so the three pickup figures are
  visibly subsets of a number this service did not derive. That is the whole
  point of R1, and a test holds the two routes to the same figure night by
  night.
- **The windows are counted back from the property's OWN day** and have no top
  end: a booking taken after the business date - the audit for the 27th has
  not run and it is already the 28th outside - was made more recently still,
  so it belongs in the nearest window rather than in none. Creation dates are
  read in the property's time zone, never the session's (root MEMORY 297).
- **`logic/pickup.ts`** - no query and no count. It decides one thing: when a
  pickup figure is a figure. A window that opens before this property's
  booking records begin cannot tell "booked in the last 30 days" from "every
  booking we have", so it is a dash and one sentence saying why. Same shape as
  D17-93, where available rooms start on the first trading day.
- **The week-ago column of pace** - what is on the books for this month, less
  every room-night of it booked in the last seven days. Null, not nought, when
  the records do not reach back a week. It is **not a snapshot** and says so:
  nobody wrote down what the books held last Tuesday, so a booking made a
  fortnight ago and cancelled yesterday is not counted. The two readings
  differ by exactly the week's cancellations.
- **The screen**, in its existing style: three more columns on the dates
  table, hidden below `sm`/`lg` and therefore still shown as labelled lines in
  each row's card at 375px; one caption saying what the columns count and from
  which day; and "A week ago" beside "Against last year" in the pace card.

**Found**
- **RM-3** - on this demo every pickup figure is a dash, and honestly so: the
  demo is loaded in one go weeks after the business date it leaves the
  property stopped at, so every booking it holds was recorded on 14 September
  against a business date of 27 August. Every window opens before the first
  record. Written up in `DEFECTS.md`.
- **Mine, caught by the API test log:** the route asked its three queries with
  `Promise.all` on the session's one client, and pg warned that it queues them
  and will stop doing so in pg@9. Made sequential.

**Proved** - the numbers as run, in `D:\fidato pms` on `cp6`, after the last
edit
- `npx tsc -b` - exit 0. `cd api; npx tsc --noEmit` - exit 0.
- `npx vitest run src/modules/revenue-management` - **31 passed, 3 files**,
  exit 0.
- `cd api; npm test -- modules/revenue-management` - **7 passed, 1 file**,
  exit 0, against a scratch database at 119 migrations with the demo loaded.
- **The guards seen to fail, each put back and re-run green:**
  - `neverWritesARate.test.ts` - five shapes added to `logic/pickup.ts` at
    once (`insert into rate_calendar`, `method: "POST"`, `.patch(`, `setRate`,
    `pushRate`); it named all five by file and line.
  - The dash rule - `counted()` made to always answer yes: **3 of 12** in
    `logic/pickup.test.ts` went red, naming the two partial-window cases and
    the week-ago one.
  - The one-definition rule - the route made to answer `d.paying` instead of
    `d.sold`, which is the D17-72 fault exactly (a complimentary room is
    sold): **3 of 7** API checks went red and named the night, 25 August, the
    fixture's one complimentary stay.
- **The window arithmetic proved against the real database** by hand, since
  the demo cannot exercise it: with a business date of 20 September the
  one-day window counts 0 and the seven-day window counts every room-night
  (the records start on the 14th, exactly the boundary); with 20 October all
  three count 0.
- **The screen opened** at `/h/5EL/revenue-outlook`, signed in as the owner at
  5EL, business date 27 August 2026: pace 30.6%, 158 rooms sold, 517 room
  nights, a dash against last year, **a dash for "A week ago" with "The
  records do not reach back a week."**; the dates table showing New 1 day, New
  7 days and New 30 days, all dashes, under the sentence "Booking records here
  start on Monday, 14 September 2026, and this property's own day is Thursday,
  27 August 2026. A window that opens before the records do is shown as a
  dash: it cannot tell what was picked up from everything on the books."
  At 375px: `scrollWidth` 375 against a 375 viewport, nothing wider than the
  page, every column a labelled line in the card. At 1280: nine columns, no
  sideways scroll. Every request the screen makes is a GET and every one
  answered 200.

**Left open**
- **RM-2 and RM-Q1 to RM-Q3** - unchanged, all the owner's.
- **Not committed.** The working tree carries three other lanes' work in it at
  the same time (laundry, spa, purchasing), so a commit here would sweep up
  somebody else's. The master commits.
- **`api/test/modules/revenue-management/pickup.test.ts` is outside the three
  paths this lane owns** - the API suite only collects `api/test/**`, so a
  route with no test there is a route nobody checks. New folder, nobody else's
  file, same shape as the spa's and the laundry's. Named here so the master
  sees it rather than finds it.
- **The preview build** does not know the new path: `api/scripts/capture-demo.ts`
  is the master's and would need `/revenue/pickup` recorded. Until then the
  demo build shows the dash and its sentence rather than an error.

**Commits:** none. Working tree on `cp6`.

---

## 2026-09-18 · the first version: pickup, pace, soft dates and the words

**Asked for:** the owner, D18-15, in their own words: revenue management
"shows and suggests; it never changes a price by itself". The brief is
`docs/briefs/revenue-management.md`, the plan `docs/BUILD-PLAN-2026-09-18.md`
§ 6. Two standing instructions came with it: read every figure through the
reports service's front door and do not define occupancy a second time, and
prove with a test that this service cannot change a price.

**Shipped**
- **The guard first** - `neverWritesARate.test.ts`. It reads every `.ts` and
  `.tsx` in `src/modules/revenue-management/` and
  `api/src/modules/revenue-management/` and refuses an SQL insert, update,
  delete or upsert, a write over HTTP, a router answering anything but a GET,
  the inventory service's `setRate` or `setRestriction` by name, and the
  channel manager by import. A false positive here fails safe.
- **The figures, through the door** - `data/outlook.ts` calls
  `getTodaySnapshot`, `listDailyStatistics` and `getPeriodStatistics` from
  `@/modules/reports` and nothing else. There is no query in this service.
  Available, sold and occupancy are `dailyFigures()`, the same derivation the
  Manager report and the Dashboard add up.
- **The words** - `logic/outlook.ts`. A night is Soft, Filling well or On
  track; `suggest()` gives a sentence and its reason. It names no price, ever.
- **The screen** - `pages/Outlook.tsx` at `/h/:code/revenue-outlook`: pace,
  what to consider, and the dates worth a look, softest first.
- **Out of Coming soon** - the entry moved to Rooms and rates after the Rate
  calendar, seen by `setsRates` (owner, administrator, GM, Revenue Manager),
  which is the brief's list and is already derived in `permissions.ts` from
  who holds `edit` on `rate`. `pages/RevenueManagement.tsx` deleted.
- **No migration and no table**, as the brief expected.

**Found**
- **RM-1** - pickup cannot be built: no front door answers when a booking was
  made, and the reports service's API door does not export `dailyFigures` or
  its `NIGHTS` fragment. Nothing was invented and no second occupancy query
  was written; the screen simply has no pickup column. Request R1 in
  `MODULE.md`.
- **RM-2** - on real data the soft list is correct and useless: fourteen
  consecutive dates at 0.0% sold. The thresholds are the owner's question,
  RM-Q3. Found by opening the screen, not by a test.
- **Two gates asked for a one-line change each**, both caused by this service
  being built: `navigation.test.ts`'s `SOON` array still lists "Revenue
  management", and `repositories.test.ts`'s `KNOWN_UNREACHABLE` still lists
  `listDailyStatistics`, whose first caller is this screen. Both files are the
  master's. Request R2. **This branch is red on those two lines and on nothing
  else, and it was not pushed.**
- **Mine, caught by a gate:** `monthOfDate` was exported from a seam file with
  no caller outside it. `repositories.test.ts` rule 2b refused it. Made
  private.

**Proved** - the numbers as run, in `D:\fidato-revenue-management`, after the
last edit
- `npx tsc -b --force` - exit 0.
- `npx vitest run src/modules/revenue-management` - 19 passed, 2 files, exit 0.
- `npx vitest run` (the whole web suite) - 385 passed, 3 failed, 44 files.
  After making `monthOfDate` private: **2 failed**, both the R2 lines above,
  both in the master's files.
- **The guard seen to fail, three times, with the fault put back**: an
  `insert into rate_calendar` in `data/outlook.ts` (caught, named the line), a
  `.post("/rate", ...)` on the API front door (caught), and an import of
  `pushRate` from `@/modules/channel-manager` (caught, both lines). Tree
  restored and re-run green each time.
- **The seam guard seen to fail** on `monthOfDate` before it was made private,
  and on `listDailyStatistics` becoming reachable - which is the shrink-only
  test doing its job.
- **The screen opened**, signed in as the Revenue Manager at 5EL, business date
  27 August 2026: the entry under Rooms and rates; pace showing 30.6%, 158
  rooms sold, 517 room nights and **a dash against last year with "The property
  was not selling then."**; five suggestions, none naming a figure; the soft
  table sorted softest first. At 375px: no sideways scroll (measured,
  `scrollWidth - clientWidth` = 0), every column labelled in the card view. No
  console error at either width. **Reception refused by name** at the address.

**Left open**
- **R1 and R2** in `MODULE.md`, both the master's.
- **RM-Q1, RM-Q2, RM-Q3** in `MODULE.md`, all three the owner's. Nothing is
  deployed and no suggestion has been shown to anybody at a hotel.
- **Pickup and the week-ago column of pace** (RM-1), waiting on R1.
- The API front door is still empty. There is nothing to run in the API suite
  for this service yet.

**Commits:** `d6a7b59` on `revenue-management/phase-1`. Not pushed: the branch is
red on the two lines R2 asks the master for, and a knowingly red Action is
not a proof.

---

## 2026-09-16 · a folder and a Coming soon page

**Asked for:** the owner, 16 September - "a HMS with all the requested services
which are currently missing in the current system". Asked how, they chose a
folder and a Coming soon page for every missing service, one Coming soon
section for the owner, admins and general managers, on a branch after the
service-folder move.

**Shipped** - this folder: `MODULE.md`, this file, `DEFECTS.md`, `index.ts`
(an empty front door), `nav.ts` (one entry in the Coming soon section),
`routes.tsx` (`/coming-soon/revenue-management`, guarded), `pages/RevenueManagement.tsx` (the shared
Coming soon page with this service's words). No server code, no table.

**Proved:** in the root `CHANGELOG.md`, 2026-09-16 - the gates and the
screens opened.

**Left open:** everything the page lists under "What it needs before it can
be built".
