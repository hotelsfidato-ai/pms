import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   ADD THE COMPANY'S GSTIN AFTER CHECK-OUT (the owner, 5 December 2026,
   release 38)

   The issued invoice is never edited: a credit note cancels it and a new
   tax invoice for the same bill, the same total, goes to the company with its
   GSTIN - in one transaction. The GM and the owner only (6 December): not
   reception, not an administrator. Once only;
   this financial year only.

   On this file's OWN hotel (MEMORY 493), cleared and removed afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const CODE = "RGS";
const GSTIN = "27AABCR1234M1Z5";
const COMPANY = { company: "Acme Travels Private Limited", gstin: "27aapfu0939f1zv", address: "12 MG Road, Pune" };
const OLD_YEAR = "RGS/2019-20/00001";
let ownerId = "";
let gmId = "";
let deskId = "";
let adminId = "";
let hotelId = "";
let stayId = "";
let first = "";

const call = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reissue = (who: string, number: string, body: unknown = COMPANY) =>
  call(who, `/invoices/${encodeURIComponent(number)}/reissue`, "POST", body);
const series = async () => (await sql(
  "select next_number::text as n from invoice_series where hotel_id = $1 order by fin_year desc limit 1",
  [hotelId]))[0]?.n ?? null;

const person = async (key: string, role: string) => {
  const [row] = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text`,
    [`rgs-${key}@fidato.in`, `RGS ${key}`, `test-uid-rgs-${key}`]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [row!.id, hotelId, role]);
  return row!.id as string;
};

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  await sql(`begin;
    select set_config('app.user_id', '${ownerId}', true);
    select app.provision_property_unchecked('${CODE}', 'Reissue Test Resort', 'Pune', 'Maharashtra', '${GSTIN}');
    commit;`);
  hotelId = (await sql("select id::text from hotels where code = $1", [CODE]))[0]!.id;
  stayId = (await sql(`
    with rt as (select id from room_types where hotel_id = $1 order by code limit 1),
         g as (insert into guests (full_name, phone) values ('RGS Guest', '9822200380') returning id)
    insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
    select $1, app.next_reference($1), g.id, rt.id, app.business_date($1) - 1, app.business_date($1), 3000, 'checked_out'
      from rt, g returning id::text`, [hotelId]))[0]!.id;
  await sql(`
    with f as (insert into folios (hotel_id, reservation_id) values ($1, $2) returning id)
    insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
    select $1, f.id, app.business_date($1) - 1, 'room', 'Room · 1 night', 3000, 12, 360 from f`, [hotelId, stayId]);
  const res = await call(ownerId, `/stays/${stayId}/invoice`, "POST");
  first = ((await res.json()) as { number: string }).number;
  expect(first).toBeTruthy();
  /* Last year's invoice, on a bill of its own. */
  await sql(
    `with f as (insert into folios (hotel_id, reservation_id) values ($1, $3) returning id)
     insert into invoices (hotel_id, folio_id, fin_year, number, recipient_name, total, tax_total, taxable_value,
                           cgst_total, sgst_total, gstin, place_of_supply)
     select $1, f.id, '2019-20', $2, 'RGS Guest', 3360, 360, 3000, 180, 180, $4, 'Maharashtra' from f`,
    [hotelId, OLD_YEAR, stayId, GSTIN]);
  gmId = await person("gm", "gm");
  deskId = await person("desk", "front_desk");
  adminId = await person("admin", "admin");
});

afterAll(async () => {
  await sql(`begin;
    select owner_reset.clear('${CODE}', true, null, null, null);
    delete from staff_hotels where hotel_id = '${hotelId}';
    alter table hotels disable trigger hotels_no_delete;
    delete from hotels where id = '${hotelId}';
    alter table hotels enable trigger hotels_no_delete;
    commit;`).catch((e: Error) => console.error("reissue cleanup:", e.message));
  await sql("delete from staff where email like 'rgs-%@fidato.in'").catch(() => undefined);
  await closePool();
});

describe("Add company GSTIN to an issued tax invoice (release 38)", () => {
  it("reception is refused, and nothing is written", async () => {
    const before = await series();
    const res = await reissue(deskId, first);
    expect(res.status).toBe(403);
    expect(await series()).toBe(before);
  });

  it("an administrator is refused (the owner, 6 December), and nothing is written", async () => {
    const before = await series();
    const res = await reissue(adminId, first);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { reason: string }).reason)
      .toBe("Only the general manager or the owner can add a company's GSTIN to a tax invoice.");
    expect(await series()).toBe(before);
  });

  it("a mistyped GSTIN is refused, and nothing is written", async () => {
    const before = await series();
    const res = await reissue(gmId, first, { ...COMPANY, gstin: "27AAPFU0939F1ZX" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason).toMatch("mistyped");
    expect(await series()).toBe(before);
  });

  it("the GM reissues: the old invoice is credited, the new one carries the GSTIN and the same total", async () => {
    const res = await reissue(gmId, first);
    const body = (await res.json()) as { ok: boolean; number: string; creditNote: string };
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.number).not.toBe(first);

    const [old] = await sql("select id::text, folio_id::text, total::text from invoices where number = $1", [first]);
    const [note] = await sql("select number, total::text, reason from invoices where credits_id = $1", [old!.id]);
    expect(note).toEqual({ number: body.creditNote, total: (-Number(old!.total)).toFixed(2),
      reason: "Reissued to Acme Travels Private Limited with GSTIN 27AAPFU0939F1ZV" });
    const [made] = await sql(
      "select folio_id::text, total::text, recipient_name, recipient_gstin, recipient_address from invoices where number = $1",
      [body.number]);
    expect(made).toEqual({ folio_id: old!.folio_id, total: old!.total, recipient_name: COMPANY.company,
      recipient_gstin: "27AAPFU0939F1ZV", recipient_address: COMPANY.address });

    /* The company's state is read from its GSTIN, as the recipient rule does. */
    const facts = (await (await call(ownerId, `/invoices/${encodeURIComponent(body.number)}`)).json()) as {
      recipient: { state: string | null }; total: number };
    expect(facts.recipient.state).toBe("Maharashtra");
    expect(facts.total).toBe(Number(old!.total));
  });

  it("a second attempt is refused: the invoice is already credited", async () => {
    const before = await series();
    const res = await reissue(gmId, first);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason)
      .toBe("This invoice is already cancelled by a credit note, so it cannot be issued again from here.");
    expect(await series()).toBe(before);
  });

  it("an invoice of another financial year is refused", async () => {
    const before = await series();
    const res = await reissue(ownerId, OLD_YEAR);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { reason: string }).reason)
      .toMatch(/^This invoice is from the financial year 2019-20\. A company's GSTIN can be added only to an invoice of this financial year/);
    expect(await series()).toBe(before);
  });
});
