import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { withSession } from "../../../src/auth.ts";
import { closePool } from "../../../src/db.ts";
import { voucherBlocks, voucherFacts } from "../../../src/modules/guest-messaging/voucherDocument.ts";

/* ══════════════════════════════════════════════════════════════════
   EACH HOTEL ITS OWN ENTITY (the owner, 4 December 2026; migration 296)

   A hotel's legal name, as on its GST certificate, is set in Settings ›
   Property and printed as the supplier on its tax invoice and credit note
   beside the GSTIN. Unset, the invoice prints what it always printed. An
   issued invoice keeps the supplier it was issued with: a later change to the
   legal name, the GSTIN or the hotel's name does not reach it.

   On this file's OWN hotel (MEMORY 493: never 5EL's GSTIN or name, which
   other files read in parallel), cleared and removed afterwards.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const CODE = "LGL";
const NAME = "Legal Test Resort By Some Group";
const GSTIN = "27AABCL1234M1Z5";
const OLD = "LGL-BEFORE-296";
let ownerId: string;
let hotelId: string;
let stayId: string;

const call = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

type Facts = { number: string; supplier: { name: string; gstin: string | null; legalName: string | null } };
const read = async (number: string) =>
  (await (await call(`/hotels/${CODE}/invoices/${encodeURIComponent(number)}`)).json()) as Facts;
const issue = async () => {
  const res = await call(`/hotels/${CODE}/stays/${stayId}/invoice`, "POST");
  const body = (await res.json()) as { ok: boolean; number: string };
  expect(body.ok, JSON.stringify(body)).toBe(true);
  return body.number;
};
const amend = async (input: Record<string, string>) => {
  const res = await call(`/admin/hotels/${CODE}`, "PATCH", input);
  return { status: res.status, body: (await res.json()) as { ok?: boolean; reason?: string } };
};

beforeAll(async () => {
  ownerId = (await sql("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  await sql(`begin;
    select set_config('app.user_id', '${ownerId}', true);
    select app.provision_property_unchecked('${CODE}', '${NAME}', 'Pune', 'Maharashtra', '${GSTIN}');
    commit;`);
  hotelId = (await sql("select id::text from hotels where code = $1", [CODE]))[0]!.id;
  /* One night charged on a stay, as the owner reset's own test makes it. */
  stayId = (await sql(`
    with rt as (select id from room_types where hotel_id = $1 order by code limit 1),
         g as (insert into guests (full_name, phone) values ('LGL Guest', '9822200296') returning id)
    insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
    select $1, app.next_reference($1), g.id, rt.id, app.business_date($1) - 1, app.business_date($1) + 1, 3000, 'checked_in'
      from rt, g returning id::text`, [hotelId]))[0]!.id;
  await sql(`
    with f as (insert into folios (hotel_id, reservation_id) values ($1, $2) returning id)
    insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount, tax_rate, tax_amount)
    select $1, f.id, app.business_date($1) - 1, 'room', 'Room · 1 night', 3000, 12, 360 from f`, [hotelId, stayId]);
  /* An invoice as every one issued before 296 is: no supplier columns (they
     are never backfilled - the owner, 4 December: an issued invoice is never
     changed). */
  /* On a bill of its own, so the stay's own bill is still to invoice. */
  await sql(
    `with f as (insert into folios (hotel_id, reservation_id) values ($1, $4) returning id)
     insert into invoices (hotel_id, folio_id, fin_year, number, recipient_name, total, tax_total, taxable_value,
                           cgst_total, sgst_total, gstin, place_of_supply)
     select $1, f.id, app.current_fin_year($1), $2, 'LGL Guest', 3360, 360, 3000, 180, 180, $3, 'Maharashtra'
       from f`, [hotelId, OLD, GSTIN, stayId]);
});

afterAll(async () => {
  await sql(`begin;
    update reservations set status = 'checked_out' where hotel_id = '${hotelId}';
    select owner_reset.clear('${CODE}', true, null, null, null);
    delete from staff_hotels where hotel_id = '${hotelId}';
    alter table hotels disable trigger hotels_no_delete;
    delete from hotels where id = '${hotelId}';
    alter table hotels enable trigger hotels_no_delete;
    commit;`).catch((e: Error) => console.error("legalName cleanup:", e.message));
  await closePool();
});

