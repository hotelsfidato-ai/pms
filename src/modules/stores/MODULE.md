# Store

What the property keeps on its shelves — rice, gas, linen, soap — and where
each of it went.

**Folder name:** `stores` — the same word in all three places:

```
src/modules/stores/          the screens, their data calls, their tests
api/src/modules/stores/      the server's routes for this service
db/tests/modules/stores.sql  NEW database checks only — db/tests/suite.sql is frozen history
```

Before your first edit: `npm run claim -- stores "what you are doing"` in your
copy, then read `docs/briefs/stores.md`, this file, this folder's `DEFECTS.md`
and `CHANGELOG.md`. Written 15 September 2026 from the code at `880a5b6`;
permissions brought up to date 16 September (STO-1).

"Inventory" in this system means rooms and prices — that is the `inventory`
service. The shelves are the **Store**, and stock. Since 16 September the
Store's menu entry sits in the section **Store and equipment**, and it has its
own grant, `stock` (`docs/STOCK-AND-EQUIPMENT-PLAN.md`).

---

## What it is

The store keeper adds the things the hotel keeps, each with the unit it is
counted in. Every delivery is a **receipt** with what it cost; stock given to
the kitchen or a floor is an **issue**; spoiled stock is **wastage**; a
counted correction is an **adjustment**; stock sent back is a **return**. The
screen shows what is on hand and what it is worth, and each item's history. A
wrong entry is never edited — it is **reversed** by a row that points at it,
and both stay. A list can be imported from a file.

---

## Screens

| Menu name | Address (`routes.tsx`) | Page file | Working menus (`nav.ts`) |
|---|---|---|---|
| Store | `/h/:code/stores` | `pages/Stores.tsx` | housekeeping, stores |
| Inventory | `/h/:code/inventory` (`?tab=restaurant`, `&part=recipes`) | `pages/Inventory.tsx`: Bar (`BarStock.tsx`), Restaurant (`KitchenStock.tsx`) | stores |
| Kitchen stock (Restaurant menu, after Kitchen) | `/pos/:code/kitchen-stock` | `pages/KitchenStock.tsx` (the Restaurant tab's two parts) | kitchen_manager, chef (`canSee`: only they, D27-378) |

- **Inventory, Restaurant** (D27-373, D27-374, release 16): **Today's sheet** -
  the kitchen store's day per item (Opening, Received, Moved in, Moved out,
  Used by KOTs, Wastage, Corrected, Closing - which adds them up - Counted,
  Difference), below zero in red, the day's wastage with its reasons, the
  closing count typed into it; the kitchen store picked here when none is
  marked, or **Change**. **Recipes** - the dishes with no recipe listed first;
  every food dish (not a bar or alcohol section), each size, each side and each
  numbered add-on, with **Edit** for the keepers. The keepers (owner, Admin, GM,
  Inventory Manager) write; whoever sees the Store reads.

- The entry needs the `stock` grant (`resource: "stock"`, no `canSee`), and
  the route is guarded by `RequireAccess` with the same resource (STO-1).
  Reception, the till and the revenue manager hold none: no entry, and the
  address says "This page is not part of your role".
- **Who sees what on the page** (`can(role, …, "stock")`):
  `create` — **Receive · Issue · More** on each item (More: Waste, Return to
  supplier, History), Import, and **Add an item**, the page's one primary
  action;
  `edit` — also **Correct the count** in More, and Undo in History;
  view only (housekeeping, chef, accountant, viewer) — one sentence, *"You can
  see the store. Receiving, issuing and adding items is for the Inventory
  Manager, hotel manager or GM."*, a History button, and no change buttons (the
  owner's choice, 16 September). Without `edit`, History says who may undo
  instead of offering it.
- **The item card** (STO-3): the name on its own line, then On hand and Worth,
  then the buttons; the buttons join the name's row only from `xl`. On a phone
  Receive and Issue drop their arrows so the three fit one row at 360px.
- **Undo asks first** (STO-6) — "Undo this delivery of 3 cylinder? It cannot be
  taken back …" — and an undo row reads "Undo of a delivery".
- **The list and History draw four states** (STO-2): offline, did not load (Try
  again), empty, full — and a failed refresh keeps the last list, marked "Not up
  to date".
