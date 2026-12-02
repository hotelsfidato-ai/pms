# Yanolja Cloud (eZee Absolute): design language

What the screens look like, the words they use, and why someone with no formal training can
run a hotel on it. Values were read from the live page styles on 2 Dec 2026. Screenshot numbers
are in brackets.

---

## 1 · Visual system

| Token | Value | Used for |
|---|---|---|
| Font | the device's own system font (Apple / Segoe UI) | everything: no brand font, nothing to load |
| Body | 14 px, regular, ink `#222222` | tables, menus |
| Strong ink | `#1E1928` (near-black violet) | primary button fill, dates, prices |
| Muted | `#6B7280` | weekday names, chip labels, hints |
| Page | `#F2F6F9` (pale grey-blue) | behind every card |
| Surface | `#FFFFFF` | cards, top bar (60 px tall) |
| Group band | `#F1F5F9` | room-type rows, table headers |
| Type sizes | 11 · 12 · 14 · 16/500 | only four sizes in the whole app |
| Chip | 32 px tall, fully rounded, white count pill | StayView filters (01) |
| Button | 32 px tall, 6 px corners; primary = dark fill, secondary = outline | Create, Assign Room |
| Status badge | **outline only**, coloured text | Active (green), Cancel (red), Arrived (blue) |
| Booking bar | soft blue = future, grey = past, small channel logo on the left | StayView (01) |
| Weekend | pale blue column tint | StayView, Rates |
| Icons | thin outline line icons, one per menu item | menu (03) |
| Empty state | grey inbox drawing + "No Data" | every empty list |

**Reports use a second, older look:** navy hotel name top-left, dark-red report title
top-right, hairline tables, a "Printed By / Printed On / Page x of y" footer, and blue bar or
pie charts with value labels (R-outputs).

---

## 2 · Language: the words and signals

- **Hotel words, not software words**, where front-desk staff work: Stay View, In-house,
  Arrivals, Departures, House Status, Lost and Found. Accounting words (City Ledger, Folio,
  Business Source) stay in Cashiering and Reports, where the accountant works.
- **One verb per button, always in the same place:** Add Guest / Add Company / Add Task /
  Block Room / Create, then Export → Audit Trail → Search.
- **Few colours, fixed meanings:** green = good / active / clean; red = problem / cancelled /
  dirty / money owed; blue = guest in or booked; grey = past or not set.
- **Counts before lists:** chips "All 17 · Vacant 16 · Dirty 16" and tab badges "In-house 1"
  answer "how many" before anyone opens anything.
- **Who and where on every row:** a channel logo on each booking bar and chat (B =
  Booking.com, go = MakeMyTrip); the room number comes first on housekeeping and task rows.
- **Search slides in from the right** instead of opening a new page, so you never lose your place.
- **Each report explains itself:** a Help Guide under every report says what it is for, which
  other report it must match, and what each column means.
- **Everything leaves a trail:** an Audit Trail button on every master list, and a Night Audit
  log showing the user, the old and new business date, and the IP address.

---

## 3 · Why it is simple enough for untrained staff

1. **One picture of the hotel.** StayView is rooms down the side, dates across, and a guest's
   name on a bar. Anyone who has kept a register book can read it on day one (01).
2. **Six folders, not sixty screens.** The menu has six folding groups plus a few direct
   links. Each group holds 3–9 pages named after the task (03).
3. **Colour does the reading.** Dirty or clean, active or cancelled, money owed in red: all
   understood at a glance (11, 21, 24).
4. **Learn one list, know them all.** Guest, Travel Agent, Company, Business Source and Sales
   Person lists are the same table with the same buttons in the same places (20, 23).
5. **It counts for you.** Chips and badges stop people counting rows (01, 10).
6. **Hard to break by looking.** Lists are read-only until you press a dark Add/Create button
   or a pencil, and Save stays grey until something changes (06).
7. **Built-in teaching.** The Help Guide under each report works as a manual (28).
8. **Safe to hand over.** The audit trails mean a new person can take over without fear of
   hidden changes (25).

---

## 4 · What makes it different, and where it falls short

**Its strengths:**
- The **room × date board** is the home page, with prices and free rooms shown in the same grid.
- **Channel logos on every booking** show at once where each guest came from.
- The **Help Guide under every report** includes how to cross-check it against another report.
- The **Manager Report puts Today / Month-to-date / Year-to-date side by side** on one page.

**Its weaknesses (where Fidato can do better):**
- **Two products glued together:** reports open an older site in a new tab, and each result
  opens in yet another tab. Closing that tab triggers a "leave page?" prompt even when
  nothing was typed.
- **About 88 reports with no shortlist.** A newcomer can't tell which five matter every day
  (Manager Report, Arrivals/Departures, Room Availability, Daily Revenue, Cashier Sales).
- **Hidden requirements:** some reports only say a field is required after you press Report,
  with a small red tip. Four reports silently produce nothing, four can only be downloaded as
  files, and Audit Trails freezes the tab with a pop-up when you pick more than 15 days.
- **Surprising menu items:** Net Locks only shows a toast; Night Audit Log opens over
  whatever page you were on.
- **Dense 12 px numbers** on StayView are hard to read on a phone.
- **Idle lock and logout** during long sessions, with no warning.

**What to take for Fidato:** the count chips; the room × date board with channel logos; the
fixed button order on every list; outline-only status badges; side-panel search; a help note
under each report. **Leave out:** the split into separate sites, the unsorted report list,
and required fields that are only revealed after pressing Report.
