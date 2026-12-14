import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createSign, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";
import { readAadhaarQr, sameName, uidaiKeys } from "../src/aadhaarQr.ts";
import { aadhaarProblem, keptIdNumber } from "../src/validate.ts";
import { forgetKnocksForTests, hashForTests } from "../src/routes/guestDoor.ts";
import { CONSENT_VERSION } from "../src/routes/guestConsent.ts";

/* This run's own folders, set before storage.ts reads UPLOAD_DIR: the file
   store for the kept copy, and a stand-in for api/certs with this test's key. */
const DIRS = vi.hoisted(() => {
  const base = `${process.env["TEMP"] ?? process.env["TMPDIR"] ?? "/tmp"}/fidato-aadhaarqr-test-${process.pid}`;
  process.env["UPLOAD_DIR"] = `${base}/store`;
  return { base, store: `${base}/store`, certs: `${base}/certs` };
});

/* ══════════════════════════════════════════════════════════════════
   VERIFY WITH AADHAAR QR (D14-1, D14-2, D14-6, D14-18; migration 332)

   UIDAI's key is not here, so this test is UIDAI: it makes a key pair,
   puts the public half where the server reads UIDAI's, and signs QRs laid
   out as UIDAI's Secure QR is. The proof that matters most: a QR signed
   by any other key, or a server with no key at all, is REFUSED.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const uidai = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** A Secure QR as UIDAI lays it out: the fields, each ending in 255, a
    photo, a 256-byte signature over all of it; gzip; one decimal number. */
function makeQr(fields: string[], key = uidai.privateKey, { tamper = false } = {}): string {
  const body = Buffer.concat([
    ...fields.map((f) => Buffer.concat([Buffer.from(f, "latin1"), Buffer.from([0xff])])),
    Buffer.from([0xff, 0x4f, 0xff, 0x51, 0xff, 0x01, 0x02]),   // "a photo", with 255s in it
  ]);
  const signature = createSign("sha256").update(body).sign(key);
  if (tamper) body[body.indexOf(0x61)] = 0x62;               // one letter of the name changed
  return BigInt(`0x${gzipSync(Buffer.concat([body, signature])).toString("hex")}`).toString();
}

const SIXTEEN = (name: string, four = "0123") => ["3", `${four}20251214101530123`, name, "01-04-1990", "F",
  "D/O Somebody", "Pune", "Near the temple", "12", "Kothrud", "411038", "Kothrud", "Maharashtra",
  "MG Road", "Haveli", "Pune"];
const v2 = (name: string, four?: string) => ["V2", ...SIXTEEN(name, four), "9876"];

let hotelId: string;
let ownerId: string;
let hkId: string;
let stayId: string;
let guestId: string;
let guestName: string;
let link: string;
let documentsWere: unknown;
let checkinWas: boolean | null;

const asStaff = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels${path}`, {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const asGuest = (path: string, method = "GET", body?: unknown, unlock?: string) =>
  app.request(`/api/guest${path}`, {
    method,
    headers: { "content-type": "application/json", ...(unlock ? { authorization: `Guest ${unlock}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const PHONE = "aadhaarqr-phone".padEnd(43, "0");
async function unlock(consent = true): Promise<string> {
  await sql(
    `insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
     select s.link_id, s.reservation_id, encode(digest('424242','sha256'),'hex'), '…0000', now() + interval '10 minutes'
       from app.guest_link_stay($1) s`, [hashForTests(link)]);
  const res = await asGuest(`/${link}/verify`, "POST", { code: "424242", device: PHONE });
  const u = ((await res.json()) as { unlock: string }).unlock;
  if (consent) await asGuest(`/${link}/consent`, "POST", { agreed: true, version: CONSENT_VERSION }, u);
  return u;
}

const clean = async () => {
  await sql("delete from guest_aadhaar_records where reservation_id = $1", [stayId]);
  await sql("delete from guest_consents where reservation_id = $1", [stayId]);
  await sql("delete from guest_detail_submissions where reservation_id = $1", [stayId]);
  await sql("delete from guest_documents where guest_id = $1", [guestId]);
};

