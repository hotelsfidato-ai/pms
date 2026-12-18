import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync, rmSync } from "node:fs";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";
import { open as openBundle } from "../src/aesZip.ts";
import { idAtCheckInProblem } from "../src/validate.ts";

/* The file store (ID_PHOTO_STORE=disk): this run's own folder, set before
   storage.ts reads UPLOAD_DIR. */
const STORE_DIR = vi.hoisted(() => {
  const dir = `${process.env["TEMP"] ?? process.env["TMPDIR"] ?? "/tmp"}/fidato-idscan-test-${process.pid}`;
  process.env["UPLOAD_DIR"] = dir;
  return dir;
});

/* ══════════════════════════════════════════════════════════════════
   AN ID BY PHOTO OR SCAN, INSTEAD OF TYPING THE NUMBER (lane V)

   The owner, 2 December: "For the ID there needs to be the option to
   upload each photo or scan - not take the number."

     · an Indian guest checks in with the ID's type and a photo or scan
       of THEIR ID kept on the stay - no number; without it, refused
     · a foreign guest still needs the passport number typed (Form C,
       Form III); their scan does not stand in for it
     · the desk takes a PDF scan, kept encrypted like a photo - nothing of
       it in the clear on disk - and opened again as a PDF
     · the per-person cap holds for a scan too; nothing is offered or
       taken without the hotel's password
     · the server says exactly what validate.ts's idAtCheckInProblem says,
       the rule the desk's screen asks first (one rule, held in step)

   Run at PUN, each test making the arrival it checks in. Every name,
   number, password and file here is made up.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const TAG = `IDSCAN-${process.pid}`;
const PASSWORD = "MadeUpScanPassword0123456789";
const EARLY = "ID scan fixture - the arrival hour is not what this tests";
const FORM_III_VISIT = {
  phoneInIndia: "+91 98000 00000", arrivedFrom: "Mumbai", purpose: "business", previousStay: "Hotel in Mumbai",
};
const SCAN_TEXT = "made-up-scan-of-a-voter-id-";
const PDF = Buffer.from(`%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n${SCAN_TEXT.repeat(60)}\n%%EOF\n`);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1"),
  Buffer.from([0xff, 0xda, 0x00, 0x08]), Buffer.from("made-up", "latin1"), Buffer.from([0xff, 0xd9]),
]);

let ownerId: string;
let puneId: string;

const call = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels${path}`, {
    method,
    headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** The desk adds an ID photo or scan, as a browser sends the form. */
async function deskAdds(stay: string, front: Buffer, name = "", type = "application/pdf") {
  const form = new FormData();
  form.append("front", new File([front], "scan.pdf", { type }));
  form.append("name", name);
  form.append("agreed", "yes");
  /* K-7 (D14-30): which ID, never an Aadhaar. */
  form.append("document", "voter");
  const shaped = new Request("http://form.test/", { method: "POST", body: form });
  const body = Buffer.from(await shaped.arrayBuffer());
  return app.request(`/api/hotels/PUN/stays/${stay}/id-photo`, {
    method: "POST",
    headers: {
      "x-dev-staff-id": ownerId,
      "content-type": shaped.headers.get("content-type")!,
      "content-length": String(body.length),
    },
    body,
  });
}

/** An arrival at Pune today, its guest, and a clean free room of its type. */
async function arrival(nationality = "IN"): Promise<{ stay: string; room: string; guest: string; name: string }> {
  const bd = (await sql("select app.business_date($1)::text as d", [puneId])).rows[0].d as string;
  const r = (await sql(
    `select rm.number, rm.room_type_id::text as type_id
       from rooms rm
      where rm.hotel_id = $1 and rm.is_active and rm.housekeeping_status = 'clean'
        and not exists (select 1 from room_assignments ra where ra.room_id = rm.id and ra.released_at is null)
      order by rm.number desc limit 1`, [puneId])).rows[0];
  if (!r) throw new Error("No clean, free room at Pune: rebuild the test database.");
  const name = `${TAG} guest ${Date.now()}`;
  const guest = (await sql(
    "insert into guests (full_name, phone, nationality) values ($1, '+91 00000 00000', $2) returning id::text as id",
    [name, nationality])).rows[0].id as string;
  const out = new Date(`${bd}T00:00:00Z`);
  out.setUTCDate(out.getUTCDate() + 1);
  const stay = (await sql(
    `insert into reservations (hotel_id, guest_id, room_type_id, reference, check_in, check_out,
                               adults, status, source, agreed_rate)
     values ($1, $2, $3::uuid, $4, $5::date, $6::date, 1, 'confirmed', 'direct', 2500)
     returning id::text as id`,
    [puneId, guest, r.type_id, `${TAG}-${Date.now()}`, bd, out.toISOString().slice(0, 10)])).rows[0].id as string;
  return { stay, room: r.number as string, guest, name };
}

