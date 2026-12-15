import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { app } from "../../../src/server.ts";
import { closePool, withUser } from "../../../src/db.ts";
import { propertyFor, type ReportDoc, type ReportSection } from "../../../src/modules/reports/index.ts";

/* ══════════════════════════════════════════════════════════════════
   BUSINESS ACTIVITY AGREES WITH THE MANAGER REPORT (release 42, build 9)

   The one promise of the screen: it reads the Manager report's figures, so
   the two never disagree. Over the business date's month to date, its Total
   column is the Manager report's PTD, and the business date's own column is
   its Today - rooms, other charges, each outlet, the whole; the front
   office's and the restaurant's payments. Collection hands out exactly the
   money Settlement says was taken. Read by the owner, an Admin and the GM;
   the hotel manager is refused, on the screen's read and on its file.
   Read-only on the demo, apart from one hotel manager, removed after.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
let owner = "";
let manager = "";
let gm = "";
let businessDate = "";
const MANAGER_EMAIL = "r42-ba-manager@fidato.in";
const GM_EMAIL = "d15-9-ba-gm@fidato.in";

const call = (path: string, who = owner) =>
  app.request(`/api/hotels/5EL${path}`, { headers: { "x-dev-staff-id": who } });
const paise = (v: unknown) => Math.round(Number(v) * 100);

function cell(doc: ReportDoc, section: string, label: string, column: string): number {
  const s = (doc.sections as ReportSection[]).find((x) => x.key === section);
  const r = s?.rows.find((x) => x.cells["label"] === label && x.kind !== "band");
  expect(r, `${section} / ${label}`).toBeTruthy();
  return paise(r!.cells[column]);
}

async function get(path: string): Promise<ReportDoc> {
  const res = await call(path);
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as ReportDoc;
}

beforeAll(async () => {
  const db = new pg.Pool({ connectionString: SUPER });
  try {
    owner = (await db.query("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
    manager = (await db.query(
      `insert into staff (email, full_name) values ($1, 'Business activity Manager')
       on conflict (email) do update set is_active = true returning id::text`, [MANAGER_EMAIL])).rows[0].id;
    await db.query(
      `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, 'hotel_manager' from hotels where code = '5EL'
       on conflict (staff_id, hotel_id) do update set role = excluded.role`, [manager]);
    gm = (await db.query(
      `insert into staff (email, full_name) values ($1, 'Business activity GM')
       on conflict (email) do update set is_active = true returning id::text`, [GM_EMAIL])).rows[0].id;
    await db.query(
      `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, 'gm' from hotels where code = '5EL'
       on conflict (staff_id, hotel_id) do update set role = excluded.role`, [gm]);
  } finally { await db.end(); }
  businessDate = (await withUser(owner, (client) => propertyFor(client, "5EL")))!.businessDate;
});

afterAll(async () => {
  const db = new pg.Pool({ connectionString: SUPER });
  try {
    await db.query("delete from staff_hotels where staff_id = any($1::uuid[])", [[manager, gm]]);
    await db.query("delete from staff where id = any($1::uuid[])", [[manager, gm]]);
  } finally { await db.end(); }
  await closePool();
});

describe("Business activity", () => {
  it("is the Manager report's figures: Total is its PTD, the day's column its Today", async () => {
    const from = `${businessDate.slice(0, 7)}-01`;
    const mr = await get(`/reports/manager?asOn=${businessDate}`);
    const q = `from=${from}&asOn=${businessDate}`;

    const biz = await get(`/reports/business-activity?${q}&by=business&per=day`);
    expect(biz.title).toBe("Business activity - Business");
    for (const [ours, theirs] of [["Rooms", "Room Revenue"], ["Other charges (front office)", "Extra Revenue"]] as const) {
      expect(cell(biz, "business", ours, "total"), ours).toBe(cell(mr, "revenue-summary", theirs, "ptd"));
      expect(cell(biz, "business", ours, businessDate), ours).toBe(cell(mr, "revenue-summary", theirs, "today"));
    }
    const outlets = (mr.sections.find((s) => s.key === "revenue-summary")!.rows)
      .filter((r) => r.kind === "row" && !["Room Revenue", "Extra Revenue"].includes(String(r.cells["label"])));
    expect(outlets.length, "the demo has a restaurant outlet").toBeGreaterThan(0);
    for (const o of outlets) {
      const name = String(o.cells["label"]);
      expect(cell(biz, "business", `Total ${name}`, "total"), name).toBe(paise(o.cells["ptd"]));
      expect(cell(biz, "business", `Total ${name}`, businessDate), name).toBe(paise(o.cells["today"]));
    }
    expect(cell(biz, "business", "Total business (without tax)", "total"))
      .toBe(cell(mr, "revenue-summary", "Total Revenue", "ptd"));
    expect(paise(cell(biz, "business", "Total business (without tax)", "total")), "a month with business").not.toBe(0);

    const set = await get(`/reports/business-activity?${q}&by=settlement&per=day`);
    expect(cell(set, "front-office", "Total", "total")).toBe(cell(mr, "payment", "Total Payment", "ptd"));
    expect(cell(set, "front-office", "Total", businessDate)).toBe(cell(mr, "payment", "Total Payment", "today"));
    expect(cell(set, "restaurant", "Total", "total")).toBe(cell(mr, "pos-payment-summary", "All Outlet's Payment Total", "ptd"));

    const col = await get(`/reports/business-activity?${q}&by=collection&per=month`);
    expect(cell(col, "collection", "Money taken", "total")).toBe(cell(set, "money", "Money taken", "total"));
    expect(cell(col, "collection", "Money taken", businessDate.slice(0, 7)))
      .toBe(cell(set, "money", "Money taken", "total"));
  });

  /* D15-9: the Owner is a group administrator, rostered at no hotel, so the
     hotel's people list left them out and the GM read their takings as
     "Not on record". The GM reads the same names the Owner does. */
  it("names the Owner's own takings to the GM (D15-9)", async () => {
    const q = `from=${businessDate.slice(0, 7)}-01&asOn=${businessDate}&by=collection&per=month`;
    const names = async (who: string) => {
      const res = await call(`/reports/business-activity?${q}`, who);
      expect(res.status).toBe(200);
      return ((await res.json()) as ReportDoc).sections[0]!.rows
        .filter((r) => r.kind === "band").map((r) => r.cells["label"]);
    };
    const theOwners = await names(owner);
    expect(theOwners, "the demo's month has money the Owner took").toContain("Group Owner");
    expect(await names(gm)).toEqual(theOwners);
  });

  it("turns more than 62 day-wise columns month by month, and says so", async () => {
    const doc = await get(`/reports/business-activity?from=2026-01-01&asOn=${businessDate}&per=day`);
    expect(doc.facts.find((f) => f.label === "Columns")?.value).toBe("Month-wise");
    expect(doc.footnotes[0]).toContain("month by month");
  });

  it("refuses a malformed tab in words", async () => {
    const res = await call(`/reports/business-activity?by=everything`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("Business activity is by business, settlement or collection.");
  });

  it("is refused to the hotel manager, on the screen and as a file", async () => {
    expect((await call("/reports/business-activity", manager)).status).toBe(403);
    expect((await call("/reports/business-activity.csv", manager)).status).toBe(403);
    expect((await call("/reports/business-activity.xlsx?by=settlement")).status).toBe(200);
  });
});