beforeAll(async () => {
  mkdirSync(DIRS.certs, { recursive: true });
  writeFileSync(`${DIRS.certs}/uidai-offline-test.cer`, uidai.publicKey.export({ type: "spki", format: "pem" }));
  process.env["AADHAAR_QR_CERTS"] = DIRS.certs;

  hotelId = (await sql("select id::text as id from hotels where code = '5EL'")).rows[0].id;
  ownerId = (await sql("select id::text as id from staff where email = 'owner@fidato.in'")).rows[0].id;
  const { rows: [hk] } = await sql(
    `insert into staff (email, full_name, firebase_uid) values ('aadhaarqr-hk@fidato.in', 'QR Housekeeping', 'test-uid-aqr-hk')
     on conflict (email) do update set is_active = true returning id::text as id`);
  hkId = hk.id;
  await sql("delete from staff_hotels where staff_id = $1", [hkId]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'housekeeping')", [hkId, hotelId]);

  const { rows: [s] } = await sql(
    `select r.id::text as stay, g.id::text as guest, g.full_name as name
       from reservations r join guests g on g.id = r.guest_id
      where r.hotel_id = $1 and r.status = 'checked_in' order by r.reference limit 1`, [hotelId]);
  ({ stay: stayId, guest: guestId, name: guestName } = s);
  documentsWere = (await sql("select to_jsonb(d) as row from guest_documents d where guest_id = $1", [guestId])).rows[0]?.row ?? null;
  checkinWas = (await sql("select is_on from guest_message_settings where hotel_id = $1 and kind = 'online-checkin'",
    [hotelId])).rows[0]?.is_on ?? null;
  await sql(`insert into guest_message_settings (hotel_id, kind, is_on) values ($1, 'online-checkin', true)
             on conflict (hotel_id, kind) do update set is_on = true`, [hotelId]);
  await clean();

  const made = await asStaff(ownerId, `/5EL/stays/${stayId}/guest-link`, "POST", {});
  link = ((await made.json()) as { link: string }).link.split("/g/")[1]!;
});

beforeEach(() => { forgetKnocksForTests(); });

afterAll(async () => {
  await clean();
  await sql("delete from guest_devices where reservation_id = $1", [stayId]);
  await sql("delete from guest_links where reservation_id = $1", [stayId]);
  if (documentsWere) {
    await sql("insert into guest_documents select * from jsonb_populate_record(null::guest_documents, $1::jsonb)",
      [JSON.stringify(documentsWere)]);
  }
  if (checkinWas === null) {
    await sql("delete from guest_message_settings where hotel_id = $1 and kind = 'online-checkin'", [hotelId]);
  } else {
    await sql("update guest_message_settings set is_on = $2 where hotel_id = $1 and kind = 'online-checkin'", [hotelId, checkinWas]);
  }
  await sql("delete from staff_hotels where staff_id = $1", [hkId]);
  await sql("update staff set is_active = false where id = $1", [hkId]);
  for (const k of ["AADHAAR_QR_CERTS", "ID_PHOTO_STORE", "ID_PHOTO_PASSWORD_5EL"]) delete process.env[k];
  rmSync(DIRS.base, { recursive: true, force: true });
  await closePool();
});

