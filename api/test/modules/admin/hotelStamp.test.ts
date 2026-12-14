import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { WRITE_RULES, whoMay } from "../../../src/roleGate.ts";

/* ══════════════════════════════════════════════════════════════════
   THE HOTEL'S STAMP ON ITS BILLS (the owner's D14-14 to D14-17, migration 334)

   Uploaded in Settings beside the hotel's logo, by the logo's people, a PNG
   only (D14-27, never an SVG) at least 500 px on its shorter side.
   NEVER REWRITTEN: a new stamp ends the one in force at the moment it starts,
   Remove ends it, and every stamp stays. Each issued tax invoice and VAT bill
   prints the stamp in force when it was issued, none if none - so a bill
   issued before the hotel had a stamp prints as it always did.

   On this file's OWN hotel (MEMORY 493), removed afterwards. The database's
   own guards (no rewrite, no delete) are db/tests/modules/admin.sql.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows as T[]; } finally { await db.end(); }
};

const CODE = "HST";
let ownerId = "";
let deskId = "";
let hotelId = "";
let stayId = "";

const call = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const upload = (who: string, bytes: Buffer) => call(who, "/stamp", "PUT", { data: bytes.toString("base64") });
const current = async () =>
  ((await (await call(deskId, "/group")).json()) as { stamp: { type: string; data: string } | null }).stamp;
const history = () => sql<{ stamp_type: string; from_at: Date; until_at: Date | null; set_by: string; ended_by: string | null }>(
  "select stamp_type, from_at, until_at, set_by::text, ended_by::text from hotel_stamps where hotel_id = $1 order by from_at",
  [hotelId]);
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;

/** A PNG's head: the signature and an IHDR saying how wide and tall it is. */
const png = (width: number, height: number) => {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "latin1");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.from("the stamp")]);
};
const STAMP = png(500, 620);
const SECOND = png(640, 640);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
const NOT_PNG = "The stamp must be a PNG picture. An SVG or any other file cannot be used: save the stamp as a PNG.";
const as = (bytes: Buffer, type: string) => ({ type, data: bytes.toString("base64") });

beforeAll(async () => {
  ownerId = (await sql<{ id: string }>("select id::text from staff where email = 'owner@fidato.in'"))[0]!.id;
  await sql(`begin;
    select set_config('app.user_id', '${ownerId}', true);
    select app.provision_property_unchecked('${CODE}', 'Stamp Test Hotel', 'Pune', 'Maharashtra', '27AABCH1234M1Z5');
    commit;`);
  hotelId = (await sql<{ id: string }>("select id::text from hotels where code = $1", [CODE]))[0]!.id;
  const [desk] = await sql<{ id: string }>(
    `insert into staff (email, full_name) values ('hstamp-desk@fidato.in', 'HSTAMP desk')
     on conflict (email) do update set is_active = true returning id::text`);
  deskId = desk!.id;
  await sql("delete from staff_hotels where staff_id = $1", [deskId]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'front_desk')", [deskId, hotelId]);
  /* A stay for the bills to be on (legalName.test.ts's way). */
  stayId = (await sql<{ id: string }>(`
    with rt as (select id from room_types where hotel_id = $1 order by code limit 1),
         g as (insert into guests (full_name, phone) values ('HST Guest', '9822200334') returning id)
    insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
    select $1, app.next_reference($1), g.id, rt.id, app.business_date($1) - 1, app.business_date($1) + 1, 1000, 'checked_in'
      from rt, g returning id::text`, [hotelId]))[0]!.id;
});

afterAll(async () => {
  await sql(`begin;
    update reservations set status = 'checked_out' where hotel_id = '${hotelId}';
    select owner_reset.clear('${CODE}', true, null, null, null);
    delete from staff_hotels where hotel_id = '${hotelId}';
    alter table hotels disable trigger hotels_no_delete;
    delete from hotels where id = '${hotelId}';
    alter table hotels enable trigger hotels_no_delete;
    commit;`).catch((e: Error) => console.error("hotelStamp cleanup:", e.message));
  await sql("update staff set is_active = false where id = $1", [deskId]);
  await closePool();
});

