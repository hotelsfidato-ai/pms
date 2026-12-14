import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { hashForTests } from "../../../src/routes/guestDoor.ts";

/* ══════════════════════════════════════════════════════════════════
   ROOM SERVICE FROM THE GUEST'S PAGE (D27-224, D27-225; D14-7, 333)

   Off until Restaurant setup switches it on at an outlet. Then a guest
   orders from their own page, behind the code, and the order goes STRAIGHT
   TO THE KITCHEN: a room-service order for the stay's room, every dish
   sent on a KOT, rung by the POS's own round as the hotel's guest's-page
   account. The guest follows it (sent, preparing, delivered, cancelled
   with the reason) and may cancel it until the kitchen starts it.
   The database side, door rules and alcohol included, is pos.sql's
   "room dining". On two of the demo's checked-in stays at 5EL.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";

let owner = "";
let waiter = "";
let stay = "";
let room = "";
const links: string[] = [];
const ids: Record<string, string> = {};

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
/** A link and an unlock for a stay, as the door would make them. */
async function doorFor(reservation: string, token: string, unlock: string) {
  const [l] = await sql<{ id: string }>(
    `insert into guest_links (hotel_id, reservation_id, token_hash, expires_at)
     select hotel_id, id, $2, now() + interval '1 day' from reservations where id = $1
     returning id::text`, [reservation, hashForTests(token)]);
  links.push(l!.id);
  await sql(`insert into guest_unlocks (link_id, reservation_id, unlock_hash, expires_at)
             values ($1, $2, $3, now() + interval '1 hour')`, [l!.id, reservation, hashForTests(unlock)]);
}
const guest = (path: string, unlock: string | null, body?: unknown) =>
  app.request(`/api/guest/rd-token${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(unlock ? { authorization: `Guest ${unlock}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const staff = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const till = (method: string, path: string, body?: unknown) => staff(owner, method, `/till${path}`, body);
const switchTo = (outlet: string | null) => till("POST", "/setup/room-service", { outlet });

type Mine = { id: string; status: string; reason: string | null };
const mine = async (): Promise<Mine[]> =>
  ((await (await guest("/orders", "rd-unlock")).json()) as { orders: Mine[] }).orders;
async function order(lines: unknown[], note = ""): Promise<string> {
  const res = await guest("/orders", "rd-unlock", { lines, note });
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { id: string }).id;
}
type PosOrder = {
  id: string; table: string; status: string; openedBy: string | null; fromGuestPage: boolean;
  lines: { id: string; name: string; qty: number; note: string | null; kotStatus: string; kotNo: number | null }[];
};
async function posOrderOf(guestOrderId: string): Promise<PosOrder> {
  const [g] = await sql<{ pos: string }>(
    "select pos_order_id::text as pos from guest_food_orders where id = $1", [guestOrderId]);
  return (await (await till("GET", `/orders/${g!.pos}`)).json()) as PosOrder;
}
const ordersOnRoom = async () => Number((await sql<{ n: string }>(
  "select count(*)::text as n from pos_orders where table_ref = $1 and order_type = 'room_service'",
  [`Room ${room}`]))[0]!.n);

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  /* A waiter (the `pos` role) of this test's own; the database is the run's. */
  waiter = (await sql<{ id: string }>(
    `insert into staff (email, full_name, is_group_admin) values ('rd-waiter@example.test', 'RD Waiter', false)
     on conflict (email) do update set is_active = true returning id::text`))[0]!.id;
  await sql(`insert into staff_hotels (staff_id, hotel_id, role)
             select $1, id, 'pos' from hotels where code = '5EL'
             on conflict (staff_id, hotel_id) do update set role = 'pos'`, [waiter]);
  const stays = await sql<{ id: string; room: string }>(
    `select r.id::text, rm.number as room from reservations r
       join hotels h on h.id = r.hotel_id and h.code = '5EL'
       join room_assignments ra on ra.reservation_id = r.id and ra.released_at is null
       join rooms rm on rm.id = ra.room_id
      where r.status = 'checked_in' order by r.reference limit 2`);
  stay = stays[0]!.id;
  room = stays[0]!.room;
  await doorFor(stay, "rd-token", "rd-unlock");
  await doorFor(stays[1]!.id, "rd-token-2", "rd-unlock-2");
  const res = await till("GET", "/menu");
  type Item = { id: string; name: string; variations: { id: string; label: string }[];
    addonGroups: { addons: { id: string; label: string }[] }[] };
  const items = ((await res.json()) as { categories: { items: Item[] }[] }).categories.flatMap((c) => c.items);
  for (const n of ["Butter Roti", "Dal Tadka", "Jeera Rice"]) ids[n] = items.find((i) => i.name === n)!.id;
  const pau = items.find((i) => i.name === "Bhaaji Pau")!;
  ids["Bhaaji Pau"] = pau.id;
  ids["Butter"] = pau.variations.find((v) => v.label === "Butter")!.id;
  ids["Onions"] = pau.addonGroups.flatMap((g) => g.addons).find((a) => a.label === "Onions")!.id;
});