describe("the hotel's legal name on its tax invoice (296)", () => {
  it("unset: the invoice names the hotel as it always did, and nothing more", async () => {
    const number = await issue();
    const facts = await read(number);
    expect(facts.supplier.name).toBe(NAME);
    expect(facts.supplier.legalName).toBeNull();
    expect(facts.supplier.gstin).toBe(GSTIN);
    const frozen = await sql("select supplier_name, supplier_legal_name from invoices where number = $1", [number]);
    expect(frozen[0]).toEqual({ supplier_name: NAME, supplier_legal_name: null });
  });

  it("is set in Settings › Property, and read back; over 200 characters is refused", async () => {
    expect((await amend({ legalName: "x".repeat(201) })).body.reason)
      .toBe("The legal name is 201 characters. The most is 200.");
    const saved = await amend({ legalName: "  Legal Test Hotels Private Limited  " });
    expect(saved.body, JSON.stringify(saved.body)).toEqual({ ok: true });
    const detail = (await (await call(`/admin/hotels/${CODE}`)).json()) as { property: { legalName: string | null } };
    expect(detail.property.legalName).toBe("Legal Test Hotels Private Limited");
  });

  it("set: the next invoice and credit note carry it; the one issued before does not change", async () => {
    const first = (await sql(
      "select number from invoices where hotel_id = $1 and credits_id is null and supplier_name is not null order by issued_at limit 1",
      [hotelId]))[0]!.number;
    expect((await read(first)).supplier.legalName, "issued before it was set").toBeNull();
    /* Issued before 296: the hotel's name as it is now, as before, and never
       the legal name set since. */
    expect((await read(OLD)).supplier).toMatchObject({ name: NAME, legalName: null, gstin: GSTIN });

    const note = (await (await call(`/hotels/${CODE}/invoices/${encodeURIComponent(first)}/credit-note`, "POST",
      { reason: "LGL test: issued again with the legal name" })).json()) as { ok: boolean; number: string };
    expect(note.ok, JSON.stringify(note)).toBe(true);
    expect((await read(note.number)).supplier).toMatchObject({ name: NAME, legalName: "Legal Test Hotels Private Limited" });

    const again = await issue();
    expect((await read(again)).supplier).toMatchObject({
      name: NAME, legalName: "Legal Test Hotels Private Limited", gstin: GSTIN });
  });

  it("an issued invoice keeps its supplier when the legal name, the GSTIN and the name are changed", async () => {
    const latest = (await sql(
      `select number from invoices i where hotel_id = $1 and credits_id is null and supplier_name is not null
          and not exists (select 1 from invoices c where c.credits_id = i.id)`, [hotelId]))[0]!.number;
    const before = await read(latest);

    const changed = await amend({ legalName: "Someone Else LLP", gstin: "27AAACS9999K1Z1", name: "Renamed Resort" });
    expect(changed.body, JSON.stringify(changed.body)).toEqual({ ok: true });

    const after = await read(latest);
    expect(after.supplier).toEqual(before.supplier);
    /* One issued before 296 prints what it always printed: the name as it is
       now, its own GSTIN, and still no legal name. */
    expect((await read(OLD)).supplier).toMatchObject({ name: "Renamed Resort", legalName: null, gstin: GSTIN });
    expect(after.supplier).toMatchObject({ name: NAME, legalName: "Legal Test Hotels Private Limited", gstin: GSTIN });
  });

  it("the booking voucher prints it beside the hotel's GSTIN; blank clears it", async () => {
    /* A voucher is a confirmed booking's. */
    const booked = (await sql(
      `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
       select hotel_id, app.next_reference(hotel_id), guest_id, room_type_id, check_out, check_out + 1, 3000, 'confirmed'
         from reservations where id = $1 returning id::text`, [stayId]))[0]!.id;
    const lines = async () => withSession("dev-owner", async (client) => {
      const facts = await voucherFacts(client, booked);
      /* The footer's when it is the hotel's; under the hotel when the
         group's office takes the footer. */
      const b = voucherBlocks(facts!);
      return [...b.footer.lines, ...b.hotelRows.map(([, v]) => v)];
    });
    expect(await lines()).toContain("Someone Else LLP");
    expect((await amend({ legalName: "" })).body).toEqual({ ok: true });
    expect(await lines()).not.toContain("Someone Else LLP");
  });

  it("the setup checklist asks for it, without blocking", async () => {
    const checks = async () => ((await (await call(`/hotels/${CODE}/commissioning`)).json()) as {
      checks: { id: string; done: boolean; blocking: boolean }[] }).checks.find((c) => c.id === "legal-name");
    expect(await checks()).toMatchObject({ done: false, blocking: false });
    await amend({ legalName: "Legal Test Hotels Private Limited" });
    expect(await checks()).toMatchObject({ done: true });
  });
});
