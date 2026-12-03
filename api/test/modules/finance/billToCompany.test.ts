import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { withSession } from "../../../src/auth.ts";
import { postRoomNight } from "../../../src/modules/night-audit/index.ts";

/* ══════════════════════════════════════════════════════════════════
   BILL TO COMPANY, THREE WAYS (292, the owner 3 December 2026)

   Room + taxes, Room + taxes + travel, Entire bill. Each charge finds its
   bill by itself - from the desk, the night audit and the restaurant - and a
   booking with no way (a booking site's, or one from before 292) posts
   exactly as before. Then both bills settle, each its own tax invoice, and
   the way changes on a booking only before check-in. Tagged BTC.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "BTC";
let owner = "", hotelId = "", typeId = "", source = "", site = "", company = "", travel = "";
let ledger = "", upi = "", day = "";

async function sql<T = Record<string, string>>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const call = (method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method, headers: { "x-dev-staff-id": owner, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reasonOf = async (res: Response) => ((await res.json()) as { reason?: string }).reason;

const book = async (name: string, extra: Record<string, unknown>) => {
  const res = await call("POST", "/bookings", {
    guestName: `${TAG} ${name}`, checkIn: "2029-07-10", checkOut: "2029-07-11",
    bookingSourceId: source,
    lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 1, children: 0, rooms: 1, agreedRate: 3000 }],
    ...extra,
  });
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { bookings: { id: string }[] }).bookings[0]!.id;
};
const bills = (stay: string) => sql<{ bill_to: string; company_id: string | null }>(
  "select bill_to, company_id::text from folios where reservation_id = $1 order by bill_to", [stay]);
/** Each line's words, and whose bill it is on. */
const onBill = async (stay: string) => Object.fromEntries((await sql<{ d: string; b: string }>(
  `select fp.description as d, f.bill_to as b from folio_postings fp join folios f on f.id = fp.folio_id
    where f.reservation_id = $1 and fp.reverses_id is null`, [stay])).map((r) => [r.d, r.b]));

/** A charge from every door: the desk (laundry, coffee, a drop picked from
    the list), the night audit (the room night), the restaurant (its till's
    line, as pos.ts writes it) and the late check-out fee (as check-out does). */
async function chargeEverything(stay: string) {
  for (const body of [
    { category: "Laundry", description: `${TAG} laundry`, amount: 200 },
    { category: "Food", description: `${TAG} coffee`, amount: 150 },
    { category: "Miscellaneous", description: `${TAG} airport drop`, amount: 500, inclusionId: travel },
  ]) {
    const res = await call("POST", `/stays/${stay}/charges`, body);
    expect(res.status, await res.clone().text()).toBe(200);
  }
  await withSession(owner, async (client) => {
    const [{ folio }] = (await client.query("select app.folio_for_room_charge($1)::text as folio", [stay])).rows;
    await postRoomNight(client, hotelId, day, {
      reservation_id: stay, folio_id: folio, room: "101", rate: "3000", comp: false, routed: false,
      gst: null, tax: null, day_use: false,
    }, "night_audit");
  });
  const folio = (await sql<{ folio: string }>(
    "select id::text as folio from folios where reservation_id = $1 order by opened_at limit 1", [stay]))[0]!.folio;
  await sql(`insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount,
                                         tax_rate, tax_amount, source_type)
             values ($1, $2, $3::date, 'food', '${TAG} restaurant', 400, 5, 20, 'pos'),
                    ($1, $2, $3::date, 'misc', 'Late check-out', 300, 12, 36, 'late_checkout')`,
    [hotelId, folio, day]);
}