afterAll(async () => {
  await switchTo(null);
  await sql("delete from guest_food_orders where reservation_id = $1", [stay]);
  await sql("delete from guest_unlocks where link_id = any($1::uuid[])", [links]);
  await sql("delete from guest_links where id = any($1::uuid[])", [links]);
  await closePool();
});

describe("off until Restaurant setup switches it on (D14-7)", () => {
  it("shows no menu and takes no order while off", async () => {
    const res = await guest("/menu", "rd-unlock");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { sections: unknown[] }).sections).toEqual([]);
    const no = await guest("/orders", "rd-unlock", { lines: [{ itemId: ids["Butter Roti"], qty: 1 }], note: "" });
    expect(no.status).toBe(409);
  });

  it("is switched by whoever sets the outlet up, not by a waiter", async () => {
    expect((await staff(waiter, "POST", "/till/setup/room-service", { outlet: "REST" })).status).toBe(403);
    const res = await switchTo("REST");
    expect(res.status, await res.clone().text()).toBe(200);
    const setup = (await (await till("GET", "/setup")).json()) as { roomService: { outlet: string | null } };
    expect(setup.roomService.outlet).toBe("REST");
  });

  it("its account is nobody's name in a list of people (D14-26)", async () => {
    const [acct] = await sql<{ id: string }>(
      "select id::text from staff where email = 'guest-page.' || (select id from hotels where code = '5EL') || '@service.invalid'");
    expect(acct, "switched on, the hotel has its guest's-page account").toBeTruthy();
    const ids = (list: unknown) => JSON.stringify(list);
    const lists = {
      waiters: await (await till("GET", "/waiters")).json(),
      housekeepers: await (await staff(owner, "GET", "/housekeepers")).json(),
      people: await (await staff(owner, "GET", "/staff")).json(),
      peopleAdmin: await (await app.request("/api/admin/staff", { headers: { "x-dev-staff-id": owner } })).json(),
      team: await (await app.request("/api/admin/hotels/5EL", { headers: { "x-dev-staff-id": owner } })).json(),
    };
    for (const [name, list] of Object.entries(lists)) {
      expect(ids(list), name).toContain(waiter);
      expect(ids(list), name).not.toContain(acct!.id);
    }
  });

  it("the door's rules: the menu only behind this phone's code, never another stay's", async () => {
    expect((await guest("/menu", null)).status, "the link alone").toBe(404);
    expect((await guest("/menu", "rd-unlock-2")).status, "another stay's unlock").toBe(404);
    const res = await guest("/menu", "rd-unlock");
    const names = ((await res.json()) as { sections: { items: { name: string }[] }[] })
      .sections.flatMap((s) => s.items.map((i) => i.name));
    expect(names).toContain("Butter Roti");
    expect((await guest("/orders", null, { lines: [{ itemId: ids["Butter Roti"], qty: 1 }] })).status,
      "ordered on the link alone").toBe(404);
  });
});

