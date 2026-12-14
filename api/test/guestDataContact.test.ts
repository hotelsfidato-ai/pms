import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../src/server.ts";
import { closePool } from "../src/db.ts";
import { hashForTests } from "../src/routes/guestDoor.ts";

/* ══════════════════════════════════════════════════════════════════
   THE GUESTS' DATA PROTECTION CONTACT (the owner's D14-30, K-12)

   One for the group, set by the owner or an administrator in Settings,
   and on the guest's page beside the privacy notice - nothing while blank.
   ══════════════════════════════════════════════════════════════════ */

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};
const TOKEN = `data-contact-test-${process.pid}`;
let ownerId: string;
let gmId: string;
let stayId: string;
let guestId: string;

const asStaff = (who: string, method = "GET", body?: unknown) =>
  app.request("/api/hotels/5EL/data-protection-contact", {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const opened = async () => ((await (await app.request(`/api/guest/${TOKEN}`)).json()) as {
  dataContact: { name: string | null; email: string | null; phone: string | null } | null });

beforeAll(async () => {
  ownerId = (await sql("select id::text as id from staff where email = 'owner@fidato.in'")).rows[0].id;
  const hotelId = (await sql("select id::text as id from hotels where code = '5EL'")).rows[0].id;
  gmId = (await sql(
    `insert into staff (email, full_name, firebase_uid) values ('datacontact-gm@fidato.in', 'DATACONTACT GM', 'test-uid-dc-gm')
     on conflict (email) do update set is_active = true returning id::text as id`)).rows[0].id;
  await sql("delete from staff_hotels where staff_id = $1", [gmId]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, 'gm')", [gmId, hotelId]);
  guestId = (await sql("insert into guests (full_name) values ('DATACONTACT Guest') returning id::text as id")).rows[0].id;
  stayId = (await sql(
    `insert into reservations (hotel_id, guest_id, room_type_id, reference, check_in, check_out, adults, status, source, agreed_rate)
     select $1, $2, (select id from room_types where hotel_id = $1 limit 1), 'DPC-1',
            current_date + 20, current_date + 21, 1, 'confirmed', 'direct', 1000
     returning id::text as id`, [hotelId, guestId])).rows[0].id;
  await sql(`insert into guest_links (hotel_id, reservation_id, token_hash, expires_at)
             values ($1, $2, $3, now() + interval '1 day')`, [hotelId, stayId, hashForTests(TOKEN)]);
});

afterAll(async () => {
  await sql("update group_settings set data_contact_name = null, data_contact_email = null, data_contact_phone = null");
  await sql("delete from guest_links where reservation_id = $1", [stayId]);
  await sql("delete from reservations where id = $1", [stayId]);
  await sql("alter table guests disable trigger guests_no_delete");
  await sql("delete from guests where id = $1", [guestId]);
  await sql("alter table guests enable trigger guests_no_delete");
  await sql("delete from staff_hotels where staff_id = $1", [gmId]);
  await closePool();
});

describe("the data protection contact", () => {
  it("shows nothing on the guest's page while blank, and what the owner sets once set", async () => {
    expect((await asStaff(ownerId, "PUT", { name: "", email: "", phone: "" })).status).toBe(200);
    expect((await opened()).dataContact).toBeNull();

    const set = await asStaff(ownerId, "PUT", { name: "Privacy Person", email: "privacy@example.com", phone: "+91 98000 00001" });
    expect(set.status, await set.clone().text()).toBe(200);
    expect((await opened()).dataContact).toEqual({ name: "Privacy Person", email: "privacy@example.com", phone: "+91 98000 00001" });
    expect(await (await asStaff(ownerId)).json()).toMatchObject({ name: "Privacy Person", mayChange: true });

    /* A key left out stays; one sent blank clears. */
    expect((await asStaff(ownerId, "PUT", { phone: "" })).status).toBe(200);
    expect((await opened()).dataContact).toEqual({ name: "Privacy Person", email: "privacy@example.com", phone: null });
  });

  it("is the owner's or an administrator's to set: a GM reads it and is refused, and nothing changes", async () => {
    expect(await (await asStaff(gmId)).json()).toMatchObject({ mayChange: false });
    const res = await asStaff(gmId, "PUT", { name: "Somebody Else" });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { reason: string }).reason)
      .toBe("Only the owner or an administrator sets the data protection contact.");
    expect((await opened()).dataContact?.name).toBe("Privacy Person");
  });

  it("refuses an email or a phone that is not one", async () => {
    expect((await asStaff(ownerId, "PUT", { email: "not an email" })).status).toBe(409);
    expect((await asStaff(ownerId, "PUT", { phone: "abc" })).status).toBe(409);
    expect((await asStaff(ownerId, "PUT", { name: "x".repeat(81) })).status).toBe(409);
  });
});
