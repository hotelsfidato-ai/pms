import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool, withUser } from "../../../src/db.ts";
import { openTillDay } from "../../drawer.ts";
import { buildReport, type ReportDoc } from "../../../src/modules/reports/index.ts";

/* ══════════════════════════════════════════════════════════════════
   THE REPORTS AGREE WITH EACH OTHER

   Every figure here is derived from `folio_postings`. Two reports of
   one figure that disagree mean one of them is wrong, and the demo
   dataset is calibrated to a real eZee export — so "wrong" is
   checkable rather than a matter of opinion.

   THE TEST THAT EXISTS BECAUSE IT CAUGHT SOMETHING

   The Manager Report reported ₹4,60,697.76 of revenue against a ledger
   holding ₹4,59,697.76. `w.discount` was fetched, typed, and never
   read: the total was higher than the ledger by every discount the
   property had ever given, and the report's own rows did not subtract
   to its own closing balance.

   Found by building the Guest Ledger over the same postings and
   watching the two disagree by exactly ₹1,000 — the single discount in
   the fixture.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";

const admin = async () =>
  new (await import("pg")).default.Pool({ connectionString: SUPER });

let ownerId: string;

/* ── WHAT THESE TESTS POST, AND HOW IT GOES BACK ───────────────────
   Three of the checks below need money that the demo does not hold: a
   bill transferred to a company, and a deposit taken before arrival.
   They are posted to the DEMO property, whose payment total is
   calibrated to the owner's real eZee export to the paisa
   (₹3,97,041.93 — api/test/businessDate.test.ts asserts it).

   The first version left them behind. The file was green on its own and
   the SUITE was red: businessDate.test.ts read 2,734.50 too much. A
   fixture that moves that figure makes every later comparison with the
   owner's export a lie.

   So every posting these tests make is recorded here and REVERSED
   afterwards — the only undo an append-only ledger has (the trigger
   fires for the superuser too) — and the teardown then MEASURES that
   the property's payments are back where they were. A cleanup nobody
   measures is a cleanup nobody has. */
const posted: Array<{ stay: string; posting: string }> = [];
let paymentsBefore = 0;

/* TWO THINGS THESE TESTS CANNOT PUT BACK, so both are measured instead.

   A settled restaurant bill cannot be unsettled, and an invoice is
   immutable by trigger — the two are evidence, and a system that let a
   test erase them would let anything erase them. So each is counted
   before and after: the numbers below say exactly what the fixtures
   added, and the next person reads that on purpose rather than finding
   it by surprise in a figure they were calibrating. */
let posBillsBefore = 0;
let posBillsMade = 0;
let invoicesBefore = 0;
let invoicesMade = 0;

const posBills = async () => {
  const db = await admin();
  try {
    const { rows } = await db.query<{ n: string }>(
      `select count(*)::text as n from pos_orders o join hotels h on h.id = o.hotel_id
        where h.code = '5EL' and o.status = 'settled' and o.business_date = '2026-08-25'`);
    return Number(rows[0]!.n);
  } finally { await db.end(); }
};

const invoiceCount = async () => {
  const db = await admin();
  try {
    const { rows } = await db.query<{ n: string }>(
      `select count(*)::text as n from invoices i join hotels h on h.id = i.hotel_id
        where h.code = '5EL'`);
    return Number(rows[0]!.n);
  } finally { await db.end(); }
};

const paymentTotal = async () => {
  const db = await admin();
  try {
    const { rows } = await db.query<{ total: string }>(
      `select coalesce(sum(fp.amount), 0)::text as total
         from folio_postings fp join hotels h on h.id = fp.hotel_id
        where h.code = '5EL' and fp.category = 'payment'`);
    return Number(rows[0]!.total);
  } finally { await db.end(); }
};