- **Add an item** starts "Where it belongs" on nothing chosen (STO-10).
- **Per store** (106, the owner's answers of 17 September): a **Store** picker
  under the heading — All stores, then the Main, Kitchen and Bar store in the
  owner's order, then any added later. On "All stores" each card shows the
  total and a line **"Main 30 · Kitchen 8 · Bar -"**; one store shows "In
  Kitchen store" and only what is there. Every dialog asks **Which store**,
  starting on the picked store, else the Main store; a receipt is offered only
  stores switched on.
- **Move to another store** in More (`create`): From (a store holding some,
  starting as above), To (a store switched on, chosen each time), how many.
  History shows a move, and its undo, as **one line** naming both stores; its
  undo asks first and takes both halves back.
- **Levels per store** (D25-12, D25-13, 25 September): each card says "Warn at
  Main 20 · Kitchen 10" (only the stores with one), or "No level set"; one store
  picked says "Warn at 10 kg" or "No level in Kitchen store". **Set levels** in
  More (`edit`) is one box per store, blank for none. "Add an item" asks
  "Warn me below, in the Main store" only of `edit` people - the kitchen
  manager adds without one.
- **The below-level list** (D25-14) replaces the old one-figure warning at the
  top: "Basmati rice - Kitchen store: 6 kg, level 10", one line per item and
  store at or below its level ("none" where the store holds none). It only
  shows; buying is Purchasing's screen.
- **Count a store** (D25-15..17, `edit`) replaces the list with the count
  sheet for one store: every item, and an "- empty" line for a cylinder item.
  **Print the sheet** prints item, unit and an empty box - no book figure. On
  screen a line shows "Book 8 kg · 1 fewer" only once a count is typed, and a
  "Why, if known" box when it differs. **Save the count** writes one
  correction per difference, as whoever saves it, "Count of Kitchen store -
  <why>"; a blank line is not sent. If a counted line's book moved since the
  sheet opened, the save is refused whole, naming it, and that line takes the
  new book with its count cleared. No lock.
- **Cylinders** (D25-18, D25-19): an item counted in "cylinder(s)" shows
  **Full** and **Empty**, and a line "On deposit 5 · ₹1,700 each · ₹8,500 held ·
  2 in use at the kitchen" (dashes until typed; when the stores hold more than
  is on deposit it says so rather than a minus). Issue asks "Empties back from
  the kitchen", Receive "Empties the supplier took back" - required, 0 an
  answer. **Set levels and deposit** in More holds the two deposit figures.
  History reads "Empties back from the kitchen", "Empties to the supplier",
  "Empties counted", and an undo of one "Undo of a record of empties".
- **No long dash** in anything the page shows (D17-48, D17-60): " - " inside a
  sentence, "-" where nothing is held or nothing is set. `stores.test.tsx`
  fails on one.
- The `stores` role — **the Inventory Manager** since 16 September, key
  unchanged — lands on the Store after sign-in: it is the first entry
  of their working menu, and they have no Dashboard (`workingHomeFor`,
  `navigation.ts`; pinned in `navigation.test.ts` — `["Store", "Notifications"]`).
