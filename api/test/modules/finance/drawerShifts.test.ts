import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   A PERSON'S SHIFT AND THEIR DRAWER (the owner, 4 December 2026)

   After Viman Nagar's drawer was left open overnight: a shift per person
   per hotel under People (294), set by whoever may edit that roster line;
   the bell reminds the holder in its last 30 minutes and tells the GM once
   it has ended with the drawer open; the Night audit says "shift ended";
   no float is handed into a drawer left open from an earlier day (Q1); the
   Cash card goes only to a role that reads payments (Q3).

   ITS OWN HOTEL, DSH (MEMORY 493): never an open drawer in 5EL. The clock is
   the hotel's own: shift times are written from now() on the hotel's clock
   and the drawer's opening is set back, so no time of day is flaky.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "DRAWERSHIFT";
const CODE = "DSH";
let hotel = "";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const call = (who: string, method: string, path: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const at = (who: string, method: string, path: string, body?: unknown) =>
  call(who, method, `/api/hotels/${CODE}${path}`, body);

const people: Record<string, string> = {};
const ids = () => Object.values(people);

/** HH:MM on the hotel's clock, `minutes` from now. */
const clock = async (minutes: number) => (await sql<{ t: string }>(
  `select to_char((now() at time zone h.timezone) + make_interval(mins => $2), 'HH24:MI') as t
     from hotels h where h.id = $1`, [hotel, minutes]))[0]!.t;
/** Their shift here, ending `minutes` from now, eight hours long. */
const shiftEnding = async (who: string, minutes: number) =>
  sql("update staff_hotels set shift_start = $3::time, shift_end = $4::time where staff_id = $1 and hotel_id = $2",
    [who, hotel, await clock(minutes - 480), await clock(minutes)]);
const drawer = async (who: string) => (await sql<{ id: string }>(
  "select id::text from cashier_shifts where staff_id = $1 and closed_at is null", [who]))[0];
const bell = async (who: string) =>
  (await (await at(who, "GET", "/notifications")).json()) as { id: string; title: string; link: string }[];
const shiftPut = (by: string, whom: string, body: unknown) =>
  call(by, "PUT", `/api/admin/staff/${whom}/access/${CODE}/shift`, body);

beforeAll(async () => {
  const [owner] = await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'");
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [owner!.id]);
    hotel = (await db.query("select app.provision_property_unchecked($1, 'Drawer Shifts Test', 'Nowhere')::text as id",
      [CODE])).rows[0].id as string;
  } finally { await db.end(); }
  const roles: Record<string, string> = { anil: "front_desk", bina: "front_desk", gm: "gm", rm: "revenue_manager" };
  for (const [key, role] of Object.entries(roles)) {
    const [p] = await sql<{ id: string }>(
      `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
       on conflict (email) do update set is_active = true returning id::text`,
      [`drawershift-${key}@fidato.in`, `${TAG} ${key}`, `test-uid-drawershift-${key}`]);
    people[key] = p!.id;
    await sql("delete from staff_hotels where staff_id = $1", [p!.id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [p!.id, hotel, role]);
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

describe("a shift is set under People (A)", () => {
  it("by the GM, read back on the list, and cleared", async () => {
    const { gm, anil } = people;
    const set = await shiftPut(gm!, anil!, { start: "21:00", end: "09:00" });
    expect(set.status, await set.clone().text()).toBe(200);
    const list = (await (await call(gm!, "GET", "/api/admin/staff")).json()) as {
      staff: { id: string; access: { code: string; shift: unknown }[] }[];
    };
    const line = list.staff.find((s) => s.id === anil)!.access.find((a) => a.code === CODE)!;
    expect(line.shift).toEqual({ start: "21:00", end: "09:00" });

    expect((await shiftPut(gm!, anil!, { start: null, end: null })).status).toBe(200);
    expect((await sql<{ s: string | null }>(
      "select shift_start::text as s from staff_hotels where staff_id = $1", [anil]))[0]!.s).toBeNull();
  });

  it("is refused half-given, badly written, or the same at both ends", async () => {
    const { gm, anil } = people;
    for (const body of [{ start: "21:00" }, { start: "9pm", end: "09:00" }, { start: "09:00", end: "09:00" }]) {
      expect((await shiftPut(gm!, anil!, body)).status, JSON.stringify(body)).toBe(409);
    }
  });

  it("is not set by a receptionist, nor by anybody for themselves", async () => {
    const { gm, anil, bina } = people;
    expect([403, 409]).toContain((await shiftPut(bina!, anil!, { start: "09:00", end: "17:00" })).status);
    const own = await shiftPut(gm!, gm!, { start: "09:00", end: "17:00" });
    expect(own.status).toBe(409);
    expect(((await own.json()) as { reason: string }).reason).toMatch(/your own shift/);
  });
});

describe("the bell and the Night audit (B, C)", () => {
  it("no shift set: no reminder, no notice, as before", async () => {
    const { anil, gm } = people;
    expect((await at(anil!, "POST", "/cashier-shift/movements",
      { kind: "top_up", amount: 100, reason: `${TAG} change`, source: "other" })).status).toBe(200);
    await sql("update cashier_shifts set opened_at = now() - interval '3 hours' where staff_id = $1 and closed_at is null", [anil]);
    expect((await bell(anil!)).filter((n) => n.id.startsWith("drawer-"))).toEqual([]);
    expect((await bell(gm!)).filter((n) => n.id.startsWith("drawer-"))).toEqual([]);
  });

  it("in the last 30 minutes the holder is reminded; the GM is told nothing yet", async () => {
    const { anil, gm } = people;
    await shiftEnding(anil!, 10);
    const id = (await drawer(anil!))!.id;
    const mine = (await bell(anil!)).find((n) => n.id === `drawer-shift-${id}`);
    expect(mine?.title).toMatch(/^Your shift ends at \d\d:\d\d: count and close your drawer$/);
    expect((await bell(gm!)).some((n) => n.id === `drawer-left-open-${id}`)).toBe(false);
  });

  it("before the last 30 minutes, nothing", async () => {
    const { anil } = people;
    await shiftEnding(anil!, 60);
    expect((await bell(anil!)).some((n) => n.id.startsWith("drawer-"))).toBe(false);
  });

  it("after the shift ends the GM is told, and the Night audit says so beside the drawer", async () => {
    const { anil, gm, bina } = people;
    await shiftEnding(anil!, -60);
    const ended = await clock(-60);
    const id = (await drawer(anil!))!.id;

    const told = (await bell(gm!)).find((n) => n.id === `drawer-left-open-${id}`);
    expect(told?.title).toBe(`${TAG} anil's shift ended ${ended}, drawer still open`);
    expect(told?.link).toBe(`/h/${CODE}/cashiering?drawer=${id}`);
    /* A colleague who does not run the hotel is not told. */
    expect((await bell(bina!)).some((n) => n.id.startsWith("drawer-"))).toBe(false);

    const audit = (await (await at(gm!, "GET", "/night-audit")).json()) as {
      canRun: { blockers?: { id: string; rooms: string[]; drawers?: { id: string; shiftEnded: string | null }[] }[] };
      cash?: { id: string; shiftEnded: string | null }[];
    };
    const blocker = audit.canRun.blockers!.find((b) => b.id === "front-desk-drawer")!;
    expect(blocker.drawers!.find((d) => d.id === id)!.shiftEnded).toBe(ended);
    expect(blocker.rooms.join()).toContain(`shift ended ${ended}, drawer still open`);
    expect(audit.cash!.find((d) => d.id === id)!.shiftEnded).toBe(ended);

    /* A colleague at the desk reads the holder's NAME, not "somebody"
       (4 December: `staff` shows a clerk only their own row). */
    const theirs = (await (await at(bina!, "GET", "/night-audit")).json()) as typeof audit;
    const seen = theirs.canRun.blockers!.find((b) => b.id === "front-desk-drawer")!;
    expect(seen.rooms.join()).toContain(`${TAG} anil`);
    expect(seen.rooms.join()).not.toContain("somebody");
  });
});

describe("the Cash card goes only to a role that reads payments (E, Q3)", () => {
  it("is sent to the GM and not to the revenue manager", async () => {
    const { gm, rm } = people;
    expect(Array.isArray(((await (await at(gm!, "GET", "/night-audit")).json()) as { cash?: unknown }).cash)).toBe(true);
    const theirs = await at(rm!, "GET", "/night-audit");
    expect(theirs.status).toBe(200);
    expect("cash" in ((await theirs.json()) as object)).toBe(false);
  });
});

describe("no float into a drawer left open from an earlier day (D, Q1)", () => {
  it("is refused naming the person and the day; a same-day overlap still takes it", async () => {
    const { anil, bina } = people;
    /* Bina's drawer, still open from the day before anil's. */
    const [old] = await sql<{ id: string; day: string }>(
      `insert into cashier_shifts (hotel_id, staff_id, business_date, opening_cash, opened_by)
       select $1, $2, cs.business_date - 1, 0, $2 from cashier_shifts cs where cs.staff_id = $3 and cs.closed_at is null
       returning id::text, to_char(business_date, 'FMDD Mon') as day`, [hotel, bina, anil]);
    expect((await at(anil!, "POST", "/cashier-shift/count", { denominations: [{ value: 100, count: 1 }] })).status).toBe(200);
    const close = (to: string) => at(anil!, "POST", "/cashier-shift/close",
      { varianceReason: `${TAG} counted`, keptCash: 100, handOverTo: to });

    const refused = await close(bina!);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { reason: string }).reason).toBe(
      `${TAG} bina's drawer is still open from ${old!.day}. Have it closed first (${TAG} bina, `
      + "or a manager with Close for them), then hand over.");
    expect(await drawer(anil!), "anil's still open").toBeTruthy();

    /* The same day: taken into her open drawer, as before. */
    await sql("update cashier_shifts set business_date = business_date + 1 where id = $1", [old!.id]);
    const taken = await close(bina!);
    expect(taken.status, await taken.clone().text()).toBe(200);
    expect(Number((await sql<{ o: string }>("select opening_cash::text as o from cashier_shifts where id = $1",
      [old!.id]))[0]!.o)).toBe(100);
  });
});