const reasonOf = async (res: Response) => ((await res.json()) as { reason?: string; error?: string });

beforeAll(async () => {
  ownerId = (await sql("select id::text as id from staff where email = 'owner@fidato.in'")).rows[0].id;
  puneId = (await sql("select id::text as id from hotels where code = 'PUN'")).rows[0].id;
  /* The hotel's new guest ID rules on (D18-2, 344): K-7 is tested here.
     Never switched off (other files share the hotel). */
  await sql("update hotels set new_guest_id_rules = true where id = $1", [puneId]);
});

beforeEach(() => {
  process.env["ID_PHOTO_PASSWORD_PUN"] = PASSWORD;
  process.env["ID_PHOTO_STORE"] = "disk";
});

afterAll(async () => {
  delete process.env["ID_PHOTO_PASSWORD_PUN"];
  delete process.env["ID_PHOTO_STORE"];
  const mine = `${TAG}-%`;
  await sql(`delete from guest_id_photo_views where photo_id in (select p.id from guest_id_photos p
               join reservations r on r.id = p.reservation_id where r.reference like $1)`, [mine]);
  await sql(`delete from guest_id_photos where reservation_id in (select id from reservations where reference like $1)`, [mine]);
  await sql("alter table folio_postings disable trigger folio_postings_append_only");
  await sql(`delete from folio_postings where folio_id in (select f.id from folios f
               join reservations r on r.id = f.reservation_id where r.reference like $1)`, [mine]);
  await sql("alter table folio_postings enable trigger folio_postings_append_only");
  for (const t of ["folios", "room_assignments", "form_iii_stays"]) {
    await sql(`delete from ${t} where reservation_id in (select id from reservations where reference like $1)`, [mine]);
  }
  await sql("delete from reservations where reference like $1", [mine]);
  await sql("alter table guests disable trigger guests_no_delete");
  await sql("delete from guests where full_name like $1", [`${TAG} guest %`]);
  await sql("alter table guests enable trigger guests_no_delete");
  await closePool();
  rmSync(STORE_DIR, { recursive: true, force: true });
});

describe("an Indian guest, by photo or scan", () => {
  it("is refused with the type alone, and checked in once their own scan is kept - no number", async () => {
    const { stay, room, guest } = await arrival();
    const body = { roomNumber: room, earlyReason: EARLY, identity: { nationality: "IN", idType: "voter" } };

    const before = await call(`/PUN/stays/${stay}/check-in`, "POST", body);
    expect(before.status).toBe(409);
    expect((await reasonOf(before)).reason, "the screen's rule, word for word").toBe(idAtCheckInProblem({
      idType: "voter", idNumber: undefined, skipReason: undefined, nationality: "IN", photoKept: false, photoOffered: true,
    }));
    expect(((await (await call(`/PUN/stays/${stay}/express-check-in`)).json()) as { idPhoto: boolean }).idPhoto).toBe(false);

    /* Another person's ID is not theirs. */
    expect((await deskAdds(stay, PDF, "Someone Else")).status).toBe(200);
    expect((await call(`/PUN/stays/${stay}/check-in`, "POST", body)).status).toBe(409);
    await sql("update reservations set adults = 2 where id = $1", [stay]);

    expect((await deskAdds(stay, PDF)).status, "blank: the booker").toBe(200);
    expect(((await (await call(`/PUN/stays/${stay}/express-check-in`)).json()) as { idPhoto: boolean }).idPhoto).toBe(true);

    /* With their scan kept, the type still has to be chosen. */
    const noType = await call(`/PUN/stays/${stay}/check-in`, "POST", { ...body, identity: { nationality: "IN" } });
    expect((await reasonOf(noType)).reason).toBe("Choose which document the photo or scan is.");
    /* K-7 (D14-30): never an Aadhaar by photo or scan - the QR, or its number. */
    const aadhaar = await call(`/PUN/stays/${stay}/check-in`, "POST",
      { ...body, identity: { nationality: "IN", idType: "aadhaar" } });
    expect(aadhaar.status).toBe(409);
    expect((await reasonOf(aadhaar)).reason).toMatch(/^An Aadhaar is not kept as a photo/);

    const res = await call(`/PUN/stays/${stay}/check-in`, "POST", body);
    expect(res.status, await res.clone().text()).toBeLessThan(400);
    const row = (await sql(
      `select r.status, r.notes, (select count(*)::int from guest_documents where guest_id = $2) as docs
         from reservations r where r.id = $1`, [stay, guest])).rows[0];
    expect(row.status).toBe("checked_in");
    /* The type is kept on the stay; guest_documents takes a type only with its number (026). */
    expect(row.notes).toContain("ID by photo or scan - voter");
    expect(row.docs).toBe(0);
    /* Eleven calls: 20 s ran out on a busy disk, and the late check-in took
       the next test's room. */
  }, 90_000);
});

