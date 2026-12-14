import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { cardDay } from "../../../src/modules/finance/cardMachines.ts";

/* ══════════════════════════════════════════════════════════════════
   CARD MACHINES AND THE CARD RECONCILIATION (release 44 FIN2, 330)

   The machines are the owner's, an Admin's or the GM's to set up; a card
   payment at the desk and at the restaurant may name one, and must where the
   hotel's switch is on; the reconciliation sums each day's card money per
   machine against the bank's credit typed by accounts, in paise, with a dash
   (null) for what nobody typed. Its own property (CMX), deleted afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const admin = async () => new (await import("pg")).default.Pool({ connectionString: SUPER });
async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = await admin();
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const CODE = "CMX";
let hotel = "";
let stay = "";
let outlet = "";
let today = "";
let machine = "";
let other = "";
const people: Record<string, string> = {};

const call = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reason = async (res: Response) => ((await res.json()) as { reason?: string; error?: string }).reason ?? "";
const pay = (body: Record<string, unknown>) =>
  call("dev-owner", `/stays/${stay}/payments`, "POST", { businessDate: today, heldAsCredit: true, ...body });
async function bill(no: string) {
  const owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const [o] = await sql<{ id: string }>(
    `insert into pos_orders (hotel_id, outlet_id, order_no, business_date, opened_by, status)
     values ($1, $2, $3, $4::date, $5, 'open') returning id::text`, [hotel, outlet, no, today, owner]);
  await sql(`insert into pos_order_lines (hotel_id, order_id, name, qty, unit_price, tax_rate, added_by)
             values ($1, $2, 'Thali', 1, 1000, 0, $3)`, [hotel, o!.id, owner]);
  return o!.id;
}

beforeAll(async () => {
  const db = await admin();
  try {
    const owner = (await db.query<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'")).rows[0]!;
    await db.query("select set_config('app.user_id', $1, false)", [owner.id]);
    hotel = (await db.query<{ id: string }>(
      "select app.provision_property_unchecked($1, 'Card Machine Test', 'Nowhere')::text as id", [CODE])).rows[0]!.id;
    today = (await db.query<{ d: string }>("select app.business_date($1)::text as d", [hotel])).rows[0]!.d;
    const guest = (await db.query<{ id: string }>(
      "insert into guests (full_name) values ('CMX Guest') returning id::text")).rows[0]!.id;
    stay = (await db.query<{ id: string }>(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
       values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 and code = 'STD'),
               app.business_date($1), app.business_date($1) + 2, 3000, 'confirmed') returning id::text`,
      [hotel, guest])).rows[0]!.id;
    outlet = (await db.query<{ id: string }>(
      "insert into pos_outlets (hotel_id, code, name, staff_id) values ($1, 'CMR', 'CMX Restaurant', $2) returning id::text",
      [hotel, owner.id])).rows[0]!.id;
    for (const role of ["front_desk", "finance", "read_only", "housekeeping"]) {
      const [p] = (await db.query<{ id: string }>(
        `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
         on conflict (email) do update set is_active = true returning id::text`,
        [`cmx-${role}@fidato.in`, `CMX ${role}`, `test-uid-cmx-${role}`])).rows;
      people[role] = p!.id;
      await db.query("delete from staff_hotels where staff_id = $1", [p!.id]);
      await db.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotel, role]);
    }
  } finally { await db.end(); }
}, 180_000);

afterAll(async () => {
  await closePool();
  const db = await admin();
  try {
    for (const t of ["folio_postings folio_postings_append_only", "hotels hotels_no_delete", "pos_order_tenders pos_order_tenders_no_delete_settled", "pos_order_lines pos_order_lines_frozen"]) {
      await db.query(`alter table ${t.split(" ")[0]} disable trigger ${t.split(" ")[1]}`);
    }
    await db.query("delete from payments where hotel_id = $1", [hotel]);
    await db.query("delete from pos_order_tenders where hotel_id = $1", [hotel]);
    await db.query("delete from hotels where id = $1", [hotel]);
  } finally {
    for (const t of ["folio_postings folio_postings_append_only", "hotels hotels_no_delete", "pos_order_tenders pos_order_tenders_no_delete_settled", "pos_order_lines pos_order_lines_frozen"]) {
      await db.query(`alter table ${t.split(" ")[0]} enable trigger ${t.split(" ")[1]}`);
    }
    await db.query("delete from staff_hotels where staff_id = any($1)", [Object.values(people)]);
    await db.query("update staff set is_active = false where id = any($1)", [Object.values(people)]);
    await db.end();
  }
}, 120_000);

describe("the arithmetic, in paise", () => {
  it("works the commission out at the %, takes the typed one first, and leaves a dash for what is missing", () => {
    expect(cardDay(1000000, 1.8, null, 982000)).toEqual({ atPct: 18000, expected: 982000, difference: 0 });
    expect(cardDay(1000000, 1.8, 17500, 982000)).toEqual({ atPct: 18000, expected: 982500, difference: -500 });
    /* ₹333.33 at 1.75% is ₹5.833... - rounded to the paisa, ₹5.83. */
    expect(cardDay(33333, 1.75, null, null)).toEqual({ atPct: 583, expected: 32750, difference: null });
    expect(cardDay(50000, null, null, 49000)).toEqual({ atPct: null, expected: null, difference: null });
  });
});