describe("reading the Secure QR (aadhaarQr.ts)", () => {
  it("reads a V2 QR signed by UIDAI's key: the details, and the Aadhaar's last four only", () => {
    const qr = makeQr(v2("Asha Patil"));
    const read = readAadhaarQr(qr, uidaiKeys());
    expect(read).toEqual({
      version: "V2", name: "Asha Patil", dateOfBirth: "1990-04-01", gender: "female",
      addressLine: "12, MG Road, Near the temple, Kothrud, Pune, Kothrud, Haveli, Maharashtra 411038",
      city: "Pune", country: "India", lastFour: "0123",
    });
  });

  it("reads the first Secure QR too, with no version mark", () => {
    const read = readAadhaarQr(makeQr(SIXTEEN("Asha Patil", "5555")), uidaiKeys());
    expect(read).toMatchObject({ version: "legacy", name: "Asha Patil", lastFour: "5555" });
  });

  it("REFUSES a QR signed by any other key, and one changed after signing", () => {
    expect(readAadhaarQr(makeQr(v2("Asha Patil"), stranger.privateKey), uidaiKeys())).toBe("not_genuine");
    expect(readAadhaarQr(makeQr(v2("Asha Patil"), uidai.privateKey, { tamper: true }), uidaiKeys())).toBe("not_genuine");
  });

  it("REFUSES everything when no UIDAI key is on the server - never passes", () => {
    expect(readAadhaarQr(makeQr(v2("Asha Patil")), [])).toBe("not_set_up");
    expect(uidaiKeys(`${DIRS.base}/nowhere`)).toEqual([]);
  });

  it("refuses what is not a Secure QR", () => {
    expect(readAadhaarQr("hello", uidaiKeys())).toBe("unreadable");
    expect(readAadhaarQr("123456789", uidaiKeys())).toBe("unreadable");
    expect(readAadhaarQr("9".repeat(8001), uidaiKeys())).toBe("unreadable");
  });

  it("matches a name with its words, a title aside, and not an initial", () => {
    expect(sameName("Mr. Rahul Sharma", "RAHUL KUMAR SHARMA")).toBe(true);
    expect(sameName("R Sharma", "Rahul Sharma")).toBe(false);
    expect(sameName("Asha Patil", "Ravi Patil")).toBe(false);
    expect(sameName("", "Asha Patil")).toBe(false);
  });
});

describe("the last four only (D14-1)", () => {
  it("keeps an Aadhaar as its last four, once its check digit is checked", () => {
    const full = [..."0123456789"].map((d) => `23412341234${d}`).find((n) => aadhaarProblem(n) === null)!;
    expect(keptIdNumber("aadhaar", full)).toBe(`xxxxxxxx${full.slice(-4)}`);
    expect(keptIdNumber("aadhaar", "xxxxxxxx1234")).toBe("xxxxxxxx1234");
    expect(keptIdNumber("passport", "Z1234567")).toBe("Z1234567");
    expect(aadhaarProblem("xxxxxxxx1234"), "the QR's and the record's own shape").toBeNull();
    expect(aadhaarProblem("234123412340")).not.toBeNull();
  });

  it("the guest's typed Aadhaar reaches the database as its last four", async () => {
    await clean();
    const u = await unlock();
    const full = [..."0123456789"].map((d) => `23412341234${d}`).find((n) => aadhaarProblem(n) === null)!;
    const res = await asGuest(`/${link}/details`, "POST", { idType: "aadhaar", idNumber: full }, u);
    expect(res.status, await res.clone().text()).toBe(200);
    const { rows } = await sql("select id_number from guest_detail_submissions where reservation_id = $1", [stayId]);
    expect(rows).toEqual([{ id_number: `xxxxxxxx${full.slice(-4)}` }]);
  });

  it("the desk's check-in record keeps the last four too (saveIdentity)", async () => {
    await clean();
    const full = [..."0123456789"].map((d) => `23412341234${d}`).find((n) => aadhaarProblem(n) === null)!;
    const { saveIdentity } = await import("../src/modules/guests/formIII.ts");
    const pg = new (await import("pg")).default.Client({ connectionString: SUPER });
    await pg.connect();
    try {
      await saveIdentity(pg as never, guestId, { idType: "aadhaar", idNumber: full });
      /* A number typed again with no type: the type on file is Aadhaar. */
      await saveIdentity(pg as never, guestId, { idNumber: full });
    } finally { await pg.end(); }
    const { rows } = await sql("select id_number from guest_documents where guest_id = $1", [guestId]);
    expect(rows).toEqual([{ id_number: `xxxxxxxx${full.slice(-4)}` }]);
  });
});