describe("straight to the kitchen", () => {
  it("is a room-service order for the stay's room, sent on a KOT, shown as the guest's", async () => {
    const before = await ordersOnRoom();
    const id = await order([
      { itemId: ids["Butter Roti"], qty: 2 },
      { itemId: ids["Bhaaji Pau"], qty: 1, variationId: ids["Butter"], addonIds: [ids["Onions"]] },
    ], "No chilli please");
    expect(await ordersOnRoom()).toBe(before + 1);
    const o = await posOrderOf(id);
    expect(o.table).toBe(`Room ${room}`);
    expect(o.status).toBe("open");
    expect(o.fromGuestPage).toBe(true);
    expect(o.openedBy).toBe("The guest's page");
    expect(o.lines.map((l) => [l.name, l.qty, l.note, l.kotStatus])).toEqual([
      ["Butter Roti", 2, "No chilli please", "sent"],
      ["Bhaaji Pau (Butter)", 1, null, "sent"],
      ["Sides: Onions", 1, null, "sent"],
    ]);
    expect(o.lines[0]!.kotNo).toBeGreaterThan(0);
    expect((await mine()).find((m) => m.id === id)?.status).toBe("sent");
    /* Nothing waits on the Terminal for somebody to accept. */
    const waiting = ((await (await till("GET", "/guest-orders")).json()) as { orders: { id: string }[] }).orders;
    expect(waiting.some((w) => w.id === id)).toBe(false);
  });

  it("being prepared once the kitchen starts it, and then the guest cannot cancel", async () => {
    const id = await order([{ itemId: ids["Dal Tadka"], qty: 1 }]);
    const o = await posOrderOf(id);
    const start = await staff(owner, "POST", `/kitchen/lines/${o.lines[0]!.id}/preparing`);
    expect(start.status, await start.clone().text()).toBe(200);
    expect((await mine()).find((m) => m.id === id)?.status).toBe("preparing");
    const no = await guest(`/orders/${id}/cancel`, "rd-unlock", {});
    expect(no.status).toBe(409);
    expect((await posOrderOf(id)).lines.every((l) => l.kotStatus === "preparing")).toBe(true);

    /* Ready, then the waiter's Taken: delivered. */
    await staff(owner, "POST", `/kitchen/lines/${o.lines[0]!.id}/ready`);
    const taken = await till("POST", `/orders/${o.id}/taken`, { lineIds: [o.lines[0]!.id] });
    expect(taken.status, await taken.clone().text()).toBe(200);
    expect((await mine()).find((m) => m.id === id)?.status).toBe("delivered");
  });

  it("cancelled by the guest before the kitchen starts: struck with the reason, the bill closed", async () => {
    const id = await order([{ itemId: ids["Jeera Rice"], qty: 1 }]);
    expect((await guest(`/orders/${id}/cancel`, "rd-unlock-2", {})).status, "another stay's unlock").toBe(404);
    const ok = await guest(`/orders/${id}/cancel`, "rd-unlock", {});
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await mine()).find((m) => m.id === id)).toMatchObject({ status: "cancelled", reason: null });
    const [row] = await sql<{ status: string; abandoned_reason: string; voided: boolean; void_reason: string }>(
      `select o.status, o.abandoned_reason, l.voided, l.void_reason
         from guest_food_orders g join pos_orders o on o.id = g.pos_order_id
         join pos_order_lines l on l.order_id = o.id where g.id = $1`, [id]);
    expect(row).toMatchObject({ status: "abandoned", voided: true,
      abandoned_reason: "Cancelled by the guest from their page",
      void_reason: "Cancelled by the guest from their page" });
    expect((await guest(`/orders/${id}/cancel`, "rd-unlock", {})).status, "cancelled twice").toBe(409);
  });

  it("cancelled by the restaurant: the guest reads its reason", async () => {
    const id = await order([{ itemId: ids["Butter Roti"], qty: 1 }]);
    const o = await posOrderOf(id);
    const closed = await till("POST", `/orders/${o.id}/abandon`, { reason: "Out of flour tonight." });
    expect(closed.status, await closed.clone().text()).toBe(200);
    expect((await mine()).find((m) => m.id === id)).toMatchObject(
      { status: "cancelled", reason: "Out of flour tonight." });
  });

  it("a dish gone off is refused, and nothing is kept", async () => {
    await sql("update pos_menu_items set off_until = now() + interval '1 hour' where id = $1", [ids["Jeera Rice"]]);
    try {
      const before = await ordersOnRoom();
      const count = (await mine()).length;
      const res = await guest("/orders", "rd-unlock", { lines: [{ itemId: ids["Jeera Rice"], qty: 1 }], note: "" });
      expect(res.status).toBe(409);
      expect(await ordersOnRoom()).toBe(before);
      expect((await mine()).length).toBe(count);
    } finally {
      await sql("update pos_menu_items set off_until = null where id = $1", [ids["Jeera Rice"]]);
    }
  });

  it("a dish the till's own round refuses takes the stored basket back with it", async () => {
    /* The account as the bar: addOneLine refuses a kitchen dish (223) after
       guest_food_order_make has stored the basket - one transaction. */
    const account = `guest-page.${(await sql<{ id: string }>("select id::text from hotels where code = '5EL'"))[0]!.id}@service.invalid`;
    await sql(`update staff_hotels set role = 'bar' where staff_id = (select id from staff where email = $1)`, [account]);
    try {
      const before = await ordersOnRoom();
      const count = (await mine()).length;
      const res = await guest("/orders", "rd-unlock", { lines: [{ itemId: ids["Butter Roti"], qty: 1 }], note: "" });
      expect(res.status, await res.clone().text()).toBe(409);
      expect(await ordersOnRoom(), "a bill was kept").toBe(before);
      expect((await mine()).length, "the basket was kept").toBe(count);
    } finally {
      await sql(`update staff_hotels set role = 'pos' where staff_id = (select id from staff where email = $1)`, [account]);
    }
  });
});

describe("switched off again", () => {
  it("shows no menu, and an order of before 333 still waiting is still accepted on the Terminal", async () => {
    const [w] = await sql<{ id: string }>(
      `insert into guest_food_orders (hotel_id, reservation_id, basket)
       select hotel_id, id, jsonb_build_array(jsonb_build_object(
                'itemId', $2::text, 'qty', 1, 'variationId', null, 'moreChoiceIds', '[]'::jsonb,
                'addonIds', '[]'::jsonb, 'name', 'Butter Roti',
                'unitPrice', (select price from pos_menu_items where id = $2::uuid)))
         from reservations where id = $1 returning id::text`, [stay, ids["Butter Roti"]]);
    const accept = await till("POST", "/orders/batch", { guestOrderId: w!.id });
    expect(accept.status, await accept.clone().text()).toBe(200);
    expect((await mine()).find((m) => m.id === w!.id)?.status).toBe("sent");

    expect((await switchTo(null)).status).toBe(200);
    const res = await guest("/menu", "rd-unlock");
    expect(((await res.json()) as { sections: unknown[] }).sections).toEqual([]);
  });
});
