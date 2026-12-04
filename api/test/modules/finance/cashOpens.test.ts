import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   THE DESK'S DRAWER OPENS BY ITSELF - the owner's D27-200 and D27-201

   No counting step after the night audit. A receptionist's drawer opens
   the first time they take cash (the payment's own test is in
   billControls) or record money in or out - on the float a close handed
   to them BY NAME, and ₹0 for anyone else. A kept float is carried into
   one drawer, once: cashier_float_claims' primary key is the rule. A
   handover to somebody whose drawer is already open adds to it.
   Everything is tagged CASHOPEN and put away afterwards.

   ITS OWN HOTEL, CSO (4 December): a drawer opened by hand is refused while
   anybody else's is open at the hotel, and 5EL has other files' drawers
   open at any moment (MEMORY 493). Made here, removed afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "CASHOPEN";
const CODE = "CSO";
let hotel = "";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const as = (who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const people: Record<string, string> = {};
const ids = () => Object.values(people);

/** The person's open drawer, if any. */
const drawer = async (who: string) => (await sql<{ id: string; opening: string }>(
  "select id::text, opening_cash::text as opening from cashier_shifts where staff_id = $1 and closed_at is null",
  [who]))[0];
/** Money in: the smallest act that needs a drawer, so it opens one. */
const cashIn = (who: string, amount = 10) =>
  as(who, "POST", "/cashier-shift/movements", { kind: "top_up", amount, reason: `${TAG} change`, source: "other" });
/** Counts `notes` x ₹500 and closes, keeping `kept` for `to`. */
async function close(who: string, notes: number, kept: number, to?: string) {
  expect((await as(who, "POST", "/cashier-shift/count",
    { denominations: [{ value: 500, count: notes }] })).status).toBe(200);
  return as(who, "POST", "/cashier-shift/close",
    { varianceReason: `${TAG} counted`, keptCash: kept, ...(to ? { handOverTo: to } : {}) });
}

beforeAll(async () => {
  const [owner] = await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'");
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner!.id]);
    hotel = (await db.query("select app.provision_property_unchecked($1, 'Cash Opens Test', 'Nowhere')::text as id",
      [CODE])).rows[0].id as string;
  } finally { await db.end(); }
  for (const key of ["anil", "bina", "chitra", "gm"]) {
    const [p] = await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`cashopen-${key}@fidato.in`, `${TAG} ${key}`, `test-uid-cashopen-${key}`]);
    people[key] = p!.id;
    await sql("delete from staff_hotels where staff_id = $1", [p!.id]);
    await sql(
      "insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)",
      [p!.id, hotel, key === "gm" ? "gm" : "front_desk"]);
  }
  await sql("delete from cashier_shifts where staff_id = any($1) or handed_to = any($1)", [ids()]);
});

afterAll(async () => {
  await sql("delete from cashier_shifts where staff_id = any($1) or handed_to = any($1) or hotel_id = $2", [ids(), hotel]);
  await sql("delete from staff_hotels where staff_id = any($1) or hotel_id = $2", [ids(), hotel]);
  await sql("update staff set is_active = false where id = any($1)", [ids()]);
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("alter table hotels disable trigger hotels_no_delete");
    await db.query("delete from hotels where id = $1", [hotel]);
  } finally {
    await db.query("alter table hotels enable trigger hotels_no_delete");
    await db.end();
  }
  await closePool();
});

describe("a drawer opens by itself (D27-200)", () => {
  it("at ₹0 for somebody nothing was handed to, on their first money in or out", async () => {
    const { anil } = people;
    expect(await drawer(anil!)).toBeUndefined();
    const view = (await (await as(anil!, "GET", "/cashier-shift")).json()) as { shift: unknown; waiting: number };
    expect([view.shift, view.waiting]).toEqual([null, 0]);
    /* Looking at Cashiering opens nothing: an open drawer must be counted before the audit. */
    expect(await drawer(anil!)).toBeUndefined();

    const refused = await as(anil!, "POST", "/cashier-shift/movements", { kind: "top_up", amount: 10 });
    expect(refused.status).toBe(409);
    expect(await drawer(anil!), "a refusal opens nothing").toBeUndefined();

    expect((await cashIn(anil!, 2000)).status).toBe(200);
    expect(Number((await drawer(anil!))!.opening)).toBe(0);
  });
});

