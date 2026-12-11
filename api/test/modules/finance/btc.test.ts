import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   BTC - BILLS SENT TO A COMPANY, SETTLED BILL BY BILL (BT-1, BT-2; 312)

   Each "Bill to company" is an open bill; a company's payment is recorded
   against the bills it pays, with the TDS it kept back on each; paid + TDS
   closes a bill. A payment from before is "not matched to a bill" until
   matched. The City ledger and Money owed by age say the same. And a cash
   payment typed by mistake on a closed company bill is billed to the
   company instead (the owner, 10 Dec).

   Its own two properties (BTX, BTY), deleted afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const admin = async () => new (await import("pg")).default.Pool({ connectionString: SUPER });
async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = await admin();
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const CODE = "BTX";
const OTHER = "BTY";
const A = `BTX Raana Hospitality ${process.pid}`;
const B = `BTX Other Company ${process.pid}`;
const hotels: Record<string, string> = {};
const stays: Record<string, string> = {};
const folios: Record<string, string> = {};
const bills: Record<string, string> = {};
let companyA = "";
let companyB = "";
let today = "";
let yesterday = "";
let tomorrow = "";
const people: Record<string, string> = {};

const call = (who: string, path: string, method = "GET", body?: unknown, code = CODE) =>
  app.request(`/api/hotels/${code}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

type Bill = { id: string; account: string; amount: number; received: number; tds: number; left: number; state: string };
type View = { bills: Bill[]; unmatched: { id: string; account: string; left: number }[] };
const view = async (who = "dev-owner") => {
  const res = await call(who, "/btc");
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as View;
};
const bill = async (key: string) => (await view()).bills.find((b) => b.id === bills[key])!;
const pay = (who: string, lines: unknown[], body: Record<string, unknown> = {}) =>
  call(who, "/btc/payments", "POST",
    { companyId: companyA, receivedOn: today, method: "bank_transfer", reference: "UTR BTX", bills: lines, ...body });
const count = async () =>
  (await sql<{ n: number }>(
    `select (select count(*) from company_payments where hotel_id = $1)
          + (select count(*) from company_payment_bills where hotel_id = $1) as n`, [hotels[CODE]]))[0]!.n;

type Row = { kind: string; cells: Record<string, unknown> };
const reportRows = async (path: string) => {
  const res = await call("dev-owner", path);
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { sections: { rows: Row[] }[] }).sections[0]!.rows;
};

/** A stay on a company's bill (or a guest's), one charge on it. */
async function stay(db: import("pg").Pool, code: string, key: string, company: string | null, charge: number, tax: number) {
  const hotel = hotels[code]!;
  const guest = (await db.query<{ id: string }>(
    "insert into guests (full_name) values ($1) returning id::text", [`BTX Guest ${key}`])).rows[0]!.id;
  stays[key] = (await db.query<{ id: string }>(
    `insert into reservations (hotel_id, reference, guest_id, room_type_id, company_id,
                               check_in, check_out, agreed_rate, status)
     values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 and code = 'STD'), $3,
             app.business_date($1) - 1, app.business_date($1) + 1, $4, 'confirmed')
     returning id::text`, [hotel, guest, company, charge])).rows[0]!.id;
  folios[key] = (await db.query<{ id: string }>(
    `insert into folios (hotel_id, reservation_id, bill_to, company_id)
     values ($1, $2, $3, $4) returning id::text`,
    [hotel, stays[key], company ? "company" : "guest", company])).rows[0]!.id;
  await db.query(
    `insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
     values ($1, $2, app.business_date($1), 'room', 'Room', $3, 5, $4)`, [hotel, folios[key], charge, tax]);
}

async function sendToCompany(code: string, key: string, amount: number) {
  const res = await app.request(`/api/hotels/${code}/stays/${stays[key]}/payments`, {
    method: "POST",
    headers: { "x-dev-staff-id": "dev-owner", "content-type": "application/json" },
    body: JSON.stringify({ method: "Bill to company", amount, folioId: folios[key] }),
  });
  expect(res.status, await res.clone().text()).toBe(200);
  bills[key] = (await sql<{ id: string }>(
    `select fp.id::text from folio_postings fp join payments p on p.posting_id = fp.id
      where fp.folio_id = $1 and p.method = 'city_ledger'`, [folios[key]]))[0]!.id;
}

beforeAll(async () => {
  const db = await admin();
  try {
    const owner = (await db.query<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'")).rows[0]!;
    await db.query("select set_config('app.user_id', $1, false)", [owner.id]);
    for (const code of [CODE, OTHER]) {
      hotels[code] = (await db.query<{ id: string }>(
        "select app.provision_property_unchecked($1, $2, 'Nowhere')::text as id", [code, `BTC Test ${code}`])).rows[0]!.id;
      await db.query("insert into tax_rules (hotel_id, kind, over_amount, rate) values ($1, 'room', 0, 5)", [hotels[code]]);
    }
    ({ d: today, y: yesterday, n: tomorrow } = (await db.query<{ d: string; y: string; n: string }>(
      "select app.business_date($1)::text as d, (app.business_date($1) - 1)::text as y, (app.business_date($1) + 1)::text as n",
      [hotels[CODE]])).rows[0]!);
    for (const [name, set] of [[A, (id: string) => { companyA = id; }], [B, (id: string) => { companyB = id; }]] as const) {
      set((await db.query<{ id: string }>(
        "insert into companies (name, credit_allowed) values ($1, true) returning id::text", [name])).rows[0]!.id);
    }
    await stay(db, CODE, "one", companyA, 1000, 50);
    await stay(db, CODE, "two", companyA, 2000, 100);
    await stay(db, CODE, "three", companyB, 500, 25);
    await stay(db, OTHER, "elsewhere", companyA, 400, 20);
    await stay(db, CODE, "cash", companyA, 1700, 85);
    await stay(db, CODE, "guest", null, 500, 25);
    for (const role of ["front_desk", "housekeeping", "finance", "read_only"]) {
      const [p] = (await db.query<{ id: string }>(
        `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
         on conflict (email) do update set is_active = true returning id::text`,
        [`btx-${role}@fidato.in`, `BTX ${role}`, `test-uid-btx-${role}`])).rows;
      people[role] = p!.id;
      await db.query("delete from staff_hotels where staff_id = $1", [p!.id]);
      await db.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotels[CODE], role]);
    }
    /* Cash typed by mistake, the day before; and a guest's own bill paid in cash. */
    for (const [key, amount] of [["cash", 1785], ["guest", 525]] as const) {
      const [p] = (await db.query<{ id: string }>(
        `insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
         values ($1, $2, $3::date, 'payment', 'Received - Cash', $4, 0, 0) returning id::text`,
        [hotels[CODE], folios[key], yesterday, -amount])).rows;
      await db.query(
        "insert into payments (hotel_id, posting_id, method, method_label, amount) values ($1, $2, 'cash', 'Cash', $3)",
        [hotels[CODE], p!.id, amount]);
      bills[`${key}-paid`] = p!.id;
    }
  } finally { await db.end(); }
  await sendToCompany(CODE, "one", 1050);
  await sendToCompany(CODE, "two", 2100);
  await sendToCompany(CODE, "three", 525);
  await sendToCompany(OTHER, "elsewhere", 420);
  /* A payment recorded before BTC: against the company, not a bill. */
  const old = await call("dev-owner", "/company-payments", "POST",
    { companyId: companyA, amount: 300, receivedOn: today, method: "cheque", reference: "CHQ 1" });
  expect(old.status, await old.clone().text()).toBe(200);
}, 180_000);

afterAll(async () => {
  await closePool();
  const db = await admin();
  try {
    for (const t of ["folio_postings folio_postings_append_only", "hotels hotels_no_delete"]) {
      await db.query(`alter table ${t.split(" ")[0]} disable trigger ${t.split(" ")[1]}`);
    }
    await db.query("delete from hotels where id = any($1)", [Object.values(hotels)]);
  } finally {
    for (const t of ["folio_postings folio_postings_append_only", "hotels hotels_no_delete"]) {
      await db.query(`alter table ${t.split(" ")[0]} enable trigger ${t.split(" ")[1]}`);
    }
    await db.query("delete from staff_hotels where staff_id = any($1)", [Object.values(people)]);
    await db.query("update staff set is_active = false where id = any($1)", [Object.values(people)]);
    await db.query("delete from companies where id = any($1)", [[companyA, companyB]]);
    await db.end();
  }
}, 120_000);

describe("the BTC list", () => {
  it("shows each bill sent to a company as open, and the old payment not matched to a bill", async () => {
    const v = await view(people["finance"]);
    expect([await bill("one"), await bill("two"), await bill("three")].map((b) => [b.account, b.amount, b.left, b.state]))
      .toEqual([[A, 1050, 1050, "open"], [A, 2100, 2100, "open"], [B, 525, 525, "open"]]);
    expect(v.unmatched.map((u) => [u.account, u.left])).toEqual([[A, 300]]);
  });

  it("is not another hotel's: its bill is not listed, and cannot be paid from here", async () => {
    const other = (await sql<{ id: string }>(
      `select fp.id::text from folio_postings fp join payments p on p.posting_id = fp.id
        where fp.folio_id = $1 and p.method = 'city_ledger'`, [folios["elsewhere"]]))[0]!.id;
    expect((await view()).bills.some((b) => b.id === other)).toBe(false);
    const before = await count();
    const res = await pay("dev-owner", [{ id: other, amount: 420 }]);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toContain("not on record");
    expect(await count()).toBe(before);
    /* And this hotel's accountant cannot read the other's list at all: not a hotel of theirs. */
    expect([403, 404]).toContain((await call(people["finance"]!, "/btc", "GET", undefined, OTHER)).status);
  });

  it("is read by whoever reads Company accounts, not housekeeping", async () => {
    expect((await call(people["housekeeping"]!, "/btc")).status).toBe(403);
  });
});

describe("a company's payment against chosen bills", () => {
  it("is recorded by accounts or the desk, never housekeeping or the Viewer", async () => {
    const before = await count();
    for (const role of ["housekeeping", "read_only"]) {
      expect((await pay(people[role]!, [{ id: bills["one"], amount: 100 }])).status, role).toBe(403);
    }
    expect(await count()).toBe(before);
  });

  it("refuses, in words, what does not fit, and writes nothing", async () => {
    const before = await count();
    for (const [why, lines, body] of [
      ["more than the bill", [{ id: bills["one"], amount: 1050.01 }], {}],
      ["more than the bill with its TDS", [{ id: bills["one"], amount: 1000, tdsSection: "194J", tdsAmount: 50.01 }], {}],
      ["another company's bill", [{ id: bills["three"], amount: 100 }], {}],
      ["TDS with no section", [{ id: bills["one"], amount: 100, tdsAmount: 10 }], {}],
      ["a section that is not one", [{ id: bills["one"], amount: 100, tdsSection: "194Z", tdsAmount: 10 }], {}],
      ["TDS alone", [{ id: bills["one"], amount: 0, tdsSection: "194C", tdsAmount: 10 }], {}],
      ["one bill twice", [{ id: bills["one"], amount: 1 }, { id: bills["one"], amount: 1 }], {}],
      ["paise past the second place", [{ id: bills["one"], amount: 1.005 }], {}],
      ["no bill", [], {}],
      ["after today", [{ id: bills["one"], amount: 1 }], { receivedOn: tomorrow }],
      ["cash (D27-242)", [{ id: bills["one"], amount: 1 }], { method: "cash" }],
    ] as const) {
      const res = await pay(people["finance"]!, [...lines], body);
      expect(res.status, why).toBe(409);
      expect(((await res.json()) as { reason?: string }).reason, why).toBeTruthy();
    }
    expect(await count()).toBe(before);
  });

  it("pays part of a bill, leaving the rest open as Part paid", async () => {
    const res = await pay(people["finance"]!, [{ id: bills["one"], amount: 500 }]);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await bill("one")).toMatchObject({ received: 500, tds: 0, left: 550, state: "part" });
  });

  it("closes a bill with the payment and the TDS the company kept back, to the paisa", async () => {
    const res = await pay(people["finance"]!,
      [{ id: bills["one"], amount: 444.99, tdsSection: "194J", tdsAmount: 105.01 }], { reference: "UTR 2" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await bill("one")).toMatchObject({ received: 944.99, tds: 105.01, left: 0, state: "paid" });
    /* Nothing more goes on a paid bill. */
    const more = await pay(people["finance"]!, [{ id: bills["one"], amount: 0.01 }]);
    expect(more.status).toBe(409);
  });

  it("is a receipt in the day book by its way, and the TDS beside it is not money", async () => {
    const res = await call("dev-owner", `/accounting/day-book?from=${today}&to=${today}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const book = (await res.json()) as {
      total: { companyReceipt: number };
      companyReceipts: { reference: string | null; amount: number; tds: number }[];
    };
    expect(Math.round(book.total.companyReceipt * 100)).toBe(30000 + 50000 + 44499);
    expect(book.companyReceipts.find((r) => r.reference === "UTR 2")).toMatchObject({ amount: 444.99, tds: 105.01 });
  });

  it("keeps a paid bill from being reversed until the company's payment is", async () => {
    const res = await call("dev-owner", `/stays/${stays["one"]}/charges/${bills["one"]}/reverse`, "POST", { reason: "test" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toContain("Reverse that payment on Company accounts first");
  });
});

