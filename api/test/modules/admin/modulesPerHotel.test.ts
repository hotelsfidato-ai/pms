import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { moduleOff } from "../../../src/moduleGate.ts";
import { SWITCHABLE } from "../../../src/modules/admin/moduleSwitches.ts";
import { MODULE_GROUPS, moduleName } from "../../../../src/lib/moduleList.ts";

/* ══════════════════════════════════════════════════════════════════
   MODULES ON OR OFF PER HOTEL (the owner, 2 December; migration 283)

   Six more modules a hotel switches: minibar, wake-up calls, lost
   property, work orders, checklists, guest requests. Off, the server
   refuses each one's routes in one sentence; the defaults follow use, so
   no live hotel loses one it uses. (SWITCHABLE against the database's
   constraint is moduleSwitches.test.ts's "offers nothing the database has
   never heard of", which now walks these six too.)
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";
const pool = async () => new (await import("pg")).default.Pool({ connectionString: SUPER });
const sql = async (text: string, params: unknown[] = []) => {
  const db = await pool();
  try { return await db.query(text, params); } finally { await db.end(); }
};

const HOTEL = "5EL";
const SIX = ["minibar", "wake_up_calls", "lost_property", "work_orders", "checklists", "guest_requests"] as const;
const READS: Record<(typeof SIX)[number], string> = {
  minibar: "/minibar", wake_up_calls: "/wake-up-calls", lost_property: "/lost-property",
  work_orders: "/work-orders", checklists: "/checklists", guest_requests: "/requests",
};
let ownerId: string;
let hotelId: string;
let before: { module: string; is_enabled: boolean }[];

const get = (path: string) =>
  app.request(`/api/hotels/${HOTEL}${path}`, { headers: { "x-dev-staff-id": ownerId } });
const setRow = (module: string, on: boolean) => sql(
  `insert into hotel_modules (hotel_id, module, is_enabled) values ($1, $2, $3)
   on conflict (hotel_id, module) do update set is_enabled = excluded.is_enabled`, [hotelId, module, on]);

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  hotelId = (await sql("select id::text from hotels where code = $1", [HOTEL])).rows[0].id;
  before = (await sql("select module, is_enabled from hotel_modules where hotel_id = $1 and module = any($2)",
    [hotelId, [...SIX]])).rows;
});

/* As found: the rows there before put back, the rest removed. */
afterAll(async () => {
  await sql("delete from hotel_modules where hotel_id = $1 and module = any($2)", [hotelId, [...SIX]]);
  for (const r of before) await setRow(r.module, r.is_enabled);
  await closePool();
});

describe("the server's list and Settings → Modules' list", () => {
  it("give every module the server switches a place in a group on the page", () => {
    const placed = MODULE_GROUPS.flatMap((g) => g.modules.map((m) => m.module));
    for (const m of SWITCHABLE) expect(placed, m).toContain(m);
  });

  it("name each module the same way in the refusal and on the page", () => {
    for (const m of SIX) {
      expect(moduleOff(m)).toBe(`This hotel does not use ${moduleName(m)}. Switch it on in Settings → Modules.`);
    }
  });
});

describe("off, the server refuses the module's screens (283)", () => {
  it.each(SIX)("%s: on answers, off is refused in the one sentence", async (module) => {
    await setRow(module, true);
    const on = await get(READS[module]);
    expect(on.status, await on.clone().text()).toBe(200);

    await setRow(module, false);
    const off = await get(READS[module]);
    expect(off.status).toBe(403);
    expect(((await off.json()) as { reason: string }).reason).toBe(moduleOff(module));
    expect(moduleOff(module)).toMatch(/^This hotel does not use .+\. Switch it on in Settings → Modules.$/);

    /* Writes too: the gate is on the paths, not on each handler. */
    const write = await app.request(`/api/hotels/${HOTEL}${READS[module]}`, {
      method: "POST", headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" }, body: "{}",
    });
    expect(write.status).toBe(403);
    await setRow(module, true);
  });

  it("the modules list answers each of the six as it is switched", async () => {
    await setRow("minibar", false);
    const res = await get("/modules");
    const { modules } = (await res.json()) as { modules: { module: string; enabled: boolean }[] };
    expect(modules.find((m) => m.module === "minibar")?.enabled).toBe(false);
    for (const m of SIX.filter((x) => x !== "minibar")) {
      expect(modules.find((x) => x.module === m), m).toBeDefined();
    }
    await setRow("minibar", true);
  });
});

describe("the defaults follow use (283's header)", () => {
  it("a hotel that used a module keeps it ON; one that never did is OFF; a switch made is kept", async () => {
    const migration = readFileSync(fileURLToPath(
      new URL("../../../../db/migrations/283_modules_per_hotel.sql", import.meta.url)), "utf8");
    const db = await pool();
    const client = await db.connect();
    try {
      /* All of it in one transaction, rolled back: the run's other files
         find the hotels as they were. */
      await client.query("begin");
      const made = async (code: string) => (await client.query(
        "insert into hotels (code, name, city) values ($1, $1, 'Nowhere') returning id::text", [code])).rows[0].id as string;
      const used = await made("M287U");
      const unused = await made("M287N");
      const switched = await made("M287S");
      await client.query("update hotels set checklists_required = true where id = $1", [used]);
      await client.query(
        "insert into lost_items (hotel_id, what, found_where) values ($1, 'A watch', 'Lobby')", [used]);
      await client.query(
        "insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'minibar', true)", [switched]);

      await client.query(migration);
      await client.query(migration);   // re-runnable

      const on = async (hotel: string, module: string) => (await client.query(
        "select app.module_enabled($1, $2) as on", [hotel, module])).rows[0].on as boolean;
      expect(await on(used, "checklists")).toBe(true);
      expect(await on(used, "lost_property")).toBe(true);
      expect(await on(used, "minibar")).toBe(false);
      expect(await on(used, "wake_up_calls")).toBe(false);
      for (const m of SIX) expect(await on(unused, m), m).toBe(false);
      expect(await on(switched, "minibar"), "a switch somebody made is never overwritten").toBe(true);
    } finally {
      await client.query("rollback");
      client.release();
      await db.end();
    }
  });
});
