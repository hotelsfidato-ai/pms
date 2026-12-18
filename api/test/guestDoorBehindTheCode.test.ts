import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";
import { forgetKnocksForTests, hashForTests } from "../src/routes/guestDoor.ts";
import { CONSENT_VERSION } from "../src/routes/guestConsent.ts";

/* ══════════════════════════════════════════════════════════════════
   BEHIND THE GUEST'S SIX DIGITS (D21-6 to D21-19, D21-25, migration 121)

   The other half of api/test/guestDoor.test.ts. Every room behind the code
   is proved three ways, because a suite made only of refusals cannot tell a
   guard from a wall (root MEMORY 308):

     · REFUSED before the code is answered
     · REFUSED with the link alone once it has been answered - the code
       unlocks the phone that answered, not the link (D21-6)
     · WORKS with this phone's unlock

   And the room card, which names a ROOM: the next guest's scan reaches
   nothing of the last guest's.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"]
  ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

const NOTHING = "This link is not usable. Ask the desk for a new one.";
const TAG = "GUESTBEHIND";

let ownerId: string;
let deskId: string;
let housekeeperId: string;
let hotelId: string;
let stayId: string;          // checked in, in `roomId`, with the test's own phone
let guestId: string;
let phoneWas: string | null;
let documentsWere: unknown;  // the guest's guest_documents row, put back after
let roomId: string;
let roomNumber: string;
let emptyRoomId: string;
let link: string;            // the booking's own link token
let spaWas: boolean | null;  // this hotel's spa switch, put back after
const phone = "9876500022";
const EMAIL = "behind.code@example.com";
let emailWas: string | null;
let checkinWas: boolean | null;  // this hotel's online check-in switch, put back after

/** This hotel's online check-in switch: on, off, or none saved (null: off). */
const setCheckin = (on: boolean | null) => on === null
  ? sql("delete from guest_message_settings where hotel_id = $1 and kind = 'online-checkin'", [hotelId])
  : sql(`insert into guest_message_settings (hotel_id, kind, is_on) values ($1, 'online-checkin', $2)
         on conflict (hotel_id, kind) do update set is_on = excluded.is_on`, [hotelId, on]);

const asStaff = (who: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const asGuest = (path: string, method = "GET", body?: unknown, unlock?: string) =>
  app.request(`/api/guest${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(unlock ? { authorization: `Guest ${unlock}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const tokenOf = (url: string) => url.split("/g/")[1]!;

/** THIS test's phone (D7-3, 302): every answer below is the same phone, so a
    stay answered many times here is one phone, not a third. */
const PHONE = "guestbehind-phone".padEnd(43, "0");

/** Answer the code as the guest would, with a code this test made directly.
    Returns the unlock the door hands back - after the guest's yes to the
    notice (D7-2), unless `consent` is false. */
async function unlockWith(token: string, { consent = true, device = PHONE } = {}): Promise<string> {
  const hash = hashForTests(token);
  await sql(
    `insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
     select s.link_id, s.reservation_id, encode(digest('424242','sha256'),'hex'), '…0000',
            now() + interval '10 minutes'
       from app.guest_link_stay($1) s`, [hash]);
  const res = await asGuest(`/${token}/verify`, "POST", { code: "424242", device });
  expect(res.status, await res.clone().text()).toBe(200);
  const body = (await res.json()) as { unlock?: string };
  expect(body.unlock, "the answer hands this phone its unlock").toBeTruthy();
  if (consent) {
    const yes = await asGuest(`/${token}/consent`, "POST", { agreed: true, version: CONSENT_VERSION }, body.unlock);
    expect(yes.status, await yes.clone().text()).toBe(200);
  }
  return body.unlock!;
}

async function printCard(room: string): Promise<string> {
  const res = await asStaff(deskId, `/5EL/online-checkin/rooms/${room}/card`, "POST", {});
  expect(res.status, await res.clone().text()).toBe(200);
  return tokenOf(((await res.json()) as { cards: { link: string }[] }).cards[0]!.link);
}

/** A stand-in for n8n that keeps what it was sent (D21-29: nothing leaves
    this machine). */
async function standInSender(): Promise<{ server: Server; received: string[] }> {
  const received: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => { received.push(body); res.writeHead(200).end("ok"); });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env["CRS_N8N_URL"] = `http://127.0.0.1:${(server.address() as { port: number }).port}/pms-send`;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
  process.env["CRS_N8N_SECRET"] = "only-this-test-run-knows-this";
  return { server, received };
}

async function stopSender(server: Server) {
  delete process.env["CRS_N8N_URL"];
  delete process.env["M2R_N8N_URL"];
  delete process.env["CRS_N8N_SECRET"];
  delete process.env["M2R_N8N_SECRET"];
  await new Promise<void>((done) => server.close(() => done()));
}

beforeAll(async () => {
  ownerId = (await sql("select id::text as id from staff where email = 'owner@fidato.in'")).rows[0].id;
  hotelId = (await sql("select id::text as id from hotels where code = '5EL'")).rows[0].id;
  /* The hotel's new guest ID rules on (D18-2, 344): this file tests them.
     Never switched off (other files share the hotel). */
  await sql("update hotels set new_guest_id_rules = true where id = $1", [hotelId]);

  const person = async (email: string, name: string, role: string) => {
    const { rows } = await sql(
      `insert into staff (email, full_name, firebase_uid) values ($1,$2,$3)
       on conflict (email) do update set is_active = true
       returning id::text as id`, [email, `${TAG} ${name}`, `test-uid-${email}`]);
    await sql("delete from staff_hotels where staff_id = $1", [rows[0].id]);
    await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1,$2,$3)",
      [rows[0].id, hotelId, role]);
    return rows[0].id as string;
  };
  deskId = await person("guestbehind-desk@fidato.in", "Desk", "front_desk");
  housekeeperId = await person("guestbehind-hk@fidato.in", "Housekeeping", "housekeeping");

  /* A guest CHECKED IN to a room today, so the room card has somebody to
     find - the demo has eight at 5 Elements on its business date.

     AND THE ONLY ONE IN THAT ROOM. The first run of this file picked room
     201, where the guest due out is still checked in beside the guest who
     arrived: the card rightly found the arrival, and the fixture's guest was
     the other one (migration 121, `guest_link_stay`). */
  const { rows: inRoom } = await sql(
    `select r.id::text as stay, r.guest_id::text as guest, rm.id::text as room, rm.number
       from room_assignments ra
       join reservations r on r.id = ra.reservation_id
       join rooms rm       on rm.id = ra.room_id
      where r.hotel_id = $1 and r.status = 'checked_in' and ra.released_at is null
        and ra.from_date <= app.business_date($1)
        and not exists (
          select 1 from room_assignments ra2
            join reservations r2 on r2.id = ra2.reservation_id
           where ra2.room_id = ra.room_id and ra2.id <> ra.id
             and ra2.released_at is null and r2.status = 'checked_in')
      order by rm.number limit 1`, [hotelId]);
  ({ stay: stayId, guest: guestId, room: roomId, number: roomNumber } = inRoom[0]);

  const { rows: empty } = await sql(
    `select rm.id::text as id from rooms rm
      where rm.hotel_id = $1 and rm.is_active and not exists (
        select 1 from room_assignments ra join reservations r on r.id = ra.reservation_id
         where ra.room_id = rm.id and ra.released_at is null and r.status = 'checked_in')
      order by rm.number limit 1`, [hotelId]);
  emptyRoomId = empty[0].id;

  phoneWas = (await sql("select phone from guests where id = $1", [guestId])).rows[0].phone ?? null;
  await sql("update guests set phone = $2 where id = $1", [guestId, phone]);
  /* The code goes by email only (the owner, 2 December): the guest has one. */
  emailWas = (await sql("select email::text from guests where id = $1", [guestId])).rows[0].email ?? null;
  await sql("update guests set email = $2 where id = $1", [guestId, EMAIL]);
  /* Online check-in switched on: off unless it is (migration 281). */
  checkinWas = (await sql(
    "select is_on from guest_message_settings where hotel_id = $1 and kind = 'online-checkin'",
    [hotelId])).rows[0]?.is_on ?? null;
  await setCheckin(true);
  documentsWere = (await sql(
    "select to_jsonb(d) as row from guest_documents d where guest_id = $1", [guestId])).rows[0]?.row ?? null;

  spaWas = (await sql("select is_enabled from hotel_modules where hotel_id = $1 and module = 'spa'",
    [hotelId])).rows[0]?.is_enabled ?? null;

  const made = await asStaff(ownerId, `/5EL/stays/${stayId}/guest-link`, "POST", {});
  expect(made.status, await made.clone().text()).toBe(200);
  link = tokenOf(((await made.json()) as { link: string }).link);
});

beforeEach(() => { forgetKnocksForTests(); });

