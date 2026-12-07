import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   A PERSON'S OWN RECORD, AND ADD PERSON NEEDS PROPERTY AND ROLE
   (the owner, 6 December 2026; migration 304)

   Who reads and changes a record - the route, and the row policies on
   their own, under the app's database role - and that an Aadhaar number
   is never kept beyond its last four digits.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const APP = process.env["DATABASE_URL"] ?? "postgres://pms_app:CHANGE_ME_app@127.0.0.1:55432/fidato";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

/** The same query as the app's own role, signed in as `who`: row security answers. */
async function asApp<T>(who: string, text: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: APP });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("select set_config('app.user_id', $1, true)", [who]);
    return (await db.query(text, values)).rows as T[];
  } finally {
    await db.query("rollback").catch(() => {});
    await db.end();
  }
}

const as = (id: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "x-dev-staff-id": id, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const RUN = Date.now();
let owner = "", gm = "", clerk = "", colleague = "", pune = "";

const mk = async (email: string, name: string, code: string, role: string) => {
  const [row] = await sql<{ id: string }>(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text`,
    [email, name, `test-uid-${email.replace(/\W/g, "")}`]);
  await sql("delete from staff_hotels where staff_id = $1", [row!.id]);
  await sql(`insert into staff_hotels (staff_id, hotel_id, role)
             select $1, id, $3 from hotels where code = $2`, [row!.id, code, role]);
  return row!.id;
};

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  gm = await mk("sr-gm@fidato.in", "SRTEST Agra GM", "AGR", "gm");
  clerk = await mk("sr-clerk@fidato.in", "SRTEST Agra Clerk", "AGR", "front_desk");
  colleague = await mk("sr-colleague@fidato.in", "SRTEST Agra Colleague", "AGR", "housekeeping");
  pune = await mk("sr-pune@fidato.in", "SRTEST Pune Clerk", "PUN", "front_desk");
});

afterAll(async () => {
  const ids = [gm, clerk, colleague, pune];
  await sql("delete from staff_records where id = any($1)", [ids]);
  await sql("delete from staff_hotels where staff_id = any($1)", [ids]);
  await sql("update staff set is_active = false where id = any($1)", [ids]);
  await closePool();
});

const RECORD = {
  dateOfBirth: "1990-04-12", address: "12 MG Road, Agra", designation: "Front office executive",
  joiningDate: "2024-06-01", emergencyName: "Meena Sharma", emergencyRelation: "Mother",
  emergencyPhone: "+91 98765 43210", idType: "pan", idNumber: "ABCDE1234F",
};

describe("who may change a record", () => {
  it("the GM, for somebody at their own property", async () => {
    const res = await as(gm, `/admin/staff/${clerk}/record`, "PUT", RECORD);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await (await as(gm, `/admin/staff/${clerk}/record`)).json() as {
      mayEdit: boolean; record: Record<string, unknown>;
    };
    expect(body.mayEdit).toBe(true);
    expect(body.record).toMatchObject(RECORD);
  });

  it("⚠ never the GM of another property - refused, and nothing written", async () => {
    const put = await as(gm, `/admin/staff/${pune}/record`, "PUT", RECORD);
    expect(put.status).toBe(403);
    expect((await put.json() as { reason: string }).reason).toMatch(/manager of the property they work at, or by the owner/);
    expect((await as(gm, `/admin/staff/${pune}/record`)).status).toBe(403);
    expect(await sql("select 1 from staff_records where id = $1", [pune])).toEqual([]);
  });

  it("⚠ and row security refuses it too, without the route", async () => {
    await expect(asApp(gm, "insert into staff_records (id, address) values ($1, 'x')", [pune]))
      .rejects.toThrow(/row-level security/);
    await sql("insert into staff_records (id, address) values ($1, 'Pune')", [pune]);
    expect(await asApp(gm, "select address from staff_records where id = $1", [pune])).toEqual([]);
    expect(await asApp(gm, "update staff_records set address = 'x' where id = $1 returning 1", [pune])).toEqual([]);
  });

  it("the owner, anybody", async () => {
    const res = await as(owner, `/admin/staff/${pune}/record`, "PUT", { ...RECORD, address: "Pune" });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await sql<{ address: string }>("select address from staff_records where id = $1", [pune]))[0]!.address)
      .toBe("Pune");
    expect((await asApp(owner, "select address from staff_records where id = $1", [pune])).length).toBe(1);
  });
});

describe("a person sees their own record, and only theirs", () => {
  it("reads their own, and may not change it", async () => {
    const res = await as(clerk, `/admin/staff/${clerk}/record`);
    expect(res.status).toBe(200);
    const body = await res.json() as { mayEdit: boolean; record: Record<string, unknown> };
    expect(body).toMatchObject({ mayEdit: false, record: { address: RECORD.address } });
    expect((await as(clerk, `/admin/staff/${clerk}/record`, "PUT", RECORD)).status).toBe(403);
    await expect(asApp(clerk, "update staff_records set address = 'x' where id = $1 returning 1", [clerk]))
      .resolves.toEqual([]);
  });

  it("⚠ never a colleague's - refused by the route and by row security", async () => {
    await sql("insert into staff_records (id, address) values ($1, 'Secret') on conflict do nothing", [colleague]);
    const res = await as(clerk, `/admin/staff/${colleague}/record`);
    expect(res.status).toBe(403);
    expect(await asApp(clerk, "select id from staff_records")).toEqual([{ id: clerk }]);
  });
});

describe("⚠ Aadhaar: the last four digits, never more", () => {
  it("strips a whole number to its last four before it is written", async () => {
    const res = await as(gm, `/admin/staff/${clerk}/record`, "PUT",
      { ...RECORD, idType: "aadhaar", idNumber: "2345 6789 0123" });
    expect(res.status, await res.clone().text()).toBe(200);
    const [row] = await sql<{ id_number: string }>("select id_number from staff_records where id = $1", [clerk]);
    expect(row!.id_number).toBe("0123");
    const audit = await sql<{ after: unknown }>(
      "select after from audit_log where table_name = 'staff_records' and row_id = $1", [clerk]);
    expect(JSON.stringify(audit)).not.toMatch(/234567890123|2345 6789/);
  });

  it("refuses fewer than four digits", async () => {
    const res = await as(gm, `/admin/staff/${clerk}/record`, "PUT", { ...RECORD, idType: "aadhaar", idNumber: "12" });
    expect(res.status).toBe(409);
  });

  it("and the database refuses twelve, whoever writes it", async () => {
    await expect(sql("update staff_records set id_type = 'aadhaar', id_number = '234567890123' where id = $1", [clerk]))
      .rejects.toThrow(/staff_records_aadhaar_last_four/);
  });
});

describe("Add person: a property and a role, always (the owner, 6 December)", () => {
  it("⚠ refuses the owner adding somebody with no property, in words, and makes nothing", async () => {
    const email = `sr-noplace-${RUN}@fidato.in`;
    const res = await as(owner, "/admin/staff", "POST", { email, name: "SRTEST No Place", password: "a-real-password" });
    expect(res.status).toBe(409);
    expect((await res.json() as { reason: string }).reason).toBe("Which property do they work at? Choose one.");
    expect(await sql("select 1 from staff where email = $1", [email])).toEqual([]);
  });

  it("⚠ refuses a property with no role", async () => {
    const email = `sr-norole-${RUN}@fidato.in`;
    const res = await as(owner, "/admin/staff", "POST",
      { email, name: "SRTEST No Role", password: "a-real-password", hotelCode: "AGR" });
    expect(res.status).toBe(409);
    expect((await res.json() as { reason: string }).reason).toBe("Which role at that property? Choose one.");
    expect(await sql("select 1 from staff where email = $1", [email])).toEqual([]);
  });
});
