# Changelog - Market rates

**This service's own log. One entry per working session, newest first.** The
entry shape is the root `CHANGELOG.md`'s: Asked for · Shipped · Found · Proved
· Left open · Commits.

---

## 2026-12-09 · rival prices from TripAdvisor (free), add a rival by name, Find my five, the page made clearer (release 40, lane RV)

**Asked for:** the owner, 9 December: "give me an idea how I can do this for
free", "I don't want to paste links", "I just add the hotel and it gives me
the five closest hotels similar to mine", "the UI UX ... needs to be improved
for the rivals thing". Free sources first; SerpApi stays as it is;
DataForSEO not built; no scraping of Google or OTA pages.

**Xotelo's terms, read 9 December:** xotelo.com publishes no terms of use,
no rate limit and no commercial-use clause; it calls itself a "Free Hotel
Prices API", says its data is based on TripAdvisor, and asks for donations.
Nothing found forbids this use. Not cleared for the owner by a lawyer: the
data is TripAdvisor's, and TripAdvisor's own terms are not Xotelo's. The pace
is ours (below). `/api/search` (RapidAPI account) is never used.

**Shipped**
- Migration **311_rivals_from_tripadvisor.sql**: the third switch
  (`tripadvisor_on`), the area (`tripadvisor_area`, a g-number only), this
  hotel (`tripadvisor_self`, its name and position) and the last run on
  `market_rival_settings` (audit trigger now hears them); `tripadvisor_key`
  on `market_rivals` (once per hotel); way `tripadvisor` and status
  `no_price` on `market_rival_prices`; the record definer under the third
  switch; `app.market_rivals_tripadvisor_begin`;
  `app.market_rates_record_tripadvisor`.
- `api/.../xotelo.ts`: the only door to Xotelo (`/api/list`, `/api/rates`),
  one request every 2 s across the server, "FidatoPMS/1.0", 10 s, one retry;
  an area's list cached a day (the read in flight shared); Find my five.
- `api/.../tripadvisor.ts`: the run, after the Google checks on the same
  timer: 14 nights a rival; an empty or failed answer is a `no_price` line.
- Routes: `PUT /tripadvisor` (area, this hotel), `GET /tripadvisor/hotels?q`,
  `GET /tripadvisor/five`; the switches take `tripadvisorOn`; a rival takes
  `tripadvisorKey` (a second time is 409); per-ota answers `ownRates`.
- The page: a line of which sources are on and when they ran; each rival's
  compact week (lowest, its site, against your base room's rate) with Every
  site under it; Add a rival is one box over TripAdvisor's list (Google token
  and OTA links under More ways); Find my five; the TripAdvisor switch first,
  with your hotel on TripAdvisor and Change. Empty states in words.
- Manual: A17 (Rival prices rewritten, picture A17-48 retaken), A15 (Nearby).

**Decided under D27-396**
- TripAdvisor's lowest goes into `market_rates` with source `TripAdvisor`;
  because Suggested rates reads only each night's latest batch, a
  TripAdvisor batch carries forward the same day's other rows (the Google
  check) so neither hides the other. Because: "no change to them" (the brief).
- No price for a night is kept as a `no_price` line (site `tripadvisor`), so
  the page can say "TripAdvisor has no prices", never a nought.
- Find my five: an unrated hotel is left out when yours is rated; a rating
  of 0 from Xotelo is no rating. The 40% price rule uses the Google nearby
  check's price tonight where a name matches (Xotelo's list has no price);
  your rate is the base room type's (or the cheapest type's) tonight.
- "Against yours" compares with the base room's rate, one guest, as
  Suggested rates does. The phone table keeps three columns (the Data rule).
- An area's list: at most 500 hotels (5 pages).

**Outside this service:** `api/src/roleGate.ts` (three routes),
`api/src/testHotels.ts` (the three TripAdvisor routes refused for a test
hotel), `docs/manual/shots/a17.mjs` (A17-48 redrawn), `db/tests/modules/market-rates.sql` (new).