describe("verify with Aadhaar QR, the guest's page (D14-2, D14-6)", () => {
  it("is REFUSED before the code, and with the link alone", async () => {
    await clean();
    const qr = makeQr(v2(guestName));
    expect((await asGuest(`/${link}/aadhaar-qr`, "POST", { qr })).status).toBe(404);
    expect((await asGuest(`/${link}/aadhaar-qr`, "POST", { qr }, "not-the-unlock")).status).toBe(404);
    expect((await sql("select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId])).rows[0].n).toBe(0);
  });

  it("asks the notice's yes first", async () => {
    await clean();
    await sql("delete from guest_devices where reservation_id = $1", [stayId]);
    const u = await unlock(false);
    const res = await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2(guestName)) }, u);
    expect(res.status).toBe(409);
  });

  it("with the booking's name: VERIFIED, on the guest's record at once, the last four only", async () => {
    await clean();
    const u = await unlock();
    const res = await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2(guestName)) }, u);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ verified: true, lastFour: "0123", kept: false, photoShown: false });

    const { rows: [d] } = await sql(
      "select status, source, verified_at is not null as at, id_number, id_name from guest_detail_submissions where reservation_id = $1",
      [stayId]);
    expect(d).toEqual({ status: "verified", source: "aadhaar_qr", at: true, id_number: "xxxxxxxx0123", id_name: guestName });
    const { rows: [g] } = await sql(
      "select id_type, id_number, gender, date_of_birth::text as dob, captured_by from guest_documents where guest_id = $1", [guestId]);
    expect(g).toEqual({ id_type: "aadhaar", id_number: "xxxxxxxx0123", gender: "female", dob: "1990-04-01", captured_by: null });

    /* The desk still sees it, marked, until it is seen at the key handover. */
    const desk = (await (await asStaff(ownerId, "/5EL/online-checkin")).json()) as {
      waiting: { reference: string; fromAadhaarQr: boolean; verified: boolean; idNumber: string; id: string }[];
    };
    const card = desk.waiting.find((w) => w.fromAadhaarQr)!;
    expect(card).toMatchObject({ verified: true, idNumber: "…0123" });
    const seen = await asStaff(ownerId, `/5EL/online-checkin/submissions/${card.id}/confirm`, "POST", {});
    expect(seen.status, await seen.clone().text()).toBe(200);
    const after = (await (await asStaff(ownerId, "/5EL/online-checkin")).json()) as { waiting: { id: string }[] };
    expect(after.waiting.find((w) => w.id === card.id)).toBeUndefined();
  });

  it("with another name: checked, but it waits for the desk as typed details do", async () => {
    await clean();
    const u = await unlock();
    const res = await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2("Somebody Quite Different")) }, u);
    expect(await res.json()).toMatchObject({ verified: false, name: "Somebody Quite Different" });
    const { rows: [d] } = await sql("select status, source from guest_detail_submissions where reservation_id = $1", [stayId]);
    expect(d).toEqual({ status: "waiting", source: "aadhaar_qr" });
    expect((await sql("select count(*)::int as n from guest_documents where guest_id = $1", [guestId])).rows[0].n).toBe(0);
  });

  it("REFUSES a QR not signed by UIDAI, and writes nothing", async () => {
    await clean();
    const u = await unlock();
    const res = await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2(guestName), stranger.privateKey) }, u);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/UIDAI's signature/);
    expect((await sql("select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId])).rows[0].n).toBe(0);
  });

  it("with no UIDAI key on the server: 'not set up yet', never a pass", async () => {
    await clean();
    const u = await unlock();
    process.env["AADHAAR_QR_CERTS"] = `${DIRS.base}/nowhere`;
    try {
      const opened = (await (await asGuest(`/${link}/aadhaar-qr`, "GET", undefined, u)).json()) as { ready: boolean };
      expect(opened.ready).toBe(false);
      const res = await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2(guestName)) }, u);
      expect(res.status).toBe(503);
      expect(((await res.json()) as { error: string }).error).toMatch(/^Aadhaar QR checking is not set up yet/);
      expect((await sql("select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId])).rows[0].n).toBe(0);
    } finally { process.env["AADHAAR_QR_CERTS"] = DIRS.certs; }
  });
});

