import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool, withUser } from "../../../src/db.ts";
import { dailyFigures, propertyFor, type ReportDoc, type ReportSection } from "../../../src/modules/reports/index.ts";
import { financialYearStart } from "../../../src/modules/reports/builders/manager.ts";

/* ══════════════════════════════════════════════════════════════════
   THE MANAGER REPORT FOR A PAST DAY (Amrapali, 29 November 2026)

   "Need day wise manager report to download." The screen now asks for any
   day up to the business date; this file holds that the server answers THAT
   day: Today is the day, PTD its month to it, YTD its financial year to it -
   nothing after it - and that the file the screen downloads is the same day.
   Read-only: the demo as loaded.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
let owner = "";
let hotelId = "";
let businessDate = "";

const call = (path: string) =>
  app.request(`/api/hotels/5EL${path}`, { headers: { "x-dev-staff-id": owner } });
const paise = (v: number) => Math.round(v * 100);

beforeAll(async () => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try {
    owner = (await db.query("select id::text from staff where email = 'owner@fidato.in'")).rows[0].id;
  } finally { await db.end(); }
  const property = await withUser(owner, (client) => propertyFor(client, "5EL"));
  hotelId = property!.id;
  businessDate = property!.businessDate;
});

afterAll(async () => { await closePool(); });

function cell(doc: ReportDoc, section: string, label: string, column: string): number {
  const s = (doc.sections as ReportSection[]).find((x) => x.key === section);
  return Number(s?.rows.find((r) => r.cells["label"] === label)?.cells[column]);
}

describe("the Manager report for a day before the business date", () => {
  it("prints that day's Today, its month's PTD and its year's YTD, and the file is the same day", async () => {
    const fy = financialYearStart(businessDate);
    const days = await withUser(owner, (client) => dailyFigures(client, hotelId, fy, businessDate));
    /* The latest day before today that sold a room: a real day with money in it. */
    const past = [...days].reverse().find((d) => d.date < businessDate && d.room > 0);
    expect(past, "the demo has a past day with room revenue").toBeTruthy();
    const day = past!.date;
    const sum = (from: string) =>
      days.filter((d) => d.date >= from && d.date <= day).reduce((t, d) => t + paise(d.room), 0);

    const res = await call(`/reports/manager?asOn=${day}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const doc = (await res.json()) as ReportDoc;
    expect(doc.facts.find((f) => f.label === "As on Date")?.value).toBe(day);

    expect(paise(cell(doc, "room-charges", "Room Charges", "today"))).toBe(paise(past!.room));
    expect(paise(cell(doc, "room-charges", "Room Charges", "ptd"))).toBe(sum(`${day.slice(0, 7)}-01`));
    expect(paise(cell(doc, "room-charges", "Room Charges", "ytd"))).toBe(sum(financialYearStart(day)));

    const csv = await call(`/reports/manager.csv?asOn=${day}`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-disposition")).toContain(`5EL-manager-${day}.csv`);
  });
});
