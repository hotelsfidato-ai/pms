import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   RELEASE 42, LANE FIN (migrations 315, 316)

   1 The advance receipt: a number from its own series when money is taken
     on a booking or a guest in house, one for a payment in several ways,
     none for "Bill to company"; read to print by any of its lines.
   2 The desk's discount at check-out: up to the hotel's cap with a reason;
     above it a request the GM approves, which posts it; never after a tax
     invoice; the cap and the reasons are the GM's.
   3 A company's opening bills: added, listed on BTC, paid like a BTC bill,
     on the City ledger and Money owed by age, taken back once; and the
     Companies template.

   Its own property (RFX), deleted afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const admin = async () => new (await import("pg")).default.Pool({ connectionString: SUPER });
async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = await admin();
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const CODE = "RFX";
let hotel = "";
let today = "";
let firstDay = "";
const stays: Record<string, string> = {};
const people: Record<string, string> = {};
const companies: string[] = [];
const CO = `RFX Sharma Engineering ${process.pid}`;

const call = (who: string, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async <T>(res: Response, status = 200): Promise<T> => {
  expect(res.status, await res.clone().text()).toBe(status);
  return (await res.json()) as T;
};

async function stay(db: import("pg").Pool, key: string, status: string, room: number) {
  const guest = (await db.query<{ id: string }>(
    "insert into guests (full_name) values ($1) returning id::text", [`RFX Guest ${key}`])).rows[0]!.id;
  stays[key] = (await db.query<{ id: string }>(
    `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
     values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 and code = 'STD'),
             app.business_date($1) - 1, app.business_date($1) + 1, $3, $4) returning id::text`,
    [hotel, guest, room || 1000, status])).rows[0]!.id;
  if (room) {
    const folio = (await db.query<{ id: string }>(
      "insert into folios (hotel_id, reservation_id) values ($1, $2) returning id::text", [hotel, stays[key]])).rows[0]!.id;
    await db.query(
      `insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
       values ($1, $2, app.business_date($1), 'room', 'Room', $3, 5, $4)`, [hotel, folio, room, room * 0.05]);
  }
}

beforeAll(async () => {
  const db = await admin();
  try {
    const owner = (await db.query<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'")).rows[0]!;
    await db.query("select set_config('app.user_id', $1, false)", [owner.id]);
    hotel = (await db.query<{ id: string }>(
      "select app.provision_property_unchecked($1, 'FIN Test', 'Nowhere')::text as id", [CODE])).rows[0]!.id;
    await db.query("insert into tax_rules (hotel_id, kind, over_amount, rate) values ($1, 'room', 0, 5)", [hotel]);
    ({ d: today, f: firstDay } = (await db.query<{ d: string; f: string }>(
      "select app.business_date($1)::text as d, app.backfill_first_day($1)::text as f", [hotel])).rows[0]!);
    await stay(db, "booking", "confirmed", 0);
    await stay(db, "inhouse", "checked_in", 1000);
    await stay(db, "out", "checked_out", 1000);
    await stay(db, "asks", "checked_in", 2000);
    for (const role of ["front_desk", "gm", "finance", "housekeeping"]) {
      const [p] = (await db.query<{ id: string }>(
        `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
         on conflict (email) do update set is_active = true returning id::text`,
        [`rfx-${role}@fidato.in`, `RFX ${role}`, `test-uid-rfx-${role}`])).rows;
      people[role] = p!.id;
      await db.query("delete from staff_hotels where staff_id = $1", [p!.id]);
      await db.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotel, role]);
    }
    companies.push((await db.query<{ id: string }>(
      "insert into companies (name, credit_allowed) values ($1, true) returning id::text", [CO])).rows[0]!.id);
  } finally { await db.end(); }
}, 180_000);

afterAll(async () => {
  await closePool();
  const db = await admin();
  try {
    /* The test issued an invoice and its credit note: issued invoices are never deleted but here. */
    for (const t of ["folio_postings folio_postings_append_only", "hotels hotels_no_delete", "invoices invoices_immutable"]) {
      await db.query(`alter table ${t.split(" ")[0]} disable trigger ${t.split(" ")[1]}`);
    }
    await db.query("delete from hotels where id = $1", [hotel]);
  } finally {
    /* The test issued an invoice and its credit note: issued invoices are never deleted but here. */
    for (const t of ["folio_postings folio_postings_append_only", "hotels hotels_no_delete", "invoices invoices_immutable"]) {
      await db.query(`alter table ${t.split(" ")[0]} enable trigger ${t.split(" ")[1]}`);
    }
    await db.query("delete from staff_hotels where staff_id = any($1)", [Object.values(people)]);
    await db.query("update staff set is_active = false where id = any($1)", [Object.values(people)]);
    const made = await db.query<{ id: string }>("select id::text from companies where name like 'RFX %'");
    await db.query("delete from companies where id = any($1)", [[...companies, ...made.rows.map((r) => r.id)]]);
    await db.end();
  }
}, 120_000);