beforeAll(async () => {
  owner = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id!;
  hotelId = (await sql("select id::text from hotels where code = '5EL'"))[0]!.id!;
  day = (await sql("select app.business_date($1)::text as d", [hotelId]))[0]!.d!;
  typeId = (await sql("select id::text from room_types where hotel_id = $1 and is_active order by sort_order limit 1",
    [hotelId]))[0]!.id!;
  source = (await sql("select id::text from booking_sources where is_active and kind is distinct from 'ota' order by name limit 1"))[0]!.id!;
  site = (await sql("select id::text from booking_sources where is_active and kind = 'ota' order by name limit 1"))[0]!.id!;
  company = (await sql(`insert into companies (name, gstin, credit_allowed) values ('${TAG} Corp', '27ABCDE1234F1Z5', true)
                        returning id::text`))[0]!.id!;
  travel = (await sql(`insert into inclusions (hotel_id, name, default_rate, category, is_transport)
                       values ($1, '${TAG} Airport drop', 500, 'misc', true) returning id::text`, [hotelId]))[0]!.id!;
  ledger = (await sql("select label from payment_methods where hotel_id = $1 and kind = 'city_ledger' and is_active limit 1",
    [hotelId]))[0]!.label!;
  upi = (await sql("select label from payment_methods where hotel_id = $1 and kind = 'upi' and is_active limit 1",
    [hotelId]))[0]!.label!;
});

afterAll(async () => { await closePool(); });

describe("each way puts each charge on its bill (292)", () => {
  it("Room + taxes: the room, its tax and the late fee to the company; food, laundry, travel to the guest", async () => {
    const stay = await book("Room", { companyId: company, btcType: "room" });
    expect(await bills(stay)).toEqual([
      { bill_to: "company", company_id: company }, { bill_to: "guest", company_id: null }]);
    await chargeEverything(stay);
    expect(await onBill(stay)).toEqual({
      "Room 101 · 1 night": "company", "Late check-out": "company",
      [`${TAG} laundry`]: "guest", [`${TAG} coffee`]: "guest", [`${TAG} restaurant`]: "guest",
      [`${TAG} airport drop`]: "guest",
    });
  });

  it("Room + taxes + travel: the drop picked from the list goes to the company too", async () => {
    const stay = await book("Travel", { companyId: company, btcType: "room_travel" });
    await chargeEverything(stay);
    expect(await onBill(stay)).toMatchObject({
      "Room 101 · 1 night": "company", [`${TAG} airport drop`]: "company",
      [`${TAG} laundry`]: "guest", [`${TAG} restaurant`]: "guest",
    });
  });

  it("Entire bill: one bill, the company's, for everything", async () => {
    const stay = await book("All", { companyId: company, btcType: "all" });
    expect(await bills(stay)).toEqual([{ bill_to: "company", company_id: company }]);
    await chargeEverything(stay);
    expect(new Set(Object.values(await onBill(stay)))).toEqual(new Set(["company"]));
  });

  it("no way (a company before 292) and a booking site's booking post as before: one guest bill", async () => {
    for (const stay of [await book("Old way", { companyId: company }), await book("Site", { bookingSourceId: site })]) {
      expect(await bills(stay)).toEqual([{ bill_to: "guest", company_id: null }]);
      await chargeEverything(stay);
      expect(new Set(Object.values(await onBill(stay)))).toEqual(new Set(["guest"]));
    }
  });

  it("refuses a way with no company, and a way it does not know", async () => {
    for (const [extra, why] of [
      [{ btcType: "room" }, "Choose the company the bill goes to."],
      [{ companyId: company, btcType: "half" }, "Bill to company is Room + taxes, Room + taxes + travel or Entire bill."],
    ] as const) {
      const res = await call("POST", "/bookings", {
        guestName: `${TAG} Refused`, checkIn: "2029-07-10", checkOut: "2029-07-11", bookingSourceId: source,
        lines: [{ roomTypeId: typeId, mealPlan: "EP", adults: 1, children: 0, rooms: 1, agreedRate: 3000 }], ...extra,
      });
      expect(res.status).toBe(409);
      expect(await reasonOf(res)).toBe(why);
    }
  });

  it("a line the desk moves stays where it was sent; the company's credit is asked only of its own lines", async () => {
    const stay = await book("Moved", { companyId: company, btcType: "room" });
    await chargeEverything(stay);
    const [line] = await sql<{ id: string }>(
      `select fp.id::text from folio_postings fp join folios f on f.id = fp.folio_id
        where f.reservation_id = $1 and fp.description = '${TAG} coffee'`, [stay]);
    const [corp] = await sql<{ id: string }>(
      "select id::text from folios where reservation_id = $1 and bill_to = 'company'", [stay]);
    const moved = await call("POST", `/postings/${line!.id}/transfer`, { toFolioId: corp!.id });
    expect(moved.status, await moved.clone().text()).toBe(200);
    expect((await onBill(stay))[`Transferred in - ${TAG} coffee`]).toBe("company");

    await sql("update companies set credit_limit = 1 where id = $1", [company]);
    try {
      const guests = await call("POST", `/stays/${stay}/charges`, { category: "Food", description: `${TAG} tea`, amount: 50 });
      expect(guests.status, await guests.clone().text()).toBe(200);
      const rooms = await call("POST", `/stays/${stay}/charges`, { category: "Room", description: `${TAG} extra bed`, amount: 50 });
      expect(rooms.status).toBe(409);
      expect(((await rooms.json()) as { needs?: string }).needs).toBe("credit-limit");
    } finally {
      await sql("update companies set credit_limit = null where id = $1", [company]);
    }
  });

  it("refuses a list row that is not this hotel's", async () => {
    const stay = await book("Odd list", { companyId: company, btcType: "room_travel" });
    const res = await call("POST", `/stays/${stay}/charges`,
      { category: "Miscellaneous", description: "drop", amount: 10, inclusionId: "00000000-0000-0000-0000-000000000000" });
    expect(res.status).toBe(409);
    expect(await reasonOf(res)).toBe("That charge is not on this hotel's list.");
  });
});

