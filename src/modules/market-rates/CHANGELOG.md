# Changelog - Market rates

**This service's own log. One entry per working session, newest first.** The
entry shape is the root `CHANGELOG.md`'s: Asked for · Shipped · Found · Proved
· Left open · Commits.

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
  Rivals' prices per OTA.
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