type Taken = { ok: true; data: { id: string; receipt: string | null } };
const pay = (key: string, body: Record<string, unknown>, idem?: string) =>
  call(people["front_desk"]!, `/stays/${stays[key]}/payments`, "POST",
    { businessDate: today, heldAsCredit: true, ...body }, idem ? { "idempotency-key": idem } : {});

describe("the advance receipt", () => {
  let first = "";
  it("numbers money taken on a booking from its own series, and a repeat press keeps the number", async () => {
    const idem = crypto.randomUUID();
    const t = await json<Taken>(await pay("booking", { method: "Cash", amount: 2000 }, idem));
    expect(t.data.receipt).toMatch(/^ADV\/RFX\/\d{4}-\d{2}\/0001$/);
    first = t.data.receipt!;
    const again = await json<Taken>(await pay("booking", { method: "Cash", amount: 2000 }, idem));
    expect(again.data.receipt).toBe(first);
    const r = await json<{ number: string; amount: number; guest: string; lines: { method: string }[]; takenBy: string | null }>(
      await call(people["front_desk"]!, `/stays/${stays["booking"]}/receipts/${t.data.id}`));
    expect([r.number, r.amount, r.guest, r.lines.map((l) => l.method)]).toEqual([first, 2000, "RFX Guest booking", ["Cash"]]);
    expect(r.takenBy).toBe("RFX front_desk");
  });

  it("keeps the UPI reference and gives one receipt to a payment in two ways", async () => {
    const t = await json<Taken>(await pay("inhouse", {
      amount: 700, reference: "UPI 4471", lines: [{ method: "Cash", amount: 200 }, { method: "UPI", amount: 500 }],
    }));
    expect(t.data.receipt).toMatch(/\/0002$/);
    const second = (await sql<{ id: string }>(
      `select p.posting_id::text as id from payments p where p.receipt_id = (select receipt_id from payments where posting_id = $1)
        and p.posting_id <> $1`, [t.data.id]))[0]!.id;
    const r = await json<{ number: string; amount: number; lines: { method: string; reference: string | null }[] }>(
      await call(people["front_desk"]!, `/stays/${stays["inhouse"]}/receipts/${second}`));
    expect([r.number, r.amount]).toEqual([t.data.receipt, 700]);
    expect(r.lines.map((l) => [l.method, l.reference])).toEqual([["Cash", null], ["UPI", "UPI 4471"]]);
  });

  it("gives none for Bill to company or after check-out, and is not housekeeping's to read", async () => {
    await sql("update companies set credit_allowed = true where id = $1", [companies[0]]);
    await sql("update folios set company_id = $2, bill_to = 'company' where reservation_id = $1", [stays["out"], companies[0]]);
    await sql("update reservations set status = 'checked_in' where id = $1", [stays["out"]]);
    const btc = await json<Taken>(await pay("out", { method: "Bill to company", amount: 50 }));
    expect(btc.data.receipt).toBeNull();
    expect((await call(people["front_desk"]!, `/stays/${stays["out"]}/receipts/${btc.data.id}`)).status).toBe(404);
    await sql("update reservations set status = 'checked_out' where id = $1", [stays["out"]]);
    const late = await json<Taken>(await pay("out", { method: "Cash", amount: 10 }));
    expect(late.data.receipt).toBeNull();
    const any = (await sql<{ id: string }>("select posting_id::text as id from advance_receipts where hotel_id = $1 limit 1", [hotel]))[0]!.id;
    expect((await call(people["housekeeping"]!, `/stays/${stays["booking"]}/receipts/${any}`)).status).toBe(403);
  });
});

type Line = { amount: string; tax_amount: string; description: string };
const discountLines = (key: string) => sql<Line>(
  `select fp.amount::text, fp.tax_amount::text, fp.description from folio_postings fp join folios f on f.id = fp.folio_id
    where f.reservation_id = $1 and fp.category = 'discount' order by fp.id`, [stays[key]]);

