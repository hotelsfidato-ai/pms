import pg from "pg";
import { fileURLToPath } from "node:url";
import { databaseForScript } from "./scriptDatabase.ts";

/* ══════════════════════════════════════════════════════════════════
   THE TRAINING HOTEL (release 27, the owner, 2 December 2026)

   "There needs to be a test hotel with the demo data built in, for
   testing and training." One hotel, code DEMO, "Fidato Training Hotel",
   safe to make on the live server:

   A TEST HOTEL IN EVERY SENSE THE SYSTEM HAS. A test hotel is one whose
   `test_of` is set, and every guard asks exactly that: its figures never
   join the group's, its papers say TEST · NOT VALID and carry no GSTIN,
   nothing is sent from it (sending.ts and the 409 on every outside
   button), and its guests, companies and groups are its own side. It
   copies no real hotel, so it is a test hotel OF ITSELF, `test_of = id`
   (migration 285 says why that is the clean way). Its Reset works as any
   test hotel's; Re-copy is refused.

   THE DEMO, ON TODAY. The 5 Elements demo's fixtures - rooms and rates,
   guests, stays past, in house, arriving and leaving, a group, folios
   with charges and payments, housekeeping - through load-demo's own
   demoSetup and demoTrading, dates moved onto today (demoDate.ts). Then a
   restaurant: the demo's menu and floor, a Bar section sold under alcohol
   (VAT) and Cigarettes ticked for the liquor bill, about thirty dishes and
   drinks, tables at the kitchen, paid bills, a split food-and-liquor bill,
   an NC bill and a voided one. Every name and price is made up; these are
   demo prices for a demo hotel and are never copied to a real one.

   IT NEVER TOUCHES ANOTHER HOTEL.
     no DEMO           makes it, in one transaction
     our DEMO          "already there", and its counts
     our DEMO --refresh   the test hotel's own Reset (app.reset_test_hotel,
                       as the group's owner), then the demo again - its
                       setup stays
     another DEMO      refused: a hotel called DEMO that this script did
                       not make (a real one, or a test copy of one)

   Run, on the server, as the database administrator over the local socket.
   The API's own login "fidato" owns no table and is refused (found on the
   live server, release 27, 2 December):
     cd /opt/fidato/api && sudo -u postgres env HOME=/tmp \
       ADMIN_DATABASE_URL='postgres://postgres@/fidato?host=/var/run/postgresql' \
       node --experimental-strip-types scripts/training-hotel.ts
   Here:   cd api && npx tsx scripts/training-hotel.ts
   ══════════════════════════════════════════════════════════════════ */

export const CODE = "DEMO";
export const NAME = "Fidato Training Hotel";
/** On its restaurant bills' numbers. demo-history clears every DH- one. */
const TAG = "TR";

const say = (s: string) => console.log(`  ${s}`);