afterAll(async () => {
  await sql("delete from guest_consents where hotel_id = $1", [hotelId]);
  await sql("delete from guest_devices where hotel_id = $1", [hotelId]);
  await sql("delete from guest_desk_replies where hotel_id = $1", [hotelId]);
  await sql("delete from guest_requests where hotel_id = $1", [hotelId]);
  await sql("delete from guest_detail_submissions where hotel_id = $1", [hotelId]);
  await sql("delete from offer_opt_ins where kind = 'phone' and value = $1", [phone]);
  await sql(`delete from guest_links where hotel_id = $1
               and (reservation_id = $2 or room_id is not null)`, [hotelId, stayId]);
  await sql("update guests set phone = $2 where id = $1", [guestId, phoneWas]);
  await sql("update guests set email = $2 where id = $1", [guestId, emailWas]);
  await setCheckin(checkinWas);
  await sql("delete from guest_documents where guest_id = $1", [guestId]);
  if (documentsWere) {
    await sql(`insert into guest_documents
               select * from jsonb_populate_record(null::guest_documents, $1::jsonb)`,
      [JSON.stringify(documentsWere)]);
  }
  if (spaWas === null) {
    await sql("delete from hotel_modules where hotel_id = $1 and module = 'spa'", [hotelId]);
  } else {
    await sql("update hotel_modules set is_enabled = $2 where hotel_id = $1 and module = 'spa'",
      [hotelId, spaWas]);
  }
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [[deskId, housekeeperId]]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [[deskId, housekeeperId]]);
  await closePool();
});

/* ── D21-25 · the page can ask first, and one shape for every answer ── */

describe("the two open faults (D21-25)", () => {
  it("says on opening whether a code can be sent at all", async () => {
    const before = (await (await asGuest(`/${link}`)).json()) as { canSendCodes: boolean };
    expect(before.canSendCodes, "n8n is not connected here").toBe(false);

    const { server } = await standInSender();
    try {
      const after = (await (await asGuest(`/${link}`)).json()) as { canSendCodes: boolean };
      expect(after.canSendCodes).toBe(true);
    } finally { await stopSender(server); }
  });

  /* Five codes an hour a link. The sixth used to be hidden behind the right
     number's answer, when a typed number had to be kept secret; with no
     number typed (D27-105) there is nothing to hide, and the guest is told
     to use the one they have. */
  it("sends no sixth code in an hour, and says so", async () => {
    const { server, received } = await standInSender();
    try {
      let last: Response | null = null;
      for (let i = 0; i < 6; i += 1) last = await asGuest(`/${link}/code`, "POST", { by: "email" });
      expect(received.length, "five went").toBe(5);
      expect(last!.status).toBe(200);
      expect(((await last!.json()) as { sent: boolean; message: string }))
        .toEqual({ sent: false, message: expect.stringMatching(/Five codes .* Use the latest one/) });
    } finally { await stopSender(server); }
  });
});

/* ── OCI-2 · the code goes to the ADDRESS, not to its masked form ── */

describe("the code reaches the booking's own email (OCI-2)", () => {
  it("hands the sender the whole address, not the masked one kept for the record", async () => {
    const { server, received } = await standInSender();
    try {
      const res = await asGuest(`/${link}/code`, "POST", { by: "email" });
      expect(res.status).toBe(200);
      expect(received.length, "one message went to the stand-in").toBe(1);
      const sent = JSON.parse(received[0]!) as { channel: string; to: { email: string } };
      /* The WhatsApp code once passed "…0022" (until 21 September), so the
         first real code would have gone to nobody. */
      expect(sent).toMatchObject({ channel: "email", to: { email: EMAIL } });
    } finally { await stopSender(server); }
  });
});

/* ── Online check-in off (the owner, 2 December; migration 281) ───── */

describe("online check-in switched off at the hotel", () => {
  it("says so on opening, refuses the details in words, and leaves the rest of the page", async () => {
    const unlock = await unlockWith(link);
    await setCheckin(null);
    try {
      const open = (await (await asGuest(`/${link}`, "GET", undefined, unlock)).json()) as { onlineCheckIn: boolean };
      expect(open.onlineCheckIn, "no switch saved: off").toBe(false);
      const res = await asGuest(`/${link}/details`, "POST", { idType: "voter", idNumber: "ABC1234567" }, unlock);
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error)
        .toBe("This hotel does not offer online check-in. The desk takes your details when you arrive.");
      const { rows } = await sql(
        "select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId]);
      expect(rows[0].n, "nothing written").toBe(0);
      expect((await asGuest(`/${link}/bill`, "GET", undefined, unlock)).status, "the bill still opens").toBe(200);
    } finally {
      await setCheckin(true);
    }
    const on = (await (await asGuest(`/${link}`, "GET", undefined, unlock)).json()) as { onlineCheckIn: boolean };
    expect(on.onlineCheckIn).toBe(true);
  });
});

/* ── D21-6 · the code unlocks this phone, not the link ─────────────── */

describe("the code unlocks the phone that answered, not the link (D21-6)", () => {
  it("leaves the link alone asking for a code, however it was answered before", async () => {
    const unlock = await unlockWith(link);

    const alone = (await (await asGuest(`/${link}`)).json()) as { verified: boolean };
    expect(alone.verified, "a forwarded link is asked for a code again").toBe(false);

    const here = (await (await asGuest(`/${link}`, "GET", undefined, unlock)).json()) as {
      verified: boolean; offers: string[];
    };
    expect(here.verified, "the phone that answered is unlocked").toBe(true);
    expect(Array.isArray(here.offers)).toBe(true);
  });

  it("refuses every room behind the code to the link alone, and opens it with the unlock", async () => {
    const unlock = await unlockWith(link);
    const rooms: [string, string, unknown?][] = [
      ["GET", "/details"],
      ["POST", "/details", { idType: "voter", idNumber: "ABC1234567" }],
      ["GET", "/requests"],
      ["POST", "/requests", { kind: "spa", what: "A massage" }],
      ["GET", "/bill"],
    ];

    for (const [method, path, body] of rooms) {
      for (const holding of [undefined, "an-unlock-nobody-was-given"]) {
        const res = await asGuest(`/${link}${path}`, method, body, holding);
        expect(res.status, `${method} ${path} with ${holding ?? "the link alone"}`).toBe(404);
        expect(((await res.json()) as { error: string }).error,
          "refused in the same words as a link that does not exist").toBe(NOTHING);
      }
    }
    const { rows } = await sql(
      "select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId]);
    expect(rows[0].n, "nothing refused was written").toBe(0);

    /* And it WORKS with the unlock - or the refusals above prove a wall. */
    expect((await asGuest(`/${link}/details`, "GET", undefined, unlock)).status).toBe(200);
    expect((await asGuest(`/${link}/requests`, "GET", undefined, unlock)).status).toBe(200);
  });

  /* ⚠ THE DATABASE IS THE GUARD, AND THE TESTS ABOVE CANNOT SEE IT. Every
     one of them goes through the door, and the door checks the unlock BEFORE
     it calls a function behind the code - so a function that forgot to ask
     `app.guest_unlocked` passed all of them. Found on 21 September by
     breaking `app.guest_bill` to take the link alone: 34 passed. The brief
     says it plainly: asked in the database function, every time. So each
     one is asked here directly, with the link's hash and no unlock, and with
     an unlock nobody was given - and must answer nothing. */
  it("is asked for in every function behind the code, in the database itself", async () => {
    const hash = hashForTests(link);
    await unlockWith(link);   // the link HAS been answered; its hash alone is still nothing
    /* Something to leak: a function that skipped the unlock still answers
       nothing for a stay with nothing in it (seen: the thread, D27-224). */
    await sql(`insert into guest_requests (hotel_id, reservation_id, kind, what)
               values ($1, $2, 'desk', 'Guarded: towels')`, [hotelId, stayId]);
    await sql(`insert into guest_desk_replies (hotel_id, reservation_id, what, sent_by)
               values ($1, $2, 'Guarded: on the way', $3)`, [hotelId, stayId, deskId]);

    try {
      for (const unlock of [null, hashForTests("an-unlock-nobody-was-given")]) {
        const one = async (text: string) => (await sql(text, [hash, unlock])).rows[0];
        expect((await one("select app.guest_bill($1, $2) as v")).v, "guest_bill").toBeNull();
        expect(await one("select * from app.guest_details_state($1, $2)"), "guest_details_state").toBeUndefined();
        expect(await one("select * from app.guest_requests_mine($1, $2)"), "guest_requests_mine").toBeUndefined();
        expect((await one(
          `select app.guest_details_submit($1, $2, '{"idType":"voter","idNumber":"X1"}'::jsonb) as v`)).v,
          "guest_details_submit").toBe(false);
        expect((await one("select app.guest_request_make($1, $2, 'spa', 'A massage', null) as v")).v,
          "guest_request_make").toBe(false);
        expect((await one("select app.guest_request_make($1, $2, 'desk', 'Towels', null) as v")).v,
          "guest_request_make, a message to the desk (D23-14)").toBe(false);
        expect(await one("select * from app.guest_desk_thread($1, $2)"), "guest_desk_thread (D27-224)").toBeUndefined();
      }
    } finally {
      await sql("delete from guest_desk_replies where reservation_id = $1", [stayId]);
      await sql("delete from guest_requests where reservation_id = $1 and what like 'Guarded:%'", [stayId]);
    }
  });

  it("keeps the unlock to the link it was answered on", async () => {
    const unlock = await unlockWith(link);
    const second = await asStaff(ownerId, `/5EL/stays/${stayId}/guest-link`, "POST", {});
    const other = tokenOf(((await second.json()) as { link: string }).link);

    const res = await asGuest(`/${other}/details`, "GET", undefined, unlock);
    expect(res.status, "an unlock is for one link, not the whole stay").toBe(404);
  });

  it("dies after its hour", async () => {
    const unlock = await unlockWith(link);
    await sql("update guest_unlocks set expires_at = now() - interval '1 second' where unlock_hash = $1",
      [hashForTests(unlock)]);
    expect((await asGuest(`/${link}/details`, "GET", undefined, unlock)).status).toBe(404);
  });

  /* OCI-4. The unlock travelled in `x-guest-unlock` and every test above
     passed, because they call the app in-process and no browser ever sends
     a preflight. In a browser the API's CORS list did not name it, so the
     first call behind the code was blocked and the guest read "could not
     reach the hotel". This asks the preflight the question a browser asks. */
  it("travels in a header a browser's preflight lets through", async () => {
    const res = await app.request("/api/guest/anything", {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:5173",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type",
      },
    });
    const allowed = (res.headers.get("access-control-allow-headers") ?? "").toLowerCase().split(",");
    expect(allowed).toContain("authorization");

    const unlock = await unlockWith(link);
    const res2 = await app.request(`/api/guest/${link}/details`, {
      headers: { authorization: `Guest ${unlock}` },
    });
    expect(res2.status, "and the door reads it from there").toBe(200);
  });

  it("keeps only the unlock's hash", async () => {
    const unlock = await unlockWith(link);
    const { rows } = await sql(
      "select unlock_hash from guest_unlocks where unlock_hash = $1", [hashForTests(unlock)]);
    expect(rows.length).toBe(1);
    expect(rows[0].unlock_hash).not.toContain(unlock);
  });

  /* OCI-15 and D15-8. Too many knocks in a minute answered 404, the page read
     404 as "the unlock has gone" and dropped it. The answer is a wait now, and
     a phone whose unlock verifies has 120 a minute; anybody else still 30.
     The clock is held still so the whole count falls in one minute. */
  it("gives a verified phone 120 opens a minute and anybody else 30 (OCI-15, D15-8)", async () => {
    const unlock = await unlockWith(link);
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    forgetKnocksForTests();   // the knocks that made the unlock are not the page's
    try {
      const mine: number[] = [];
      for (let i = 0; i < 120; i++) mine.push((await asGuest(`/${link}/details`, "GET", undefined, unlock)).status);
      expect(new Set(mine), "120 opens with the unlock, every one answered").toEqual(new Set([200]));
      expect((await asGuest(`/${link}`, "GET", undefined, unlock)).status, "the 121st, even the opening route").toBe(429);
      const busy = await asGuest(`/${link}/details`, "GET", undefined, unlock);
      expect(busy.status, "never 404: the page drops the unlock on a 404").toBe(429);
      expect(await busy.json()).toEqual({ error: "Too many tries. Wait a minute and try again." });

      forgetKnocksForTests();
      for (let i = 0; i < 30; i++) {
        expect((await asGuest(`/${link}/details`)).status, "a stranger's first 30: not found").toBe(404);
      }
      expect((await asGuest(`/${link}/details`)).status, "a stranger's 31st: a wait").toBe(429);
      expect((await asGuest(`/${link}`)).status, "and at the opening route").toBe(429);
      expect((await asGuest(`/${link}/details`, "GET", undefined, "made-up")).status,
        "a made-up unlock past 30: the same wait").toBe(429);
      expect((await asGuest(`/${link}/details`, "GET", undefined, unlock)).status,
        "the real phone, same minute, still answered").toBe(200);
    } finally {
      now.mockRestore();
    }
    forgetKnocksForTests();
    expect((await asGuest(`/${link}/details`, "GET", undefined, unlock)).status, "the unlock was kept").toBe(200);
  });
});