describe("the desk's discount at check-out", () => {
  it("is given by the desk up to the cap, with a reason, as a discount line at the room's rate", async () => {
    const v = await json<{ cap: number; reasons: string[]; roomCharges: number }>(
      await call(people["front_desk"]!, `/stays/${stays["inhouse"]}/discount`));
    expect([v.cap, v.reasons, v.roomCharges]).toEqual([10, ["Regular guest", "Complaint", "Management approved", "Corporate"], 1000]);
    const r = await json<{ given: boolean; amount: number }>(await call(people["front_desk"]!,
      `/stays/${stays["inhouse"]}/discount`, "POST", { percent: 10, reason: "Complaint" }));
    expect([r.given, r.amount]).toEqual([true, 100]);
    expect(await discountLines("inhouse")).toEqual([{ amount: "-100.00", tax_amount: "-5.00", description: "Discount 10%: Complaint" }]);
  });

  it("refuses a reason not on the list, and anything after check-out, writing nothing", async () => {
    const bad = await json<{ reason: string }>(await call(people["front_desk"]!,
      `/stays/${stays["asks"]}/discount`, "POST", { percent: 5, reason: "Friend of mine" }), 409);
    expect(bad.reason).toContain("hotel's list");
    const gone = await json<{ reason: string }>(await call(people["front_desk"]!,
      `/stays/${stays["out"]}/discount`, "POST", { percent: 5, reason: "Complaint" }), 409);
    expect(gone.reason).toContain("in the house");
    expect(await discountLines("asks")).toEqual([]);
  });

  it("refuses one after a tax invoice", async () => {
    const folio = (await sql<{ id: string }>("select id::text from folios where reservation_id = $1", [stays["asks"]]))[0]!.id;
    const [inv] = await sql<{ id: string }>(
      `insert into invoices (hotel_id, folio_id, number, fin_year, total, tax_total)
       values ($1, $2, 'RFX/TEST/1', '2026-27', 2100, 100) returning id::text`, [hotel, folio]);
    const r = await json<{ reason: string }>(await call(people["front_desk"]!,
      `/stays/${stays["asks"]}/discount`, "POST", { percent: 5, reason: "Complaint" }), 409);
    expect(r.reason).toContain("tax invoice RFX/TEST/1");
    /* Cancelled by its credit note, the stay may take a discount again. */
    await sql(
      `insert into invoices (hotel_id, folio_id, number, fin_year, total, tax_total, credits_id, reason)
       values ($1, $2, 'RFX/TEST/2', '2026-27', -2100, -100, $3, 'test')`, [hotel, folio, inv!.id]);
  });

  it("above the cap goes to the GM, and the GM's yes posts it", async () => {
    const r = await json<{ given: boolean; asked: boolean }>(await call(people["front_desk"]!,
      `/stays/${stays["asks"]}/discount`, "POST", { percent: 25, reason: "Corporate", note: "their contract" }));
    expect([r.given, r.asked]).toEqual([false, true]);
    expect(await discountLines("asks")).toEqual([]);
    const again = await json<{ reason: string }>(await call(people["front_desk"]!,
      `/stays/${stays["asks"]}/discount`, "POST", { percent: 20, reason: "Corporate" }), 409);
    expect(again.reason).toContain("with the GM");
    const approval = (await sql<{ id: string }>(
      "select id::text from approvals where hotel_id = $1 and subject_table = 'bill_discounts' and status = 'pending'", [hotel]))[0]!.id;
    /* The one who asked cannot approve it. */
    expect((await call(people["front_desk"]!, `/approvals/${approval}/approved`, "POST", {})).status).not.toBe(200);
    await json(await call(people["gm"]!, `/approvals/${approval}/approved`, "POST", {}));
    expect(await discountLines("asks")).toEqual([{ amount: "-500.00", tax_amount: "-25.00", description: "Discount 25%: Corporate" }]);
    expect((await sql<{ status: string }>("select status from bill_discounts where approval_id = $1", [approval]))[0]!.status)
      .toBe("approved");
  });

  it("has its cap and reasons set by the GM, not the desk", async () => {
    expect((await call(people["front_desk"]!, "/discount-rules", "PUT", { cap: 50, reasons: ["Any"] })).status).toBe(403);
    expect((await json<{ reason: string }>(await call(people["gm"]!, "/discount-rules", "PUT", { cap: 15, reasons: [] }), 409)).reason)
      .toContain("at least one reason");
    await json(await call(people["gm"]!, "/discount-rules", "PUT", { cap: 15, reasons: ["Regular guest", "Long stay"] }));
    expect(await json(await call(people["gm"]!, "/discount-rules"))).toEqual({ cap: 15, reasons: ["Regular guest", "Long stay"] });
    /* The desk reads them with the stay's own discount. */
    expect((await json<{ cap: number }>(await call(people["front_desk"]!, `/stays/${stays["inhouse"]}/discount`))).cap).toBe(15);
  });
});

