import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   A GUEST'S NEXT STAY IS NOT A VOIDED BOOKING (the owner's D27-326 (1))

   The guest directory's "back on ..." left out a cancelled booking and let a
   voided one through, so a booking entered twice and voided still said the
   guest was coming back. Void is left out as cancelled is. Run at 5EL, a
   year ahead, with guests of this file's own.

   The "possible duplicate" mark the same (the owner's D27-329 (6)): two
   bookings under one name that overlap, but only when both are happening.
   A booking entered twice and voided, or cancelled, is not a second person.

   Its Stays and Nights the same (the owner's D27-330 (5)): a voided booking,
   a cancelled one or a no-show is not a stay, and its nights were not slept.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const tag = `NXT-${process.pid}`;

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

let ahead = "";

/** A guest of this file with one booking a year ahead, in `status`. */
async function guestWith(who: string, status: "confirmed" | "void" | "cancelled", n = 1) {
  await sql(
    `with g as (insert into guests (full_name) values ($1) returning id),
          h as (select id, app.business_date(id) + 365 as d from hotels where code = '5EL'),
          o as (select id from staff where email = 'owner@fidato.in')
     insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                               agreed_rate, status, void_reason, voided_by, voided_at)
     select h.id, $2, g.id,
            (select id from room_types where hotel_id = h.id order by code limit 1),
            h.d, h.d + 2, 2000, $3,
            case when $3 = 'void' then 'Entered twice' end,
            case when $3 = 'void' then o.id end,
            case when $3 = 'void' then now() end
       from g, h, o`,
    [`${tag} ${who}`, `${tag}-${who}-${n}`, status]);
}

const row = async (who: string) => {
  const res = await app.request("/api/hotels/5EL/guests", { headers: { "x-dev-staff-id": "dev-owner" } });
  expect(res.status).toBe(200);
  const rows = (await res.json()) as Array<{
    name: string; nextStay: string | null; possibleDuplicate: boolean; stays: number; nights: number;
  }>;
  const found = rows.find((r) => r.name === `${tag} ${who}`);
  expect(found, `${who} is in the directory`).toBeTruthy();
  return found!;
};
const nextStay = async (who: string) => (await row(who)).nextStay;

beforeAll(async () => {
  ahead = (await sql<{ d: string }>(
    "select (app.business_date(id) + 365)::text as d from hotels where code = '5EL'"))[0]!.d;
  await guestWith("coming", "confirmed");
  await guestWith("voided", "void");
  await guestWith("cancelled", "cancelled");
  /* The same dates twice under one name: both live, then one voided, then one cancelled. */
  await guestWith("twice", "confirmed");
  await guestWith("twice", "confirmed", 2);
  await guestWith("voided twice", "confirmed");
  await guestWith("voided twice", "void", 2);
  await guestWith("cancelled twice", "confirmed");
  await guestWith("cancelled twice", "cancelled", 2);
});

afterAll(async () => {
  await sql("delete from reservations where reference like $1", [`${tag}-%`]);
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER, max: 1 });
  try {
    await db.query("alter table guests disable trigger guests_no_delete");
    await db.query("delete from guests where full_name like $1", [`${tag} %`]);
    await db.query("alter table guests enable trigger guests_no_delete");
  } finally { await db.end(); }
  await closePool();
});

describe("a guest's next stay in the directory", () => {
  it("carries the guest whose Guest 360 the row opens (2 December)", async () => {
    const r = (await row("coming")) as unknown as { guestId: string };
    const [g] = await sql<{ id: string }>("select id from guests where full_name = $1", [`${tag} coming`]);
    expect(r.guestId).toBe(g!.id);
  });

  it("is a confirmed booking ahead", async () => {
    expect(await nextStay("coming")).toBe(ahead);
  });

  it("is never a cancelled one, nor a voided one", async () => {
    expect(await nextStay("cancelled")).toBeNull();
    expect(await nextStay("voided")).toBeNull();
  });
});

describe("the directory's possible duplicate (D27-329 (6))", () => {
  it("marks two live bookings under one name on the same nights", async () => {
    expect((await row("twice")).possibleDuplicate).toBe(true);
  });

  it("leaves a voided or cancelled booking out", async () => {
    expect((await row("voided twice")).possibleDuplicate).toBe(false);
    expect((await row("cancelled twice")).possibleDuplicate).toBe(false);
  });
});

/* UXF-28: the desk finds a guest by the phone, however it was typed; the
   answer carries no phone. */
describe("the directory searched by phone", () => {
  it("lists only the guests whose phone holds the digits", async () => {
    await sql("update guests set phone = '+91 98765 43210' where full_name = $1", [`${tag} coming`]);
    const res = await app.request("/api/hotels/5EL/guests?phone=98765-432",
      { headers: { "x-dev-staff-id": "dev-owner" } });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    expect(rows.map((r) => r["name"]).filter((n) => String(n).startsWith(tag))).toEqual([`${tag} coming`]);
    expect(JSON.stringify(rows)).not.toContain("98765");
  });
});

describe("the directory's Stays and Nights (D27-330 (5))", () => {
  it("count two live bookings", async () => {
    expect(await row("twice")).toMatchObject({ stays: 2, nights: 4 });
  });

  it("leave a voided or cancelled booking out", async () => {
    expect(await row("voided twice")).toMatchObject({ stays: 1, nights: 2 });
    expect(await row("cancelled twice")).toMatchObject({ stays: 1, nights: 2 });
    expect(await row("voided")).toMatchObject({ stays: 0, nights: 0 });
  });
});