**Proved:** see the report; the real check (Hotel City Park Solapur, 12 Dec,
from this copy): Booking.com ₹2,728, Agoda ₹2,318, Vio ₹4,330.

**Left open:** MR-Q7 to MR-Q9 in MODULE.md.

---

## 2026-12-07 · rivals' prices per OTA: Google and the OTA reader (D7-5, release 39, lane OR)

**Asked for:** the chosen rivals' price on each OTA, both ways the owner
chose after hearing the risks: (1) Google Hotels per rival through SerpApi;
(2) a separate small service that reads the OTAs' public pages slowly,
within the master's hard limits (robots.txt, an honest name, a low rate, no
sign-in, no CAPTCHA solving, no proxies, no anti-detection; blocked = stop
for the day). Both off per hotel until switched on. `market_rates` and its
GET untouched (lane RM reads them).

**Shipped**
- Migration **306_rivals_per_ota.sql**: `market_rival_settings` (two
  switches, the Google check's day and month's count), `market_rivals`,
  `market_rival_prices`; four definer functions (record, Google begin,
  Google take, the reader's work); test-hotel classes patched in place (the
  299 way), the settings refused for a test hotel.
- Way 1, `perOta.ts`: 7 nights per rival with a property token, Mondays and
  Thursdays from 06:00, at most 260 searches a month per hotel, counted
  before each search; run after rivals' prices on the same timer.
- Way 2, `services/ota-rates/` (polite.mjs, readers.mjs, run.mjs): Node's
  own fetch, no packages; started by nothing.
- The door, `/api/ota-reader/:code` (`door.ts`), key `OTA_READER_KEY`.
- Routes for the rivals, the switches and the per-OTA lines (`rivals.ts`).
- Screens: Rivals' prices gains Prices per OTA and Chosen rivals; new page
  Rival prices by site.
- Manual: A17.14, B6.15, the manual's CHANGELOG; `manual.html` rebuilt.

**Outside this service (said here so the master sees it, not finds it):**
`api/src/server.ts` (the gate lets /api/ota-reader through, as /api/channel),
`api/src/mount.ts` (the prefix in the type), `api/src/roleGate.ts` (the door
in DOORS, six rules), `api/src/testHotels.ts` (the switches PUT refused for a
test hotel), `api/test/apiGate.test.ts` (three checks for the new door),
`api/test/roleGate.test.ts` (the door list: four doors, one more line),
`api/.env.example` (OTA_READER_KEY, empty).

**Found**
- The sites on 7 December (one robots.txt and at most one page each):
  MakeMyTrip, Goibibo and Expedia disallow the dated hotel page; Booking.com
  answers a plain read with an AWS WAF challenge (202, so the challenge test
  reads the body, not only the status); Agoda's page has no price until a
  browser runs it. Way 2 yields no price today; no headless browser added.
- `app.test_hotel_classes()` is patched by text replacement after
  `('market_rates', 'never')`; another lane patching after another anchor
  merges cleanly, one patching the same anchor would not.
- My mistake: the first API neighbour run missed that `roleGate.test.ts`
  pins the person-less doors' routes; it went red (183 of 184) until the
  new door was added to its list.

**Proved** (run here, judged by exit code)
- `services/ota-rates/otaRates.test.mjs` 18 of 18. Ten faults put back one
  at a time, each turned it red: robots ignored (4 red), no daily cap (1),
  block not kept (2), no challenge check (2), a browser's name (1), proxy
  allowed (1), no gap (1), a guessed ₹ price (1), any host read (1), a
  cross-site redirect followed (1); restored, 18 of 18.
- `api/test/modules/market-rates` (perOta 14, marketRates 13),
  `api/test/apiGate.test.ts`, `api/test/roleGate.test.ts` and
  `test/modules/admin/testHotels.test.ts`: 194 of 194 on a scratch database.
  Four faults put back one at a time, each turned perOta red (1 of 14): the
  door's key not checked, another hotel's rival kept, a price without
  "found" taken, no monthly cap; restored.
