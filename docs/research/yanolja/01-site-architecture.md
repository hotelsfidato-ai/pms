# Yanolja Cloud (eZee Absolute): site architecture

How the PMS the hotel uses today is laid out: the frame, the menu tree, the separate parts, and
where reports sit. This was studied look-only on 2 Dec 2026 on the live account of 5 Elements By
Fidato Hotels. The evidence is in the screenshots (Drive folder `yanolja-study/shots`) and the
step log (`log.md`). Screenshot numbers are given in brackets.

---

## 1 · The frame (every screen)

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ☰  Hotel name / property code   [ Search reservations, guests and more ]  │  ← top bar, 60 px, white
│                                  ⊕res  ▦  📅  $  ⋮⋮⋮  🔔3  📣9+  👤▾        │
├───────────────────────────────────────────────────────────────────────────┤
│  page card (white, on a pale grey-blue page)                              │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │ Page title                  [Add …] [Export] [Audit Trail] [Search] │  │  ← one row: title left, actions right
│  │ tabs with count badges (Reservations 0 · Arrivals 0 · In-house 1)   │  │
│  │ table / grid / cards                                                │  │
│  └─────────────────────────────────────────────────────────────────────┘  │
│                                     right-side panel slides in for Search │
└───────────────────────────────────────────────────────────────────────────┘
☰ opens a left drawer (the main menu). The drawer is hidden until asked for, so the work area
gets the whole width.
```

**Three separate parts behind one login:**

| Part | Address | Look | What lives there |
|---|---|---|---|
| **Unity app**: the new single-page app | `/unity/...` | modern, flat, grey-blue | everything a shift does every day |
| **Classic reports**: the old eZee screens | `/index.php/page/cenreport.report` | older, dense, opens in a **new tab** | all ~88 reports |
| **Report viewer** | `/protected/pages/stimulsoftJSON/...` | print-style page with Print/Save/zoom | each report's result, in **another new tab** |
| **Analytics** | `/innalytics/frontoffice` | its own icon bar, opens in a new tab | dashboards / charts |

So reports are **not in the main app at all**. The menu item "Reports" is just a door to a
separate site.

---

## 2 · The main menu tree

The drawer has **6 groups that fold open** plus a few one-click items. Only one group is open
at a time (accordion).

```
☰ MAIN MENU
│
├── Stay View ........................ /unity/stayview             room × date board (01)
├── Reservations ..................... /unity/reservations         Reservations · Arrivals · Departures · In-house (10–14)
│
├── ① Rates & Availability
│     ├── Rates ...................... /unity/ratewizard/ratesinventory   Inventory · Rates · Min/Max Nights · Stopsells · COA · COD (06)
│     ├── Packages & Promotions ...... /unity/packages             (16)
│     └── Rate Threshold ............. not opened (edits numbers)
│
├── ② Distribution
│     ├── Connectivity (NEW) ......... /unity/distribution/b2c     channel cards: Metasearch · GDS · OTA (17)
│     ├── Auto Stopsell .............. not opened (toggles)
│     ├── Channel Logs ............... /unity/channellogs          (18)
│     ├── Channel Mapping Wizard ..... not opened (wizard)
│     └── Guest Message .............. /unity/guestmessage         OTA chat inbox (19)
│
├── ③ Guest
│     ├── Guest Database ............. /unity/guestdatabase        (20)
│     ├── Front Desk Operations ...... /unity/unsettledfolios      unsettled folios (21)
│     └── Lost and Found ............. /unity/lostfound            (21)
│
├── ④ Cashiering
│     ├── Cashiering Center .......... /unity/cashieringcenter     city ledger (22)
│     ├── Cash Drawer ................ not opened
│     ├── Travel Agent Database ...... /unity/travelagent          (23)
│     ├── Business Source ............ /unity/businesssource       (23)
│     ├── Sales Person Database ...... /unity/salesperson          (23)
│     ├── Company Database ........... /unity/company              (23)
│     ├── Expense Voucher ............ /unity/expensevoucher       list + detail split (23)
│     ├── POS ........................ not opened (order entry)
│     └── Exchange Rate .............. not opened
│
├── ⑤ Housekeeping
│     ├── House Status ............... /unity/housestatus          inline Dirty/Clean dropdowns (24)
│     ├── Maintenance Block .......... /unity/maintenanceblock     (24)
│     └── Work Order/Task ............ /unity/workorder            (24)
│
├── ⑥ Night Audit
│     ├── Run Night Audit ............ not opened (runs the day-end)
│     ├── Night Audit Log ............ side panel "Audit Trail" (25)
│     └── Insert Transaction ......... not opened (posts money)
│
├── Dynamic Pricing Tool ............. not opened
├── ─────────────
├── Net Locks ........................ shows a toast only (26)
├── Reports ↗ ........................ opens the CLASSIC REPORTS site in a new tab (28)
└── Exported Reports ................. side panel, list of queued exports (P90)
```

**Top bar, outside the menu:**

```
⊕ add reservation · ▦ · 📅 · $ (quick actions: not opened, they start bookings/postings)
⋮⋮⋮ Quick Menu ... Dashboard (96a) · Guest Statistics · Guest Portal · User Activity · Night Audit
                   Analytics ↗ (96b) · Dynamic Pricing Tool · Reputation Management · Connectivity   (95c)