/* ── The room card (D21-7, D21-14, D21-15, D21-16) ─────────────────── */

describe("one fixed card per room", () => {
  it("shows the hotel and the room number, and nothing of the guest, before the code", async () => {
    const card = await printCard(roomId);
    const res = await asGuest(`/${card}`);
    const text = await res.clone().text();
    const body = (await res.json()) as {
      kind: string; room: string; occupied: boolean; booking: unknown; phoneHint: unknown;
      hotel: { name: string };
    };

    expect(body.kind).toBe("room");
    expect(body.room).toBe(roomNumber);
    expect(body.hotel.name).toBeTruthy();
    expect(body.occupied).toBe(true);
    expect(body.booking, "no name, no dates, no reference (D21-14)").toBeNull();
    expect(body.phoneHint, "not even the last four digits").toBeNull();

    const { rows } = await sql("select full_name from guests where id = $1", [guestId]);
    expect(text).not.toContain(rows[0].full_name);
  });

  it("says only that it opens once you are checked in, for an empty room (D21-15)", async () => {
    const card = await printCard(emptyRoomId);
    const body = (await (await asGuest(`/${card}`)).json()) as { occupied: boolean; booking: unknown };
    expect(body.occupied).toBe(false);
    expect(body.booking).toBeNull();
  });

  /* D27-207: the code by email from a room card. Nothing of the guest is
     shown before the code (D21-14) - so not even the masked address, on
     opening or in the answer. */
  it("sends a code by email to whoever is checked in there, and shows none of the address", async () => {
    const card = await printCard(roomId);
    const emailWas = (await sql("select email::text from guests where id = $1", [guestId])).rows[0].email;
    await sql("update guests set email = 'card.guest@example.com' where id = $1", [guestId]);
    const { server, received } = await standInSender();
    try {
      const opened = await (await asGuest(`/${card}`)).text();
      expect(JSON.parse(opened).emailHint, "a room card says nothing of the guest").toBeNull();
      expect(opened).not.toContain("example.com");

      const res = await asGuest(`/${card}/code`, "POST", { by: "email" });
      expect(received.length).toBe(1);
      expect((JSON.parse(received[0]!) as { to: { email: string } }).to.email).toBe("card.guest@example.com");
      const said = await res.text();
      expect(JSON.parse(said).message).toBe("We sent the code by email to the email on the booking.");
      expect(said).not.toContain("example.com");
    } finally {
      await stopSender(server);
      await sql("update guests set email = $2 where id = $1", [guestId, emailWas]);
    }
  });

  it("opens the stay with the unlock, and reaches nothing of it once they have gone", async () => {
    const card = await printCard(roomId);
    const unlock = await unlockWith(card);

    /* A conversation with the desk, from the card (D27-224): the next guest
       in this room must never see a word of it. */
    expect((await asGuest(`/${card}/requests`, "POST", { kind: "desk", what: "Changeover: is breakfast at 7?" },
      unlock)).status).toBe(200);
    expect((await asStaff(deskId, `/5EL/online-checkin/messages/${stayId}/reply`, "POST",
      { what: "Changeover: from 7 to 10." })).status).toBe(200);

    const open = (await (await asGuest(`/${card}`, "GET", undefined, unlock)).json()) as {
      verified: boolean; booking: { reference: string } | null;
    };
    expect(open.verified).toBe(true);
    expect(open.booking?.reference).toBeTruthy();

    /* They check out; the NEXT guest is checked in to the same room. Any
       other checked-in stay will do - moved here for the test. */
    /* Staying past today: an assignment must sit inside its own stay
       (`ra_within_stay`, migration 015). One night only: the room may be
       booked to somebody else from the night the last guest was due out,
       and `ra_no_double_booking` refuses an overlap with them. */
    const { rows: next } = await sql(
      `select r.id::text as stay from reservations r
        where r.hotel_id = $1 and r.status = 'checked_in' and r.id <> $2
          and r.check_out > app.business_date($1)
        limit 1`, [hotelId, stayId]);
    const nextStay = next[0].stay as string;
    const { rows: moved } = await sql(
      `update room_assignments set released_at = now()
        where reservation_id = $1 and room_id = $2 and released_at is null
        returning id::text as id`, [stayId, roomId]);
    await sql("update reservations set status = 'checked_out' where id = $1", [stayId]);

    try {
      const empty = (await (await asGuest(`/${card}`, "GET", undefined, unlock)).json()) as {
        occupied: boolean; verified: boolean;
      };
      expect(empty.occupied, "a checked-out stay is not found").toBe(false);
      expect(empty.verified).toBe(false);

      const { rows: nextRooms } = await sql(
        `update room_assignments set released_at = now()
          where reservation_id = $1 and released_at is null
          returning id::text as id, room_id::text as room, from_date::text, to_date::text`,
        [nextStay]);
      const { rows: here } = await sql(
        `insert into room_assignments (hotel_id, reservation_id, room_id, from_date, to_date, reason)
         select $1, r.id, $3, app.business_date($1), app.business_date($1) + 1, 'move'
           from reservations r where r.id = $2
         returning id::text as id`, [hotelId, nextStay, roomId]);

      try {
        const theirs = (await (await asGuest(`/${card}`, "GET", undefined, unlock)).json()) as {
          occupied: boolean; verified: boolean; booking: unknown;
        };
        expect(theirs.occupied, "the next guest is found").toBe(true);
        expect(theirs.verified, "the last guest's unlock opens nothing of theirs").toBe(false);
        expect(theirs.booking).toBeNull();
        expect((await asGuest(`/${card}/details`, "GET", undefined, unlock)).status).toBe(404);
        expect((await asGuest(`/${card}/messages`, "GET", undefined, unlock)).status,
          "the last guest's unlock reads no thread").toBe(404);

        /* The next guest answers the card's code: their thread is their own. */
        const nextUnlock = await unlockWith(card);
        const next = await asGuest(`/${card}/messages`, "GET", undefined, nextUnlock);
        expect(next.status, await next.clone().text()).toBe(200);
        const words = ((await next.json()) as { thread: { what: string }[] }).thread.map((t) => t.what);
        expect(words.filter((w) => w.startsWith("Changeover:")), "none of the last guest's thread").toEqual([]);
      } finally {
        await sql("delete from room_assignments where id = $1", [here[0].id]);
        await sql("update room_assignments set released_at = null where id = any($1::uuid[])",
          [nextRooms.map((r: { id: string }) => r.id)]);
      }
    } finally {
      await sql("update reservations set status = 'checked_in' where id = $1", [stayId]);
      await sql("update room_assignments set released_at = null where id = any($1::uuid[])",
        [moved.map((r: { id: string }) => r.id)]);
      await sql("delete from guest_desk_replies where reservation_id = $1", [stayId]);
      await sql("delete from guest_requests where reservation_id = $1", [stayId]);
    }
  });

  it("stops the old card the moment the desk prints a new one (D21-16)", async () => {
    const old = await printCard(roomId);
    const fresh = await printCard(roomId);

    const was = await asGuest(`/${old}`);
    expect(was.status).toBe(404);
    expect(((await was.json()) as { error: string }).error).toBe(NOTHING);
    expect((await asGuest(`/${fresh}`)).status).toBe(200);
  });

  it("is printed by the desk and not by housekeeping", async () => {
    const res = await asStaff(housekeeperId, `/5EL/online-checkin/rooms/${roomId}/card`, "POST", {});
    expect(res.status).toBe(403);
  });
});