- No `flows/`; the page carries its own dialogs.
- **Like the Calendar (D27-238; the owner's answers D27-242, 2 October):**
  - **Shelf | Days**, a pair like Rooms and Calendar: `/h/:code/stores` and
    `/h/:code/stores/days` (`pages/StoreDays.tsx`), one menu entry, the same
    guard. The place picked and the tile live in the address (`?store=`,
    `?tile=`), so switching keeps both.
  - **Eight tiles, ten since D27-383 (Expired, Expiring soon, below)** (`components/StoreTiles.tsx`, rules in `lib/tiles.ts`, one
    definition for both views): Below level · Run out (had some, holds none) ·
    Received / Issued / Wasted today (waste and breakage) · Awaiting delivery
    (Purchasing's door) · Not valued (held, no cost) · Not counted in 30 days
    (held where it was never counted, or 30+ days ago). Warm when there is a job
    (Below, Run out, Not valued, Not counted); a tap filters, a second clears.
    **Below level replaces the yellow list** (Q2): the card says
    "Kitchen store: 6 kg, level 10".
  - **Days**: items x 14 business days ending today (opens scrolled to today),
    grouped by category with count pills; today navy, weekends grey; a cell is
    +in over -out in the item's unit, blank when nothing moved (Q1); with "All
    stores" a move between places is left out. Footer per day: Received,
    Issued, Wasted (waste only) in rupees at the running average, and Occupied
    rooms (reports' `dailyFigures`). A tap on today's cell offers Receive or
    Issue. **Group by Outlet**: issued rupees to each outlet over what it sold
    before GST, and the food cost % - sales and % are a dash for a role that
    may not read reports (Q4).
  - **The supplier's bill, photographed** (the owner, 5 December): Receive
    takes an optional **Photo of the bill** (camera or file), sent once the
    delivery is recorded; History shows **Photo of the bill** under a
    delivery that has one, **Add the bill's photo** (`create`) or **No photo**
    under one that has none. One door for both kinds of delivery,
    `POST/GET /stores/deliveries/:id/photo` (`:id` a receipt, or a received
    purchase order - Purchasing's order page uses the same door and
    `components/DeliveryPhoto.tsx`, lent through `index.ts`). An `attachments`
    row (077), the newest shown, none deleted. No migration.
  - **Receive** asks the cost BEFORE GST, then the bill's GST: rate (0, 5, 18,
    40 offered; 12 and 28 typed for old bills), the amount filled from it and
    changeable, Claimable yes/no - all three or none (Q6) - and Use by.
    **Issue** asks a Department, free text, optional (Q8).
  - **Crockery and cutlery** (Q10): a tick on Add an item. It may be moved
    into use at a restaurant, bar or kitchen place (Places and suppliers; none
    created here), has a par there (Set levels), is counted there (Count a
    store lists those places, crockery only), and More -> **Broken** asks where
    and who (a person rostered here, or Not known).
  - **Expiry** (D27-383 item 11, 7 November; migration 264): two more tiles, first, **Expired** and
    **Expiring soon** (ten tiles, five a row). What is left of each delivery is worked out per item and
    store by `api/src/modules/stores/expiry.ts` (`lotsLeft`: first expiring first out, a move carries
    the use-by, an undo puts back what it took, below nothing is owed; no use-by is never listed) and
    sent as each item's `expiry`; the card lists them, an expired one red with an **Expired** pill. On
    either tile, **Change the warning** (the owner, an Admin or the GM: `mayChange`) sets `hotels.expiry_warn_days` (7, 1 to 90) through
    `PUT /:code/stores/expiry-warning`. The bell tells whoever may correct a count (core
    `notifications.ts`, through this door's `expiryAlerts`). "Today" is the property's calendar day.
  - **Reports** (D27-240): a menu of the nine stock and equipment reports at
    `/reports/<key>`, for the owner, admin, GM, hotel manager, Inventory
    Manager, accountant and viewer: `STOCK_REPORT_LINKS` and
    `mayReadStockReports` from `@/modules/reports` (the reports lane, 2 Oct;
    the copy in `lib/reports.ts` went); pinned by `storeDays.test.tsx`.

- **The store's paperwork** (release 43, migrations 319-320; `CHANGELOG.md` 2026-12-11): a **Paperwork** menu beside
  Shelf and Days opens the **Day book** (`/stores/book`), a **Supplier bill** (`/stores/bill`, Purchasing's routes),
  an **Issue / Move / Waste note** (`/stores/note/:kind`, `?ask=` issues an ask), any document on paper with Print,
  Undo, Return and Issue (`/stores/doc/:id`), **Asks** and who may ask (`/stores/asks`), the **Reorder sheet**
  (`/stores/reorder`) and the **Stock register** with an item's ledger (`/stores/register`, `?item=`). All under
  the Store's address and guard. The many-line editor is `components/DocumentLines.tsx`, here until the owner
  moves it to the kit. Set levels asks "Fill up to" per store (297's `par_level`).

---

## Server endpoints — 12

The code is in `api/src/modules/stores/stores.ts` (moved 15 September); the
door `index.ts` mounts it at `/api/hotels`. There is no module switch for the
store.

```
                                              grant needed (403 otherwise)
GET    /:code/stores                          view     `stores` (Main first) and items: on hand,
                                                       value, and `byStore` — what each store holds;
                                                       `levels` and `lowIn` per store (140); for a
                                                       cylinder item `empties`, `emptiesByStore`, the
                                                       deposit, `depositHeld` and `inUse`
GET    /:code/stores/days?end=YYYY-MM-DD      view     fourteen business days to `end` (today): per item,
                                                       place, day and kind what moved and its value (the
                                                       running average; null if any part has none);
                                                       occupied rooms; `sales` per outlet before GST, or
                                                       null for a role without `report` view (Q4);
                                                       `foodCostBasis` (D27-238, D27-242)
GET    /:code/stores/items/:id/movements      view     one item's history; each row's `store`; a move
                                                       (and its undo) as ONE row with `fromStore`,
                                                       `toStore`; `who` named for the Inventory
                                                       Manager too (STO-4); `reversesKind` (STO-6)
POST   /:code/stores/items                    create   add an item
                                              + edit   if the name is already there (it overwrites),
                                                       or with a level (the Main store's, D25-12/13)
PATCH  /:code/stores/items/:id                edit     levels per store (null clears one) and, for a
                                                       cylinder item, the two deposit figures (140)
POST   /:code/stores/items/:id/barcodes       edit     put a barcode on an item (305): digits, letters and
                                                       "-", "/", "." (Code 128; 340, D14-30 BC-1), 1 to 64,
                                                       at least one digit or letter; refused if any item
                                                       here has it. Taken off by its code, URL-encoded
DELETE /:code/stores/items/:id/barcodes/:barcode edit  take one off. GET /:code/stores carries each
                                                       item's `barcodes` (code, addedBy, addedAt)
POST   /:code/stores/movements                create   receipt · issue · wastage · return
                                              edit     adjustment
                                                       `locationId` REQUIRED — a store at this
                                                       property; nothing received into a switched-off
                                                       one; an out-movement checks THAT store's on hand
                                                       A cylinder item's issue needs `emptiesBack`, its
                                                       receipt `emptiesTaken` (no more than that
                                                       store's empties), each written as its own row
PUT    /:code/stores/expiry-warning           owner, admin, GM  days before a use-by that a delivery is flagged,
                                                       1 to 90 (D27-383 item 11, migration 264)
POST   /:code/stores/counts                   edit     the count sheet: one adjustment per difference,
                                                       "Count of <store>"; refused whole if a line's
                                                       `book` is no longer the store's (D25-15)
POST   /:code/stores/transfers                create   move from one store to another (106): both
                                                       halves in one statement, via app.transfer_stock
POST   /:code/stores/movements/:id/reverse    edit     undo one movement with its own row, in its own
                                                       store — both halves of a move; refused (409) if
                                                       any store would be left below zero (STO-11)
POST   /:code/stores/import                   create   items from a file; a row that changes
                                                       an existing item needs edit, or is rejected;
                                                       "Warn below" is the Main store's level, and
                                                       needs edit too
```

**The store's documents** (release 43; `documents.ts`, migrations 319, 320). A document's movements carry its
`document_id`, set by a trigger from the transaction's `app.stock_document` (`asDocument`); a movement that is a
line of a document is refused by the single undo above.

```
GET    /:code/stores/documents/:id            view, or may ask   one document: its lines, moves, returns, notes
POST   /:code/stores/notes                    create   an issue, move or waste note, many lines; askId issues an ask
POST   /:code/stores/documents/:id/undo       edit     a note, whole, with a reason (STO-11's check)
GET    /:code/stores/asks[?all=1]             view, or may ask   asks, each line asked, issued, pending
POST   /:code/stores/asks                     app.may_ask_store (320)   an ask, from a store or a department
POST   /:code/stores/asks/:id/close           edit, or who asked   closed with a reason
GET    /:code/stores/askers                   view     who may ask, per role
PUT    /:code/stores/askers/:role             owner, admin
GET    /:code/stores/register?from&to&store   view     the stock register, running average values
GET    /:code/stores/items/:id/ledger?from&to&store  view   one item's movements and balance
GET    /:code/stores/day-book?from&to         view     every document and single movement, and the totals
```

**The kitchen's stock** (D27-373, D27-374; `kitchenSheet.ts`, migration 251).
Under `/kitchen-stock/`, not `/kitchen/`: the till's `/:code/kitchen/*` gates
(POS switched on, reception) would have applied to it.

```
GET    /:code/kitchen-stock/sheet?date=       STOCK view   the kitchen store's day per item; the day's
                                                           wastage with notes; `stores` it may be marked
POST   /:code/kitchen-stock/count             KITCHEN_KEEPERS  the closing count (saveCount)
PUT    /:code/kitchen-stock/store             KITCHEN_KEEPERS  which store is the kitchen's (never the bar's)
GET    /:code/kitchen-stock/recipes           STOCK view   dishes, sizes, sides, add-ons, their lines;
                                                           the dishes with none
PUT    /:code/kitchen-stock/recipes           KITCHEN_KEEPERS  one owner's lines, all replaced; none clears
```

`KITCHEN_KEEPERS` (`stockGrants.ts`) is the owner, an Admin, the GM and the
Inventory Manager. Every KOT takes a recipe off the kitchen store through
migration 251's trigger `pos_order_lines_take_from_kitchen`, never through
this service's code; struck once sent, it rewrites the issue as wastage.

**Names in a history** come through `staff` as before, and for the Inventory
Manager through `app.colleague_name` (096) as well — the owner's answer to
STO-4. Anybody else keeps today's view (their own name; the GM and the owner
see all through `staff`).

Every endpoint has a caller in `data/stores.ts`.

**Who may is `api/src/modules/stores/stockGrants.ts`** — a COPY of
`grantsFor(role, "stock")` in `src/lib/permissions.ts` (the owner's table, the
master's file). `api/test/modules/stores/stockGrants.test.ts` fails the moment
the two differ, and tries every act as every assignable role. A change to who
may do what is the owner's; the master makes it in `permissions.ts`, and this
copy follows in the same commit. Each route asks before its first write.

---

## Data

```
data/stores.ts   getStore (stores and items), getStockHistory, addStockItem,
                 recordStockMovement (a locationId), moveStock,
                 reverseStockMovement, importStockItems. The reads throw
                 (STO-2). The import report type comes from the core
                 (@/data/repositories/importReport).
```

---

## Database

```
stock_items, stock_movements          069_stores.sql
  on hand is derived, never stored     app.stock_on_hand(item) sums the movements
  value is a weighted average          app.stock_unit_cost(item), from receipts only
  movements are append-only            trigger stock_movements_append_only (app.forbid_mutation)
  a reversal is a new row              app.reverse_stock_movement — once per movement
  quantity is signed by kind           check constraint stock_movements_sign_matches_kind
  one property cannot move another's   composite key on (hotel_id, item_id), added only if absent
  where an issue went                  to_outlet → pos_outlets; null for housekeeping and the like
  audit trigger on both tables         076_approvals.sql

stock per store, moves between stores 112_stock_held_per_store.sql
  every movement names its store       location_id, NOT NULL; checked to be a `store` at the
                                       movement's property (trigger stock_movements_place). A
                                       writer that names none gets the Main store (D17-2's rule)
  the Main store                       app.main_store(hotel): named "Main store", else the oldest
  on hand per store                    app.stock_on_hand(item, store); the total is unchanged
  a move is two halves                 kind 'transfer', one out + one in sharing transfer_id,
                                       written by app.transfer_stock in ONE statement
  neither half alone                   statement-level trigger stock_movements_transfer_whole:
                                       a move, or its undo, whole or refused. NOT deferred — a
                                       deferred check blocks ALTER TABLE in the same transaction
  undo per store, a move as a whole    app.reverse_stock_movement, replaced: in the row's store,
                                       both halves of a move in one statement
  stock recorded before                back-filled into the Main store (D17-2), with the append-
                                       only and staff-scope guards lifted for that one statement
```

GST, expiry, department, breakage,  180_store_days_gst_and_crockery.sql (written as 183; renumbered at merge)
crockery, the count's record,        stock_movements.gst_rate, gst_amount, gst_claimable: a delivery's, all three
the running average                    or none; expires_on (a delivery's); department (an issue's, free text);
                                       broken_by (a breakage's; null = not known); kind 'breakage' (out,
                                       crockery only - trigger)
                                     purchase_request_lines: the same GST three and expires_on, at delivery
                                     stock_items.crockery: may be at a restaurant, bar or kitchen place too
                                       (112's place trigger replaced, for stock_levels and count lines too)
                                     stock_count_lines: every counted line, matched or not, append-only;
                                       "last counted" is its latest per item and place
                                     hotels.food_cost_basis: 'before_gst' everywhere (Q5); null shows a dash
                                     app.stock_movement_costs(item): THE running-average walk - each movement's
                                       value per unit at its moment, and the average after it. A priced
                                       delivery moves it by what is held then; an unpriced one leaves it;
                                       out-movements leave at it. app.stock_unit_cost reads it (same name)

levels, count, cylinders             140_store_levels_counts_and_cylinders.sql
  a level per item per store           stock_levels (unique item + store; composite key to the item;
                                       112's store check; no DELETE for the app); NULL or no row is no
                                       level. Every item's old reorder_level moved to its Main store
                                       (D25-12) and the column was emptied - nothing reads it now
  cylinders                            app.counted_in_cylinders(unit): "cylinder" or "cylinders"
  empties                              stock_movements.empty: a receipt (back from the kitchen), a
                                       return (to the supplier) or an adjustment (counted), never a
                                       cost; only on a cylinder item (trigger)
  on hand is full only                 app.stock_on_hand (both) leave empties out;
                                       app.stock_empties(item, store default null) counts them
  an undo keeps an empty empty         app.reverse_stock_movement copies `empty` (same signature)
  the deposit                          stock_items.cylinders_on_deposit, deposit_per_cylinder: typed,
                                       NULL until typed
  the count                            nothing new: each difference is an `adjustment`

barcodes                             305_store_item_barcodes.sql
  one code, one item, per property     stock_item_barcodes, unique (hotel_id, code); composite key to the
                                       item; code ^[A-Za-z0-9./-]{1,64}$ with a digit or letter (340,
                                       BC-1), as the scanner gives it; added_by,
                                       added_at; the app inserts and deletes, never updates; a test hotel
                                       copies them (setup, as stock_levels)

Value stays per item (S4): a store's worth is the item's average cost times
what that store holds.

Deliberately absent (069's header): no price on an item — a delivery has a
price; no supplier table yet.

`suppliers` and `locations` (094, the master's Phase 0) are shared with
Equipment and Purchasing: use them, never a copy, and never change those
tables from here.

**A new migration takes the next number after cp6's highest when the file is
written** (`docs/briefs/README.md`), is referred to by what it does rather
than its number, and the master renumbers at merge if two lanes took the same
one. Never edit 046, 069 or 094.

---

## Front door

`src/modules/stores/index.ts` exports nothing yet (`export {};`). No other
service imports this one. The server's door, `api/src/modules/stores/index.ts`,
exports `mounts`; `receiveIntoStore` and `mayDeliverInto` for Purchasing's
delivery (116); and `deliveryFactsProblem` (D27-238), the one check of a
delivery's GST and expiry, which Purchasing asks before its first write.

---

## Leans on

Since D27-238 the server reads three other doors, read only:
- **purchasing**: `awaitingDelivery` - lines on orders sent and not delivered
  (the Awaiting delivery tile, and the reorder sheet's On order); `awaitingOrder` -
  lines of requests waiting for approval, sent back or ready to order (Purchasing's
  `stateOf`), not yet ordered, refused or cancelled: each item's `requested` by
  store, the reorder sheet's **Asked for**, taken off its suggestion (14 December).
- **pos**: `outletSales` - each outlet's settled sales per day before GST, room
  and function bills included (the Outlet grouping).
- **reports**: `dailyFigures` - rooms occupied per day, the one definition.

- **pos**, at the database only: `stock_movements.to_outlet` references
  `pos_outlets` — where an issue went, when it went to a till outlet (069).
  Since 24 September (D22-20) every issue says where it went: `GET
  /stores` lists the hotel's active outlets, and where there is one the
  Issue dialog will not record until the person picks an outlet or "Not an
  outlet" (sent as `outletId: null`). The server refuses an issue that
  does not say, another property's outlet, and an outlet on anything but an
  issue.

---

## Rules that bind it

- **No default prices** (`HANDOVER.md` § 5). An item has no price; the cost
  lives on the receipt, and an item nobody has received is worth a dash, not
  zero (`069_stores.sql`; `stores.ts` header). A reorder level left empty
  means nobody asked to be warned — not zero (069).
- **Nothing is edited.** On hand is summed from the movements every time; a
  wrong movement is reversed by its own row (069; `stores.ts` header).
- **A new hotel-scoped table carries the composite key from the start** — the
  database refuses a movement at one property against another's item, rather
  than accepting it and letting row security hide it (MEMORY 161). Such a
  constraint is added only if absent, never dropped and re-added (MEMORY 162).
- **Working menus**, owner's lists of 15 September (`HANDOVER.md` § 3.2):
  housekeeping — Housekeeping, Work orders, Store; stores — Store. No
  Dashboard for housekeeping or stores: it carries revenue (`navigation.ts`,
  "THE MENU EACH PERSON WORKS FROM").
- **Offline, a store write is refused.** No store path is listed in
  `src/lib/offline.ts`, and anything unlisted is refused rather than queued.
- **The role**, the Inventory Manager: "Stock and equipment. Approves
  equipment leaving the store; raises purchases." (`ROLE_DESCRIPTIONS.stores`,
  `src/lib/permissions.ts`). That approval is the equipment chat's and the
  master's; **stock going out needs no approval (S12) — do not add one.** No
  purchase can be raised today — see Open items. A store keeper once signed in as a viewer
  because two role lists disagreed; 078 made `app.assignable_roles()` the one
  list (MEMORY 184).
- **Every list draws four states**; **a new dialog declares its main action**
  (`HANDOVER.md` § 6, § 3.1).
- **Inside `withSession`, a refusal is a commit** (MEMORY 243). Checked in
  `stores.ts` on 16 September while adding STO-1's guards: every refusal in
  the six routes — the grant, a missing item, a shelf that would go below zero,
  an import's bad rows — comes before the route's first write, and
  `stockGrants.test.ts` counts that a refused role left nothing.

No Start here card and no glossary line names anything in this service.

---

## Open items

From `PENDING.md` and `PROGRESS.md`, as of 15 September:

- **Purchase and expense approvals — wanted or not?** The approvals engine
  (076) allows the kinds `purchase`, `cash_expense` and `stock_adjustment`,
  and nothing anywhere can raise one (PENDING § 4; MEMORY 222). The owner's
  decision is needed first: build the path, or delete the engine
  (PROGRESS "Still needing a person" 12).
- **The kitchen manager's menu has no Store** — approved as listed, one
  search away; worth asking the owner (PENDING § 5a).
- Found while writing this brief (15 September):
  - ~~No server test covers the store.~~ Since 16 September
    `api/test/modules/stores/stockGrants.test.ts` covers who may do what
    (STO-1). The ledger's own rules are still checked only in
    `db/tests/suite.sql`'s `store` group.
  - ~~An issue cannot say which outlet it went to from the screen.~~ It
    must, since 24 September (D22-20; the owner: "must choose each time").
- Left by the Store's second part (25 September), each small, none decided:
  - **A delivery through Purchasing does not ask for empties.**
    `receiveIntoStore` (116's door) writes the full cylinders only; D25-18
    asks every delivery how many empties the supplier took. Purchasing's
    screen is not this lane's - a request below.
  - **Undoing an issue does not undo the empties that came back with it.**
    They are two rows; each is undone on its own line in History.
  - **Empties cannot be moved between stores**: they sit in the store the
    full cylinder was issued from. The count sheet corrects them.
  - ~~No "last counted" date per store~~ - since D27-242 every counted line is
    kept (`stock_count_lines`), the card says when, and the bell reminds
    whoever corrects counts of a place holding crockery not counted for 30
    business days.
- Left by the Calendar look (2 October, D27-242):
  - **The import has no crockery column**; the tick is set on Add an item or
    by `PATCH /items/:id` (`crockery`). Not asked for.
  - **The Days view walks every item's history** (`app.stock_movement_costs`
    per item, per read). ponytail: fine for a hotel's few hundred items; keep
    a running total per movement if it ever reads slowly.

---

## Gates

```
web       npx tsc -b                     clean
          npx vitest run                 all pass (includes src/test/boundaries.test.ts)
server    cd api && npx tsc --noEmit     clean
          cd api && npm test             a scratch database; never `npx vitest run`
                                         inside api/ (MEMORY 196, 221, 264)
          cd api && npm run strip-check  the server's loader can parse every file (MEMORY 209)
database  db/tests/run.sh                a scratch database, dropped after
```

The guard this folder must respect: `src/test/boundaries.test.ts` — another
service reaches this one only through `index.ts`, and this one reaches others
only through theirs.

Where the checks are today: `db/tests/suite.sql` group `store` — on hand,
weighted value, reversal, and the cross-property refusal (frozen; new checks
go in `db/tests/modules/stores.sql`, created 17 September for 106);
`src/components/app/navigation.test.ts` pins the store roles' menus.

```
api/test/modules/stores/stockGrants.test.ts   who may do what, every act × every role (STO-1)
api/test/modules/stores/historyNames.test.ts  names in a history; what an undo undid (STO-4, 6)
api/test/modules/stores/undoBelowZero.test.ts an undo may not leave less than nothing (STO-11), per store
api/test/modules/stores/stockPerStore.test.ts the stores, per-store on hand, moves (106)
db/tests/modules/stores.sql                   106 in the database: the store check, per-store on
                                              hand, a move's two halves, undoing a move
src/modules/stores/stores.test.tsx            the page: four states, More, look-only,
                                              undo asks first, a category must be chosen
src/modules/stores/data/stores.test.ts        a failed read throws, never answers empty (STO-2)
api/test/modules/stores/levelsCountsCylinders.test.ts  levels, the below list, the count, cylinders (140)
```

⚠ `stores.test.tsx` shares one query cache across the file (App.tsx's): its
first test is the only one that meets a store never loaded, and it loads the
items the rest read. A failure in that first test makes the others fail for
its reason — read the first failure first.

---

## Requests from other services

None yet. To ask for a change here, add a line below — date, your service,
what you need and why — and leave the change to whoever holds this
service's claim.

## Requests from this service to the master

- **29 October · the kitchen's stock (D27-373, D27-374).** (1) `api/src/roleGate.ts`:
  the five `/kitchen-stock/` routes are listed beside the bar's, as
  `own("stores/stockGrants.ts: …")` - added in this branch, for the master to
  review at merge. (2) **Kitchen stock in the kitchen manager's and the chef's
  menus** (the owner's D27-378, the owner allowed the navigation files for it):
  the entry is in this service's `nav.ts`; their pinned menus are updated in
  `src/components/app/navigation.test.ts` and `spaces.test.tsx`, with a
  `mayReach` check beside Bar stock's - for the master to review at merge.
- **25 September · the role gate** (`api/src/roleGate.ts`, shared): the two
  new writes are listed under `/* stores */` as `own("stores/stockGrants.ts")`
  - `PATCH …/stores/items/:id` and `POST …/stores/counts` - the way the
  night-audit and finance lanes added theirs. Without them the gate refuses
  both for everybody.
- **25 September · Purchasing's delivery and empties (D25-18).** A cylinder
  item delivered against an order should ask how many empties the supplier
  took back. The Store's door could take an `emptiesTaken` beside the
  quantity; Purchasing's screen would ask it. For the purchasing lane, with
  the owner's word on whether it is wanted there.

- **16 September · STO-9 · the shared dialog kit.** Measured at 375px in the
  Store's three dialogs: `DialogContent`'s Close button is **24×24px**, and
  `Input` and `NativeSelect` are **36px tall** with **15px** text (iPhones zoom
  the page when a box under 16px is tapped). All three are in
  `src/components/ui/`, so this is likely every dialog in the system. Asked
  for: 44px targets and 16px text in the kit, once, for everybody. The Store
  does not work around it locally. **Done by the master, 16 September**
  (`645046a`; `src/components/ui/Input.test.tsx`) - `DEFECTS.md` STO-9.