🔔  System Alerts ... e.g. "unmapped rate plan" from Booking.com (95a)
📣  What's new ...... release notes with 3-face feedback (95b)
👤  User menu ....... Account Settings · Booking Engine · Configuration · Marketplace · Know Your Plan ·
                      Security Advisory · YCS University · Help Yourself · Logout (95d)
```

---

## 3 · The reports site (separate)

```
REPORTS (new tab, classic screen)
│ Search box · ★ favourites filter
│
├── Reservation Report (8) ... Arrival List · Cancelled · Country Wise Statistics · Departure List ·
│                               No Show · Release Reservation List · Reservation Activity · Void Reservation
├── Front Office Report (12) . Guest Checked In / Out · Guest List · Guest Message · Inclusion ·
│                               Inventory By Room Type · Invoice Breakdown · Night Audit · Pickup Dropoff ·
│                               Room Availability · Room Status · Task List
├── Back Office Report (39) .. Advance Deposit Ledger · Ageing Debtors (Detail/Summary) · Cashier Sales ·
│                               City Ledger (Detail/Summary) · Complimentary Room · Credit Card Process ·
│                               Daily Extra Charge · Daily Receipt (Detail/Summary) · Daily Refund ·
│                               Daily Revenue · Detail Discount · Detail Revenue · Expense Voucher ·
│                               Folio List · GST-India · Guest Ledger · House Status · Housekeeping Summary ·
│                               Luxury Tax · Maintenance Block · Manager Report · Meal Plan · Meal Planner ·
│                               Owner Statement · Police Inquiry List · Rate Card · Revenue By Rate Type ·
│                               Revenue By Room Type · Room Type Wise Daily Room Revenue · Transaction Detail ·
│                               TA Commission (Detail/Summary) · Weekly Manager · Weekly Meal Plan ·
│                               Work Order List · High Balance Guest
├── Audit Report (5) ......... Audit Trails (max 15 days) · IP Report · Void Charge · Void Payment · Void Transaction
├── Statistical Report (19) .. Business Analysis · Contribution Analysis · GST Monthly Tax ·
│                               Country-wise Pax · Revenue By Income Stream · Monthly Room Tax ·
│                               Monthly Statistics · Monthly Summary · Room Sale Statistics · Room Statistics ·
│                               Rooms On Books · Yearly Statistics · Booking Source Wise · Channelwise Bookings ·
│                               Mobile/Desktop Wise · OTA Wise Monthly · Performance Analysis ·
│                               Revenue Analysis · Source-wise Revenue Summary
└── Graphs and Charts (5) .... Monthly Occupancy · Monthly Revenue · Payment Summary ·
                                Revenue By Rate Type Summary · Statistics By Room Type

Each report:  [filter form] → [Report] opens the result in a new tab
                           → [Export] downloads a file
              + "Help Guide" underneath: purpose, how to cross-check, every column explained
```

---

## 4 · The pattern that repeats (one page shape)

| Piece | Where | Same on |
|---|---|---|
| Page title | top-left of the card | every page |
| Actions | top-right, always in the order **Add → Export → Audit Trail → Search** | every list |
| Tabs with count badges | under the title | Reservations, Packages |
| Data table | grey header, checkbox column, **⋮ row menu** at the far right | every database list |
| Search / filters | **right-side panel** that slides in | Channel Logs, Work Order, Reservations |
| Empty state | grey drawing of an inbox + "No Data" | every empty list |
| Side panels instead of pages | Night Audit Log, Exported Reports, Search | — |

---

## 5 · Status: done and pending

| Area | Status | Screenshots |
|---|---|---|
| Every view-only menu page (23) | ✅ done | 01–26 |
| Reports, 1–30 Nov 2026 | ✅ ~80 with output | R01–R88 |
| Reports that needed one more filter (5) | ✅ re-run | P25, P33, P59, P65, P78 |
| Reports with no output, no message (4): Inclusion, Booking Source Wise, Source-wise Revenue, Owner Statement | ⚪ nothing to capture | R13, R77, R83, P47 |
| Export-only reports (4): GST-India, Room Type Wise Daily Revenue, Transaction Detail, Rooms On Books | ⏳ **pending**: needs the owner's yes to download | R38, R52, R53, R75 |
| Audit Trails | ✅ 1–15 Nov only (15-day limit) | R60 |
| Dashboard, Analytics, top-bar menus, Exported Reports | ✅ done | 95a–d, 96a–b, P90 |
| Pages that edit numbers (9): Rates*, Rate Threshold, Auto Stopsell, Channel Mapping Wizard, Cash Drawer, POS, Exchange Rate, Run Night Audit, Insert Transaction, Dynamic Pricing | ⛔ not opened by the owner's rule (*Rates opened once by accident, nothing changed) | 06 |
| Scrolled-down parts of long lists (Guest DB, Travel Agents, Business Source, House Status) | ⏳ **pending** (only more rows of the same tables) | — |
| Quick Menu pages: Guest Statistics, Guest Portal, User Activity, Reputation Management | ⏳ **pending**, view-only, not yet opened | — |
| Configuration (user menu → Go to Configuration) | ⏳ **pending**: the settings area was not walked | — |
| Hotel data changed | ✅ none; StayView identical at start, middle, end | 01, 36, 97 |