/* ── The details, as a submission (D21-8, D21-17 to D21-19) ────────── */

describe("the check-in details wait for a clerk", () => {
  /* A real Aadhaar shape: 12 digits, not starting 0 or 1, with UIDAI's
     check digit (round D, GP-1). */
  const AADHAAR = "234567890124";

  it("are refused before the code, and nothing is kept", async () => {
    const res = await asGuest(`/${link}/details`, "POST", { idType: "aadhaar", idNumber: AADHAAR });
    expect(res.status).toBe(404);
    const { rows } = await sql(
      "select count(*)::int as n from guest_detail_submissions where reservation_id = $1", [stayId]);
    expect(rows[0].n).toBe(0);
  });

  it("are kept as a submission, and do NOT reach guest_documents, when the guest sends them", async () => {
    const before = (await sql(
      "select to_jsonb(d) as row from guest_documents d where guest_id = $1", [guestId])).rows[0]?.row ?? null;
    const unlock = await unlockWith(link);

    /* GP-1 (QA, 28 September): "Aadhaar ending 12ab" was accepted here. */
    const bad = await asGuest(`/${link}/details`, "POST", { idType: "aadhaar", idNumber: "12ab" }, unlock);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/12 digits/);

    const res = await asGuest(`/${link}/details`, "POST", {
      idType: "aadhaar", idNumber: AADHAAR, addressLine: "12 Temple Road", city: "Akkalkot",
    }, unlock);
    expect(res.status, await res.clone().text()).toBe(200);

    const { rows } = await sql(
      `select id_number, status from guest_detail_submissions
        where reservation_id = $1 and status = 'waiting'`, [stayId]);
    expect(rows[0].id_number, "the last four only, the whole typed for its check digit (D14-1)").toBe("xxxxxxxx0124");

    const after = (await sql(
      "select to_jsonb(d) as row from guest_documents d where guest_id = $1", [guestId])).rows[0]?.row ?? null;
    expect(after, "Form C's source is untouched until a person confirms (D21-8)").toEqual(before);

    const state = (await (await asGuest(`/${link}/details`, "GET", undefined, unlock)).json()) as {
      sent: { status: string; idLastFour: string };
    };
    expect(state.sent.status).toBe("waiting");
    expect(state.sent.idLastFour).toBe("0124");
  });

  it("show the desk the last four digits of an Aadhaar, and never the whole", async () => {
    const res = await asStaff(deskId, "/5EL/online-checkin");
    expect(res.status).toBe(200);
    const text = await res.clone().text();
    const body = (await res.json()) as { waiting: { reference: string; idNumber: string }[] };
    expect(body.waiting.length).toBeGreaterThan(0);
    expect(body.waiting[0]!.idNumber).toBe("…0124");
    expect(text, "the whole number never leaves for a screen (D21-18)").not.toContain(AADHAAR);
  });

  it("are refused to housekeeping", async () => {
    const { rows } = await sql(
      "select id::text from guest_detail_submissions where reservation_id = $1 and status = 'waiting'", [stayId]);
    const res = await asStaff(housekeeperId, `/5EL/online-checkin/submissions/${rows[0].id}/confirm`, "POST", {});
    expect(res.status).toBe(403);
  });

  it("are written to guest_documents by the clerk's one button, under the clerk's name", async () => {
    const { rows } = await sql(
      "select id::text from guest_detail_submissions where reservation_id = $1 and status = 'waiting'", [stayId]);
    const res = await asStaff(deskId, `/5EL/online-checkin/submissions/${rows[0].id}/confirm`, "POST", {});
    expect(res.status, await res.clone().text()).toBe(200);

    const { rows: doc } = await sql(
      "select id_type, id_number, address_line, captured_by::text from guest_documents where guest_id = $1",
      [guestId]);
    expect(doc[0].id_number, "the last four only (D14-1)").toBe("xxxxxxxx0124");
    expect(doc[0].address_line).toBe("12 Temple Road");
    expect(doc[0].captured_by, "the clerk who compared it with the ID").toBe(deskId);

    const { rows: sub } = await sql(
      "select status, handled_by::text from guest_detail_submissions where id = $1", [rows[0].id]);
    expect(sub[0]).toEqual({ status: "confirmed", handled_by: deskId });

    const again = await asStaff(deskId, `/5EL/online-checkin/submissions/${rows[0].id}/confirm`, "POST", {});
    expect(again.status, "confirmed once").toBe(409);
  });

  /* D14-1: every Aadhaar is its last four, so DigiLocker's (D27-247) is no
     less than one on file: the ID confirmed replaces it. */
  it("put DigiLocker's Aadhaar on file once confirmed, replacing the one before, and say where it came from (D27-247, D14-1)", async () => {
    const fromDigilocker = async () => (await sql(
      `insert into guest_detail_submissions (hotel_id, reservation_id, guest_id, id_type, id_number, source)
       values ($1, $2, $3, 'aadhaar', 'xxxxxxxx0125', 'digilocker') returning id::text`,
      [hotelId, stayId, guestId])).rows[0].id as string;
    const confirm = (id: string) => asStaff(deskId, `/5EL/online-checkin/submissions/${id}/confirm`, "POST", {});
    const onFile = async () => (await sql(
      "select id_number from guest_documents where guest_id = $1", [guestId])).rows[0]?.id_number;

    let id = await fromDigilocker();
    const list = await (await asStaff(deskId, "/5EL/online-checkin")).json() as
      { waiting: { id: string; fromDigilocker: boolean }[] };
    expect(list.waiting.find((w) => w.id === id)?.fromDigilocker).toBe(true);
    expect((await confirm(id)).status).toBe(200);
    expect(await onFile(), "the ID confirmed replaces the one on file").toBe("xxxxxxxx0125");

    await sql("delete from guest_documents where guest_id = $1", [guestId]);
    id = await fromDigilocker();
    expect((await confirm(id)).status).toBe(200);
    expect(await onFile(), "with nothing on file, it fills in").toBe("xxxxxxxx0125");
  });

  it("write nothing when the clerk sets them aside", async () => {
    const unlock = await unlockWith(link);
    await asGuest(`/${link}/details`, "POST", { idType: "voter", idNumber: "WRONG0001" }, unlock);
    const before = (await sql(
      "select to_jsonb(d) as row from guest_documents d where guest_id = $1", [guestId])).rows[0]?.row;

    const { rows } = await sql(
      "select id::text from guest_detail_submissions where reservation_id = $1 and status = 'waiting'", [stayId]);
    const res = await asStaff(deskId, `/5EL/online-checkin/submissions/${rows[0].id}/set-aside`, "POST", {});
    expect(res.status).toBe(200);

    const after = (await sql(
      "select to_jsonb(d) as row from guest_documents d where guest_id = $1", [guestId])).rows[0]?.row;
    expect(after).toEqual(before);
  });

  /* D27-169: the arrival time, requests, nationality and Form III's person
     and visit - each written where the desk keeps it, by the clerk's one
     button, and nothing written over by a field the guest left blank. */
  it("write the rest of what the guest sent where the desk keeps it (D27-169)", async () => {
    const was = (await sql(
      `select r.notes, r.expected_arrival::text, g.nationality,
              exists (select 1 from form_iii_stays f where f.reservation_id = r.id) as had_form
         from reservations r join guests g on g.id = r.guest_id where r.id = $1`, [stayId])).rows[0];
    await sql("update reservations set notes = 'Late checkout asked' where id = $1", [stayId]);
    try {
      const unlock = await unlockWith(link);
      const refused = await asGuest(`/${link}/details`, "POST",
        { idType: "voter", idNumber: "FORM0001", gender: "unknown" }, unlock);
      expect(refused.status, "Form III's own list").toBe(400);

      const res = await asGuest(`/${link}/details`, "POST", {
        idType: "voter", idNumber: "FORM0001", expectedArrival: "14:30",
        specialRequests: "A quiet room", nationality: "Germany", gender: "female",
        dateOfBirth: "1990-04-02", purpose: "tourism", arrivedInIndiaOn: "2026-08-20",
        employedInIndia: false, refCity: "Pune",
      }, unlock);
      expect(res.status, await res.clone().text()).toBe(200);

      const { rows } = await sql(
        "select id::text from guest_detail_submissions where reservation_id = $1 and status = 'waiting'", [stayId]);
      const confirmed = await asStaff(deskId, `/5EL/online-checkin/submissions/${rows[0].id}/confirm`, "POST", {});
      expect(confirmed.status, await confirmed.clone().text()).toBe(200);

      const { rows: now } = await sql(
        `select r.notes, r.expected_arrival::text, g.nationality, d.gender, d.date_of_birth::text,
                f.purpose, f.arrived_in_india_on::text, f.employed_in_india, f.ref_city,
                f.updated_by::text
           from reservations r join guests g on g.id = r.guest_id
           left join guest_documents d on d.guest_id = g.id
           left join form_iii_stays f on f.reservation_id = r.id
          where r.id = $1`, [stayId]);
      expect(now[0]).toEqual({
        notes: "Late checkout asked\nGuest asked online: A quiet room",
        expected_arrival: "14:30:00", nationality: "GERMANY",
        gender: "female", date_of_birth: "1990-04-02",
        purpose: "tourism", arrived_in_india_on: "2026-08-20", employed_in_india: false,
        ref_city: "Pune", updated_by: deskId,
      });
    } finally {
      await sql("update reservations set notes = $2, expected_arrival = $3::time where id = $1",
        [stayId, was.notes, was.expected_arrival]);
      await sql("update guests set nationality = $2 where id = (select guest_id from reservations where id = $1)",
        [stayId, was.nationality]);
      if (!was.had_form) await sql("delete from form_iii_stays where reservation_id = $1", [stayId]);
    }
  });

  it("record the guest's own yes to offers at once, and nothing when it is not ticked (D25-39)", async () => {
    await sql("delete from offer_opt_ins where kind = 'phone' and value = $1", [phone]);
    const yes = async () => (await sql(
      "select recorded_by from offer_opt_ins where kind = 'phone' and value = $1", [phone])).rows;
    const unlock = await unlockWith(link);

    await asGuest(`/${link}/details`, "POST", { idType: "voter", idNumber: "OFFERS0001" }, unlock);
    expect(await yes(), "unticked is not a yes").toEqual([]);

    const res = await asGuest(`/${link}/details`, "POST",
      { idType: "voter", idNumber: "OFFERS0001", offersAgreed: true }, unlock);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await yes(), "the guest's own word: nobody at the hotel recorded it")
      .toEqual([{ recorded_by: null }]);
  });
});

