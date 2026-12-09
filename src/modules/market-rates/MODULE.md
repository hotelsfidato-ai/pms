# Market rates

Rivals' prices: each nearby hotel's lowest public price per night, as Google
Hotels shows it, for revenue management to read beside its suggestions.

**BUILT 4 October 2026** from the owner's D27-269 and D27-270
(`docs/briefs/decisions-2026-09-27.md`). Not deployed; nothing leaves this
machine.

```
src/modules/market-rates/            the switch's settings page, and the web door
api/src/modules/market-rates/        the check (sweep.ts), the routes, the door
db/migrations/196_market_rates.sql   its two tables and two definer functions
api/test/modules/market-rates/       its tests (the only folder api/vitest collects)
```

**Nothing here is a price this system sells at, and nothing here changes
one.** Revenue management still never moves a price (D18-15); it reads this
service through one GET and shows what it finds.

---

## What it does

1. **The check** (`api/src/modules/market-rates/sweep.ts`). For each hotel
   that is due, one SerpApi search per night for the next **30 nights** from
   the property's own today: `engine=google_hotels`, `q=hotels in <city>`,
   `check_in_date`, `check_out_date` (the next day), `gl=in`, `hl=en`,
   `currency=INR`. One page per night, about **260 searches a month per
   hotel** (the owner's figure: the free plan or $25).
2. **When.** **Mondays and Thursdays, from 06:00 on the property's clock**
   (`CHECK_DAYS`, `CHECK_FROM`). The timer looks every 15 minutes; a look is
   one query. A hotel is checked at most once a day: `app.market_rates_begin`
   marks it before it is searched, so two servers cannot both take it.
3. **Who is checked.** Only a hotel whose **Rivals' prices** switch is on
   (off by default, no row = off) **and** only while the server has
   **`SERPAPI_KEY`**. Without the key the sweep asks nothing, not even the
   database. Without a switched-on hotel it searches nothing.
4. **What is kept** (`market_rates`): hotel, night, when checked, the rival's
   name, its lowest price in rupees (`rate_per_night.extracted_lowest`), and
   the site behind that price when Google names one. **Hotels only** (Google's
   `type` "hotel"; holiday flats are left out), each with a price above
   nought, **never the hotel itself**: its own words, less the city's and a
   few every hotel shares ("hotel", "resort", "inn"...), must not all be in the
   rival's name (`isOwnHotel`). Every check is kept; the screen reads the
   latest per night.
5. **A failed search** is logged (never with the key) and waits for the next
   check day. Never retried sooner: every try is a paid search.

## Screens and routes

| What | Where | Who |
|---|---|---|
| Rivals' prices, the switch | `/settings/connections/rivals-prices` (`rivals.settings.ts`, `pages/RivalsPrices.tsx`) | the console's `setting`: owner, Admin, GM |
| `GET /api/hotels/:code/market-rates?from&to` | each night's latest check, cheapest first | `rate` view, the same as revenue management's pickup |
| `GET /api/hotels/:code/market-rates/switch` | on or off, whether the key is set (never the key), last check day | `room_config` view, and `app.manages_hotel` |
| `PUT /api/hotels/:code/market-rates/switch` | switch it | `room_config` edit (owner, Admin, GM), and `app.manages_hotel` |

**Why "Modules and connections" and not "Rates and tax":** the switch turns on
an outside connection that spends paid searches, like the channel manager and
the CRS beside it; it sets no rate.

The beside-each-suggestion line is revenue management's
(`src/modules/revenue-management/pages/Outlook.tsx`): "Nearby: lowest ₹x,
middle ₹y (n hotels, checked <date>)", opening to the list. A night nobody
checked is "Nearby: -". The middle is the median, to the rupee.

## Tables

- **`market_rate_settings`** (hotel, is_on, last_run_on, changed_by,
  changed_at). FORCE row-secured: read `app.auth_hotel_ids()`, write
  `app.manages_hotel()`. Audited when a person switches it (`update of
  is_on`), not when the sweep marks its day.
- **`market_rates`** (hotel, stay_date, fetched_at, competitor, lowest_price,
  source). FORCE row-secured on `app.auth_hotel_ids()`; select only. Nobody
  signed in writes it: only `app.market_rates_record` (a definer, and only
  while the hotel's switch is on).

## The server settings

`SERPAPI_KEY`, the owner's SerpApi key, read when asked (`serpApiKey()`), in
`api/.env.example` with an empty value. The owner types it on the server.
Never in the repository, a screen, a test or a chat.

`OTA_READER_KEY` (D7-5), the OTA reader's key for its door, the same rules;
the owner types the same value in the reader's own environment.

## Rules that bind it

- **No default prices.** A night with nothing found is not stored; the screen
  shows a dash.
- **Nothing reaches SerpApi from a test.** The tests hand the sweep a stand-in
  search and stub `fetch` for the whole file.
- **Revenue management only reads it**, through `getNearby` on the web door.
  `neverWritesARate.test.ts` still reads every revenue-management file.

## Gates

```
npx vitest run src/modules/revenue-management src/test
cd api; bash "/d/fidato pms/.local/dbq.sh" bash scripts/with-test-db.sh test/modules/market-rates
```

## Per OTA (the owner's D7-5, 7 December 2026, migration 306)

Each **chosen rival**'s price on each OTA (MakeMyTrip, Goibibo, Booking.com,
Agoda, Expedia), two ways, **each off per hotel until switched on**. Beside
everything above, which does not change: `market_rates`, its GET and
Revenue outlook's line are untouched.

```
api/src/modules/market-rates/otas.ts      the five OTAs, their hosts, Google's seller names
api/src/modules/market-rates/perOta.ts    way 1: Google Hotels per rival (on the same timer)
api/src/modules/market-rates/door.ts      way 2's door: /api/ota-reader/:code
api/src/modules/market-rates/rivals.ts    the chosen rivals, the switches, what was seen
services/ota-rates/                        way 2: the OTA reader, its own process
db/migrations/306_rivals_per_ota.sql       three tables, four definer functions
```

**The chosen rivals** (`market_rivals`): name, optionally Google's property
token, and each OTA's page (`links`, `{ota: url}`). Each link must be https on
that OTA's own host (`otas.ts`); the reader checks again before it reads.
Removing a rival removes what was seen for it.

**Way 1, Google Hotels** (`perOta.ts`, switch `google_on`). For each rival
with a property token: SerpApi `engine=google_hotels` with `property_token`,
one night, two adults, `currency=INR`; each seller's lowest
`rate_per_night.extracted_lowest` from `featured_prices` and `prices` is kept,
under the OTA's key or the seller's own name ("Trip.com"). Same days and hour
as above, same `SERPAPI_KEY` rule (no key: nothing asked, not even the
database), marked before searching. **The budget: 7 nights a check, and at
most 260 paid searches a month per hotel** (`MONTHLY_SEARCHES`), counted in
the database before each search (`app.market_rivals_google_take`). Four rivals
with a Google property fit (4 x 7 x about 9 check days = 252); with more, the
month runs out and the check stops until the 1st. That is on top of the 260 a
month of rivals' prices above: about 520 a hotel with both on.

**Way 2, the OTA reader** (`services/ota-rates`, switch `sites_on`). Its own
Node process (Node 22, no packages); nothing starts it. The owner runs:

```
# wherever the owner chooses to run it (Git Bash)
PMS_URL=https://<the API> OTA_READER_KEY=<the key> HOTELS=5EL node services/ota-rates/run.mjs
```

It asks the door (GET) for the hotel's rivals' links, its 7 nights and each
site's day so far, reads, and posts one line per rival, night and site
(POST): `found` with a price, or `blocked`, `not_allowed`, `unreadable`.
**The hard limits, each a check in `polite.mjs` and a test in
`otaRates.test.mjs`**: robots.txt obeyed (an unreadable robots.txt allows
nothing; a disallowed page is never asked for); one plain name,
`FidatoRateReader/1.0 (...)`, no browser identity; one page every 10 s a site
at least (longer if Crawl-delay says), 40 pages a site a day, counted with
what the PMS says was read today; no cookies, no sign-in; refuses to start
with a proxy set; no packages at all (a test reads every import); a refusal
(401, 403, 429, 503) or a challenge page stops that site for the day, the
rest written as `blocked`; a redirect to another site is not followed; a
reader returns a price only from the page's own rupee figure (schema.org
`priceCurrency: INR`, or Booking.com's room table) and otherwise "could not
read".

**What the sites allowed on 7 December 2026** (robots.txt read once each, one
page read where allowed, under a generic test name):

| OTA | robots.txt, dated hotel page | One read |
|---|---|---|
| MakeMyTrip | not allowed (`/hotels/hotel-details*`, dated queries) | not asked |
| Goibibo | not allowed (`/hotels/*?*`) | not asked |
| Expedia | not allowed (`/*Hotel-Information?`) | not asked |
| Booking.com | allowed | 202, an AWS WAF challenge page: **blocked** |
| Agoda | allowed | 200, a page of scripts with no price: **could not read** |

So today way 2 yields no price; way 1 is where the prices come from. No
headless browser was added (the brief's rule): Agoda would need one, and
Booking.com would still challenge it.

**The door** (`door.ts`, `/api/ota-reader/:code`). The third prefix past the
sign-in gate (`server.ts`, `mount.ts`, `roleGate.ts`'s DOORS;
`apiGate.test.ts` holds it to this one router). The key: **`OTA_READER_KEY`**
in the server's settings, compared as a hash in constant time; no key on the
server, 503; a wrong one, 401 and no detail. Only a hotel whose reading is
on, and only that hotel's own rivals' lines are kept
(`app.market_rival_prices_record`). Any line not plain (a price without
`found`, a nought, an unknown OTA or status) and the whole post is refused.

**Tables** (306): `market_rival_settings` (the two switches, the Google
check's last day, this month's searches; audited on the switches; refused for
a test hotel), `market_rivals` (audited), `market_rival_prices` (hotel, rival,
night, way, site, status, price only with `found`, never a nought; select
only, written only by the definer). All FORCE row-secured like 196; all three
"never" copied to a test hotel.

**Routes** (beside the ones above):

| What | Where | Who |
|---|---|---|
| the chosen rivals, the switches, the keys set or not, this month's searches | `GET /:code/market-rates/rivals` | `room_config` view, `app.manages_hotel` |
| switch either way | `PUT /:code/market-rates/rivals/switches` | `room_config` edit; 409 for a test hotel |
| add, change, remove a rival | `POST /:code/market-rates/rivals`, `PUT`/`DELETE .../rivals/:id` | `room_config` edit |
| each night's latest line per rival, site and way | `GET /:code/market-rates/per-ota?from&to` | `rate` view |

**Screens**: Rivals' prices gains Prices per OTA (the two switches) and Chosen
rivals (Add a rival, Edit, Remove); a new settings page, **Rivals' prices per
OTA** (`/settings/connections/rivals-per-ota`), shows each rival, the next 7
nights, a column per OTA (price and Google/site, or the reason), other
sellers, and the last check.

```
npx vitest run services/ota-rates --maxWorkers=2
cd api; bash "/d/fidato pms/.local/dbq.sh" bash scripts/with-test-db.sh test/modules/market-rates test/apiGate.test.ts
```

## From TripAdvisor, free (the owner, 9 December 2026, release 40, migration 311)

```
api/src/modules/market-rates/xotelo.ts       the only door to Xotelo: list, rates, the pace, Find my five
api/src/modules/market-rates/tripadvisor.ts  the run (on the same timer, after the Google checks)
```

**Xotelo** (https://xotelo.com, based on TripAdvisor, no key, no account).
Only `/api/list?location_key=g...` (an area's hotels: key, name, kind,
rating, reviews, position) and `/api/rates?hotel_key&chk_in&chk_out&currency=INR`
(each OTA's price). Never `/api/search`. Nothing sent but keys and dates; a
plain User-Agent "FidatoPMS/1.0"; one request every 2 s across the server;
10 s each; one retry. An area's list is cached a day (at most 500 hotels).
Xotelo publishes no terms (read 9 December 2026).

**The run** (switch `tripadvisor_on`): Mondays and Thursdays from 06:00, the
hotel's clock, marked before it asks; each rival with a `tripadvisor_key`,
the next 14 nights. Each OTA's price is a `market_rival_prices` line (way
`tripadvisor`, site lowercased: booking, agoda, vio...); a night with no
price (an empty or failed answer) is one `no_price` line. Each rival's lowest
goes into `market_rates` (source `TripAdvisor`), carrying forward the same
day's other rows of the night so Suggested rates still sees the Google check.

**Set-up**: the area (`PUT /tripadvisor {area}`: a TripAdvisor link or the
g-code; only the g-number is kept), this hotel (`{self}`: picked from the
list; its key, name and position kept), `GET /tripadvisor/hotels?q` (the
area's hotels by name, 20 at most), `GET /tripadvisor/five` (same kind,
rating within 0.5, nearest by the haversine formula, known price within 40%
of the base room's rate tonight; never this hotel or a rival). All three are
refused for a test hotel; the list routes are `room_config` and
`app.manages_hotel`.

```
cd api; bash "/d/fidato pms/.local/dbq.sh" bash scripts/with-test-db.sh test/modules/market-rates
npx vitest run src/modules/market-rates
```

## Questions for the owner

- **MR-Q7 · TripAdvisor's terms.** Xotelo has none; the prices are
  TripAdvisor's. Built: used as Xotelo offers it, slowly. Recommendation: the
  lawyer reads TripAdvisor's terms once before it is switched on for a
  paying customer of Kyadou.
- **MR-Q8 · Akkalkot is thin on TripAdvisor** (three places, no prices on 9
  December). Recommendation: as the owner decided, look again after a week;
  DataForSEO only then.
- **MR-Q9 · Find my five's price rule** can use only the Google check's
  prices (Xotelo's list has none). Recommendation: as built.

- **MR-Q1 · holiday flats.** Google lists "vacation rentals" beside hotels.
  Built: hotels only. Recommendation: as built; one line to include them.
- **MR-Q2 · when the switch is turned off**, the prices already checked stay
  on Revenue outlook with their "checked" date. Recommendation: as built.
- **MR-Q3 · the reader yields no price today** (the table above). Keep it,
  switched off, for a site that later allows a plain read? Recommendation:
  keep it, off; no headless browser.
- **MR-Q4 · the Google per-OTA budget**: 260 searches a month a hotel (four
  rivals, 7 nights, twice a week), on top of rivals' prices' 260.
  Recommendation: as built; raise only after a month of real counts.
- **MR-Q5 · where the prices per OTA show**: built as a settings page beside
  Rivals' prices, because Revenue outlook is revenue management's (another
  lane is changing it). Recommendation: a link from Revenue outlook later,
  revenue management's to add.
- **MR-Q6 · the saved Google answer** in the tests is SerpApi's documented
  shape with made-up values; no real answer has been seen (no key here).
  Recommendation: the first real check, compare one answer with the parser.
