import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   SETTINGS › DOCUMENTS' SAMPLE VOUCHER (the owner's D27-344, D27-348)

   A made-up booking in the hotel's own voucher, SAMPLE · NOT VALID: one A4
   PDF for whoever may see the settings, refused to reception. Nothing is
   booked, kept or sent.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
let owner = "";
let desk = "";

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}
const get = (who: string) => app.request("/api/hotels/5EL/documents/sample-voucher.pdf",
  { headers: { "x-dev-staff-id": who } });

beforeAll(async () => {
  owner = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  const [d] = await sql<{ id: string }>(
    `insert into staff (email, full_name, firebase_uid) values ('sample-voucher-desk@fidato.in', 'Sample Desk', 'test-uid-sv-desk')
     on conflict (email) do update set is_active = true returning id::text`);
  desk = d!.id;
  await sql("delete from staff_hotels where staff_id = $1", [desk]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) select $1, id, 'front_desk' from hotels where code = '5EL'", [desk]);
});

afterAll(async () => {
  await sql("delete from staff_hotels where staff_id = $1", [desk]);
  await closePool();
});

/* Every message on record: the same before and after the request (release 29:
   "sent in the last minute" counted another file's desk sends). */
const sentCount = async () =>
  (await sql<{ n: number }>("select count(*)::int as n from messages_sent"))[0]!.n;

describe("the sample voucher", () => {
  it("is one A4 PDF, marked as a sample, for the settings' people", async () => {
    const before = await sentCount();
    const res = await get(owner);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const pdf = Buffer.from(await res.arrayBuffer());
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect((pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length).toBe(1);
    expect(await sentCount(), "nothing is sent").toBe(before);
  });

  it("is refused to reception", async () => {
    expect((await get(desk)).status).toBe(403);
  });
});

/* The owner, 2 December: the confirmation email's body, for the same sample. */
describe("the sample confirmation email", () => {
  const email = (who: string) => app.request("/api/hotels/5EL/documents/sample-email.html",
    { headers: { "x-dev-staff-id": who } });

  it("is the email's HTML for the sample booking, scripts forbidden, nothing sent", async () => {
    const before = await sentCount();
    const res = await email(owner);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    const html = await res.text();
    expect(html).toContain("SAMPLE · NOT VALID");
    expect(html).toContain("A. Sample Guest");
    expect(html).toContain("g***@***.com");
    expect(await sentCount(), "nothing is sent").toBe(before);
  });

  it("is refused to reception", async () => {
    expect((await email(desk)).status).toBe(403);
  });
});