/* ── The bill as it stands (D21-10, migration 124) ─────────────────── */

describe("the guest's bill", () => {
  it("is refused before the code and to the link alone, and is the desk's own bill after", async () => {
    const before = await asGuest(`/${link}/bill`);
    expect(before.status, "before the code").toBe(404);
    expect(((await before.json()) as { error: string }).error).toBe(NOTHING);

    const unlock = await unlockWith(link);
    expect((await asGuest(`/${link}/bill`)).status, "the link alone, after the code").toBe(404);
    expect((await asGuest(`/${link}/bill`, "GET", undefined, "an-unlock-nobody-was-given")).status)
      .toBe(404);

    const theirs = await asGuest(`/${link}/bill`, "GET", undefined, unlock);
    /* Read once: a clone read and then the original read failed once here
       ("Body has already been read", 2 December). */
    const theirsText = await theirs.text();
    expect(theirs.status, theirsText).toBe(200);

    /* EXACTLY THE DESK'S (D21-10): the same stay's bill, asked for through the
       staff route the desk's print uses. One definition, so one answer. */
    const desks = await asStaff(deskId, `/5EL/stays/${stayId}/bill`);
    expect(desks.status).toBe(200);
    const guestBill = JSON.parse(theirsText) as { stay: { reference: string }; balance: number };
    /* `nightsToCome` is the desk's Bill-tab count (FIN-24, 1 October), added
       by the staff route beside the bill; it is not part of the bill. So is
       `upi`, the UPI QR's ID for staff (migration 275): the guest's page has none.
       And `recipient`, who the desk's proforma is addressed to by the tax
       invoice's rule (the owner, 2 December): the guest's page keeps the name.
       And `toCome`, those nights each at its own price (release 42, FIN). */
    const { nightsToCome, toCome: _toCome, tonight: _tonight, upi: _upi, recipient: _recipient, ...desksBill } =
      (await desks.json()) as { nightsToCome?: number; toCome?: unknown; tonight?: unknown; upi?: unknown; recipient?: unknown };
    expect(typeof nightsToCome).toBe("number");
    expect(desksBill).toEqual(guestBill);
    expect(guestBill.stay.reference).toBeTruthy();
    expect(typeof guestBill.balance).toBe("number");
  });

  /* D27-365 (5): the guest's proforma is the desk's, whole - the stay's
     facts, the payments and each line's HSN/SAC (D27-344) - and only ever
     their own stay's. A payment is taken first, so there is something on the
     bill to leak (OCI-12). */
  it("is the desk's proforma whole - facts, payments, HSN/SAC - for this stay and no other", async () => {
    const paid = await asStaff(deskId, `/5EL/stays/${stayId}/payments`, "POST", { method: "UPI", amount: 1 });
    expect(paid.status, await paid.clone().text()).toBe(200);
    const unlock = await unlockWith(link);

    type Proforma = {
      details: { reference: string; guest: string; arrival: string } | null;
      payments: { description: string; amount: number }[];
      lines: { category: string; sac?: string | null }[];
      hotel: Record<string, unknown>;
      tonight?: unknown; nightsToCome?: unknown;
    };
    const res = await asGuest(`/${link}/bill`, "GET", undefined, unlock);
    expect(res.status, await res.clone().text()).toBe(200);
    const bill = (await res.json()) as Proforma;
    /* The ₹1 taken for this read goes back at once: the demo's receipts are
       calibrated to the paisa (businessDate.test.ts), and a stray payment
       moved them by ₹1 in release 14's gate run. */
    const payId = ((await paid.json()) as { data?: { id: string } }).data!.id;
    const undo = await asStaff(ownerId, `/5EL/stays/${stayId}/charges/${payId}/reverse`, "POST",
      { reason: "guest-page proforma test" });
    expect(undo.status, await undo.clone().text()).toBeLessThan(400);
    const { rows: [mine] } = await sql(
      "select r.reference, g.full_name from reservations r join guests g on g.id = r.guest_id where r.id = $1",
      [stayId]);
    expect(bill.details?.reference, "the stay's facts are this stay's").toBe(mine.reference);
    expect(bill.details?.guest).toBe(mine.full_name);
    expect(bill.payments.some((p) => p.amount === 1), "the payment just taken").toBe(true);
    expect(bill.lines.length).toBeGreaterThan(0);
    expect(bill.lines.every((l) => "sac" in l), "every line says its HSN/SAC").toBe(true);
    for (const l of bill.lines.filter((x) => x.category === "room")) expect(l.sac).toMatch(/^\d{4,8}$/);
    for (const k of ["email", "website", "pan", "fssai"]) expect(bill.hotel, `the hotel's ${k}`).toHaveProperty(k);
    /* The desk's print only (D27-205): never on the guest's copy. */
    expect(bill).not.toHaveProperty("tonight");
    expect(bill).not.toHaveProperty("nightsToCome");

    /* ANOTHER GUEST'S STAY, with its own link and unlock: each phone reaches
       only its own bill, and this phone's unlock opens nothing on theirs. */
    const { rows: [other] } = await sql(
      `select r.id::text as id, r.reference from reservations r
        where r.hotel_id = $1 and r.status = 'checked_in' and r.id <> $2 order by r.reference limit 1`,
      [hotelId, stayId]);
    const made = await asStaff(ownerId, `/5EL/stays/${other.id}/guest-link`, "POST", {});
    expect(made.status, await made.clone().text()).toBe(200);
    const theirLink = tokenOf(((await made.json()) as { link: string }).link);
    try {
      expect((await asGuest(`/${theirLink}/bill`, "GET", undefined, unlock)).status,
        "this phone's unlock, on another stay's link").toBe(404);
      const theirUnlock = await unlockWith(theirLink);
      const theirs = (await (await asGuest(`/${theirLink}/bill`, "GET", undefined, theirUnlock)).json()) as Proforma;
      expect(theirs.details?.reference).toBe(other.reference);
      expect(theirs.details?.reference).not.toBe(mine.reference);
      expect((await asGuest(`/${link}/bill`, "GET", undefined, theirUnlock)).status,
        "their unlock, on this stay's link").toBe(404);
    } finally {
      await sql("delete from guest_links where token_hash = $1", [hashForTests(theirLink)]);
    }

    /* A link nobody was given, and this phone's unlock once its day is over. */
    const unknown = await asGuest(`/${"x".repeat(43)}/bill`, "GET", undefined, unlock);
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: string }).error).toBe(NOTHING);
    await sql("update guest_unlocks set expires_at = now() - interval '1 second' where unlock_hash = $1",
      [hashForTests(unlock)]);
    const expired = await asGuest(`/${link}/bill`, "GET", undefined, unlock);
    expect(expired.status, "an unlock past its day").toBe(404);
    expect(((await expired.json()) as { error: string }).error).toBe(NOTHING);
  });
});