describe("a company's opening bills", () => {
  let bill = "";
  const old = () => {
    const d = new Date(`${firstDay}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 40);
    return d.toISOString().slice(0, 10);
  };

  it("are added by accounts, before the first day only, once per old number", async () => {
    expect((await call(people["front_desk"]!, "/opening-bills", "POST",
      { companyId: companies[0], reference: "HM/1", billDate: old(), amount: 8400 })).status).toBe(409);
    const late = await json<{ reason: string }>(await call(people["finance"]!, "/opening-bills", "POST",
      { companyId: companies[0], reference: "HM/1", billDate: firstDay, amount: 8400 }), 409);
    expect(late.reason).toContain("before the hotel's first day");
    bill = (await json<{ id: string }>(await call(people["finance"]!, "/opening-bills", "POST",
      { companyId: companies[0], reference: "HM/1", billDate: old(), amount: 8400 }))).id;
    expect((await json<{ reason: string }>(await call(people["finance"]!, "/opening-bills", "POST",
      { companyId: companies[0], reference: "hm/1", billDate: old(), amount: 10 }), 409)).reason).toContain("already has");
  });

  it("can be paid from Company accounts: a company that owes only an opening bill is on Who paid (FIN-43)", async () => {
    const whoPaid = async () => (await json<{ accounts: { companyId: string | null }[] }>(
      await call(people["finance"]!, "/company-payments"))).accounts.map((a) => a.companyId);
    expect(await whoPaid()).toContain(companies[0]);
    /* One whose only opening bill was taken back owes nothing, so it is not. */
    const [co] = await sql<{ id: string }>("insert into companies (name) values ('RFX Taken Back') returning id::text");
    const id = (await json<{ id: string }>(await call(people["finance"]!, "/opening-bills", "POST",
      { companyId: co!.id, reference: "HM/5", billDate: old(), amount: 90 }))).id;
    expect(await whoPaid()).toContain(co!.id);
    await json(await call(people["finance"]!, `/opening-bills/${id}/take-back`, "POST", { reason: "not ours" }));
    expect(await whoPaid()).not.toContain(co!.id);
  });

  it("are listed on BTC, paid like a BTC bill, and the City ledger and Money owed by age count them", async () => {
    type B = { id: string; opening: boolean; amount: number; left: number; reference: string | null };
    const v = await json<{ bills: B[] }>(await call(people["finance"]!, "/btc"));
    expect(v.bills.find((b) => b.id === bill)).toMatchObject({ opening: true, amount: 8400, left: 8400, reference: "HM/1" });
    await json(await call(people["finance"]!, "/btc/payments", "POST", {
      companyId: companies[0], receivedOn: today, method: "bank_transfer", reference: "UTR 9",
      bills: [{ id: bill, amount: 4000, tdsSection: "194J", tdsAmount: 400 }],
    }));
    const after = await json<{ bills: B[] }>(await call(people["finance"]!, "/btc"));
    expect(after.bills.find((b) => b.id === bill)!.left).toBe(4000);

    const ledger = await json<{ sections: { rows: { cells: Record<string, unknown> }[] }[] }>(
      await app.request(`/api/hotels/${CODE}/reports/city-ledger?from=${today}&asOn=${today}`, { headers: { "x-dev-staff-id": "dev-owner" } }));
    const row = ledger.sections[0]!.rows.find((r) => r.cells["account"] === CO)!;
    expect([row.cells["opening"], row.cells["credit"], row.cells["tds"], row.cells["closing"]]).toEqual([8400, 4000, 400, 4000 + 50]);
    const aged = await json<{ sections: { rows: { cells: Record<string, unknown> }[] }[] }>(
      await app.request(`/api/hotels/${CODE}/reports/dues-by-age?asOn=${today}`, { headers: { "x-dev-staff-id": "dev-owner" } }));
    expect(aged.sections[0]!.rows.find((r) => r.cells["account"] === CO)!.cells["total"]).toBe(4050);
  });

  it("are taken back only while nothing stands paid on them", async () => {
    const r = await json<{ reason: string }>(await call(people["finance"]!, `/opening-bills/${bill}/take-back`, "POST",
      { reason: "typed twice" }), 409);
    expect(r.reason).toContain("Reverse that payment");
    const other = (await json<{ id: string }>(await call(people["finance"]!, "/opening-bills", "POST",
      { companyId: companies[0], reference: "HM/2", billDate: old(), amount: 100 }))).id;
    await json(await call(people["finance"]!, `/opening-bills/${other}/take-back`, "POST", { reason: "not ours" }));
    expect((await json<{ bills: { id: string }[] }>(await call(people["finance"]!, "/btc"))).bills.some((b) => b.id === other)).toBe(false);
  });

  it("come in with their companies from the Companies template: checked first, then saved", async () => {
    const rows = [
      { name: "RFX New Traders", gstin: "27AAACR1234F1ZT", creditAllowed: "yes", creditLimit: "50000",
        reference: "HM/77", billDate: "01/01/2020", amount: "1,500" },
      { name: "RFX New Traders", reference: "HM/78", billDate: "02/01/2020", amount: "500" },
      { name: CO, reference: "HM/3", billDate: "03/01/2020", amount: "250" },
      { name: "RFX Bad Ltd", gstin: "XYZ" },
      { name: "RFX Later", reference: "HM/9", billDate: "01/01/2999", amount: "10" },
    ];
    expect((await call(people["finance"]!, "/companies/import", "POST", { rows, dryRun: true })).status).toBe(403);
    const dry = await json<{ creates: number; updates: number; rejected: number }>(
      await call(people["gm"]!, "/companies/import", "POST", { rows, dryRun: true }));
    expect([dry.creates, dry.updates, dry.rejected]).toEqual([2, 1, 2]);
    expect((await sql("select 1 from companies where name = 'RFX New Traders'")).length).toBe(0);
    await json(await call(people["gm"]!, "/companies/import", "POST", { rows, dryRun: false }));
    const made = await sql<{ credit_allowed: boolean; credit_limit: string; owed: string }>(
      `select credit_allowed, credit_limit::text, app.company_owes(id)::text as owed from companies where name = 'RFX New Traders'`);
    expect(made).toEqual([{ credit_allowed: true, credit_limit: "50000.00", owed: "2000.00" }]);
    expect((await sql("select 1 from company_opening_bills where reference = 'HM/3' and company_id = $1", [companies[0]])).length).toBe(1);
  }, 90_000);
});

/* LANE STAY'S EACH-NIGHT PRICE (313), as finance counts the nights to come:
   a 3-night booking whose second night (the Saturday) costs more. The bill's
   nights to come are each at its own price and its own GST, so the Due is
   their sum - not the arrival night's price times three. */
describe("the nights to come, each at its own price", () => {
  it("prices each night as kept, and the Due is their sum with GST", async () => {
    const db = await admin();
    let stayId = "";
    try {
      const guest = (await db.query<{ id: string }>(
        "insert into guests (full_name) values ('RFX Guest weekend') returning id::text")).rows[0]!.id;
      stayId = (await db.query<{ id: string }>(
        `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
         values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 and code = 'STD'),
                 app.business_date($1), app.business_date($1) + 3, 3999, 'confirmed') returning id::text`,
        [hotel, guest])).rows[0]!.id;
      await db.query(
        `insert into reservation_nights (hotel_id, reservation_id, for_date, price_before_tax)
         select $1, $2, app.business_date($1) + i, p from unnest(array[0, 1, 2], array[3999, 4499, 3999]) as t(i, p)`,
        [hotel, stayId]);
      await db.query("insert into folios (hotel_id, reservation_id) values ($1, $2)", [hotel, stayId]);
    } finally { await db.end(); }
    const bill = await json<{ nightsToCome: number; toCome: { rate: number; tax: number | null }[] }>(
      await call(people["front_desk"]!, `/stays/${stayId}/bill`));
    expect(bill.nightsToCome).toBe(3);
    expect(bill.toCome.map((n) => [n.rate, n.tax])).toEqual([[3999, 199.95], [4499, 224.95], [3999, 199.95]]);
    const due = bill.toCome.reduce((t, n) => t + Math.round((n.rate + n.tax!) * 100), 0) / 100;
    expect(due).toBe(13121.85);
  });
});

