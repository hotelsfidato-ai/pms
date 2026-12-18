import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";
import { aadhaarProblem, idAtCheckInProblem } from "../src/validate.ts";
import { forgetKnocksForTests } from "../src/routes/guestDoor.ts";
import { CONSENT_VERSION } from "../src/routes/guestConsent.ts";

/* The file store (ID_PHOTO_STORE=disk): this run's own folder, set before
   storage.ts reads UPLOAD_DIR. */
const STORE_DIR = vi.hoisted(() => {
  const dir = `${process.env["TEMP"] ?? process.env["TMPDIR"] ?? "/tmp"}/fidato-idrules-test-${process.pid}`;
  process.env["UPLOAD_DIR"] = dir;
  return dir;
});

/* ══════════════════════════════════════════════════════════════════
   THE NEW GUEST ID RULES, OFF (the owner's D18-2, 18 December:
   "Don't change old things, keep it like this. Implement the new
   feature, but keep it as a setting." Migration 344.)

   A hotel of this test's own, its switch never touched: off, as every
   hotel is until the owner turns it on. Each test is a path that was
   different at release 44 and must be again:
     · the guest's page offers no Aadhaar QR; one sent is refused, and
       the kept copy with it
     · the desk's Aadhaar QR is refused
     · an Aadhaar typed whole is kept whole (the guest's page, the desk)
     · an Aadhaar photo is taken, with no "which ID"
     · no children by name and age; a companion under 18 is not refused
   The rules ON are the other files' (guestAadhaarQr, guestIdPhoto,
   companions, idScanCheckIn, guestDigilocker); the sweep, both ways, is
   db/tests/modules/online-checkin.sql's.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const CODE = `IR${String(process.pid).slice(-1)}`;
const TOKEN = `idrules-test-${process.pid}`;
const PASSWORD = "MadeUpIdRulesPassword0123456789";
const PHONE = "idrules-phone".padEnd(43, "0");
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1"),
  Buffer.from([0xff, 0xda, 0x00, 0x08]), Buffer.from("made-up", "latin1"), Buffer.from([0xff, 0xd9]),
]);
const AADHAAR = [..."0123456789"].map((d) => `23412341234${d}`).find((n) => aadhaarProblem(n) === null)!;

let ownerId: string;
let hotelId: string;
let guestId: string;
let stayId: string;
let unlock: string;

const asGuest = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/guest/${TOKEN}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(unlock ? { authorization: `Guest ${unlock}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const asStaff = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels/${CODE}${path}`, {
    method, headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** A photo as a browser sends the form: no "which ID", as at release 44. */
async function photo(url: string, headers: Record<string, string>, document?: string) {
  const form = new FormData();
  form.append("front", new File([JPEG], "IMG_0001.jpg", { type: "image/jpeg" }));
  form.append("agreed", "yes");
  if (document) form.append("document", document);
  const shaped = new Request("http://form.test/", { method: "POST", body: form });
  const body = Buffer.from(await shaped.arrayBuffer());
  return app.request(url, {
    method: "POST",
    headers: { ...headers, "content-type": shaped.headers.get("content-type")!, "content-length": String(body.length) },
    body,
  });
}

beforeAll(async () => {
  process.env["ID_PHOTO_STORE"] = "disk";
  process.env[`ID_PHOTO_PASSWORD_${CODE}`] = PASSWORD;
  ownerId = (await sql("select id::text as id from staff where email = 'owner@fidato.in'")).rows[0].id;
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("select set_config('app.user_id', $1, false)", [ownerId]);
    hotelId = (await db.query("select app.provision_property_unchecked($1, 'ID Rules Off', 'Nowhere')::text as id",
      [CODE])).rows[0].id;
  } finally { await db.end(); }
  await sql("insert into guest_message_settings (hotel_id, kind, is_on) values ($1, 'online-checkin', true)", [hotelId]);
  guestId = (await sql("insert into guests (full_name, phone) values ('IDRULES Guest', '+91 90000 33344') returning id::text as id"))
    .rows[0].id;
  stayId = (await sql(
    `insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
     values ($1, app.next_reference($1), $2, (select id from room_types where hotel_id = $1 limit 1),
             app.business_date($1), app.business_date($1) + 2, 2000, 'confirmed') returning id::text as id`,
    [hotelId, guestId])).rows[0].id;
  await sql(`insert into guest_links (hotel_id, reservation_id, token_hash, origin, expires_at)
             values ($1, $2, $3, 'desk', now() + interval '1 day')`,
    [hotelId, stayId, createHash("sha256").update(TOKEN).digest("hex")]);
  await sql(
    `insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
     select l.id, l.reservation_id, encode(digest('424242','sha256'),'hex'), '…0000', now() + interval '10 minutes'
       from guest_links l where l.reservation_id = $1`, [stayId]);
  forgetKnocksForTests();
  const res = await asGuest("/verify", "POST", { code: "424242", device: PHONE });
  expect(res.status, await res.clone().text()).toBe(200);
  unlock = ((await res.json()) as { unlock: string }).unlock;
  expect((await asGuest("/consent", "POST", { agreed: true, version: CONSENT_VERSION })).status).toBe(200);
});