/* ── A spa or laundry request (D21-9, D21-63) ──────────────────────── */

describe("a spa or laundry request", () => {
  it("is not offered, and is refused, where the hotel has the spa switched off", async () => {
    await sql(`insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'spa', false)
               on conflict (hotel_id, module) do update set is_enabled = false`, [hotelId]);
    const unlock = await unlockWith(link);

    const opened = (await (await asGuest(`/${link}`, "GET", undefined, unlock)).json()) as { offers: string[] };
    expect(opened.offers).not.toContain("spa");
    const res = await asGuest(`/${link}/requests`, "POST", { kind: "spa", what: "A massage" }, unlock);
    expect(res.status).toBe(409);
  });

  it("is kept for the desk where the spa is on, and the desk marks it done", async () => {
    await sql(`insert into hotel_modules (hotel_id, module, is_enabled) values ($1, 'spa', true)
               on conflict (hotel_id, module) do update set is_enabled = true`, [hotelId]);
    const unlock = await unlockWith(link);

    const opened = (await (await asGuest(`/${link}`, "GET", undefined, unlock)).json()) as { offers: string[] };
    expect(opened.offers).toContain("spa");
    const made = await asGuest(`/${link}/requests`, "POST",
      { kind: "spa", what: "A massage", wanted: "tomorrow morning" }, unlock);
    expect(made.status, await made.clone().text()).toBe(200);

    const desk = (await (await asStaff(deskId, "/5EL/online-checkin")).json()) as {
      requests: { id: string; what: string }[];
    };
    const mine = desk.requests.find((q) => q.what === "A massage");
    expect(mine, "the desk sees it").toBeTruthy();

    const done = await asStaff(deskId, `/5EL/online-checkin/requests/${mine!.id}`, "POST", { status: "done" });
    expect(done.status).toBe(200);
    const theirs = (await (await asGuest(`/${link}/requests`, "GET", undefined, unlock)).json()) as {
      requests: { what: string; status: string }[];
    };
    expect(theirs.requests.find((q) => q.what === "A massage")?.status).toBe("done");
  });
});

/* ── A message to the front desk (D23-14, migration 132) ───────────── */

describe("a message to the front desk (D23-14)", () => {
  type Msg = { id: string; what: string; reference: string; handledBy: string | null; handledAt: string | null };
  const messagesOf = async (who: string, query = "") =>
    ((await (await asStaff(who, `/5EL/online-checkin/messages${query}`)).json()) as { messages: Msg[] }).messages;
  const deskRows = async () => (await sql(
    `select reservation_id::text as stay, what from guest_requests
      where hotel_id = $1 and kind = 'desk' order by created_at`, [hotelId])).rows;

  it("is refused after a wrong code and to the link alone, and nothing is kept", async () => {
    await sql(
      `insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
       select s.link_id, s.reservation_id, encode(digest('424242','sha256'),'hex'), '…0000',
              now() + interval '10 minutes'
         from app.guest_link_stay($1) s`, [hashForTests(link)]);
    const wrong = await asGuest(`/${link}/verify`, "POST", { code: "111111" });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { unlock?: string }).unlock, "a wrong code unlocks nothing").toBeUndefined();

    for (const holding of [undefined, "an-unlock-nobody-was-given"]) {
      const res = await asGuest(`/${link}/requests`, "POST", { kind: "desk", what: "Towels please" }, holding);
      expect(res.status, `with ${holding ?? "the link alone"}`).toBe(404);
      expect(((await res.json()) as { error: string }).error).toBe(NOTHING);
    }
    expect(await deskRows(), "nothing refused was written").toEqual([]);
  });

  it("lands on the booking its link names, and cannot reach another booking", async () => {
    const unlock = await unlockWith(link);
    const { rows: others } = await sql(
      `select id::text as id from reservations
        where hotel_id = $1 and id <> $2 and status not in ('cancelled', 'void')
        order by created_at limit 1`, [hotelId, stayId]);
    const otherStay = others[0].id as string;
    const made = await asStaff(ownerId, `/5EL/stays/${otherStay}/guest-link`, "POST", {});
    const otherLink = tokenOf(((await made.json()) as { link: string }).link);

    try {
      /* This phone's unlock on another booking's link: refused at the door,
         and by the database function on its own (MEMORY 318). */
      const across = await asGuest(`/${otherLink}/requests`, "POST", { kind: "desk", what: "Across" }, unlock);
      expect(across.status).toBe(404);
      expect((await sql("select app.guest_request_make($1, $2, 'desk', 'Across', null) as v",
        [hashForTests(otherLink), hashForTests(unlock)])).rows[0].v).toBe(false);

      /* A booking named in the body is not read: the link decides. */
      const sent = await asGuest(`/${link}/requests`, "POST",
        { kind: "desk", what: "Towels please", reservationId: otherStay }, unlock);
      expect(sent.status, await sent.clone().text()).toBe(200);
      expect(await deskRows()).toEqual([{ stay: stayId, what: "Towels please" }]);
    } finally {
      await sql("delete from guest_links where token_hash = $1", [hashForTests(otherLink)]);
    }
  });

  it("waits unread in the booking's Guest messages, and the desk marks it handled under its name", async () => {
    const unlock = await unlockWith(link);
    expect((await asGuest(`/${link}/requests`, "POST", { kind: "desk", what: "A late checkout?" }, unlock)).status)
      .toBe(200);

    const unread = (await messagesOf(deskId)).find((m) => m.what === "A late checkout?");
    expect(unread, "the property's unread list").toBeTruthy();
    expect(unread!.handledAt).toBeNull();
    const booking = await messagesOf(deskId, `?reservation=${stayId}`);
    expect(booking.map((m) => m.id)).toContain(unread!.id);

    const checkin = (await (await asStaff(deskId, "/5EL/online-checkin")).json()) as { requests: { what: string }[] };
    expect(checkin.requests.map((q) => q.what), "not a spa or laundry request").not.toContain("A late checkout?");
    expect((await asStaff(housekeeperId, "/5EL/online-checkin/messages")).status).toBe(403);

    const done = await asStaff(deskId, `/5EL/online-checkin/requests/${unread!.id}`, "POST", { status: "done" });
    expect(done.status).toBe(200);
    const handled = (await messagesOf(deskId, `?reservation=${stayId}`)).find((m) => m.id === unread!.id);
    expect(handled?.handledBy).toBe(`${TAG} Desk`);
    expect(handled?.handledAt).toBeTruthy();
    expect((await messagesOf(deskId)).map((m) => m.id), "no longer unread").not.toContain(unread!.id);
    expect(await messagesOf(deskId, "?reservation=not-a-booking")).toEqual([]);

    /* The guest's own page lists it as Handled (the owner, 24 September):
       the door's list of this stay's requests, and nobody's name in it. */
    const theirs = (await (await asGuest(`/${link}/requests`, "GET", undefined, unlock)).json()) as {
      requests: Record<string, unknown>[];
    };
    const mine = theirs.requests.find((q) => q["what"] === "A late checkout?");
    expect(mine).toMatchObject({ kind: "desk", status: "done" });
    expect(Object.keys(mine!).sort()).toEqual(["createdAt", "kind", "status", "wanted", "what"]);
  });

  it("stops at ten waiting, like a request", async () => {
    await sql("delete from guest_requests where reservation_id = $1", [stayId]);
    await sql(
      `insert into guest_requests (hotel_id, reservation_id, kind, what)
       select $1, $2, 'desk', 'Message ' || n from generate_series(1, 10) n`, [hotelId, stayId]);
    const unlock = await unlockWith(link);
    const res = await asGuest(`/${link}/requests`, "POST", { kind: "desk", what: "An eleventh" }, unlock);
    expect(res.status).toBe(409);
  });
});

/* ── The desk replies (D27-224) ───────────────────────────────────────
   Replies from the desk's roles, shown to the guest as "Front desk" - never
   a name; none once the guest has checked out; a reply marks the stay's
   unread messages handled. The guest reads the thread behind the code. */