- `db/tests/run.sh`: all 2129 assertions passed (test-hotel classes, RLS).
  `db/tests/rerun.sh`: all 301 migrations re-runnable. `npm run
  strip-check`: 282 files.
- Web: `rivalsPrices.test.tsx`, `admin.test.tsx`, `connectionHealth.test.tsx`,
  `boundaries.test.ts`, `manual.test.ts` pass; web and API typechecks clean.
- On the screen (own database `fidato_or`, made-up rivals, the GM): add a
  rival with a wrong Booking.com link (refused, the line at the top of the
  dialog), with the right one (saved), remove it (confirmed); Rivals' prices
  per OTA with Google prices, blocked, not allowed by the site and could not
  read, dashes elsewhere; no sideways scroll at 375. The reader's real code
  ran against the local door with every site answered from its saved 7
  December answer: 35 lines kept, the statuses as in the table.

**Left open**
- `src/test/migrationNumbers.test.ts` fails on this branch alone: 306 with
  no 301-305 (the other lanes hold them).
- MR-Q3 to MR-Q6 in `MODULE.md`. Under D27-396: the per-OTA page is a
  settings page; 7 nights for both ways; 10 s and 40 pages a site a day.

**Commits:** see the branch.

---

## 2026-10-04 · rivals' prices, built (D27-269, D27-270)

**Asked for:** beside each night's suggestion on Revenue outlook, the nearby
hotels' lowest public prices for that night, from SerpApi's Google Hotels
API: 30 nights ahead, checked twice a week, for hotels whose new "Rivals'
prices" switch is on, and only with the server's SERPAPI_KEY.

**Shipped**
- A new service, `market-rates`, in its three places, and migration
  **196_market_rates.sql**: `market_rate_settings` (the switch, off by default,
  and the sweep's last check day) and `market_rates` (the observations), both
  FORCE row-secured on `app.auth_hotel_ids()`; `app.market_rates_begin` and
  `app.market_rates_record`, the only way the sweep (nobody signed in) reads
  and writes.
- The check (`api/src/modules/market-rates/sweep.ts`): Mondays and Thursdays
  from 06:00 on the property's clock, 30 nights, one SerpApi search each; the
  hotel itself, holiday flats and priceless hotels left out; a failed search
  logged and left for the next check day. Started by `server.ts`.
- Routes: `GET /:code/market-rates` (what revenue management reads),
  `GET`/`PUT /:code/market-rates/switch`.
- The switch's page, **Settings → Modules and connections → Rivals' prices**
  (`/settings/connections/rivals-prices`).
- Revenue outlook: "Nearby: lowest ₹x, middle ₹y (n hotels, checked <date>)"
  under each suggestion, opening to the list; a dash with no data (that
  service's own CHANGELOG).

**Outside this service (said here so the master sees it, not finds it):**
`api/src/server.ts` (import, SERVICES, jobs start and stop), `api/src/roleGate.ts`
(three rules), `api/.env.example` (SERPAPI_KEY, empty).

**Proved** (run in this session, judged by exit code)
- `api/test/modules/market-rates/marketRates.test.ts`: 13 of 13. Seen to
  fail first: with the key check, the switch check, the own-hotel filter, the
  30 and the two days each broken, 8 of 13 went red.
- With `test/roleGate.test.ts`, `test/apiGate.test.ts` and
  `test/modules/revenue-management`: 102 of 102.
- `db/tests/rerun.sh`: all 195 migrations re-runnable (migrated twice).
- Web and API typechecks clean; `npm run strip-check` 208 files.
- On the screen (own database `fidato_mr`, made-up rivals): the prices beside
  each suggestion, a dash on the night without data, the list opening; no
  sideways scroll at 375; the switch saved off by the owner, audited once.

**Left open**
- `src/test/migrationNumbers.test.ts` fails on this branch alone: 196 with no
  195. The rooms-and-rates lane holds 195; it passes once both are merged.
- MR-Q1 and MR-Q2 in `MODULE.md`, for the owner.