describe("a payment recorded before BTC", () => {
  it("is matched to bills, never past what it has left", async () => {
    const [old] = (await view()).unmatched;
    const over = await call(people["finance"]!, `/btc/payments/${old!.id}/match`, "POST", { bills: [{ id: bills["two"], amount: 300.01 }] });
    expect(over.status).toBe(409);
    const ok = await call(people["finance"]!, `/btc/payments/${old!.id}/match`, "POST", { bills: [{ id: bills["two"], amount: 300 }] });
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(await bill("two")).toMatchObject({ received: 300, left: 1800, state: "part" });
    expect((await view()).unmatched).toEqual([]);
  });
});

describe("the reports agree with the BTC list", () => {
  it("the City ledger's Closing and Money owed by age's Total are what is left on the bills, less what is not matched", async () => {
    /* One more payment, not matched to a bill: set against the oldest bill. */
    const loose = await call("dev-owner", "/company-payments", "POST",
      { companyId: companyA, amount: 200, receivedOn: today, method: "upi", reference: "UPI 9" });
    expect(loose.status).toBe(200);
    const v = await view();
    const left = v.bills.filter((b) => b.account === A).reduce((t, b) => t + Math.round(b.left * 100), 0);
    const loose_ = v.unmatched.filter((u) => u.account === A).reduce((t, u) => t + Math.round(u.left * 100), 0);
    expect([left, loose_]).toEqual([180000, 20000]);

    const city = (await reportRows(`/reports/city-ledger?from=2000-01-01&asOn=${today}`))
      .find((r) => r.kind === "row" && r.cells["account"] === A)!.cells;
    expect(city).toMatchObject({ debit: 3150, credit: 1444.99, tds: 105.01, closing: 1600 });
    expect(Math.round(Number(city["closing"]) * 100)).toBe(left - loose_);

    const aged = (await reportRows(`/reports/dues-by-age?asOn=${today}`))
      .find((r) => r.kind === "row" && r.cells["account"] === A)!.cells;
    expect(aged["total"]).toBe(1600);
    expect(aged["ahead"]).toBe(0);

    /* The Manager report's City Ledger closes on the same figure for the hotel. */
    const manager = (await (await call("dev-owner", `/reports/manager?asOn=${today}`)).json()) as
      { sections: { key: string; rows: Row[] }[] };
    const lines = manager.sections.find((s) => s.key === "city-ledger")!.rows;
    const at = (label: string) => lines.find((r) => r.cells["label"] === label)!.cells["today"];
    const all = (await reportRows(`/reports/city-ledger?from=2000-01-01&asOn=${today}`)).find((r) => r.kind === "total")!.cells;
    expect([at("TDS Deducted"), at("Closing Balance")]).toEqual([105.01, all["closing"]]);
  });

  it("a company's payment reversed takes its bills and its TDS back with it", async () => {
    const [p] = await sql<{ id: string }>(
      "select id::text from company_payments where hotel_id = $1 and reference = 'UTR 2'", [hotels[CODE]]);
    const res = await call("dev-owner", `/company-payments/${p!.id}/reverse`, "POST", { reason: "bounced" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await bill("one")).toMatchObject({ received: 500, tds: 0, left: 550, state: "part" });
    const city = (await reportRows(`/reports/city-ledger?from=2000-01-01&asOn=${today}`))
      .find((r) => r.kind === "row" && r.cells["account"] === A)!.cells;
    expect(city).toMatchObject({ tds: 0, closing: 2150 });
  });
});

describe("correcting a cash payment typed on a closed company bill (the owner, 10 Dec)", () => {
  const to = (who: string, key: string, body: Record<string, unknown>) =>
    call(who, `/stays/${stays[key]}/payments/${bills[`${key}-paid`]}/to-company`, "POST", body);
  const ok = { amount: 1785, reason: "Billed to Raana, typed as cash" };

  it("refuses an open bill", async () => {
    const res = await to("dev-owner", "cash", ok);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toContain("still open");
    await sql("update folios set status = 'closed', closed_at = now() where id = any($1)", [[folios["cash"], folios["guest"]]]);
  });

  it("is the owner's, an Admin's or the GM's: the desk and the accountant are refused", async () => {
    for (const role of ["front_desk", "finance"]) {
      expect((await to(people[role]!, "cash", ok)).status, role).toBe(403);
    }
  });

  it("refuses another amount, no reason, and a bill with no company", async () => {
    for (const [why, body] of [
      ["a part", { ...ok, amount: 1700 }], ["no reason", { amount: 1785 }],
    ] as const) {
      expect((await to("dev-owner", "cash", body)).status, why).toBe(409);
    }
    const res = await to("dev-owner", "guest", { amount: 525, reason: "x" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toContain("no company");
  });

  it("takes the cash back today and bills the company, the bill staying at ₹0 and closed", async () => {
    const res = await to("dev-owner", "cash", ok);
    expect(res.status, await res.clone().text()).toBe(200);
    const lines = await sql<{ id: string; day: string; amount: string; method: string; pay: string; reverses: string | null }>(
      `select fp.id::text, fp.business_date::text as day, fp.amount::text, p.method, p.amount::text as pay, fp.reverses_id::text as reverses
         from folio_postings fp left join payments p on p.posting_id = fp.id
        where fp.folio_id = $1 and fp.category = 'payment' order by fp.id`, [folios["cash"]]);
    expect(lines.map((l) => [l.day, l.amount, l.method, l.pay, l.reverses])).toEqual([
      [yesterday, "-1785.00", "cash", "1785.00", null],
      [today, "1785.00", "cash", "-1785.00", null],
      [today, "-1785.00", "city_ledger", "1785.00", null],
    ]);
    const [{ balance, status }] = await sql<{ balance: string; status: string }>(
      "select app.folio_balance($1)::text as balance, status from folios where id = $1", [folios["cash"]]) as [{ balance: string; status: string }];
    expect([balance, status]).toEqual(["0.00", "closed"]);
    /* The cash is out of today's money by its way; yesterday's is as it was. */
    const [{ y, t }] = await sql<{ y: string; t: string }>(
      `select coalesce(sum(-fp.amount) filter (where fp.business_date = $2::date), 0)::text as y,
              coalesce(sum(-fp.amount) filter (where fp.business_date = $3::date), 0)::text as t
         from folio_postings fp join payments p on p.posting_id = fp.id
        where fp.hotel_id = $1 and p.method = 'cash' and fp.folio_id = $4`,
      [hotels[CODE], yesterday, today, folios["cash"]]) as [{ y: string; t: string }];
    expect([y, t]).toEqual(["1785.00", "-1785.00"]);
    /* And it is an open bill of the company's on BTC. */
    const sent = (await view()).bills.find((b) => b.id === lines[2]!.id)!;
    expect(sent).toMatchObject({ account: A, amount: 1785, left: 1785, state: "open" });
  });

  it("the bill's lines say the payment was moved, and only that payment (release 44 FIN2)", async () => {
    const res = await call("dev-owner", `/stays/${stays["cash"]}/postings`);
    expect(res.status).toBe(200);
    const lines = (await res.json()) as { id: string; moved?: boolean; category: string }[];
    const moved = lines.filter((l) => l.moved).map((l) => l.id);
    expect(moved).toEqual([bills["cash-paid"]]);
  });

  it("is done once, and neither side is reversed afterwards", async () => {
    expect((await to("dev-owner", "cash", ok)).status).toBe(409);
    const [back] = await sql<{ id: string }>(
      "select id::text from folio_postings where folio_id = $1 and source_type = 'to_company'", [folios["cash"]]);
    for (const posting of [bills["cash-paid"], back!.id]) {
      const res = await call("dev-owner", `/stays/${stays["cash"]}/charges/${posting}/reverse`, "POST", { reason: "test" });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { reason: string }).reason).toContain("moved to the company's bill");
    }
  });
});