async function main() {
  /* ALWAYS ON TODAY. demoDate.ts reads --today when it is imported, so the
     demo modules come in after it is said. */
  if (!process.argv.includes("--today")) process.argv.push("--today");
  const { demoSetup, demoTrading } = await import("./load-demo.ts");
  const { fillRestaurant } = await import("./demo-history.ts");
  const { ANCHOR, shift } = await import("./demoDate.ts");
  const { property } = await import("../../src/data/fixtures/property.ts");
  const today = shift(ANCHOR);
  const refresh = process.argv.includes("--refresh");

  const client = new pg.Client({ connectionString: databaseForScript("training-hotel") });
  await client.connect();
  try {
    /* Connecting is not being able to act (reset-property.ts says why). */
    const { rows: [who] } = await client.query<{ me: string; able: boolean }>(
      `select current_user as me,
              coalesce((select usesuper from pg_user where usename = current_user), false)
              or exists (select 1 from pg_tables where schemaname = 'public' and tableowner = current_user) as able`);
    if (!who!.able) {
      console.error(`\n  Connected as "${who!.me}", which may not make a hotel. Run it as the API's user,\n`
        + "  as deploy/README.md says. Nothing was changed.\n");
      process.exitCode = 1;
      return;
    }

    /* The group's owner: the first group administrator. Owns the outlet, opens
       and settles the demo bills, and is who the Reset of --refresh is by. */
    const { rows: [owner] } = await client.query<{ id: string }>(
      `select id::text from staff where is_group_admin and is_active order by created_at, id limit 1`);
    if (!owner) {
      console.error("\n  There is no group administrator to own the training hotel. Nothing was changed.\n");
      process.exitCode = 1;
      return;
    }

    const { rows: [found] } = await client.query<{ id: string; ours: boolean }>(
      "select id::text, test_of is not distinct from id as ours from hotels where code = $1", [CODE]);

    if (found && !found.ours) {
      console.error(`\n  A hotel called ${CODE} is already here and is not the training hotel this script\n`
        + "  makes. It is left exactly as it is. Nothing was changed.\n");
      process.exitCode = 1;
      return;
    }

    if (found && !refresh) {
      console.log();
      say(`${NAME} (${CODE}) is already there.`);
      await summary(client, found.id);
      say(`To load its demo again (its bookings and bills go, its setup stays):`);
      say(`  add --refresh`);
      console.log();
      return;
    }

    await client.query("begin");
    let hotelId: string;
    if (found) {
      hotelId = found.id;
      /* The test hotel's own Reset, as the button does it - as the owner,
         whose name the audit then carries. */
      await client.query("select set_config('app.user_id', $1, true)", [owner.id]);
      const { rows: [r] } = await client.query<{ n: string }>(
        "select app.reset_test_hotel($1)::text as n", [hotelId]);
      await client.query("select set_config('app.user_id', '', true)");
      await client.query("update hotels set business_date = $2 where id = $1", [hotelId, today]);
      say(`reset: ${r!.n} records of the last demo removed`);
    } else {
      /* A test hotel of itself, so its own id twice. No GSTIN, PAN or FSSAI:
         a test hotel's documents are not valid ones (212). No address or
         telephone either - it is nowhere. */
      const { rows: [made] } = await client.query<{ id: string }>(
        `with i as (select gen_random_uuid() as id)
         insert into hotels (id, code, name, city, state, timezone, check_in_time, check_out_time,
                             address_line, cgst_rate, sgst_rate, business_date, test_of)
         select i.id, $1, $2, 'Training', 'MH', $3, $4, $5,
                'For training only - not a real hotel', $6, $7, $8, i.id
           from i
         returning id::text`,
        [CODE, NAME, property.timezone, property.checkInTime, property.checkOutTime,
         property.tax.cgst, property.tax.sgst, today]);
      hotelId = made!.id;
    }

    /* EVERYTHING BELOW IS ON THE TRAINING HOTEL'S SIDE. The hotel in view,
       as the API sets it on every request: a guest, company or booking
       group made now is the test hotel's own (212's defaults). */
    await client.query("select set_config('app.hotel_code', $1, true)", [CODE]);

    if (!found) {
      await demoSetup(client, hotelId, owner.id);
      await barAndMore(client, hotelId);
    }
    await demoTrading(client, hotelId);
    await fillRestaurant(client, CODE, TAG, owner.id);
    await bills(client, hotelId, owner.id);

    await client.query("commit");
    console.log();
    say(`${NAME} (${CODE}) ${found ? "loaded again" : "made"}, on ${today}.`);
    await summary(client, hotelId);
    say("Who sees it: the owner and every group administrator, already.");
    say("To add somebody else: Admin > People, open the person, add Fidato Training Hotel");
    say("(the owner or a group administrator only). Somebody added with Test on works");
    say("in test hotels only. Nothing in it is real, and nothing is sent from it.");
    console.log();
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error(`\n  training-hotel failed: ${(error as Error).message}\n  Nothing was changed.\n`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

/* ── The bar, cigarettes and soups ────────────────────────────────
   Made up, like the rest of the demo's menu. Alcohol is switched on for
   this hotel only, with a VAT rule of its own; a Bar dish carries no rate
   and follows the section's, as a bar's does (D21-91). Cigarettes are GST,
   ticked to print on the liquor bill (279). */
const BAR: [string, number][] = [
  ["Kingfisher Premium 650 ml", 280], ["Budweiser 330 ml", 220], ["Old Monk 60 ml", 180],
  ["Royal Stag 60 ml", 220], ["Smirnoff 60 ml", 240], ["Red Wine, glass", 350], ["Breezer", 190],
];
const CIGARETTES: [string, number][] = [["Gold Flake Kings, 10", 360], ["Classic Milds, 10", 400]];
const SOUPS: [string, number][] = [["Tomato Soup", 150], ["Sweet Corn Soup", 160], ["Manchow Soup", 170], ["Hot and Sour Soup", 170]];

async function barAndMore(client: pg.Client, hotelId: string) {
  await client.query(
    "insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'alcohol', true)", [hotelId]);
  await client.query(
    `insert into tax_rules (hotel_id, kind, over_amount, rate, note)
     values ($1, 'alcohol', 0, 10, 'VAT on alcohol (training demo)')`, [hotelId]);
  const section = async (name: string, sort: number, kind: string | null, liquor: boolean,
                         items: [string, number][], rate: number | null) => {
    const { rows: [c] } = await client.query<{ id: string }>(
      `insert into pos_menu_categories (hotel_id, name, sort_order, tax_kind, on_liquor_bill)
       values ($1, $2, $3, $4, $5) returning id::text`, [hotelId, name, sort, kind, liquor]);
    for (const [item, price] of items) {
      await client.query(
        "insert into pos_menu_items (hotel_id, category_id, name, price, tax_rate) values ($1, $2, $3, $4, $5)",
        [hotelId, c!.id, item, price, rate]);
    }
  };
  await section("Soups", 5, null, false, SOUPS, 5);
  await section("Bar", 6, "alcohol", false, BAR, null);
  await section("Cigarettes", 7, "bar", true, CIGARETTES, 28);
}

/* ── Bills that are finished ──────────────────────────────────────
   The till's own settle, NC and void, as those routes write them (till.ts:
   settle by card or UPI, noChargeBill, voidBill) - written here as the
   superuser, because a script has no till. So every report has a paid
   bill, a food-and-liquor split with its VAT bill, an NC bill and a void. */
async function bills(client: pg.Client, hotelId: string, staffId: string) {
  const { rows: [o] } = await client.query<{ id: string; bd: string }>(
    `select id::text, (select business_date::text from hotels where id = $1) as bd
       from pos_outlets where hotel_id = $1 and code = 'REST'`, [hotelId]);
  const menu = new Map((await client.query<{ name: string; id: string; price: string; rate: string | null; vat: boolean }>(
    `select i.name, i.id::text, i.price::text, i.tax_rate::text as rate, c.tax_kind = 'alcohol' as vat
       from pos_menu_items i join pos_menu_categories c on c.id = i.category_id
      where i.hotel_id = $1`, [hotelId])).rows.map((r) => [r.name, r]));

  const bill = async (no: number, table: string, lines: [string, number][], separate = false) => {
    const { rows: [order] } = await client.query<{ id: string }>(
      `insert into pos_orders (hotel_id, outlet_id, order_no, table_ref, business_date, status,
                               order_type, opened_by, covers, separate_bills, opened_at)
       values ($1, $2, $3, $4, $5::date, 'open', 'dine_in', $6, 2, $7, now() - interval '2 hours')
       returning id::text`,
      [hotelId, o!.id, `${TAG}-${no}`, table, o!.bd, staffId, separate]);
    for (const [name, qty] of lines) {
      const item = menu.get(name)!;
      await client.query(
        `insert into pos_order_lines (order_id, hotel_id, item_id, name, qty, unit_price, tax_rate,
                                      tax_scheme, added_by, kot_status, kot_sent_at, kot_no)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'served', now() - interval '90 minutes', 1)`,
        [order!.id, hotelId, item.id, name, qty, item.price, item.vat ? 10 : item.rate,
         item.vat ? "vat" : "gst", staffId]);
    }
    return order!.id;
  };
  const settle = async (id: string, method: "card" | "upi", reference: string) => {
    const { rows: [t] } = await client.query<{ payable: string }>(
      "select payable::text from app.pos_order_total($1)", [id]);
    await client.query(
      `update pos_orders set status = 'settled', settled_by = $2, settled_at = now(), payment_method = $3
        where id = $1`, [id, staffId, method]);
    await client.query(
      `insert into pos_order_tenders (order_id, hotel_id, method, amount, reference, taken_by)
       values ($1, $2, $3, $4, $5, $6)`, [id, hotelId, method, t!.payable, reference, staffId]);
    await client.query("select app.issue_vat_bill(null, $1)", [id]);
  };

  await settle(await bill(101, "AC3",
    [["Paneer Tikka", 1], ["Dal Tadka", 1], ["Butter Roti", 4], ["Masala Chai", 2]]), "card", "DEMO-CARD-101");
  await settle(await bill(102, "B2",
    [["Chicken Curry", 1], ["Jeera Rice", 1], ["Kingfisher Premium 650 ml", 2], ["Gold Flake Kings, 10", 1]],
    true), "upi", "DEMO-UPI-102");
  await settle(await bill(103, "N4",
    [["Tomato Soup", 2], ["Veg Biryani", 1], ["Fresh Lime Soda", 2]]), "upi", "DEMO-UPI-103");

  await client.query(
    `update pos_orders set status = 'no_charge', nc_by = $2, nc_at = now(), nc_reason = $3, cleared_at = now()
      where id = $1`,
    [await bill(104, "AC6", [["Gulab Jamun", 2], ["Masala Chai", 2]]), staffId, "Owner's guests (training demo)"]);

  const voided = await bill(105, "AC7", [["Chicken 65", 1], ["Cold Coffee", 2]]);
  await settle(voided, "card", "DEMO-CARD-105");
  await client.query(
    `update pos_orders set status = 'void', voided_by = $2, voided_at = now(),
            void_reason = $3, void_reference = $4, cleared_at = now()
      where id = $1`,
    [voided, staffId, "Charged twice by mistake (training demo)", "DEMO-REFUND-105"]);
}

/* ── What is in it, by count. Nothing personal. ───────────────── */
async function summary(client: pg.Client, hotelId: string) {
  const { rows: [n] } = await client.query<Record<string, string>>(
    `select (select count(*) from rooms where hotel_id = $1)::text as rooms,
            (select count(*) from room_types where hotel_id = $1)::text as types,
            (select count(*) from guests where test_hotel_id = $1)::text as guests,
            (select count(*) from reservations where hotel_id = $1)::text as stays,
            (select count(*) from reservations where hotel_id = $1 and status = 'checked_in')::text as in_house,
            (select count(*) from reservations r join hotels h on h.id = r.hotel_id
              where r.hotel_id = $1 and r.status = 'confirmed' and r.check_in = h.business_date)::text as arriving,
            (select count(*) from reservations r join hotels h on h.id = r.hotel_id
              where r.hotel_id = $1 and r.status = 'checked_in' and r.check_out = h.business_date)::text as leaving,
            (select count(*) from reservation_groups where test_hotel_id = $1)::text as groups,
            (select count(*) from folios where hotel_id = $1)::text as folios,
            (select count(*) from folio_postings where hotel_id = $1)::text as postings,
            (select count(*) from pos_menu_categories where hotel_id = $1)::text as sections,
            (select count(*) from pos_menu_items where hotel_id = $1)::text as dishes,
            (select count(*) from pos_tables where hotel_id = $1)::text as tables,
            (select count(*) from pos_orders where hotel_id = $1 and status = 'open')::text as open,
            (select count(*) from pos_orders where hotel_id = $1 and status = 'settled')::text as paid,
            (select count(*) from pos_orders where hotel_id = $1 and status = 'no_charge')::text as nc,
            (select count(*) from pos_orders where hotel_id = $1 and status = 'void')::text as void,
            (select count(*) from vat_bills where hotel_id = $1)::text as vat`, [hotelId]);
  say(`${n!["rooms"]} rooms in ${n!["types"]} types · ${n!["guests"]} guests · ${n!["groups"]} group`);
  say(`${n!["stays"]} stays: ${n!["in_house"]} in house (${n!["leaving"]} leaving today), ${n!["arriving"]} arriving today`);
  say(`${n!["folios"]} folios · ${n!["postings"]} charges and payments`);
  say(`restaurant: ${n!["sections"]} menu sections · ${n!["dishes"]} dishes · ${n!["tables"]} tables`);
  say(`bills: ${n!["open"]} open · ${n!["paid"]} paid · ${n!["nc"]} NC · ${n!["void"]} void · ${n!["vat"]} VAT bills`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