describe("a kept float names the next person, and is carried once (D27-201)", () => {
  it("is refused above ₹0 with nobody named; ₹0 needs no name", async () => {
    const { anil } = people;
    const nameless = await close(anil!, 4, 1500);
    expect(nameless.status).toBe(409);
    expect(((await nameless.json()) as { reason: string }).reason).toMatch(/who takes/i);
    expect(await drawer(anil!), "still open").toBeTruthy();
  });

  it("waits for the person it was handed to; anyone else starts at ₹0", async () => {
    const { anil, bina, chitra } = people;
    const handed = await close(anil!, 4, 1500, bina);
    expect(handed.status, await handed.clone().text()).toBe(200);

    const waiting = (await (await as(bina!, "GET", "/cashier-shift")).json()) as { waiting: number };
    expect(waiting.waiting).toBe(1500);

    expect((await cashIn(chitra!)).status).toBe(200);
    expect(Number((await drawer(chitra!))!.opening), "not handed to her").toBe(0);

    expect((await cashIn(bina!)).status).toBe(200);
    expect(Number((await drawer(bina!))!.opening)).toBe(1500);
  });

  it("is not carried a second time", async () => {
    const { bina } = people;
    /* 1500 + 10 in = 1510 expected; 3 x 500 counted, a difference with its reason; nothing kept. */
    const closed = await close(bina!, 3, 0);
    expect(closed.status, await closed.clone().text()).toBe(200);
    expect((await cashIn(bina!)).status).toBe(200);
    expect(Number((await drawer(bina!))!.opening)).toBe(0);

    /* And the database refuses a second taker whatever the code does. */
    const [claim] = await sql<{ closed: string }>(
      `select c.closed_shift_id::text as closed from cashier_float_claims c
         join cashier_shifts s on s.id = c.closed_shift_id where s.handed_to = $1`, [bina]);
    await expect(sql(
      "insert into cashier_float_claims (closed_shift_id, taken_by_shift_id) values ($1, $2)",
      [claim!.closed, (await drawer(bina!))!.id])).rejects.toThrow(/duplicate key/);
  });

  it("is added to the drawer of somebody already open, and not carried again", async () => {
    const { bina, chitra } = people;
    /* Chitra's drawer is open at ₹0 (above); Bina hands her 500 of her count. */
    const handed = await close(bina!, 2, 500, chitra);
    expect(handed.status, await handed.clone().text()).toBe(200);
    expect(Number((await drawer(chitra!))!.opening)).toBe(500);

    const closed = await close(chitra!, 1, 0);
    expect(closed.status, await closed.clone().text()).toBe(200);
    expect((await cashIn(chitra!)).status).toBe(200);
    expect(Number((await drawer(chitra!))!.opening), "taken up when it was added").toBe(0);
  });

  it("a float counted in by hand takes up what was handed, so it is never added on top", async () => {
    const { anil, chitra } = people;
    /* Chitra keeps 500 for Anil; Anil counts his float in on Cashiering instead of waiting. */
    expect((await close(chitra!, 1, 500, anil)).status).toBe(200);
    const open = await as(anil!, "POST", "/cashier-shift/open", { opening: 500 });
    expect(open.status, await open.clone().text()).toBe(200);
    expect(Number((await drawer(anil!))!.opening)).toBe(500);
    const after = await sql<{ waiting: string }>(
      `select app.cashier_float_waiting(h.id, $1)::text as waiting from hotels h where h.code = '${CODE}'`, [anil]);
    expect(Number(after[0]!.waiting)).toBe(0);
  });
});

/* ══════════════════════════════════════════════════════════════════
   VIMAN NAGAR, 3-4 DECEMBER - the owner's three decisions of 4 December

   A drawer opened by a payment was left open overnight; the night man
   counted the same notes into a drawer of his own by hand and handed them
   back into the open one, and the night audit stood still because only the
   drawer's holder could close it. Anil's drawer is open (500, counted in by
   hand above) when these start.
   ══════════════════════════════════════════════════════════════════ */

const reason = async (res: Response) => ((await res.json()) as { reason?: string; error?: string });

describe("a drawer opened by hand waits for everybody else's (the owner, 4 December)", () => {
  it("is refused while another person's drawer is open, naming them and since when", async () => {
    const { chitra } = people;
    const res = await as(chitra!, "POST", "/cashier-shift/open", { opening: 2000 });
    expect(res.status).toBe(409);
    expect((await reason(res)).reason).toMatch(new RegExp(
      `^${TAG} anil's drawer is still open \\(since \\d\\d:\\d\\d\\)\\. ${TAG} anil counts it and hands the cash `
      + "over to you; or a manager closes it for them\\.$"));
    expect(await drawer(chitra!), "nothing opened").toBeUndefined();
  });

  it("says so when it is the person's own drawer that is open", async () => {
    const res = await as(people["anil"]!, "POST", "/cashier-shift/open", { opening: 0 });
    expect(res.status).toBe(409);
    expect((await reason(res)).reason).toMatch(/You already have a drawer open/);
  });

  it("never stops money being taken: a drawer still opens by itself", async () => {
    const { chitra } = people;
    expect((await cashIn(chitra!)).status).toBe(200);
    expect(Number((await drawer(chitra!))!.opening)).toBe(0);
  });
});