describe("the desk's reply to a guest (D27-224)", () => {
  type Line = Record<string, unknown>;
  const threadOf = async (token: string, unlock?: string) =>
    asGuest(`/${token}/messages`, "GET", undefined, unlock);
  const reply = (who: string, what: unknown, stay = stayId) =>
    asStaff(who, `/5EL/online-checkin/messages/${stay}/reply`, "POST", { what });
  const replies = async () => (await sql(
    "select what from guest_desk_replies where reservation_id = $1 order by sent_at", [stayId])).rows;

  beforeEach(async () => {
    await sql("delete from guest_desk_replies where reservation_id = $1", [stayId]);
    await sql("delete from guest_requests where reservation_id = $1", [stayId]);
  });

  it("reads no thread before the code, nor to the link alone, in the door's one sentence", async () => {
    await unlockWith(link);
    for (const holding of [undefined, "an-unlock-nobody-was-given"]) {
      const res = await threadOf(link, holding);
      expect(res.status, `with ${holding ?? "the link alone"}`).toBe(404);
      expect(((await res.json()) as { error: string }).error).toBe(NOTHING);
    }
  });

  it("reaches the guest as the front desk, with no name, and marks their messages handled", async () => {
    const unlock = await unlockWith(link);
    expect((await asGuest(`/${link}/requests`, "POST", { kind: "desk", what: "Is there a pool?" }, unlock)).status)
      .toBe(200);

    const sent = await reply(deskId, "  Yes, on the roof, 7 to 7.  ");
    expect(sent.status, await sent.clone().text()).toBe(200);
    expect(await replies()).toEqual([{ what: "Yes, on the roof, 7 to 7." }]);

    const res = await threadOf(link, unlock);
    expect(res.status, await res.clone().text()).toBe(200);
    const thread = ((await res.json()) as { thread: Line[] }).thread;
    expect(thread.map((t) => [t["from"], t["what"]]), "newest first").toEqual([
      ["desk", "Yes, on the roof, 7 to 7."],
      ["you", "Is there a pool?"],
    ]);
    expect(Object.keys(thread[0]!).sort(), "nobody's name reaches the guest").toEqual(["at", "from", "what"]);
    expect(thread[1]).toMatchObject({ status: "done" });
    expect(JSON.stringify(thread)).not.toContain(TAG);

    /* The desk sees who replied, on the booking's Guest messages. */
    const desk = (await (await asStaff(deskId, `/5EL/online-checkin/messages?reservation=${stayId}`)).json()) as {
      messages: Line[]; replies: Line[]; canReply: boolean;
    };
    expect(desk.canReply).toBe(true);
    expect(desk.replies).toMatchObject([{ what: "Yes, on the roof, 7 to 7.", sentBy: `${TAG} Desk` }]);
    expect(desk.messages[0]).toMatchObject({ what: "Is there a pool?", handledBy: `${TAG} Desk`, reservationId: stayId });
  });

  it("is the desk's to send, and housekeeping's reply is not kept", async () => {
    const res = await reply(housekeeperId, "From housekeeping");
    expect(res.status).toBe(403);
    expect(await replies()).toEqual([]);
  });

  it("is refused once the guest has checked out, and nothing is kept", async () => {
    await sql("update reservations set status = 'checked_out' where id = $1", [stayId]);
    try {
      const res = await reply(deskId, "After they left");
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe(
        "This guest has checked out. Replies stop at check-out.");
      const desk = (await (await asStaff(deskId, `/5EL/online-checkin/messages?reservation=${stayId}`)).json()) as {
        canReply: boolean;
      };
      expect(desk.canReply, "the screen offers no reply box").toBe(false);
    } finally {
      await sql("update reservations set status = 'checked_in' where id = $1", [stayId]);
    }
    expect(await replies()).toEqual([]);
  });

  it("is one to five hundred characters, to a booking of this hotel", async () => {
    for (const what of ["", "   ", "x".repeat(501), 42]) {
      expect((await reply(deskId, what)).status, JSON.stringify(what)).toBe(400);
    }
    expect((await reply(deskId, "Hello", "not-a-booking")).status).toBe(404);
    const { rows: elsewhere } = await sql(
      "select id::text as id from reservations where hotel_id <> $1 limit 1", [hotelId]);
    if (elsewhere[0]) expect((await reply(deskId, "Hello", elsewhere[0].id)).status).toBe(404);
    expect((await reply(deskId, "x".repeat(500))).status).toBe(200);
  });
});

/* ══════════════════════════════════════════════════════════════════
   THE OWNER'S D7-2 AND D7-3 (7 December, migration 302): the notice and
   the yes before any ID, the acknowledgement, two phones per booking and
   the desk's reset, and messages to the room.
   ══════════════════════════════════════════════════════════════════ */

const NO_CONSENT = "Read the notice and tick I agree before you give your ID.";
const PHONES_FULL = "This page is already open on two phones. Ask the desk to reset it.";
const phoneNamed = (name: string) => `${name}-phone`.padEnd(43, "0");
const freshStart = async () => {
  await sql("delete from guest_devices where reservation_id = $1", [stayId]);
  await sql("delete from guest_consents where reservation_id = $1", [stayId]);
  await sql("delete from guest_detail_submissions where reservation_id = $1", [stayId]);
};

describe("the notice and the yes before any ID (D7-2)", () => {
  beforeEach(freshStart);

  it("comes with the page, in the door's own words, with its version", async () => {
    const view = (await (await asGuest(`/${link}`)).json()) as { notice: { version: string; points: { label: string }[] } };
    expect(view.notice.version).toBe(CONSENT_VERSION);
    expect(view.notice.points.map((p) => p.label))
      .toEqual(["What we ask for", "Why", "Who sees it", "How long", "To have it removed"]);
  });

  it("refuses the details until the guest agrees, then takes them, and keeps when, which words and how", async () => {
    const unlock = await unlockWith(link, { consent: false });
    const before = await asGuest(`/${link}/details`, "POST", { idType: "voter", idNumber: "ABC1234567" }, unlock);
    expect([before.status, await before.json()]).toEqual([409, { error: NO_CONSENT }]);
    expect(((await (await asGuest(`/${link}/consent`, "GET", undefined, unlock)).json()) as { given: unknown }).given)
      .toBeNull();

    const yes = await asGuest(`/${link}/consent`, "POST", { agreed: true, version: CONSENT_VERSION }, unlock);
    expect(yes.status, await yes.clone().text()).toBe(200);
    const after = await asGuest(`/${link}/details`, "POST", { idType: "voter", idNumber: "ABC1234567" }, unlock);
    expect(after.status, await after.clone().text()).toBe(200);

    const { rows } = await sql(
      "select notice_version, way, guest_id::text as guest from guest_consents where reservation_id = $1", [stayId]);
    expect(rows).toEqual([{ notice_version: CONSENT_VERSION, way: "code", guest: guestId }]);
  });

  it("is recorded only behind the code, only for the words as they are, and only ticked", async () => {
    const unlock = await unlockWith(link, { consent: false });
    const noUnlock = await asGuest(`/${link}/consent`, "POST", { agreed: true, version: CONSENT_VERSION });
    expect([noUnlock.status, await noUnlock.json()]).toEqual([404, { error: NOTHING }]);
    expect((await asGuest(`/${link}/consent`, "POST", { agreed: true, version: "2020-01-01" }, unlock)).status).toBe(409);
    expect((await asGuest(`/${link}/consent`, "POST", { version: CONSENT_VERSION }, unlock)).status).toBe(400);
    expect((await sql("select 1 from guest_consents where reservation_id = $1", [stayId])).rows).toHaveLength(0);
  });

  it("is said to come by the room when the room's card was used", async () => {
    const card = await printCard(roomId);
    const unlock = await unlockWith(card, { consent: false });
    expect((await asGuest(`/${card}/consent`, "POST", { agreed: true, version: CONSENT_VERSION }, unlock)).status).toBe(200);
    const { rows } = await sql("select way from guest_consents where reservation_id = $1", [stayId]);
    expect(rows).toEqual([{ way: "room" }]);
  });

  it("is shown to the desk on the stay, with its time", async () => {
    const none = (await (await asStaff(deskId, `/5EL/stays/${stayId}/guest-page`)).json()) as { consent: unknown };
    expect(none.consent).toBeNull();
    await unlockWith(link);
    const desk = (await (await asStaff(deskId, `/5EL/stays/${stayId}/guest-page`)).json()) as {
      consent: { at: string; way: string }; phones: number;
    };
    expect(desk.consent).toMatchObject({ way: "code", at: expect.any(String) });
    expect(desk.phones).toBe(1);
    expect((await asStaff(housekeeperId, `/5EL/stays/${stayId}/guest-page`)).status).toBe(403);
  });
});