describe("the hotel's stamp (D14-14)", () => {
  it("is changed by exactly the owner, an administrator and the GM, as the logo", () => {
    for (const route of ["PUT /api/hotels/:code/stamp", "DELETE /api/hotels/:code/stamp"]) {
      expect(whoMay(WRITE_RULES[route]!), route).toEqual(["owner", "admin", "gm"]);
    }
  });

  it("is none to begin with, and reception cannot set one", async () => {
    expect(await current()).toBeNull();
    expect((await upload(deskId, STAMP)).status).toBe(403);
    expect(await history()).toEqual([]);
  });

  it.each([
    ["a PNG under 500 px on its shorter side", png(800, 499),
      "The stamp is 800 x 499 px. A PNG stamp must be at least 500 px on its shorter side, so it prints sharp. "
      + "Scan the stamp again at a higher resolution."],
    ["a file over 200 KB", Buffer.concat([STAMP, Buffer.alloc(200 * 1024)]), "The stamp is 201 KB. The most is 200 KB."],
    ["a JPEG", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]), NOT_PNG],
    ["a PNG with no IHDR", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(30)]),
      NOT_PNG],
    /* D14-27: PNG only. */
    ["an SVG", SVG, NOT_PNG],
    ["an SVG carrying a script", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), NOT_PNG],
  ])("refuses %s in a sentence, and keeps nothing", async (_, bytes, sentence) => {
    const res = await upload(ownerId, bytes);
    expect(res.status).toBe(409);
    expect(await reason(res)).toBe(sentence);
    expect(await history()).toEqual([]);
  });

  it("takes a 500 px PNG, under the person's name, and everybody at the hotel reads it", async () => {
    const res = await upload(ownerId, STAMP);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await current()).toEqual(as(STAMP, "image/png"));
    expect(await history()).toMatchObject([{ stamp_type: "image/png", until_at: null, set_by: ownerId, ended_by: null }]);
  });

  it("is never rewritten: a new one ends the old at the moment it starts, and both stay", async () => {
    expect((await upload(ownerId, SECOND)).status).toBe(200);
    expect(await current()).toEqual(as(SECOND, "image/png"));
    const [old, now] = await history();
    expect(old).toMatchObject({ stamp_type: "image/png", ended_by: ownerId });
    expect(now).toMatchObject({ stamp_type: "image/png", until_at: null });
    expect(old!.until_at!.getTime(), "no gap and no overlap").toBe(now!.from_at.getTime());
  });

  it("Remove ends it: none prints from now on, and the history stays", async () => {
    expect((await call(deskId, "/stamp", "DELETE")).status).toBe(403);
    expect((await call(ownerId, "/stamp", "DELETE")).status).toBe(200);
    expect(await current()).toBeNull();
    const kept = await history();
    expect(kept).toHaveLength(2);
    expect(kept.every((s) => s.until_at !== null)).toBe(true);
  });
});

describe("each issued bill prints the stamp in force when it was issued (D14-16)", () => {
  it("a tax invoice and a VAT bill: none before any stamp, the first, the second, none after Remove", async () => {
    /* The moments as the database holds them, to the microsecond: a JS Date
       keeps milliseconds, and an invoice a fraction before its stamp is before it. */
    const [t] = await sql<Record<"before" | "png" | "second" | "after", string>>(
      `select (min(from_at) - interval '1 day')::text as before, min(from_at)::text as png,
              max(from_at)::text as second, (max(until_at) + interval '1 second')::text as after
         from hotel_stamps where hotel_id = $1`, [hotelId]);
    const at = [
      ["HST-BEFORE", t!.before, null],
      ["HST-PNG", t!.png, as(STAMP, "image/png")],
      ["HST-SECOND", t!.second, as(SECOND, "image/png")],
      ["HST-AFTER", t!.after, null],
    ] as const;
    for (const [number, issued] of at) {
      await sql(
        `with f as (insert into folios (hotel_id, reservation_id) values ($1, $4) returning id),
              i as (insert into invoices (hotel_id, folio_id, fin_year, number, recipient_name, total, tax_total,
                                          taxable_value, cgst_total, sgst_total, place_of_supply, issued_at)
                    select $1, f.id, app.current_fin_year($1), $2, 'Stamp Guest', 1120, 120, 1000, 60, 60, 'Maharashtra', $3
                      from f returning id, folio_id)
         insert into vat_bills (hotel_id, fin_year, number, folio_id, invoice_id, recipient_name, taxable_value,
                                vat_total, total, business_date, issued_at)
         select $1, app.current_fin_year($1), 'VAT-' || $2, i.folio_id, i.id, 'Stamp Guest', 100, 10, 110,
                app.business_date($1), $3 from i`,
        [hotelId, number, issued, stayId]);
    }
    for (const [number, , stamp] of at) {
      const invoice = await call(ownerId, `/invoices/${encodeURIComponent(number)}`);
      expect(invoice.status, number).toBe(200);
      expect(((await invoice.json()) as { stamp: unknown }).stamp, number).toEqual(stamp);
      const vat = await call(ownerId, `/vat-bills/${encodeURIComponent(`VAT-${number}`)}`);
      expect(vat.status, `VAT-${number}`).toBe(200);
      expect(((await vat.json()) as { stamp: unknown }).stamp, `VAT-${number}`).toEqual(stamp);
    }
  });
});