describe("a foreign guest", () => {
  it("still needs the passport number typed: their scan is kept as well, never instead", async () => {
    const { stay, room } = await arrival("GB");
    expect((await deskAdds(stay, PDF)).status).toBe(200);
    const res = await call(`/PUN/stays/${stay}/check-in`, "POST", {
      roomNumber: room, earlyReason: EARLY, identity: { nationality: "GB", idType: "passport" }, visit: FORM_III_VISIT,
    });
    expect(res.status).toBe(409);
    const reason = (await reasonOf(res)).reason;
    expect(reason).toBe(idAtCheckInProblem({
      idType: "passport", idNumber: undefined, skipReason: undefined, nationality: "GB", photoKept: false, photoOffered: true,
    }));
    expect(reason).toMatch(/Form C; a scan does not replace it/);
  });
});

describe("the scan itself", () => {
  it("is taken at the desk as a PDF, kept encrypted - nothing of it in the clear on disk - and opened again as a PDF", async () => {
    const { stay } = await arrival();
    const res = await deskAdds(stay, PDF);
    expect(res.status, await res.clone().text()).toBe(200);

    const row = (await sql(
      "select id::text, store, drive_file_id, sides from guest_id_photos where reservation_id = $1 and status = 'stored'",
      [stay])).rows[0];
    expect(row).toMatchObject({ store: "disk", sides: ["front"] });
    const onDisk = readFileSync(`${STORE_DIR}/${row.drive_file_id}`);
    expect(onDisk.includes(Buffer.from(SCAN_TEXT)), "nothing of the scan in the clear").toBe(false);
    expect(onDisk.includes(Buffer.from("%PDF-"))).toBe(false);
    const inside = openBundle(onDisk, PASSWORD);
    expect(inside.map((e) => e.name)).toEqual(["about.txt", "front.pdf"]);
    expect(inside[1]!.bytes.equals(PDF), "kept as it came").toBe(true);

    const shown = await call(`/PUN/online-checkin/id-photos/${row.id}`);
    expect(shown.status, await shown.clone().text()).toBe(200);
    const photos = ((await shown.json()) as { photos: { side: string; image: string }[] }).photos;
    expect(photos).toEqual([{ side: "front", image: `data:application/pdf;base64,${PDF.toString("base64")}` }]);
  });

  it("refuses, by its own bytes, a file that is no photo or PDF", async () => {
    const { stay } = await arrival();
    const res = await deskAdds(stay, Buffer.from("<html><script>alert(1)</script></html>"), "", "application/pdf");
    expect(res.status).toBe(400);
    expect((await reasonOf(res)).error).toBe("That file is not a photo or scan we can take. Send a JPEG, a PNG or a PDF.");
  });

  it("holds the per-person cap: one adult, one person's ID - a second of the same person is fine", async () => {
    const { stay } = await arrival();
    expect((await deskAdds(stay, PDF)).status).toBe(200);
    expect((await deskAdds(stay, JPEG, "", "image/jpeg")).status, "the booker again").toBe(200);
    const more = await deskAdds(stay, PDF, "Someone Else");
    expect(more.status).toBe(409);
    expect((await reasonOf(more)).error).toMatch(/already has an ID for each of its adults/);
  });
});

describe("without the hotel's password", () => {
  it("is not offered, takes nothing, and the number is asked as before", async () => {
    delete process.env["ID_PHOTO_PASSWORD_PUN"];
    const { stay, room } = await arrival();
    const off = await deskAdds(stay, PDF);
    expect(off.status).toBe(409);
    expect((await reasonOf(off)).error).toMatch(/ID photos are off for this hotel/);
    expect((await sql("select count(*)::int as n from guest_id_photos where reservation_id = $1", [stay])).rows[0].n).toBe(0);

    const desk = (await (await call("/PUN/online-checkin")).json()) as { idPhotos: { on: boolean } };
    expect(desk.idPhotos.on).toBe(false);
    const res = await call(`/PUN/stays/${stay}/check-in`, "POST", { roomNumber: room, earlyReason: EARLY });
    expect((await reasonOf(res)).reason).toBe("Record the ID document - type and number - or give a reason for skipping it.");
  });
});
