import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   WHO TOOK WHICH LIST AWAY AS A FILE (audit 18 Dec; api/src/filesTaken.ts)

   Each file of a report, of money or of guests' details leaves one line in the
   activity log: who, which list, which kind, how many rows - never a row, nor
   what was searched for. A refused file leaves none.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const RUN = Date.now();
const ids: Record<string, string> = {};
let hotelId = "";

beforeAll(async () => {
  hotelId = (await sql("select id::text from hotels where code = '5EL'")).rows[0].id;
  ids["owner"] = (await sql("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  for (const [who, hotel, role] of [["gm", "5EL", "gm"], ["desk", "5EL", "front_desk"], ["agra", "AGR", "gm"]] as const) {
    ids[who] = (await sql("insert into staff (email, full_name) values ($1, $2) returning id::text",
      [`ft-${who}-${RUN}@fidato.in`, `FT ${who}`])).rows[0].id;
    await sql("insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $3 from hotels where code = $2",
      [ids[who], hotel, role]);
  }
});

/* The log cannot be cleared (011), so each test reads what came after it began. */
let from = "0";
beforeEach(async () => {
  from = (await sql("select coalesce(max(id), 0)::text as id from audit_log")).rows[0].id;
});
const lines = async () => (await sql(
  `select a.hotel_id::text as hotel, a.actor::text as actor, a.action, a.after from audit_log a
    where a.id > $1 and a.table_name = 'files_taken' order by a.id`, [from])).rows as
  Array<{ hotel: string; actor: string; action: string; after: Record<string, unknown> }>;

afterAll(async () => {
  const mine = ["gm", "desk", "agra"].map((w) => ids[w]);
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [mine]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [mine]);
  await closePool();
});

const ask = (who: string, path: string, body?: unknown) => app.request(`/api/${path}`, {
  method: body === undefined ? "GET" : "POST",
  headers: { "x-dev-staff-id": ids[who]!, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const list = {
  columns: [{ label: "Guest", kind: "text" }, { label: "Phone", kind: "text" }],
  rows: [["Asha Rao", "9000000001"], ["Ben Ito", null]],
  facts: [{ label: "Search", value: "asha" }],
};

describe("a file made on the server", () => {
  it("of guests: who, which list, which file, how many - and nothing of what is in it", async () => {
    expect((await ask("gm", "hotels/5EL/exports/guests.xlsx", list)).status).toBe(200);
    expect(await lines()).toEqual([{ hotel: hotelId, actor: ids["gm"], action: "DOWNLOADED",
      after: { title: "Guests", format: "xlsx", rows: 2, made_by: "server" } }]);
  });

  it("of neither money nor guests' details is not written", async () => {
    expect((await ask("gm", "hotels/5EL/exports/housekeeping.pdf", list)).status).toBe(200);
    expect(await lines()).toEqual([]);
  });

  it("refused, leaves nothing", async () => {
    expect((await ask("desk", "hotels/5EL/exports/guests.xlsx", list)).status).toBe(403);
    expect(await lines()).toEqual([]);
  });

  it("of a report, with its period", async () => {
    expect((await ask("gm", "hotels/5EL/reports/monthly-statistics.csv?month=2026-08")).status).toBe(200);
    const [line, ...more] = await lines();
    expect(more).toEqual([]);
    expect(line!.after).toMatchObject({ format: "csv", made_by: "server", title: expect.stringMatching(/, 2026-08$/) });
    expect(line!.after["rows"]).toBeGreaterThan(0);
  });

  it("of a group report: a line at each property it adds up", async () => {
    const res = await ask("owner", "group/reports/manager.csv?hotels=5EL,AGR");
    expect(res.status, await res.clone().text()).toBe(200);
    expect(new Set((await lines()).map((l) => l.hotel)).size).toBe(2);
  });

  it("of the day book", async () => {
    const res = await ask("gm", "hotels/5EL/accounting/day-book.xlsx?from=2026-08-01&to=2026-08-02");
    expect(res.status, await res.clone().text().catch(() => "")).toBe(200);
    expect((await lines()).map((l) => l.after)).toEqual([
      { title: "Day book, 2026-08-01 to 2026-08-02", format: "xlsx", rows: 2, made_by: "server" }]);
  });
});

describe("a CSV the browser made", () => {
  it("is written on the browser's word, at a hotel the person works at", async () => {
    expect((await ask("gm", "hotels/5EL/exports/noted", { title: "bill history, all", rows: 41 })).status).toBe(200);
    expect(await lines()).toEqual([{ hotel: hotelId, actor: ids["gm"], action: "DOWNLOADED",
      after: { title: "bill history, all", format: "csv", rows: 41, made_by: "browser" } }]);
  });

  it("is refused at another hotel, and without a list and a number", async () => {
    expect((await ask("agra", "hotels/5EL/exports/noted", { title: "x", rows: 1 })).status).toBe(404);
    for (const body of [{}, { title: " ", rows: 1 }, { title: "x", rows: -1 }, { title: "x", rows: "9" }, { title: "x".repeat(201), rows: 1 }]) {
      expect((await ask("gm", "hotels/5EL/exports/noted", body)).status).toBe(400);
    }
    expect(await lines()).toEqual([]);
  });
});

it("reads in words on the activity log, and can be picked there", async () => {
  await ask("gm", "hotels/5EL/exports/guests.xlsx", list);
  await ask("gm", "hotels/5EL/exports/noted", { title: "bill history, all", rows: 1 });
  const body = await (await ask("gm", "hotels/5EL/activity?kind=files_taken&limit=2")).json() as {
    entries: Array<Record<string, unknown>>; kinds: Array<{ key: string; label: string }> };
  expect(body.entries.map((e) => [e["actor"], e["action"], e["kind"], e["record"]])).toEqual([
    ["FT gm", "Downloaded", "List as a file", "bill history, all · CSV · 1 row · made in the browser"],
    ["FT gm", "Downloaded", "List as a file", "Guests · Excel · 2 rows"],
  ]);
  expect(body.kinds).toContainEqual({ key: "files_taken", label: "List as a file" });
});