describe("the GM or the owner closes another person's drawer for them (the owner, 4 December)", () => {
  it("is refused to anybody else, and shows them nothing", async () => {
    const { anil, bina } = people;
    const shiftId = (await drawer(anil!))!.id;
    const count = await as(bina!, "POST", "/cashier-shift/count", { shiftId, denominations: [{ value: 500, count: 1 }] });
    expect(count.status).toBe(409);
    expect((await reason(count)).reason).toMatch(/Only the GM or the owner/);
    const close = await as(bina!, "POST", "/cashier-shift/close", { shiftId, keptCash: 0, closeReason: "x" });
    expect((await reason(close)).reason).toMatch(/Only the GM or the owner/);
    expect((await as(bina!, "GET", `/cashier-shift?shift=${shiftId}`)).status).toBe(403);
    expect(await drawer(anil!), "still open").toBeTruthy();
  });

  it("lists the others' open drawers for the GM, and opens one to count", async () => {
    const { anil, gm } = people;
    const shiftId = (await drawer(anil!))!.id;
    const mine = (await (await as(gm!, "GET", "/cashier-shift")).json()) as { others: { id: string; name: string }[] };
    expect(mine.others.map((o) => o.name)).toEqual([`${TAG} anil`, `${TAG} chitra`]);
    const view = (await (await as(gm!, "GET", `/cashier-shift?shift=${shiftId}`)).json()) as {
      holder: string; shift: { id: string; expected: number }; colleagues: { name: string }[] };
    expect(view.holder).toBe(`${TAG} anil`);
    expect(view.shift.id).toBe(shiftId);
    expect(view.shift.expected).toBe(500);
    const names = view.colleagues.map((p) => p.name);
    expect(names).not.toContain(`${TAG} anil`);
    expect(names).toContain(`${TAG} gm`);
  });

  it("counts it, asks the reason, and closes it on the normal close's rules, recording the manager", async () => {
    const { anil, chitra, gm } = people;
    const shiftId = (await drawer(anil!))!.id;
    expect((await as(gm!, "POST", "/cashier-shift/count",
      { shiftId, denominations: [{ value: 500, count: 1 }] })).status).toBe(200);
    expect(await drawer(gm!), "counting somebody's drawer opens none for the GM").toBeUndefined();

    const unsaid = await as(gm!, "POST", "/cashier-shift/close", { shiftId, keptCash: 500, handOverTo: chitra });
    expect(unsaid.status).toBe(409);
    expect((await reason(unsaid)).reason).toMatch(new RegExp(`Say why you are closing ${TAG} anil's drawer`));
    const nameless = await as(gm!, "POST", "/cashier-shift/close", { shiftId, keptCash: 500, closeReason: "went home" });
    expect((await reason(nameless)).reason).toMatch(/who takes/i);

    const closed = await as(gm!, "POST", "/cashier-shift/close",
      { shiftId, keptCash: 500, handOverTo: chitra, closeReason: `${TAG} went home without closing` });
    expect(closed.status, await closed.clone().text()).toBe(200);
    const [row] = await sql<{ by: string; why: string; kept: string }>(
      "select closed_by::text as by, closed_for_reason as why, kept_cash::text as kept from cashier_shifts where id = $1",
      [shiftId]);
    expect([row!.by, row!.why, Number(row!.kept)]).toEqual([gm, `${TAG} went home without closing`, 500]);
    /* Chitra's drawer is open: the float goes into it, as at a normal close. */
    expect(Number((await drawer(chitra!))!.opening)).toBe(500);
  });
});

describe("the night audit's Cash section (the owner, 4 December)", () => {
  type Row = { id: string; person: string; floatFrom: string[]; moneyIn: number; expected: number;
               counted: number | null; difference: number | null; kept: number | null; handedTo: string | null;
               closedBy: string | null; closedForReason: string | null };
  it("lists every drawer of the day, where its float came from, and who closed it for whom", async () => {
    const { anil, chitra, gm } = people;
    const res = await as(gm!, "GET", "/night-audit");
    expect(res.status, await res.clone().text()).toBe(200);
    const audit = (await res.json()) as {
      cash: Row[]; canRun: { blockers: { id: string; drawers?: { id: string }[] }[] } };
    const forHim = audit.cash.filter((d) => d.person === `${TAG} anil` && d.closedBy !== null);
    expect(forHim).toHaveLength(1);
    expect(forHim[0]).toMatchObject({
      closedBy: `${TAG} gm`, closedForReason: `${TAG} went home without closing`,
      floatFrom: [`${TAG} chitra`], expected: 500, counted: 500, difference: 0, kept: 500, handedTo: `${TAG} chitra`,
    });
    const hers = audit.cash.filter((d) => d.person === `${TAG} chitra` && d.counted === null);
    expect(hers).toHaveLength(1);
    expect(hers[0]).toMatchObject({ floatFrom: [`${TAG} anil`], moneyIn: 10, expected: 510, difference: null, kept: null });

    /* Her open drawer stops the audit, with the id the GM's "Close for them" needs. */
    const blocker = audit.canRun.blockers.find((b) => b.id === "front-desk-drawer")!;
    expect(blocker.drawers!.map((d) => d.id)).toEqual([(await drawer(chitra!))!.id]);
    expect(await drawer(anil!)).toBeUndefined();
  });
});

describe("with every other drawer closed, a float is counted in by hand (D27-190)", () => {
  it("opens on 0 when 0 is what was counted", async () => {
    const { bina, chitra } = people;
    expect((await close(chitra!, 1, 0)).status).toBe(200);
    const res = await as(bina!, "POST", "/cashier-shift/open", { opening: 0 });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(Number((await drawer(bina!))!.opening)).toBe(0);
  });
});