describe("check-out with both bills, and their two invoices (292)", () => {
  it("the guest pays theirs, the company's goes to the city ledger, each invoiced to its own", async () => {
    const stay = await book("Out", { companyId: company, btcType: "room" });
    await chargeEverything(stay);
    /* A room, as check-in gives one: a departed guest without one breaks the
       lists that print it (FD-17's test). */
    const [room] = await sql<{ number: string }>(
      "select number from rooms where hotel_id = $1 and room_type_id = $2 order by number desc limit 1", [hotelId, typeId]);
    expect((await call("POST", `/stays/${stay}/assign`, { roomNumber: room!.number })).status).toBe(200);
    await sql("update reservations set status = 'checked_in' where id = $1", [stay]);
    const folios = await sql<{ id: string; bill_to: string; owed: string }>(
      `select f.id::text, f.bill_to, app.folio_balance(f.id)::text as owed
         from folios f where f.reservation_id = $1`, [stay]);
    const guest = folios.find((f) => f.bill_to === "guest")!;
    const corp = folios.find((f) => f.bill_to === "company")!;

    /* The guest's own bill is not the company's to pay. */
    const wrong = await call("POST", `/stays/${stay}/payments`, { folioId: guest.id, method: ledger, amount: Number(guest.owed) });
    expect(wrong.status).toBe(409);
    expect(await reasonOf(wrong)).toMatch(/^This is the guest's own bill/);

    const pay = await call("POST", `/stays/${stay}/payments`, { folioId: guest.id, method: upi, amount: Number(guest.owed) });
    expect(pay.status, await pay.clone().text()).toBe(200);
    const early = await call("POST", `/stays/${stay}/check-out`, {});
    expect(early.status).toBe(409);
    expect(await reasonOf(early)).toMatch(/still outstanding/);

    const send = await call("POST", `/stays/${stay}/payments`, { folioId: corp.id, method: ledger, amount: Number(corp.owed) });
    expect(send.status, await send.clone().text()).toBe(200);
    const out = await call("POST", `/stays/${stay}/check-out`, {});
    expect(out.status, await out.clone().text()).toBe(200);

    const issued: Record<string, string> = {};
    for (const f of [guest, corp]) {
      const res = await call("POST", `/stays/${stay}/invoice`, { folioId: f.id });
      expect(res.status, await res.clone().text()).toBe(200);
      issued[f.bill_to] = ((await res.json()) as { number: string }).number;
    }
    const names = Object.fromEntries((await sql<{ number: string; recipient_name: string; recipient_gstin: string | null }>(
      "select number, recipient_name, recipient_gstin from invoices where number = any($1)", [Object.values(issued)]))
      .map((i) => [i.number, [i.recipient_name, i.recipient_gstin]]));
    expect(names[issued["company"]!]).toEqual([`${TAG} Corp`, "27ABCDE1234F1Z5"]);
    expect(names[issued["guest"]!]![0]).toBe(`${TAG} Out`);

    /* The company's invoice is never sent by itself (216). */
    const owedOut = await sql(
      `select 1 from app.guest_invoices_owed(3, $1) o join invoices i on i.id = o.invoice_id where i.number = $2`,
      [hotelId, issued["company"]]);
    expect(owedOut).toEqual([]);

    /* The demo hotel's receipts total is calibrated (businessDate.test): this
       test's two payments are reversed, the ledger's only undo. */
    await sql(`insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount,
                                           reverses_id, source_type)
               select p.hotel_id, p.folio_id, p.business_date, p.category, 'BTC test undo', -p.amount, p.id, 'correction'
                 from folio_postings p join folios f on f.id = p.folio_id
                where f.reservation_id = $1 and p.category = 'payment' and p.reverses_id is null`, [stay]);
  });
});

describe("changing it on a booking (292)", () => {
  const put = (stay: string, body: unknown) => call("PUT", `/stays/${stay}/bill-to`, body);

  it("before check-in: the bills follow, empty ones go", async () => {
    const stay = await book("Edit", {});
    expect((await put(stay, { companyId: company, btcType: "room" })).status).toBe(200);
    expect(await bills(stay)).toEqual([
      { bill_to: "company", company_id: company }, { bill_to: "guest", company_id: null }]);
    expect((await put(stay, { companyId: company, btcType: "all" })).status).toBe(200);
    expect(await bills(stay)).toEqual([{ bill_to: "company", company_id: company }]);
    expect((await put(stay, { companyId: null, btcType: null })).status).toBe(200);
    expect(await bills(stay)).toEqual([{ bill_to: "guest", company_id: null }]);
    expect((await sql("select btc_type, company_id from reservations where id = $1", [stay]))[0])
      .toEqual({ btc_type: null, company_id: null });
  });

  it("a company's bill with lines is not moved; after check-in, a booking site's, another hotel's: refused", async () => {
    const stay = await book("Kept", { companyId: company, btcType: "all" });
    expect((await call("POST", `/stays/${stay}/charges`, { category: "Food", description: "x", amount: 10 })).status).toBe(200);
    const lined = await put(stay, { companyId: null, btcType: null });
    expect(lined.status).toBe(409);
    expect(await reasonOf(lined)).toMatch(/^The company's bill on this booking already has lines/);
    expect((await sql("select btc_type from reservations where id = $1", [stay]))[0]!.btc_type).toBe("all");

    await sql("update reservations set status = 'checked_in' where id = $1", [stay]);
    const inHouse = await put(stay, { companyId: company, btcType: "room" });
    expect(inHouse.status).toBe(409);
    expect(await reasonOf(inHouse)).toMatch(/is in the house/);
    /* Out of the house again: other files take "any checked-in 5EL stay". */
    await sql("update reservations set status = 'confirmed' where id = $1", [stay]);

    const siteStay = await book("Site edit", { bookingSourceId: site });
    expect(await reasonOf(await put(siteStay, { companyId: company, btcType: "room" })))
      .toBe("A booking site's booking is billed as the site arranged.");

    const [other] = await sql<{ id: string }>(
      "select r.id::text from reservations r join hotels h on h.id = r.hotel_id where h.code <> '5EL' limit 1");
    const theirs = await put(other!.id, { companyId: company, btcType: "room" });
    expect(theirs.status).toBe(409);
    expect(await reasonOf(theirs)).toBe("No such booking.");

    expect(await reasonOf(await put(stay, { companyId: company }))).toBe("Choose what the company pays.");
  });
});

it("migration 292 runs twice over itself", async () => {
  const file = readFileSync(new URL("../../../../db/migrations/292_bill_to_company_three_ways.sql", import.meta.url), "utf8");
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try {
    await db.query("begin");
    await db.query(file);
    await db.query(file);
    const { rows } = await db.query(
      "select count(*)::int as n from pg_trigger where tgname = 'folio_postings_btc_bill' and not tgisinternal");
    expect(rows[0].n).toBe(1);
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
});