describe("the machines", () => {
  it("are set up by the owner; the desk and the accountant are refused", async () => {
    for (const role of ["front_desk", "finance"]) {
      expect((await call(people[role]!, "/card-machines", "POST", { name: "X" })).status, role).toBe(403);
    }
    const res = await call("dev-owner", "/card-machines", "POST", { name: "HDFC counter", bank: "HDFC Bank", commissionPct: 1.8 });
    expect(res.status, await res.clone().text()).toBe(200);
    machine = ((await res.json()) as { id: string }).id;
    other = ((await (await call("dev-owner", "/card-machines", "POST", { name: "ICICI bar" })).json()) as { id: string }).id;
    expect((await call("dev-owner", "/card-machines", "POST", { name: "hdfc COUNTER" })).status).toBe(409);
    expect((await call("dev-owner", "/card-machines", "POST", { name: "Y", commissionPct: 100 })).status).toBe(409);
  });

  it("are read by the desk, who picks one; a % left blank stays blank", async () => {
    const res = await call(people["front_desk"]!, "/card-machines");
    expect(res.status).toBe(200);
    const v = (await res.json()) as { machines: { name: string; commissionPct: number | null }[]; required: boolean };
    expect(v.machines.map((m) => [m.name, m.commissionPct])).toEqual([["HDFC counter", 1.8], ["ICICI bar", null]]);
    expect(v.required).toBe(false);
  });
});