describe("the kept signed record (D14-18)", () => {
  it("is kept, encrypted, only on the tick; withdrawn, it is deleted and the time said", async () => {
    await clean();
    process.env["ID_PHOTO_STORE"] = "disk";
    process.env["ID_PHOTO_PASSWORD_5EL"] = "AMadeUpPasswordForThisTestOnly12345";
    try {
      const u = await unlock();
      const offered = (await (await asGuest(`/${link}/aadhaar-qr`, "GET", undefined, u)).json()) as {
        canKeep: boolean; keepWords: string; kept: unknown;
      };
      expect(offered).toMatchObject({ canKeep: true, kept: null });
      expect(offered.keepWords).toMatch(/withdraw this on this page at any time/);

      /* No tick: nothing kept. */
      await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2(guestName)) }, u);
      expect((await sql("select count(*)::int as n from guest_aadhaar_records where reservation_id = $1", [stayId])).rows[0].n).toBe(0);

      const res = await asGuest(`/${link}/aadhaar-qr`, "POST", { qr: makeQr(v2(guestName)), keep: true }, u);
      expect(await res.json()).toMatchObject({ verified: true, kept: true });
      const { rows: [k] } = await sql(
        "select file_id, consent_words from guest_aadhaar_records where reservation_id = $1", [stayId]);
      expect(k.consent_words).toBe(offered.keepWords);
      const file = `${DIRS.store}/${k.file_id}`;
      expect(existsSync(file), "the encrypted bundle is in the file store").toBe(true);

      /* The desk sees that a copy is kept. */
      const desk = (await (await asStaff(ownerId, "/5EL/online-checkin")).json()) as {
        waiting: { fromAadhaarQr: boolean; kept: { consentedAt: string; withdrawnAt: string | null } | null }[];
      };
      expect(desk.waiting.find((w) => w.fromAadhaarQr)?.kept?.withdrawnAt).toBeNull();

      expect((await asGuest(`/${link}/aadhaar-qr/withdraw`, "POST", {}, "not-the-unlock")).status).toBe(404);
      expect(existsSync(file)).toBe(true);
      const gone = await asGuest(`/${link}/aadhaar-qr/withdraw`, "POST", {}, u);
      const said = ((await gone.json()) as { kept: { withdrawnAt: string; deletedAt: string } }).kept;
      expect(said.withdrawnAt).toBeTruthy();
      expect(said.deletedAt).toBeTruthy();
      expect(existsSync(file), "the copy is deleted").toBe(false);

      const after = (await (await asStaff(ownerId, "/5EL/online-checkin")).json()) as {
        waiting: { fromAadhaarQr: boolean; kept: { withdrawnAt: string | null } | null }[];
      };
      expect(after.waiting.find((w) => w.fromAadhaarQr)?.kept?.withdrawnAt, "the desk sees it withdrawn").toBeTruthy();
    } finally {
      delete process.env["ID_PHOTO_STORE"];
      delete process.env["ID_PHOTO_PASSWORD_5EL"];
    }
  });
});

describe("the desk's identity capture", () => {
  it("gives the details to fill the form, the last four only, and keeps nothing", async () => {
    const res = await asStaff(ownerId, "/5EL/aadhaar-qr", "POST", { qr: makeQr(v2("Asha Patil")) });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toMatchObject({ name: "Asha Patil", idNumber: "xxxxxxxx0123", photoShown: false });
  });

  it("refuses one not signed by UIDAI", async () => {
    const res = await asStaff(ownerId, "/5EL/aadhaar-qr", "POST", { qr: makeQr(v2("Asha Patil"), stranger.privateKey) });
    expect(res.status).toBe(400);
  });

  it("is for whoever checks guests in, not housekeeping", async () => {
    const res = await asStaff(hkId, "/5EL/aadhaar-qr", "POST", { qr: makeQr(v2("Asha Patil")) });
    expect(res.status).toBe(403);
  });
});