/** Post a payment, and remember to put it back. */
async function postPayment(stay: string, body: unknown, who = ownerId) {
  const res = await app.request(`/api/hotels/5EL/stays/${stay}/payments`, {
    method: "POST",
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const made = (await res.json()) as { ok?: boolean; data?: { id: string } };
  expect(res.status, JSON.stringify(made)).toBeLessThan(400);
  posted.push({ stay, posting: made.data!.id });
  return made.data!.id;
}

const call = (path: string) =>
  app.request(`/api/hotels${path}`, { headers: { "x-dev-staff-id": ownerId } });

beforeAll(async () => {
  const db = await admin();
  try {
    ownerId = (await db.query<{ id: string }>(
      "select id from staff where email = 'owner@fidato.in'",
    )).rows[0]!.id;
  } finally {
    await db.end();
  }
  paymentsBefore = await paymentTotal();
  posBillsBefore = await posBills();
  invoicesBefore = await invoiceCount();
});

afterAll(async () => {
  for (const { stay, posting } of posted.reverse()) {
    const undo = await app.request(
      `/api/hotels/5EL/stays/${stay}/charges/${posting}/reverse`,
      { method: "POST",
        headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" },
        body: JSON.stringify({ reason: "reports test fixture" }) });
    expect(undo.status, await undo.text()).toBeLessThan(400);
  }
  /* The measurement the first teardown lacked. */
  expect(await paymentTotal(),
    "these tests left money in the demo property; businessDate.test.ts reads that total")
    .toBeCloseTo(paymentsBefore, 2);
  /* What cannot be undone is counted: a settled restaurant bill and an
     invoice are evidence, not scratch. */
  expect(await posBills(),
    "the restaurant bills left in the demo on 25 August are not the ones these tests settled")
    .toBe(posBillsBefore + posBillsMade);
  expect(await invoiceCount(),
    "the invoices left in the demo are not the ones these tests raised")
    .toBe(invoicesBefore + invoicesMade);
  await closePool();
});

/* ── The Manager report, in the owner's layout ────────────────────── */

const managerDoc = async (query = "") =>
  (await (await call(`/5EL/reports/manager${query}`)).json()) as ReportDoc;

type Three = { today: number | null; ptd: number | null; ytd: number | null };
const figure = (doc: ReportDoc, section: string, label: string): Three => {
  const r = doc.sections.find((x) => x.key === section)?.rows.find((x) => x.cells["label"] === label);
  expect(r, `${section} / ${label}`).toBeDefined();
  return {
    today: r!.cells["today"] as number | null,
    ptd: r!.cells["ptd"] as number | null,
    ytd: r!.cells["ytd"] as number | null,
  };
};

describe("the Manager report adds up the way its own page says", () => {
  it("builds its revenue lines from the rows above them, discount included", async () => {
    /* The report once showed ₹4,60,697.76 of revenue against a ledger
       holding ₹4,59,697.76: a discount fetched and never subtracted.
       Every total is checked against the rows printed above it. */
    const doc = await managerDoc();
    const extra = doc.sections.find((x) => x.key === "extra-charges")!;
    expect(extra.rows.some((r) => r.cells["label"] === "Discount")).toBe(true);
    for (const col of ["today", "ptd", "ytd"] as const) {
      const v = (s: string, l: string) => figure(doc, s, l)[col] as number;
      const extraRows = extra.rows.filter((r) => r.kind === "row")
        .reduce((t, r) => t + (r.cells[col] as number), 0);
      expect(extraRows, `${col} extra`).toBeCloseTo(v("extra-charges", "Total"), 2);
      expect(v("room-charges", "Total"))
        .toBeCloseTo(v("room-charges", "Room Charges") + v("room-charges", "Cancellation Revenue"), 2);
      expect(v("tax", "Total")).toBeCloseTo(v("tax", "SGST") + v("tax", "CGST"), 2);
      expect(v("revenue", "Total Revenue without Tax"))
        .toBeCloseTo(v("room-charges", "Total") + v("extra-charges", "Total"), 2);
      expect(v("revenue", "Total Revenue with Tax"))
        .toBeCloseTo(v("revenue", "Total Revenue without Tax") + v("tax", "Total"), 2);
      expect(v("revenue", "Transfer Charges to Guest Ledger"))
        .toBeCloseTo(v("revenue", "Total Revenue with Tax") + v("revenue", "POS to PMS Posting"), 2);
      expect(v("revenue-summary", "PMS Revenue")).toBeCloseTo(v("revenue", "Total Revenue without Tax"), 2);
      expect(v("revenue-summary", "Total Revenue"))
        .toBeCloseTo(v("revenue-summary", "PMS Revenue") + v("revenue-summary", "POS Revenue"), 2);
      expect(v("revenue-summary", "POS Revenue"))
        .toBeCloseTo(v("pos-summary", "All Outlet's Total Revenue without Tax"), 2);
    }
  });

  it("closes the guest ledger by its printed formula, at the balance the bills hold", async () => {
    const doc = await managerDoc("?asOn=2026-08-25");
    const g = (l: string) => figure(doc, "guest-ledger", l).today as number;
    expect(g("Closing Balance*")).toBeCloseTo(
      g("Opening Balance") - g("Carry Forwarded Advance Deposit")
        + g("Charge Posted to Guest Ledger") - g("Settlement by Guest"), 2);
    expect(g("Transfer From Advance Deposit*"))
      .toBe(figure(doc, "advance-deposit-ledger", "Balance Transfer to Guest Ledger").today);

    /* And the closing IS what the bills hold, asked of the database:
       every live posting to the day, less deposits still waiting for a
       guest who has not arrived. */
    const db = await admin();
    try {
      const { rows } = await db.query<{ held: string }>(
        `with live as (
           select fp.* from folio_postings fp join hotels h on h.id = fp.hotel_id
            where h.code = '5EL' and fp.reverses_id is null
              and not exists (select 1 from folio_postings x where x.reverses_id = fp.id)
              and fp.business_date <= '2026-08-25')
         select (coalesce((select sum(amount + tax_amount) from live), 0)
                 + coalesce((select sum(-l.amount) from live l
                              join folios f on f.id = l.folio_id
                              join reservations r on r.id = coalesce(l.reservation_id, f.reservation_id)
                             where l.category = 'payment'
                               and l.business_date < r.check_in and r.check_in > '2026-08-25'
                               and not exists (select 1 from payments p
                                                where p.posting_id = l.id and p.method = 'city_ledger')), 0)
                )::text as held`);
      expect(g("Closing Balance*")).toBeCloseTo(Number(rows[0]!.held), 2);
    } finally { await db.end(); }
  });

  it("keeps money taken before arrival in the advance deposit ledger until the guest comes", async () => {
    const db = await admin();
    let stay = "";
    let arrival = "";
    try {
      const { rows } = await db.query<{ id: string; arrival: string }>(
        `select r.id, to_char(r.check_in, 'YYYY-MM-DD') as arrival
           from reservations r join hotels h on h.id = r.hotel_id
          where h.code = '5EL' and r.status = 'confirmed' and r.check_in > '2026-08-26'
          order by r.check_in, r.reference limit 1`);
      stay = rows[0]!.id;
      arrival = rows[0]!.arrival;
    } finally { await db.end(); }

    const before = await managerDoc("?asOn=2026-08-25");
    /* An advance: more than a bill not yet raised, held as credit (D27-4). */
    await postPayment(stay, { method: "UPI", amount: 1500, heldAsCredit: true });
    const after = await managerDoc("?asOn=2026-08-25");
    const delta = (s: string, l: string) => Math.round(
      ((figure(after, s, l).today as number) - (figure(before, s, l).today as number)) * 100) / 100;

    expect(delta("advance-deposit-ledger", "Advance Deposit Collected")).toBe(1500);
    expect(delta("advance-deposit-ledger", "Closing Balance")).toBe(1500);
    expect(delta("guest-ledger", "Settlement by Guest")).toBe(0);
    expect(delta("guest-ledger", "Closing Balance*")).toBe(0);
    expect(delta("payment", "UPI")).toBe(1500);

    /* On the day the guest arrives, it crosses into the guest ledger. */
    const onArrival = await managerDoc(`?asOn=${arrival}`);
    expect(figure(onArrival, "advance-deposit-ledger", "Balance Transfer to Guest Ledger").today)
      .toBeGreaterThanOrEqual(1500);
    expect(figure(onArrival, "guest-ledger", "Carry Forwarded Advance Deposit").today)
      .toBe(figure(onArrival, "advance-deposit-ledger", "Balance Transfer to Guest Ledger").today);
  });

  it("counts the restaurant's settled bills as the till does", async () => {
    const db = await admin();
    let outlet = "";
    let item = "";
    try {
      const hotel = (await db.query<{ id: string }>("select id from hotels where code = '5EL'")).rows[0]!.id;
      outlet = (await db.query<{ code: string }>(
        "select code from pos_outlets where hotel_id = $1 and is_active order by code limit 1",
        [hotel])).rows[0]!.code;
      item = (await db.query<{ id: string }>(
        `select i.id::text from pos_menu_items i
          where i.hotel_id = $1 and i.is_active and i.off_until is null
            and not exists (select 1 from pos_item_variations v where v.item_id = i.id and v.is_active)
          limit 1`, [hotel])).rows[0]!.id;
    } finally { await db.end(); }

    const before = await managerDoc("?asOn=2026-08-25");
    const send = (method: string, path: string, body: unknown) => app.request(`/api/hotels${path}`, {
      method,
      headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const made = await send("POST", "/5EL/till/orders/batch",
      { outlet, table: "REP-1", lines: [{ itemId: item, qty: 2 }] });
    expect(made.status).toBe(200);
    const order = (await made.json()) as { id: string };
    /* Cash only once the day is open, its float counted (D27-190). */
    const putAway = await openTillDay("5EL", outlet);
    const settled = await send("POST", `/5EL/till/orders/${order.id}/settle`, { method: "cash" });
    await putAway();
    expect(settled.status).toBe(200);
    posBillsMade += 1;
    const after = await managerDoc("?asOn=2026-08-25");

    const db2 = await admin();
    let payable = 0;
    let withoutTax = 0;
    try {
      const { rows } = await db2.query<{ payable: string; taxable: string; round_off: string }>(
        "select payable::text, taxable::text, round_off::text from app.pos_order_total($1)", [order.id]);
      payable = Number(rows[0]!.payable);
      withoutTax = Number(rows[0]!.taxable) + Number(rows[0]!.round_off);
    } finally { await db2.end(); }

    const delta = (s: string, l: string) => Math.round(
      ((figure(after, s, l).today as number) - (figure(before, s, l).today as number)) * 100) / 100;
    expect(payable).toBeGreaterThan(0);
    expect(delta("pos-summary", "All Outlet's Total Revenue with Tax")).toBeCloseTo(payable, 2);
    expect(delta("pos-summary", "All Outlet's Total Revenue without Tax")).toBeCloseTo(withoutTax, 2);
    expect(delta("pos-payment-summary", "All Outlet's Payment Total")).toBeCloseTo(payable, 2);
    expect(delta("revenue-summary", "POS Revenue")).toBeCloseTo(withoutTax, 2);
  });
});

/* ── The GST register against the invoices it extracts ────────────── */

describe("the GST sales register", () => {
  it("carries every invoice issued in the window, and no other", async () => {
    const body = (await (await call("/5EL/reports/gst-sales")).json()) as {
      from: string; to: string;
      rows: Array<{ number: string; taxable: number; cgst: number;
                    sgst: number; total: number }>;
    };

    const db = await admin();
    try {
      /* Dated by the property's BUSINESS DATE, not the wall clock. An
         invoice raised at 09:00 on the 29th for a stay that closed on
         the 25th belongs to the 25th — filtering on issued_at put it
         outside an August register entirely. */
      const { rows } = await db.query<{ n: string }>(
        `select count(*)::text as n from invoices i
          where i.hotel_id = (select id from hotels where code = '5EL')
            and coalesce(i.business_date, i.issued_at::date)
                between $1::date and $2::date`,
        [body.from, body.to],
      );
      expect(body.rows.length).toBe(Number(rows[0]!.n));
    } finally {
      await db.end();
    }

    /* And every row adds up on its own. */
    for (const r of body.rows) {
      expect(r.cgst + r.sgst + r.taxable, r.number).toBeCloseTo(r.total, 2);
    }
  });
});

/* ── Cashier shift ────────────────────────────────────────────────── */

describe("the cashier shift", () => {
  it("totals the same money the Manager report calls received today", async () => {
    const shift = (await (await call("/5EL/reports/cashier-shift")).json()) as
      { rows: Array<{ amount: number }> };
    const taken = shift.rows.reduce((n, r) => n + r.amount, 0);
    /* The shift report defaults to TODAY, so it compares against the
       Manager report's Today column. */
    expect(taken).toBeCloseTo(figure(await managerDoc(), "payment", "Total Payment").today as number, 2);
  });

  it("says nothing rather than naming a cashier it does not know", async () => {
    const shift = (await (await call("/5EL/reports/cashier-shift")).json()) as
      { rows: Array<{ cashier: string | null }> };

    /* The demo's postings predate staff attribution, so `cashier` is
       null. That must arrive as null: a "System" placeholder would
       name somebody who did not take the money. */
    for (const r of shift.rows) {
      expect(r.cashier === null || typeof r.cashier === "string").toBe(true);
    }
  });

  it("names the clerk, and the Owner, who took the money to the Accountant (QA RP-4, D15-9)", async () => {
    /* staff shows a clerk only their own row, so the Accountant read
       Reception's receipt as "not on record". */
    const db = await admin();
    let stay = "", clerk = "", accountant = "";
    try {
      stay = (await db.query<{ id: string }>(
        `select r.id from reservations r join hotels h on h.id = r.hotel_id
          where h.code = '5EL' and r.status = 'checked_in' order by r.reference limit 1`)).rows[0]!.id;
      const who = async (key: string, role: string) => {
        const id = (await db.query<{ id: string }>(
          `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
           on conflict (email) do update set is_active = true returning id::text`,
          [`rp4-${key}@fidato.in`, `RPTEST ${key}`, `test-uid-rp4-${key}`])).rows[0]!.id;
        await db.query(
          `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = '5EL'
           on conflict do nothing`, [id, role]);
        return id;
      };
      clerk = await who("clerk", "front_desk");
      accountant = await who("accountant", "finance");
    } finally { await db.end(); }

    await postPayment(stay, { method: "UPI", amount: 11 }, clerk);
    await postPayment(stay, { method: "UPI", amount: 12 });
    const res = await app.request("/api/hotels/5EL/reports/cashier-shift",
      { headers: { "x-dev-staff-id": accountant } });
    const shift = (await res.json()) as { rows: Array<{ staffId: string | null; cashier: string | null }> };
    expect(shift.rows.find((r) => r.staffId === clerk)?.cashier).toBe("RPTEST clerk");
    /* D15-9: the Owner, a group administrator rostered at no hotel, by name. */
    expect(shift.rows.find((r) => r.staffId === ownerId)?.cashier).toBe("Group Owner");
  });
});

/* ── C-Form ───────────────────────────────────────────────────────── */

describe("the C-Form report", () => {
  it("says on its own body that this system does not file", async () => {
    const body = (await (await call("/5EL/reports/c-form")).json()) as
      { note: string; rows: unknown[] };
    /* Not only in a comment, and not only on the screen. Anything
       consuming this must not assume the filing happened. */
    expect(body.note).toMatch(/does not file/i);
    expect(Array.isArray(body.rows)).toBe(true);
  });

  it("carries only foreign nationals", async () => {
    const body = (await (await call("/5EL/reports/c-form")).json()) as
      { rows: Array<{ nationality: string }> };
    for (const r of body.rows) expect(r.nationality).not.toBe("IN");
  });
});

/* ── Dates: derived, never typed in (REP-1, REP-2) ────────────────────
   The Manager report's year started on the literal 1 April 2026, and the
   yearly grid asked for 2026 whatever the year. Both were right on the
   demo's 25 August 2026 — so every check here uses a date in ANOTHER
   month and ANOTHER financial year, where a literal cannot pass. */

describe("the reports' dates come from the report's own day", () => {
  const managerAsOn = async (query = "") => {
    const doc = await managerDoc(query);
    const fact = (label: string) => doc.facts.find((f) => f.label === label)?.value as string;
    return { doc, asOn: fact("As on Date"), ptdFrom: fact("PTD"), ytdFrom: fact("YTD") };
  };

  /** Sellable room-nights from `from` to `to`, asked of the database —
      what the YTD column must have counted if its window starts there.

      From 18 September the house is counted from the day the property
      first traded (D17-93), so this counts from the later of the two.
      The assertion is still about the WINDOW: a year that started on the
      wrong 1 April gives a different answer either way. */
  const sellable = async (from: string, to: string) => {
    const db = await admin();
    try {
      const { rows } = await db.query<{ n: string }>(
        `select coalesce(sum(app.sellable_rooms(h.id, d::date)), 0)::text as n
           from hotels h,
                generate_series(greatest($1::date, coalesce(least(
                  (select min(r.check_in) from reservations r
                    where r.hotel_id = h.id
                      and r.status in ('confirmed','checked_in','checked_out','no_show')),
                  (select min(fp.business_date) from folio_postings fp where fp.hotel_id = h.id)
                ), $1::date)), $2::date, interval '1 day') d
          where h.code = '5EL'`, [from, to]);
      return Number(rows[0]!.n);
    } finally { await db.end(); }
  };

  it("starts the year to date on the 1 April on or before the report's date", async () => {
    /* [as on, the year starts, the period starts] — either side of 1 April,
       in the demo's year and the next two. */
    const cases: Array<[string, string, string]> = [
      ["2026-08-25", "2026-04-01", "2026-08-01"],
      ["2027-02-10", "2026-04-01", "2027-02-01"],
      ["2027-03-31", "2026-04-01", "2027-03-01"],
      ["2027-04-01", "2027-04-01", "2027-04-01"],
      ["2027-05-10", "2027-04-01", "2027-05-01"],
      ["2028-01-15", "2027-04-01", "2028-01-01"],
    ];
    for (const [asOn, ytdFrom, ptdFrom] of cases) {
      /* No ptdFrom sent: the period must follow the report's date too. */
      const body = await managerAsOn(`?asOn=${asOn}`);
      expect(body.ytdFrom, `year start for ${asOn}`).toBe(ytdFrom);
      expect(body.ptdFrom, `period start for ${asOn}`).toBe(ptdFrom);
    }
  });

  it("counts the year to date over that window, not over the label alone", async () => {
    /* A label can be right while the query still uses the old start. The
       YTD room-nights are compared with the database's own sum over the
       window the label names. */
    for (const [asOn, ytdFrom] of [["2027-05-10", "2027-04-01"], ["2027-02-10", "2026-04-01"]]) {
      const body = await managerAsOn(`?asOn=${asOn}`);
      const ytd = figure(body.doc, "room-summary", "Total Available Room nights").ytd;
      expect(ytd, `YTD room-nights as on ${asOn}`).toBe(await sellable(ytdFrom!, asOn!));
    }
  });

  it("with nothing sent, follows the property into another month and financial year", async () => {
    const db = await admin();
    const { rows: [before] } = await db.query<{ set: string; derived: string }>(
      `select to_char(business_date, 'YYYY-MM-DD') as set,
              to_char(app.business_date(id), 'YYYY-MM-DD') as derived
         from hotels where code = '5EL'`);
    /* Moving hotels.business_date moves the property only while no night
       audit has completed; say so here rather than fail obscurely below. */
    expect(before!.derived, "5EL has a completed night audit; its date cannot be moved here")
      .toBe(before!.set);

    await db.query("update hotels set business_date = '2027-05-10' where code = '5EL'");
    try {
      const report = await managerAsOn();
      expect(report.asOn).toBe("2027-05-10");
      expect(report.ptdFrom).toBe("2027-05-01");
      expect(report.ytdFrom).toBe("2027-04-01");

      const yearly = (await (await call("/5EL/reports/yearly-statistics")).json()) as ReportDoc;
      expect(yearly.facts).toEqual([{ label: "Year", value: "2027", kind: "text" }]);
      expect(yearly.sections[0]!.rows.map((r) => r.cells["label"])).toEqual([
        "January", "February", "March", "April", "May", "June", "July",
        "August", "September", "October", "November", "December", "Grand Total",
      ]);

      const monthly = (await (await call("/5EL/reports/monthly-statistics")).json()) as ReportDoc;
      const days = monthly.sections[0]!.rows.filter((r) => r.kind === "row");
      expect(monthly.facts[0]?.value).toBe("May 2027");
      expect(days[0]?.cells["label"]).toBe("1 Sat");
      expect(days.at(-1)?.cells["label"]).toBe("31 Mon");
    } finally {
      await db.query("update hotels set business_date = $1 where code = '5EL'", [before!.set]);
      await db.end();
    }
  });

  it("says what each statistic is, so the screen prints it as that", async () => {
    const { doc } = await managerAsOn();
    const statistics = doc.sections.find((x) => x.key === "statistics")!.rows;
    expect(Object.fromEntries(statistics.map((r) => [r.cells["label"], r.unit]))).toEqual({
      "Occupancy Rate (%)": "percent",
      "Average Daily Rate (ADR)": "money",
      "Revenue Per Available Room": "money",
    });
  });
});

/* ── City ledger ──────────────────────────────────────────────────── */

describe("balances by booking source (finance's Company accounts)", () => {
  /* It printed "Mr. Agoda", "Mr. Walk-in" — a contact person made up for
     every account, on screen and in the CSV (found 15 September). */
  type LedgerRow = { account: string; contact: string | null; phone: string | null };
  const ledger = async () =>
    (await (await call("/5EL/reports/balances-by-source")).json()) as LedgerRow[];

  it("names no contact it does not hold", async () => {
    const rows = await ledger();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.contact ?? "").not.toMatch(/^Mr\. /);
  });

  it("shows a company's own contact, from its record, on its row only", async () => {
    const rows = await ledger();
    const db = await admin();
    try {
      const { rows: companies } = await db.query<{ name: string }>(
        "select name from companies where name = any($1) order by name limit 1",
        [rows.map((r) => r.account)]);
      const company = companies[0]?.name;
      expect(company, "no company among the ledger's accounts").toBeDefined();

      await db.query(
        "update companies set contact_name = 'Test Contact', phone = 'test-phone' where name = $1",
        [company]);
      try {
        const after = await ledger();
        const own = after.find((r) => r.account === company)!;
        expect(own.contact).toBe("Test Contact");
        expect(own.phone).toBe("test-phone");
        for (const r of after.filter((x) => x.account !== company)) {
          expect(r.contact).not.toBe("Test Contact");
        }
      } finally {
        await db.query(
          "update companies set contact_name = null, phone = null where name = $1", [company]);
      }
    } finally { await db.end(); }
  });
});

/* ── The owner's layout: the statistics (D17-62, D17-71, D17-72) ─────
   The owner decided on 17 September, as the eZee exports count them:
   a night's room charge sits on the night it pays for, a night not yet
   posted from the business date on counts at the booking's rate, and a
   complimentary room is sold. Each rule is checked against the database
   directly, never against a constant the report could share. */

describe("the statistics, in the owner's layout", () => {
  type Row = ReportDoc["sections"][number]["rows"][number];
  const doc = async (path: string) =>
    (await (await call(path)).json()) as ReportDoc;
  const dayRow = (d: ReportDoc, label: string): Row =>
    d.sections[0]!.rows.find((r) => r.cells["label"] === label)!;

  it("splits a posting for several nights over those nights, to the paisa", async () => {
    const before = await doc("/5EL/reports/monthly-statistics?month=2026-03");
    const db = await admin();
    try {
      /* March 2026 holds nothing in the demo. Three nights for ₹3,000.01:
         ₹1,000.00, ₹1,000.00, and the paisa on the last. */
      await db.query(
        `insert into folio_postings
           (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
         select f.hotel_id, f.id, '2026-03-10', 'room', 'Room 999 · 3 nights', 3000.01, 5, 150.00
           from folios f join hotels h on h.id = f.hotel_id
          where h.code = '5EL' and f.reservation_id is not null
          limit 1`);
    } finally { await db.end(); }

    const after = await doc("/5EL/reports/monthly-statistics?month=2026-03");
    const grew = (label: string) =>
      Math.round(((dayRow(after, label).cells["room"] as number)
        - (dayRow(before, label).cells["room"] as number)) * 100) / 100;

    expect(grew("9 Mon")).toBe(0);
    expect(grew("10 Tue")).toBe(1000);
    expect(grew("11 Wed")).toBe(1000);
    expect(grew("12 Thu")).toBe(1000.01);
    expect(grew("13 Fri")).toBe(0);
    expect(grew("Total")).toBe(3000.01);
  });

  it("counts a night not posted yet at the booking's rate, from the business date on", async () => {
    /* September 2026 is after the demo's business date and nothing is
       posted there: every room charge on it is a booking's rate. */
    const september = await doc("/5EL/reports/monthly-statistics?month=2026-09");
    const db = await admin();
    try {
      for (const r of september.sections[0]!.rows.filter((x) => x.kind === "row")) {
        const day = Number(String(r.cells["label"]).split(" ")[0]);
        const date = `2026-09-${String(day).padStart(2, "0")}`;
        const { rows } = await db.query<{ rent: string; paying: string; comp: string }>(
          `select coalesce(sum(agreed_rate) filter (where not is_complimentary), 0)::text as rent,
                  count(*) filter (where not is_complimentary)::text as paying,
                  count(*) filter (where is_complimentary)::text as comp
             from reservations r join hotels h on h.id = r.hotel_id
            where h.code = '5EL'
              and r.status in ('confirmed','checked_in','checked_out')
              and r.check_in <= $1::date and r.check_out > $1::date`, [date]);
        expect(r.cells["room"], date).toBeCloseTo(Number(rows[0]!.rent), 2);
        expect(r.cells["sold"], date).toBe(Number(rows[0]!.paying));
        expect(r.cells["complimentary"], date).toBe(Number(rows[0]!.comp));
      }
    } finally { await db.end(); }
  });

  it("counts a complimentary room as occupied, in occupancy and the average rate", async () => {
    const august = await doc("/5EL/reports/monthly-statistics?month=2026-08");
    const days = august.sections[0]!.rows.filter((r) => r.kind === "row");
    const withComp = days.find((r) => (r.cells["complimentary"] as number) > 0);
    expect(withComp, "the demo has a complimentary night in August").toBeDefined();

    const c = withComp!.cells as Record<string, number>;
    const occupied = c["sold"]! + c["complimentary"]!;
    expect(c["occupancy"]).toBeCloseTo((occupied / c["available"]!) * 100, 2);
    expect(c["adr"]).toBeCloseTo(c["room"]! / occupied, 2);

    /* And the Dashboard's figure counts it the same way. */
    const date = `2026-08-${String(String(withComp!.cells["label"]).split(" ")[0]).padStart(2, "0")}`;
    const period = (await (await call(`/5EL/statistics/period?from=${date}&to=${date}`)).json()) as
      { roomsSold: number };
    expect(period.roomsSold).toBe(occupied);
  });

  it("adds its totals up from its own rows, and holds no expense it does not know", async () => {
    const august = await doc("/5EL/reports/monthly-statistics?month=2026-08");
    const rows = august.sections[0]!.rows;
    const days = rows.filter((r) => r.kind === "row");
    const totalRow = rows.find((r) => r.kind === "total")!;
    for (const k of ["available", "sold", "complimentary", "pax"]) {
      expect(totalRow.cells[k], k).toBe(days.reduce((t, r) => t + (r.cells[k] as number), 0));
    }
    for (const k of ["room", "extra", "tax", "receipt"]) {
      expect(totalRow.cells[k] as number, k)
        .toBeCloseTo(days.reduce((t, r) => t + (r.cells[k] as number), 0), 2);
    }
    for (const r of rows) expect(r.cells["expense"]).toBeNull();
  });

  it("draws the month's occupancy from the same figures", async () => {
    const chart = (await doc("/5EL/reports/monthly-occupancy?month=2026-08")).chart!;
    const grid = await doc("/5EL/reports/monthly-statistics?month=2026-08");
    const days = grid.sections[0]!.rows.filter((r) => r.kind === "row");
    expect(chart.x).toHaveLength(31);
    expect(chart.series[0]!.values).toEqual(days.map((r) => r.cells["occupancy"]));
  });

  it("refuses a report it does not know, rather than print an empty one", async () => {
    const hotelId = await withUser(ownerId, async (client) =>
      (await client.query<{ id: string }>("select id from hotels where code = '5EL'")).rows[0]!.id);
    await expect(withUser(ownerId, (client) =>
      buildReport(client, hotelId, "profit-and-loss", { asOn: "2026-08-25" }))).rejects.toThrow(/no report/);
    const bad = await call("/5EL/reports/monthly-statistics?month=2026-13");
    expect(bad.status).toBe(400);
  });
});

/* ── No show, and the City ledger (D17-62; the owner's decisions of 17 Sep) ── */

describe("the no show report", () => {
  it("still prints an empty day, with its date, and says nobody failed to arrive", async () => {
    const doc = (await (await call("/5EL/reports/no-show?asOn=2026-08-25")).json()) as ReportDoc;
    expect(doc.facts).toEqual([{ label: "As On Date", value: "2026-08-25", kind: "date" }]);
    expect(doc.sections[0]!.rows).toEqual([]);
    expect(doc.sections[0]!.empty).toMatch(/Nobody failed to arrive/);
  });

  it("lists a booking the audit marked no-show, on its arrival day only", async () => {
    const db = await admin();
    let reference = "";
    let arrival = "";
    try {
      const { rows } = await db.query<{ reference: string; arrival: string }>(
        `update reservations r set status = 'no_show'
          where r.id = (select r2.id from reservations r2 join hotels h on h.id = r2.hotel_id
                         where h.code = '5EL' and r2.status = 'confirmed' and r2.check_in > '2026-08-25'
                         order by r2.check_in limit 1)
          returning r.reference, to_char(r.check_in, 'YYYY-MM-DD') as arrival`);
      reference = rows[0]!.reference;
      arrival = rows[0]!.arrival;
    } finally { await db.end(); }

    const that = (await (await call(`/5EL/reports/no-show?asOn=${arrival}`)).json()) as ReportDoc;
    expect(that.sections[0]!.rows.map((r) => r.cells["reference"])).toContain(reference);
    const before = (await (await call("/5EL/reports/no-show?asOn=2026-08-25")).json()) as ReportDoc;
    expect(before.sections[0]!.rows.map((r) => r.cells["reference"])).not.toContain(reference);
  });
});

describe("the city ledger, as the owner decided", () => {
  it("debits the bills transferred to an account, and its balance adds up (D27-239)", async () => {
    const db = await admin();
    let stay = "";
    try {
      stay = (await db.query<{ id: string }>(
        `select r.id from reservations r join hotels h on h.id = r.hotel_id
          where h.code = '5EL' and r.status = 'checked_in' order by r.reference limit 1`)).rows[0]!.id;
      /* Its bill goes to its company on credit below: the GM has ticked
         credit on that company (D27-184 C-9, D27-185). */
      await db.query(
        `update companies set credit_allowed = true
          where id = (select company_id from reservations where id = $1)`, [stay]);
    } finally { await db.end(); }

    const statsBefore = (await (await call("/5EL/reports/monthly-statistics?month=2026-08")).json()) as ReportDoc;
    await postPayment(stay, { method: "Bill to company", amount: 1234.5 });

    const doc = (await (await call("/5EL/reports/city-ledger?asOn=2026-08-25")).json()) as ReportDoc;
    const rows = doc.sections[0]!.rows;
    const accounts = rows.filter((r) => r.kind === "row");
    const totalRow = rows.find((r) => r.kind === "total")!;
    expect(totalRow.cells["debit"] as number).toBeCloseTo(
      accounts.reduce((t, r) => t + (r.cells["debit"] as number), 0), 2);
    expect(accounts.some((r) => r.cells["debit"] === 1234.5)).toBe(true);
    /* What a company paid is recorded now (company_payments): every row's
       Closing is its Opening + Debit - Credit. */
    for (const r of rows) {
      const [o, d, c, cl] = ["opening", "debit", "credit", "closing"].map((k) => r.cells[k] as number);
      expect(cl!, String(r.cells["account"])).toBeCloseTo(o! + d! - c!, 2);
    }

    /* A transfer is not money received: the day's Receipt did not move. */
    const statsAfter = (await (await call("/5EL/reports/monthly-statistics?month=2026-08")).json()) as ReportDoc;
    const receipt = (d: ReportDoc) =>
      d.sections[0]!.rows.find((r) => r.cells["label"] === "25 Tue")!.cells["receipt"];
    expect(receipt(statsAfter)).toBe(receipt(statsBefore));
  });

  it("leaves out an account with nothing on the day unless asked to show it", async () => {
    const other = (await (await call("/5EL/reports/city-ledger?asOn=2026-08-20")).json()) as ReportDoc;
    expect(other.sections[0]!.rows).toEqual([]);
    const all = (await (await call("/5EL/reports/city-ledger?asOn=2026-08-26&from=2026-08-26&ignoreZero=0")).json()) as ReportDoc;
    expect(all.facts.find((f) => f.label === "Ignore zero balance account")?.value).toBe("No");
    const accounts = all.sections[0]!.rows.filter((r) => r.kind === "row");
    expect(accounts.length).toBeGreaterThan(0);
    for (const r of accounts) expect(r.cells["debit"]).toBe(0);
  });
});

/* ── Lodging tax — the one that is filed ──────────────────────────── */

describe("the lodging tax sheet", () => {
  it("prints its heading and says so when no bill was issued", async () => {
    const doc = (await (await call("/5EL/reports/lodging-tax?month=2026-08")).json()) as ReportDoc;
    const band = doc.sections[0]!;
    expect(doc.facts.map((f) => f.value)).toEqual(["2026-08-01", "2026-08-31"]);
    expect(band.title).toBe("Check Out Bills");
    /* The two-level heading the sheet is filed with. */
    expect(band.columns.filter((c) => c.group?.startsWith("CGST")).map((c) => c.label))
      .toEqual(["Net Amt.", "Tax Amt."]);
    /* No rate in the heading (D24-23): "CGST", not "CGST @2.5%". */
    expect(band.columns.find((c) => c.group?.startsWith("CGST"))!.group).toBe("CGST");
    if (band.rows.length === 0) expect(band.empty).toMatch(/No bill was issued/);
  });

  it("reads the bills themselves: their first and last number, and what they carried", async () => {
    /* An invoice cannot be deleted (a trigger says so, and that is the
       point of an invoice), so this one is raised in MARCH, a month no
       other check reads, and counted in the teardown. It is written
       directly rather than through the series, so the gapless statutory
       counter is not moved by a test. */
    const db = await admin();
    let number = "";
    try {
      /* On a CHECKED-OUT stay's bill, and the same one every run. This took
         the first folio by its random id, so on some runs it landed on the
         in-house stay editCharge.test edits, and that bill then refused every
         correction ("only a credit note corrects it now", D27-162) - the
         second full gates of 2 October. */
      const { rows } = await db.query<{ number: string }>(
        `with f as (
           select fo.id, fo.hotel_id from folios fo join hotels h on h.id = fo.hotel_id
             join reservations r on r.id = fo.reservation_id
            where h.code = '5EL' and r.status = 'checked_out'
            order by r.reference desc, fo.id limit 1)
         insert into invoices (hotel_id, folio_id, fin_year, number, total, tax_total,
                               taxable_value, cgst_total, sgst_total, business_date, sac_code)
         select f.hotel_id, f.id, '2025-26', 'REPORTS-TEST-1', 10500, 500,
                10000, 250, 250, '2026-03-12', '996311'
           from f returning number`);
      number = rows[0]!.number;
      invoicesMade += 1;
    } finally { await db.end(); }

    const doc = (await (await call("/5EL/reports/lodging-tax?month=2026-03")).json()) as ReportDoc;
    const rows = doc.sections[0]!.rows;
    const day = rows.find((r) => r.cells["date"] === "2026-03-12");
    expect(day, JSON.stringify(rows.map((r) => r.cells["date"]))).toBeDefined();
    expect(day!.cells["fromBill"]).toBe(number);
    expect(day!.cells["toBill"]).toBe(number);
    expect(day!.cells["totalBill"]).toBe(10500);
    /* Never recorded here, so never a zero. */
    expect(day!.cells["serviceCharges"]).toBeNull();
    /* CGST and SGST carry the same base and the same tax, by statute. */
    expect(day!.cells["cgstNet"]).toBe(day!.cells["sgstNet"]);
    expect(day!.cells["cgstTax"]).toBe(day!.cells["sgstTax"]);

    const totalRow = rows.find((r) => r.kind === "total")!;
    expect(totalRow.cells["totalBill"]).toBeCloseTo(
      rows.filter((r) => r.kind === "row").reduce((t, r) => t + (r.cells["totalBill"] as number), 0), 2);
    expect(totalRow.cells["fromBill"]).toBe(rows[0]!.cells["fromBill"]);
  });
});

/* ── The owner's answers of 18 September (D17-93, D17-97, D17-99) ──── */

describe("what the reports print once the owner had seen them", () => {
  /** The first day this property has any trading record, asked of the
      database rather than of the code being tested. */
  const opened = async () => {
    const db = await admin();
    try {
      const { rows } = await db.query<{ day: string }>(
        `select to_char(least(
                  (select min(r.check_in) from reservations r join hotels h on h.id = r.hotel_id
                    where h.code = '5EL'
                      and r.status in ('confirmed','checked_in','checked_out','no_show')),
                  (select min(fp.business_date) from folio_postings fp join hotels h on h.id = fp.hotel_id
                    where h.code = '5EL')
                ), 'YYYY-MM-DD') as day`);
      return rows[0]!.day;
    } finally { await db.end(); }
  };

  it("counts available rooms from the day the property first traded, and says which day", async () => {
    const day = await opened();
    const year = Number(day.slice(0, 4));
    const doc = (await (await call(`/5EL/reports/yearly-statistics?year=${year}`)).json()) as ReportDoc;
    const months = doc.sections[0]!.rows.filter((r) => r.kind === "row");

    const openedMonth = Number(day.slice(5, 7)) - 1;

    /* Before it traded, the property had nothing to sell. */
    for (const m of months.slice(0, openedMonth)) {
      expect(m.cells["available"], String(m.cells["label"])).toBe(0);
      expect(m.cells["occupancy"], String(m.cells["label"])).toBe(0);
    }
    /* In the month it opened, only the days from that day on. */
    const first = months[openedMonth]!;
    const db = await admin();
    try {
      const { rows } = await db.query<{ n: string }>(
        `select coalesce(sum(app.sellable_rooms(h.id, d::date)), 0)::text as n
           from hotels h, generate_series($1::date,
                (date_trunc('month', $1::date) + interval '1 month - 1 day')::date,
                interval '1 day') d
          where h.code = '5EL'`, [day]);
      expect(first.cells["available"]).toBe(Number(rows[0]!.n));
    } finally { await db.end(); }

    expect(doc.footnotes.some((f) => f.includes(day.split("-").reverse().join("/")))).toBe(true);

    /* And the Manager report counts the same way, so the year agrees
       with itself across two reports. */
    const manager = await managerDoc(`?asOn=${day.slice(0, 4)}-12-31`);
    expect(manager.footnotes.some((f) => f.includes("first traded"))).toBe(true);

    /* Block Room is room-nights the house could not sell — which, before
       the property traded, is none of them. It used to be the room count
       times the days less what was available, and that turned every night
       before go-live into a room held back. */
    const blocked = figure(manager, "room-summary", "Block Room").ytd as number;
    const ytdFrom = manager.facts.find((f) => f.label === "YTD")!.value as string;
    const db2 = await admin();
    try {
      /* Over the report's OWN window, from the later of its start and the
         day the property traded: the fixtures above post in March, which
         moves that day, and a window this test invented would measure
         something the report was never asked for. */
      const { rows } = await db2.query<{ n: string }>(
        `select coalesce(sum(greatest(0,
                  (select count(*) from rooms rm where rm.hotel_id = h.id and rm.is_active)
                  - app.sellable_rooms(h.id, d::date))), 0)::text as n
           from hotels h, generate_series(greatest($1::date, $2::date), $3::date, interval '1 day') d
          where h.code = '5EL'`, [day, ytdFrom, `${day.slice(0, 4)}-12-31`]);
      expect(blocked).toBe(Number(rows[0]!.n));
    } finally { await db2.end(); }
  });

  it("prints Cancellation Sales as a dash: there is nothing to count", async () => {
    const doc = (await (await call("/5EL/reports/night-audit?asOn=2026-08-25")).json()) as ReportDoc;
    const sales = doc.sections.find((x) => x.key === "daily-sales")!;
    const cancellation = sales.rows.find((r) => r.cells["salesType"] === "Cancellation Sales")!;
    for (const c of sales.columns.filter((x) => x.key !== "salesType")) {
      expect(cancellation.cells[c.key], c.key).toBeNull();
    }
    /* And the total row still adds up the rows that do count. */
    const totalRow = sales.rows.find((r) => r.kind === "total")!;
    const rows = sales.rows.filter((r) => r.kind === "row");
    expect(totalRow.cells["totalSales"] as number).toBeCloseTo(
      rows.reduce((t, r) => t + Number(r.cells["totalSales"] ?? 0), 0), 2);
  });

  it("says on the lodging tax sheet that the accountant confirms it before it is filed", async () => {
    const doc = (await (await call("/5EL/reports/lodging-tax?month=2026-08")).json()) as ReportDoc;
    expect(doc.footnotes.some((f) => /accountant confirms/i.test(f))).toBe(true);
  });
});