describe("we have your ID: the acknowledgement (D7-2)", () => {
  beforeEach(freshStart);

  it("gives a reference and the time on the page, and sends the same to the booking's email", async () => {
    const unlock = await unlockWith(link);
    const { server, received } = await standInSender();
    try {
      const res = await asGuest(`/${link}/details`, "POST", { idType: "voter", idNumber: "ABC1234567" }, unlock);
      const body = (await res.json()) as { receipt: string; at: string };
      const { rows: [r] } = await sql("select reference from reservations where id = $1", [stayId]);
      expect(body.receipt).toMatch(new RegExp(`^${r.reference}-[0-9A-F]{4}$`));
      expect(body.at).toEqual(expect.any(String));

      const shown = (await (await asGuest(`/${link}/details`, "GET", undefined, unlock)).json()) as {
        sent: { receipt: string };
      };
      expect(shown.sent.receipt, "the same reference when the page is opened again").toBe(body.receipt);

      await expect.poll(() => received.length).toBe(1);
      const sent = JSON.parse(received[0]!) as { kind: string; channel: string; to: { email: string }; data: Record<string, string> };
      expect(sent).toMatchObject({ kind: "guest-id-received", channel: "email", to: { email: EMAIL } });
      expect(sent.data).toMatchObject({ receipt: body.receipt, reference: r.reference });
    } finally { await stopSender(server); }
  });
});

describe("two phones per booking, and the desk's reset (D7-3)", () => {
  beforeEach(freshStart);
  const verifyOn = async (device: string, token = link) => {
    await sql(
      `insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
       select s.link_id, s.reservation_id, encode(digest('424242','sha256'),'hex'), '…0000',
              now() + interval '10 minutes'
         from app.guest_link_stay($1) s`, [hashForTests(token)]);
    return asGuest(`/${token}/verify`, "POST", { code: "424242", device });
  };
  const opens = async (unlock: string) => (await asGuest(`/${link}/details`, "GET", undefined, unlock)).status;

  it("opens on two phones, refuses a third in words and keeps nothing for it, and lets the first back in", async () => {
    const a = await verifyOn(phoneNamed("a"));
    const b = await verifyOn(phoneNamed("b"));
    expect([a.status, b.status]).toEqual([200, 200]);
    const unlocksBefore = (await sql(
      "select count(*)::int as n from guest_unlocks where reservation_id = $1", [stayId])).rows[0].n;

    const c = await verifyOn(phoneNamed("c"));
    expect([c.status, await c.json()]).toEqual([409, { verified: false, error: PHONES_FULL }]);
    expect((await sql("select count(*)::int as n from guest_unlocks where reservation_id = $1", [stayId])).rows[0].n,
      "the third phone's unlock is not kept").toBe(unlocksBefore);

    /* The room's card is the same booking: still two phones. */
    const card = await printCard(roomId);
    expect((await verifyOn(phoneNamed("c"), card)).status).toBe(409);

    /* The first phone, asking again (its day ran out): the same phone. */
    const again = await verifyOn(phoneNamed("a"));
    expect(again.status).toBe(200);
    expect(((await again.json()) as { device: string }).device).toBe(phoneNamed("a"));
  });

  it("hands a phone with no secret of its own a new one", async () => {
    const made = await verifyOn("not a device");
    const body = (await made.json()) as { device: string };
    expect(body.device).toMatch(/^[\w-]{43}$/);
    expect((await sql("select device_hash from guest_devices where reservation_id = $1", [stayId])).rows)
      .toEqual([{ device_hash: hashForTests(body.device) }]);
  });

  it("signs both phones out when the desk resets them, and the next phone is let in", async () => {
    const a = ((await (await verifyOn(phoneNamed("a"))).json()) as { unlock: string }).unlock;
    const b = ((await (await verifyOn(phoneNamed("b"))).json()) as { unlock: string }).unlock;
    expect([await opens(a), await opens(b)]).toEqual([200, 200]);

    expect((await asStaff(housekeeperId, `/5EL/stays/${stayId}/guest-phones/reset`, "POST", {})).status).toBe(403);
    expect([await opens(a), await opens(b)], "housekeeping reset nothing").toEqual([200, 200]);

    const reset = await asStaff(deskId, `/5EL/stays/${stayId}/guest-phones/reset`, "POST", {});
    expect([reset.status, await reset.json()]).toEqual([200, { reset: 2 }]);
    expect([await opens(a), await opens(b)], "both signed out at once").toEqual([404, 404]);

    expect((await verifyOn(phoneNamed("c"))).status).toBe(200);
    const desk = (await (await asStaff(deskId, `/5EL/stays/${stayId}/guest-page`)).json()) as { phones: number };
    expect(desk.phones).toBe(1);
  });

  it("is a reset of this hotel's stays only", async () => {
    await verifyOn(phoneNamed("a"));
    const { rows: elsewhere } = await sql(
      "select h.code from hotels h where h.id <> $1 order by h.code limit 1", [hotelId]);
    expect((await asStaff(deskId, `/${elsewhere[0].code}/stays/${stayId}/guest-phones/reset`, "POST", {})).status)
      .toBe(403);
    expect((await sql("select count(*)::int as n from guest_devices where reservation_id = $1 and reset_at is null",
      [stayId])).rows[0].n).toBe(1);
  });

  it("leaves the door no way to make an unlock without a phone", async () => {
    const { rows } = await sql(
      `select p.proname, has_function_privilege('pms_app', p.oid, 'execute') as may
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in
          ('guest_code_answer', 'guest_google_answer', 'guest_digilocker_answer', 'guest_device_bind',
           'guest_code_answer_on', 'guest_google_answer_on', 'guest_digilocker_answer_on')
        order by 1`);
    expect(Object.fromEntries(rows.map((r) => [r.proname, r.may]))).toEqual({
      guest_code_answer: false, guest_google_answer: false, guest_digilocker_answer: false,
      guest_device_bind: false,
      guest_code_answer_on: true, guest_google_answer_on: true, guest_digilocker_answer_on: true,
    });
  });
});

describe("messages to the room (D7-3)", () => {
  const thread = async (token: string, unlock: string) =>
    ((await (await asGuest(`/${token}/messages`, "GET", undefined, unlock)).json()) as {
      thread: { from: string; what: string }[];
    }).thread;
  const send = (who: string, body: Record<string, unknown>, stay = stayId) =>
    asStaff(who, `/5EL/online-checkin/messages/${stay}/reply`, "POST", body);

  beforeEach(async () => {
    await freshStart();
    await sql("delete from guest_desk_replies where reservation_id = $1", [stayId]);
    await sql("delete from guest_requests where reservation_id = $1", [stayId]);
  });

  it("shows a message for later only from its time, and marks nothing handled", async () => {
    const unlock = await unlockWith(link);
    await asGuest(`/${link}/requests`, "POST", { kind: "desk", what: "Late check-out?" }, unlock);
    const at = new Date(Date.now() + 3600_000).toISOString();
    const res = await send(deskId, { what: "Pool closes at 9 pm", at });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await thread(link, unlock)).map((t) => t.what)).not.toContain("Pool closes at 9 pm");
    expect((await sql("select status from guest_requests where reservation_id = $1 and kind = 'desk'", [stayId])).rows)
      .toEqual([{ status: "open" }]);

    await sql("update guest_desk_replies set show_at = now() - interval '1 minute' where reservation_id = $1", [stayId]);
    expect(await thread(link, unlock)).toContainEqual(expect.objectContaining({ from: "desk", what: "Pool closes at 9 pm" }));
  });

  it("is a time from now to 30 days ahead", async () => {
    for (const at of ["not a time", new Date(Date.now() - 3600_000).toISOString(),
      new Date(Date.now() + 31 * 86_400_000).toISOString(), 42]) {
      expect((await send(deskId, { what: "Hello", at })).status, JSON.stringify(at)).toBe(400);
    }
  });

  it("reaches only its own booking's page", async () => {
    const { rows: [other] } = await sql(
      `select id::text as id from reservations
        where hotel_id = $1 and id <> $2 and status in ('confirmed', 'checked_in') order by check_in desc limit 1`,
      [hotelId, stayId]);
    expect((await send(deskId, { what: "For the other room only" }, other.id)).status).toBe(200);
    const unlock = await unlockWith(link);
    expect((await thread(link, unlock)).map((t) => t.what)).not.toContain("For the other room only");
    expect((await send(housekeeperId, { what: "From housekeeping" })).status).toBe(403);
    await sql("delete from guest_desk_replies where reservation_id = $1", [other.id]);
  });

  it("says check-out today on the departure day, from 07:00 on the hotel's clock", async () => {
    const unlock = await unlockWith(link);
    const { rows: [h] } = await sql(
      `select (now() at time zone timezone)::date::text as today,
              (now() at time zone timezone)::time >= time '07:00' as morning,
              to_char(check_out_time, 'HH24:MI') as out
         from hotels where id = $1`, [hotelId]);
    const { rows: [was] } = await sql("select check_out::text from reservations where id = $1", [stayId]);
    await sql("update reservations set check_out = $2 where id = $1", [stayId, h.today]);
    try {
      const line = `Check-out today at ${h.out}`;
      const lines = (await thread(link, unlock)).map((t) => t.what);
      if (h.morning) expect(lines).toContain(line);
      else expect(lines).not.toContain(line);
      await sql("update reservations set check_out = ($2::date + 1) where id = $1", [stayId, h.today]);
      expect((await thread(link, unlock)).map((t) => t.what), "not the day before").not.toContain(line);
    } finally {
      await sql("update reservations set check_out = $2 where id = $1", [stayId, was.check_out]);
    }
  });
});