describe("a card payment names its machine", () => {
  it("at the desk: kept on the payment; optional while the switch is off", async () => {
    expect((await pay({ method: "Credit Card", amount: 1000, cardMachineId: machine })).status).toBe(200);
    expect((await pay({ method: "Credit Card", amount: 500 })).status).toBe(200);
    /* A machine on cash is not kept. */
    expect((await pay({ method: "Cash", amount: 10, cardMachineId: machine })).status).toBe(200);
    const rows = await sql<{ method: string; m: string | null }>(
      "select method, card_machine_id::text as m from payments where hotel_id = $1 order by created_at", [hotel]);
    expect(rows).toEqual([{ method: "card", m: machine }, { method: "card", m: null }, { method: "cash", m: null }]);
  });

  it("refuses another hotel's or a switched-off machine, and none at all once the switch is on", async () => {
    expect(await reason(await pay({ method: "Credit Card", amount: 1, cardMachineId: "00000000-0000-4000-8000-000000000000" })))
      .toContain("not one of this hotel's");
    await call("dev-owner", `/card-machines/${other}`, "PATCH", { isActive: false });
    expect(await reason(await pay({ method: "Credit Card", amount: 1, cardMachineId: other }))).toContain("switched off");
    expect((await call(people["front_desk"]!, "/card-machine-rules", "PATCH", { required: true })).status).toBe(403);
    expect((await call("dev-owner", "/card-machine-rules", "PATCH", { required: true })).status).toBe(200);
    expect(await reason(await pay({ method: "Credit Card", amount: 1 }))).toContain("which card machine");
  });

  it("at the restaurant: on its card tender, and refused without one while the switch is on", async () => {
    const a = await bill("CMX-1");
    const no = await call("dev-owner", `/till/orders/${a}/settle`, "POST", { method: "card" });
    expect(no.status).toBe(409);
    expect(await reason(no)).toContain("which card machine");
    expect((await sql("select 1 from pos_order_tenders where order_id = $1", [a])).length).toBe(0);
    const yes = await call("dev-owner", `/till/orders/${a}/settle`, "POST", { method: "card", cardMachineId: machine });
    expect(yes.status, await yes.clone().text()).toBe(200);
    const [t] = await sql<{ m: string; amount: string }>(
      "select card_machine_id::text as m, amount::text from pos_order_tenders where order_id = $1", [a]);
    expect(t).toEqual({ m: machine, amount: "1000.00" });
    await call("dev-owner", "/card-machine-rules", "PATCH", { required: false });
  });

  it("a card tender changed to cash afterwards loses its machine", async () => {
    const b = await bill("CMX-2");
    expect((await call("dev-owner", `/till/orders/${b}/settle`, "POST", { method: "card", cardMachineId: machine })).status).toBe(200);
    const [t] = await sql<{ id: string }>("select id::text from pos_order_tenders where order_id = $1", [b]);
    const res = await call("dev-owner", `/till/orders/${b}/tenders/change`, "POST",
      { changes: [{ tenderId: t!.id, method: "cash" }], reason: "Paid in cash after all" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await sql("select method, card_machine_id from pos_order_tenders where order_id = $1", [b]))
      .toEqual([{ method: "cash", card_machine_id: null }]);
  });

  it("a tender changed to card names its machine, refused without one while the switch is on", async () => {
    const c = await bill("CMX-3");
    expect((await call("dev-owner", `/till/orders/${c}/settle`, "POST", { method: "upi" })).status).toBe(200);
    const [t] = await sql<{ id: string }>("select id::text from pos_order_tenders where order_id = $1", [c]);
    const change = (body: Record<string, unknown>) => call("dev-owner", `/till/orders/${c}/tenders/change`, "POST",
      { changes: [{ tenderId: t!.id, method: "card", ...body }], reason: "Paid by card, keyed as UPI" });
    await call("dev-owner", "/card-machine-rules", "PATCH", { required: true });
    const no = await change({});
    expect(no.status).toBe(409);
    expect(await reason(no)).toBe("Say which card machine took this payment. This hotel asks for it on every card payment.");
    expect(await reason(await change({ cardMachineId: other }))).toContain("switched off");
    expect(await sql("select method, card_machine_id from pos_order_tenders where order_id = $1", [c]))
      .toEqual([{ method: "upi", card_machine_id: null }]);
    expect(await sql("select 1 from pos_tender_changes where order_id = $1", [c])).toEqual([]);
    const yes = await change({ cardMachineId: machine });
    expect(yes.status, await yes.clone().text()).toBe(200);
    expect(await sql<{ method: string; m: string }>(
      "select method, card_machine_id::text as m from pos_order_tenders where order_id = $1", [c]))
      .toEqual([{ method: "card", m: machine }]);
    await call("dev-owner", "/card-machine-rules", "PATCH", { required: false });
    /* Back to UPI, so the reconciliation below sums what it did. */
    expect((await call("dev-owner", `/till/orders/${c}/tenders/change`, "POST",
      { changes: [{ tenderId: t!.id, method: "upi" }], reason: "UPI after all" })).status).toBe(200);
  });

  it("a machine that took money is not deleted", async () => {
    expect(await reason(await call("dev-owner", `/card-machines/${machine}`, "DELETE"))).toContain("Switch it Off");
  });
});

describe("the reconciliation", () => {
  type Day = { machine: string; machineId: string | null; taken: number; commissionAtPct: number | null;
               commissionTyped: number | null; expected: number | null; credit: number | null; difference: number | null };
  const read = async (who = "dev-owner") => {
    const res = await call(who, `/card-reconciliation?from=${today}&to=${today}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as { days: Day[]; mayType: boolean };
  };

  it("sums the desk's and the restaurant's card money per machine, a dash where nothing was typed", async () => {
    const v = await read();
    expect(v.days.map((d) => [d.machine, d.taken, d.commissionAtPct, d.expected, d.credit, d.difference])).toEqual([
      ["HDFC counter", 2000, 36, 1964, null, null],
      ["No machine named", 500, null, null, null, null],
    ]);
  });

  it("takes the bank's credit from accounts, and says what is short", async () => {
    const put = (who: string, body: Record<string, unknown>) => call(who, "/card-reconciliation", "PUT", body);
    expect((await put(people["front_desk"]!, { machineId: machine, day: today, credit: 1960 })).status).toBe(403);
    expect((await put(people["finance"]!, { machineId: machine, day: today, credit: -1 })).status).toBe(409);
    expect((await put(people["finance"]!, { machineId: machine, day: today, credit: 1960.5 })).status).toBe(200);
    let hdfc = (await read()).days.find((d) => d.machineId === machine)!;
    expect([hdfc.credit, hdfc.expected, hdfc.difference]).toEqual([1960.5, 1964, -3.5]);
    /* The statement's own commission, typed, comes first. */
    expect((await put(people["finance"]!, { machineId: machine, day: today, credit: 1960.5, commission: 39.5 })).status).toBe(200);
    hdfc = (await read()).days.find((d) => d.machineId === machine)!;
    expect([hdfc.commissionTyped, hdfc.commissionAtPct, hdfc.expected, hdfc.difference]).toEqual([39.5, 36, 1960.5, 0]);
    /* Nothing posted: the ledger has only the payments. */
    expect((await sql("select 1 from folio_postings where hotel_id = $1 and category <> 'payment'", [hotel])).length).toBe(0);
  });

  it("is read by the Viewer, who types nothing; housekeeping and the desk do not read it", async () => {
    expect((await read(people["read_only"])).mayType).toBe(false);
    for (const role of ["housekeeping", "front_desk"]) {
      expect((await call(people[role]!, `/card-reconciliation?from=${today}&to=${today}`)).status, role).toBe(403);
    }
  });
});