afterAll(async () => {
  delete process.env["ID_PHOTO_STORE"];
  delete process.env[`ID_PHOTO_PASSWORD_${CODE}`];
  for (const t of ["stay_children", "guest_id_photos", "guest_aadhaar_records", "guest_detail_submissions",
    "guest_consents", "guest_devices"]) {
    await sql(`delete from ${t} where hotel_id = $1`, [hotelId]);
  }
  await sql("delete from stay_companions where reservation_id = $1", [stayId]);
  await sql("delete from guest_unlocks where link_id in (select id from guest_links where hotel_id = $1)", [hotelId]);
  await sql("delete from guest_link_codes where link_id in (select id from guest_links where hotel_id = $1)", [hotelId]);
  await sql("delete from guest_links where hotel_id = $1", [hotelId]);
  await sql("delete from guest_message_settings where hotel_id = $1", [hotelId]);
  await sql("delete from guest_documents where guest_id = $1", [guestId]);
  await sql("delete from reservations where id = $1", [stayId]);
  await sql("alter table hotels disable trigger hotels_no_delete");
  await sql("delete from hotels where id = $1", [hotelId]);
  await sql("alter table hotels enable trigger hotels_no_delete");
  rmSync(STORE_DIR, { recursive: true, force: true });
  await closePool();
});

describe("a hotel with the new guest ID rules off (D18-2), as at release 44", () => {
  it("is off without anybody switching it", async () => {
    expect((await sql("select new_guest_id_rules as on from hotels where id = $1", [hotelId])).rows[0].on).toBe(false);
    const opening = (await (await asGuest("")).json()) as { newIdRules: boolean };
    expect(opening.newIdRules).toBe(false);
  });

  it("the guest's page offers no Aadhaar QR and no kept copy; both sent anyway are refused and nothing is written", async () => {
    const state = (await (await asGuest("/aadhaar-qr")).json()) as { ready: boolean; canKeep: boolean };
    expect(state).toMatchObject({ ready: false, canKeep: false });
    const res = await asGuest("/aadhaar-qr", "POST", { qr: "12345", keep: true });
    expect(res.status).toBe(409);
    expect((await sql("select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId])).rows[0].n).toBe(0);
    expect((await sql("select count(*)::int as n from guest_aadhaar_records where reservation_id = $1", [stayId])).rows[0].n).toBe(0);
  });

  it("the desk's Aadhaar QR is refused", async () => {
    expect((await asStaff("/aadhaar-qr", "POST", { qr: "12345" })).status).toBe(409);
  });

  it("an Aadhaar typed whole is kept whole, from the guest's page and at the desk", async () => {
    const res = await asGuest("/details", "POST", { idType: "aadhaar", idNumber: AADHAAR });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await sql("select id_number from guest_detail_submissions where reservation_id = $1", [stayId])).rows)
      .toEqual([{ id_number: AADHAAR }]);
    const { saveIdentity } = await import("../src/modules/guests/formIII.ts");
    const pg = new (await import("pg")).default.Client({ connectionString: SUPER });
    await pg.connect();
    try {
      await saveIdentity(pg as never, guestId, { idType: "aadhaar", idNumber: AADHAAR }, hotelId);
    } finally { await pg.end(); }
    expect((await sql("select id_number from guest_documents where guest_id = $1", [guestId])).rows)
      .toEqual([{ id_number: AADHAAR }]);
  });

  it("takes an Aadhaar photo with no \"which ID\", from the guest and from the desk", async () => {
    const guest = await photo(`/api/guest/${TOKEN}/id-photo`, { authorization: `Guest ${unlock}` });
    expect(guest.status, await guest.clone().text()).toBe(200);
    await sql("update reservations set adults = 3 where id = $1", [stayId]);
    const desk = await photo(`/api/hotels/${CODE}/stays/${stayId}/id-photo`, { "x-dev-staff-id": ownerId }, "aadhaar");
    expect(desk.status, await desk.clone().text()).toBe(200);
    expect(idAtCheckInProblem({
      idType: "aadhaar", idNumber: "", skipReason: "", nationality: "IN", photoKept: true, photoOffered: true,
    }), "the check-in by an Aadhaar photo").toBeNull();
  });

  it("takes no child by name and age, and does not refuse a companion under 18", async () => {
    expect((await asStaff(`/stays/${stayId}/children`, "POST", { fullName: "Tara Rao", age: 6 })).status).toBe(409);
    const young = await asStaff(`/stays/${stayId}/companions`, "POST", {
      fullName: "Young Companion", nationality: "IN", identity: { dateOfBirth: "2015-01-01" } });
    expect(young.status, await young.clone().text()).toBe(200);
  });
});
