# Revenue management

What the coming nights look like, and what they suggest.

**ONE-CLICK APPROVE (D7-4, the owner, 7 December). It replaces D18-15 ("never
changes a price by itself") in one way only: the GM or the owner presses
Approve on a suggestion and the PMS rate for that date and room type changes,
recorded with who, when, from and to, inside the floor and ceiling they set.
Never automatic. No OTA push until a channel manager is connected.** An Admin
approves too (the brief: GM, owner, Admin; the role gate's `room_config` edit
and `app.manages_hotel`).

That promise is a test, not a habit: `neverWritesARate.test.ts` reads every
file in both of this service's folders and refuses an SQL write to any table
but this service's own five (and any update or delete of `rate_approvals`), a
router or screen writing to any address but `/revenue/bounds`,
`/revenue/comp-set`, `/revenue/approve` and `/revenue/rules`, an address of the inventory
service's price writers, an import of the inventory service, and the channel
manager; and it holds the ONE rate write to exactly one line - the base
writer, inside the approve route of `api/.../suggestions.ts`. Seen to fail on
nine faults put in and taken out on 7 December (CHANGELOG).

**BUILT 18 September**, first version. Its brief is
`docs/briefs/revenue-management.md`; the plan is
`docs/BUILD-PLAN-2026-09-18.md` § 6.

**PICKUP AND THE WEEK-AGO COLUMN OF PACE ADDED 19 September** (RM-1), once the
reports door exported the `NIGHTS` fragment R1 asked for.

```
src/modules/revenue-management/      the screen, its menu entry and its address
api/src/modules/revenue-management/  the front door, and the pickup route
db/migrations/303_suggested_rates.sql      its three tables (7 December)
db/migrations/349_pricing_rules.sql        the pricing rules' two (22 December)
```

**Three tables since 7 December (migration 303)**: `rate_bounds` (a floor and
ceiling per room type), `rate_comp_set` (which nearby hotels count; none: all)
and `rate_approvals` (every approval: who, when, night, room type, from, to,
the suggestion; insert and read only). Written only by the owner, an Admin or
the GM (`app.manages_hotel`). Everything else is still read from what exists.

---

## One definition of every figure

Occupancy, rooms sold, available rooms and a complimentary room's treatment are
the **reports service's**, read through its front door (`@/modules/reports`):
`getTodaySnapshot`, `listDailyStatistics` and `getPeriodStatistics`, all of
which add up `dailyFigures()` in `api/src/modules/reports/figures.ts` (D17-71,
D17-72, D17-93). Nothing is derived a second time here. A second definition of
occupancy is how the Dashboard and the Manager report came to disagree in
August, and this service is the one most likely to do it again.

`src/modules/revenue-management/data/outlook.ts` is the only file that fetches.
`logic/outlook.ts` and `logic/pickup.ts` hold no query at all: they turn those
figures into words.

**And the one query this service does own counts the reports service's nights.**
`api/src/modules/revenue-management/pickup.ts` is the only SQL here. It imports
the **`NIGHTS`** fragment from `@/modules/reports`' server door and joins its
`stay_nights` back to `reservations` for one fact the reports service does not
carry: when the booking was made. It does not count `sold` at all - that is
`dailyFigures().sold`, so the pickup figures are visibly subsets of a figure
this service did not derive. `api/test/modules/revenue-management/pickup.test.ts`
holds this route and `/statistics/daily` to the same `sold` on every night of
the window, which is the whole purpose of R1.

---

## Screens

| Menu name | Address (`routes.tsx`) | Page file | Who sees it (`nav.ts`) |
|---|---|---|---|
| Revenue outlook | `/h/:code/revenue-outlook` | `pages/Outlook.tsx` | `setsRates`: owner, administrator, GM, Revenue Manager |

| Pricing rules | `/settings/rates/pricing-rules`, in Revenue's Setup (`pricingRules.settings.ts`) | `pages/PricingRules.tsx` | `room_config`: owner, administrator, GM |

**It left the Coming soon section** when it was built, into **Rooms and rates**,
after the Rate calendar, because that is where the person who reads it goes
next. `pages/RevenueManagement.tsx` and `/coming-soon/revenue-management` are
gone.

**Who sees it** is `setsRates` in `src/lib/permissions.ts`, which is derived
from who holds `edit` on `rate`, and is the brief's four roles exactly. The
route guard asks the navigation (`mayReach`), so the menu entry and the page
cannot disagree, and an entry the navigation has never heard of is reachable by
anybody, which is why the two land together.

Measured on the screen, 18 September, signed in as the Revenue Manager at 5EL:
the entry sits under Rooms and rates; the page opens at 1280 and at 375 with no
sideways scroll and no console error; Reception is refused by name.

---

## What it shows

1. **Pace.** This month on the books against the same month last year, and
   against **where it stood a week ago**. **Where there is no last year it says
   so** in a sentence and shows a dash: a month the property could not have
   traded in has nil available (D17-93), and nil available is not nought per
   cent. 5 Elements opened in this system in August 2026, so that is the branch
   that runs today, and the screen was checked showing it.

   The week-ago figure is what is on the books for this month **less every
   room-night of it booked in the last seven days**. It is not a snapshot and
   the screen does not pretend it is: nobody wrote down what the books held
   last Tuesday, so a booking made a fortnight ago and cancelled yesterday is
   not counted. The two readings differ by exactly the week's cancellations.
   A dash, not a nought, when the records do not reach back a week.
2. **What to consider.** A sentence and its reason, per date. **The sentence
   never names a figure** (a test asserts that: take the date out of it and no
   digit may be left), because a suggestion carrying a number would be this
   service setting a price with extra steps.
3. **Dates worth a look.** The soft nights first, with rooms left, of how many,
   how full, and how far out.

4. **Pickup**, added 19 September. For every night of the window, how many of
   the rooms sold for it were booked in the last 1, 7 and 30 days. Three
   columns on the dates table, hidden below `sm` and `lg` and therefore still
   shown as labelled lines in each row's card at 375px.

   **The windows are counted back from the property's own day** and have no top
   end: a booking taken after the business date - the audit for the 27th has
   not run and it is already the 28th outside - was made more recently still,
   so it belongs in the nearest window rather than in none of them. Creation
   dates are read in the property's own time zone, never the session's
   (root MEMORY 297).

   **A window that opens before this property's booking records begin is a
   dash**, with one sentence naming both dates. It cannot tell "booked in the
   last 30 days" from "every booking we have", and a figure that cannot be told
   apart from another figure is not a figure. Same shape as D17-93, where
   available rooms start on the property's first trading day. On the demo that
   is every window, and RM-3 in `DEFECTS.md` says exactly why.

5. **Rivals' prices**, added 4 October (D27-269, D27-270). Under each
   suggestion: "Nearby: lowest ₹x, middle ₹y (n hotels, checked <date>)",
   opening to each nearby hotel and its price. Read from the **market-rates**
   service through its front door (`getNearby`, one GET), never its files. A
   night nobody checked is "Nearby: -", never a nought. These are other
   hotels' public prices on Google; nothing here sets a price from them.

6. **Suggested rates, with one-click approve**, added 7 December (D7-4;
   `pages/SuggestedRates.tsx`, `api/.../suggestions.ts`, `engine.ts`). Per
   room type, the next ninety nights, worked out on the server when the screen
   asks (no scheduler, nothing stored): the guide's `calculate_rate_and_promo`
   and `filter_rate_war_outliers` (`AI_RMS_build_guide.pdf`, steps 5 and 9),
   with its weights. Inputs: the inventory service's `app.inventory_grid`
   (sellable, occupied per type), the same night 52 weeks back as the books
   stood that many days out (bookings created by then; one cancelled since is
   not counted), the rate now (`app.price_for`, the base plan), rivals'
   prices (the comp set's, outliers dropped) and the floor and ceiling. One
   line says why. Offers are words only. No floor and ceiling: no suggestion.

   **Approve** goes through the inventory service's own base writer (the Rates
   screen's), for that night only, in one transaction with its record;
   refused outside the floor and ceiling, if the rate changed since the page
   loaded (`seen`), on a type that follows the base type, and to anybody but
   the owner, an Admin or the GM.

   Decided under D27-396 (the owner may change any of them): the guide's
   base_rate is the rate now; rivals' prices (each hotel's cheapest room)
   count for the base room type, or the type priced lowest that night, and not
   for the others; the guide's sold-out ratio is nil (not recorded).

   **A holiday's uplift (D14-30 RM-1, migration 340).** Settings › Lists ›
   Holidays carries one % per holiday, the GM's, blank = none
   (`hotel_holidays.uplift_pct`, 0.01 to 100). It is the guide's
   `event_uplift` (1 + % / 100): it raises the expected pickup and the base
   part of the target, as the guide weighs an event; the 15% step and the
   floor and ceiling still bind, so a 20% uplift is not a 20% rate. The line
   says "Diwali that day, 20% holiday uplift priced in", or with the % blank
   "Diwali that day, not priced in". Nothing else reads the %.

7. **Pricing rules**, added 22 December (the owner's D22D-4; migration 349,
   `rules.ts`, `ruleRoutes.ts`, `pages/PricingRules.tsx`). **A switch per
   hotel, OFF everywhere: no row in `rate_rule_settings` is off.** Off, not one
   figure of Suggested rates changes (`pricingRules.test.ts` holds the whole
   answer equal, rules kept or not).

   On, a rule fits a night by **month, weekday, season (two dates), occupancy
   band, days before arrival, or last minute** (at most so many days before,
   and, if asked, only while so full or less), on every room type or the ones
   named. It moves the hotel's OWN rate by a % or an amount, up or down.

   - **It feeds the suggestion and nothing else.** A night a rule fits takes the
     rule's figure in place of the guide's, with a line that names the rule; any
     other night is the guide's, as before. Approve is the same one route.
   - **Overlaps: the FIRST in the hotel's order that fits. They never add up.**
   - **Held twice**: the rule's own floor and ceiling, then the room type's
     (303), which nothing passes. The guide's 15% step does not bind a rule.
   - **No rate, no suggestion**; no floor and ceiling, none; a type that follows
     the base type, none of its own. Exactly the reasons as before.
   - **Never on top of itself.** An approval a rule made records the rule's name
     and the hotel's own rate (`rate_approvals.rule_name`, `own_rate`). While
     the night still sells at the approved figure, the rules work from that own
     rate; a price typed on Rates since is the own rate again, even the same
     figure: the approval counts only while the price on Rates is the very row
     it wrote (`rates.created_at` = `rate_approvals.approved_at`, one night).
   - **When the rule no longer applies** (D23D-2, 23 December; its nights, days
     or occupancy have passed, or it was changed or removed), a night approved
     from it is suggested back to that own rate, and the line names the rule. A
     person approves it, through the same one route. A figure typed in place of
     the rule's own is a person's price: left alone. Since 28 December (P-3) it
     is the own rate while a rule still fits too: the approval records it as
     `own_rate`, and the rules go on from it. Rows from before are not altered. Own rate not on record, or
     now outside the floor and ceiling: no suggestion, and why. If another rule
     fits, that rule's suggestion comes first, from the same own rate, so rules
     in turn never add up. The approval back is recorded with the rule's name
     and `own_rate` = `suggested`, which the approved rates read as "your own rate
     from before the rule X". No migration. `pricingRuleEnded.test.ts`.
   - **The hotel's switch off, none of this runs**: a raised night stays at its
     price and is suggested as before the rules. A single rule has no switch of
     its own; it is changed or removed.
   - **Occupancy is the room type's own that night**, the "now 40%" of the
     guide's line (occupied over sellable, `app.inventory_grid`), a whole %.
     Nothing to sell: no occupancy, and no such rule fits.
   - **Rate plans**: there is one price per room type and night (the room only
     base, 162) and every meal plan is that plus its add-on, so a rule names
     room types, not meal plans. Asked of the owner in the lane's report.
   - The switch and the rules are the owner's, an Admin's and the GM's, as the
     floor and ceiling (the role gate and `app.manages_hotel`); both tables are
     audited. A test hotel starts without them.

## What it does not show

Auto-pilot, overbooking, group displacement, reputation, weather, OTA push and
the OTA collector: **not now**, by the 7 December brief.

---

## Requests

Date, service, what is needed and why. **The master makes these; a lane does
not edit a shared file.**

- **R1 · ANSWERED 18 September by the master, and used on the 19th.** The
  reports door exports `dailyFigures`, `sumDays`, `firstTradingDay`,
  `propertyFor`, `propertyById`, `isoDateParam`, `heading` and `NIGHTS`, with
  `DayFigures`, `Property` and `StayNight`. Pickup and the week-ago column of
  pace are built on it and RM-1 is closed. The ask, as it was put:

  **R1 · 18 September · revenue-management asks REPORTS and the MASTER.**
  Export the day's figures from `api/src/modules/reports/index.ts` so this
  service can build pickup on the server:
  `dailyFigures`, `sumDays`, `firstTradingDay`, `propertyFor`, `isoDateParam`,
  the `NIGHTS` fragment, and the types `DayFigures` and `Property`.
  **Why:** pickup counts, for each coming night, how many of the room-nights
  already on the books were booked in the last 1, 7 and 30 days. The count of
  nights must be the reports service's own `stay_nights` rule or this service
  will disagree with the Manager report about how many rooms are sold. `NIGHTS`
  is that rule as one text; `dailyFigures` is the denominator. Everything asked
  for is read-only. Without it there is no way to reach them:
  `src/test/boundaries.test.ts` refuses any path but the door, correctly.
- **R2 · 18 September · revenue-management asks the MASTER.** Two one-line
  deletions the gates themselves ask for, both caused by this service being
  built and by nothing else:
  - `src/components/app/navigation.test.ts`, the `SOON` array: drop
    `"Revenue management",`. The service has left the Coming soon section.
  - `src/data/repositories/repositories.test.ts`, `KNOWN_UNREACHABLE`: drop
    `"listDailyStatistics",`. This screen is its first caller, and the
    shrink-only test is designed to fail exactly here.

## Questions for the owner (asked 18 September, through the master)

Nothing below is decided, and nothing below is deployed.

- **RM-Q1 · where the entry sits, and what it is called.** Put in Rooms and
  rates, after the Rate calendar, labelled **Revenue outlook** (15 characters;
  the sidebar refuses over 21, MEMORY 276), with the heading the same word.
  **Recommendation:** as built. The alternative is its own section, which is
  one entry in a section of one.
- **RM-Q2 · "the rate they are selling at" on a soft date.** The brief asks for
  it and there are two honest answers: the **achieved** rate (room revenue for
  that night divided by the rooms sold, the reports service's ADR, a dash where
  nothing is sold), or the **listed** price from the rate calendar, which needs
  a door out of the inventory service that does not exist. **Recommendation:**
  the achieved rate, because it says what the date is really going for and
  needs nobody else's door; add the listed price later if the owner wants both
  side by side. Not built either way until they answer.
- **RM-Q3 · what counts as soft.** Today: a night 14 or fewer days out and 50%
  sold or less is **Soft**; 85% or more is **Filling well**; anything else says
  nothing. The three figures are one exported constant (`THRESHOLDS`) so the
  answer is a one-line change. **Recommendation:** as above, then watch it for a
  month. What it looks like on today's data is in `DEFECTS.md`, RM-2, and it is
  not flattering: with almost nothing booked past next week, every date beyond
  it reads Soft at 0%.

---

## What it leans on

- **reports** (`@/modules/reports`) for every figure. Its front door, never its
  files.
- **market-rates** (`@/modules/market-rates`) for rivals' prices: its door,
  one GET. It owns the check, the table and the switch.
- **inventory** owns the Rates screen and the base writer. Approve calls that
  writer in SQL (as `inventory/groupRates.ts` does) and imports nothing of the
  inventory service; `app.inventory_grid` and `app.price_for` are read the
  same way.
- **market-rates**: on the server the suggestion reads the `market_rates`
  table directly (read only), as `pickup.ts` reads `reservations`; its door
  exports no reader.

## Rules that bind it

- **It never changes a price by itself; a person's Approve is the one
  exception** (D7-4, replacing D18-15 in that one way). `neverWritesARate.test.ts`.
- **One definition of every figure**, the reports service's.
- **No figure is invented; a missing one is a dash, never a zero**
  (`HANDOVER.md` § 5).
- **No long dash** in anything a person reads (D17-48).
- **Ask the owner before deciding anything**, through the master.

## Gates

```
npx tsc -b --force
npx vitest run src/modules/revenue-management src/test
cd api; npm test -- modules/revenue-management
```

`rules.test.ts` (which nights, the overlap, the arithmetic; no database) and
`pricingRules.test.ts` (off is unchanged, each kind, the order, the approval's
record, who) are the pricing rules'; `pricingRuleEnded.test.ts` is what happens
when one ends; `db/tests/modules/revenue-management.sql`
their constraints.

Since 7 December the API folder also holds `engine.test.ts` (the guide's
arithmetic, by hand) and `suggestions.test.ts` (a property of its own: the
permission, the floor and ceiling, the stale rate, the follower, the audit row).

**The API suite has something to run now** (19 September):
`api/test/modules/revenue-management/pickup.test.ts` — 7 checks, the first of
them holding this service's pickup route and the reports service's
`/statistics/daily` to the same `sold` on every night. It sits under
`api/test/` because that is the only place `api/vitest.config.ts` collects
from; it is a new folder, nobody else's file, and the same shape as the spa's
and the laundry's. **It is outside the three paths this lane owns, and the
master should see it as part of this work rather than find it.**

`src/test/boundaries.test.ts` fails if this folder loses its
`index.ts`, its `MODULE.md` or its `DEFECTS.md`, or if it reaches past another
service's door.
