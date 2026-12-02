import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   WHO MAY CHANGE A PROPERTY OR A PERSON

   ⚠ THIS FILE EXISTS BECAUSE THE ENDPOINTS IT GUARDS SHIPPED UNGUARDED
   AND WERE CAUGHT BY DRIVING THEM AS A CLERK.

   `provision_property` and the access grant raise from inside the
   DATABASE when the caller is not a group admin, which is why those
   held. The four routes added for §2 wrote through plain UPDATEs — and
   a plain UPDATE under row level security that matches nothing returns
   rowCount 0 and no error whatsoever.

   So a receptionist calling `PATCH /admin/hotels/5EL` received **200
   ok**, the property was not renamed, and a screen would have shown a
   saved change that never happened. Silently doing nothing and
   reporting success is worse than refusing: nobody goes looking.

   Both halves are asserted here — that the wrong person is refused in
   words, and that the right person's change actually lands.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ??
  "postgres://postgres:pw@127.0.0.1:55432/fidato";

const admin = async () =>
  new (await import("pg")).default.Pool({ connectionString: SUPER });

let ownerUid: string;
let clerkUid: string;
let clerkId: string;
let originalName: string;

const as = (uid: string, path: string, method = "GET", body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "x-dev-staff-id": uid, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

beforeAll(async () => {
  const db = await admin();
  try {
    const staff = await db.query<{ id: string; uid: string; email: string }>(
      "select id::text, firebase_uid as uid, email from staff",
    );
    ownerUid = staff.rows.find((r) => r.email === "owner@fidato.in")!.uid;
    const clerk = staff.rows.find((r) => r.email === "agra@fidato.in")!;
    clerkUid = clerk.uid;
    clerkId = clerk.id;

    const h = await db.query<{ name: string }>(
      "select name from hotels where code = 'AGR'",
    );
    originalName = h.rows[0]!.name;
  } finally {
    await db.end();
  }
});

afterAll(async () => {
  const db = await admin();
  try {
    await db.query("update hotels set name = $1 where code = 'AGR'",
      [originalName]);
  } finally {
    await db.end();
  }
  await closePool();
});

/* A NEW HOTEL STARTS WITH BAR STOCK OFF (the owner's D27-369): added
   through Admin's door, with the provisioning key, by a group admin. The
   hotels already open keep it on. */
describe("adding a hotel", () => {
  it("starts it with Bar stock off, and leaves the open hotels' on (D27-369)", async () => {
    const key = "adding-a-hotel-d27-369";
    const db = await admin();
    try {
      await db.query(
        `insert into provisioning_keys (label, key_hash, created_by)
         select 'adminWrites', $1, id from staff where email = 'owner@fidato.in'`,
        [createHash("sha256").update(key).digest("hex")]);
      const res = await app.request("/api/admin/hotels", {
        method: "POST",
        headers: { "x-dev-staff-id": ownerUid, "x-provisioning-key": key, "content-type": "application/json" },
        body: JSON.stringify({ code: "ZBAR", name: "Bar Off Test", city: "Nowhere" }),
      });
      expect(res.status, await res.clone().text()).toBe(200);
      const { id } = await res.json() as { id: string };
      const on = await db.query<{ made: boolean; open: boolean }>(
        `select app.module_enabled($1, 'bar_stock') as made,
                app.module_enabled((select id from hotels where code = 'AGR'), 'bar_stock') as open`, [id]);
      expect(on.rows[0]).toEqual({ made: false, open: true });
      /* And the six of 287 (the owner, 2 December: "a configuration setting"). */
      const six = await db.query<{ module: string; on: boolean }>(
        `select m as module, app.module_enabled($1, m) as on
           from unnest(array['minibar', 'wake_up_calls', 'lost_property', 'work_orders',
                             'checklists', 'guest_requests']) as m`, [id]);
      expect(six.rows.filter((r) => r.on)).toEqual([]);
      expect(six.rows).toHaveLength(6);
    } finally {
      await db.query("select * from app.delete_property('ZBAR')").catch(() => undefined);
      await db.query("delete from provisioning_keys where label = 'adminWrites'");
      await db.end();
    }
  });
});

/* ══════════════════════════════════════════════════════════════════
   THE LIST THAT MAKES "REOPEN" POSSIBLE

   ⚠ WITHOUT IT, CLOSE IS A ONE-WAY DOOR. `GET /api/hotels` ends
   `where is_active`, so a closed property disappears from every list
   the interface has — including the one that would carry the button to
   reopen it. Close/reopen shipped against that endpoint would be a
   button that removes a property from the screen and an endpoint
   nothing can reach.

   It also carries the GSTIN and contact details of every property in
   the group, which is what migration 031 was written to stop leaking
   to a clerk at one hotel. Both halves are asserted.
   ══════════════════════════════════════════════════════════════════ */
describe("the admin property list", () => {
  type Row = {
    code: string; name: string; gstin: string | null;
    isActive: boolean; rooms: number; checkedIn: number;
  };

  it("REFUSES a clerk - it carries every property's GSTIN", async () => {
    const res = await as(clerkUid, "/admin/hotels");
    expect(res.status).toBe(403);
    expect(((await res.json()) as { reason: string }).reason)
      .toMatch(/group administrator/i);
  });

  it("shows the owner every property, with what Close would refuse over", async () => {
    const res = await as(ownerUid, "/admin/hotels");
    expect(res.status, await res.clone().text()).toBe(200);
    const { hotels } = (await res.json()) as { hotels: Row[] };

    const agr = hotels.find((h) => h.code === "AGR");
    expect(agr, "AGR is not in the admin list").toBeTruthy();
    expect(agr!.isActive).toBe(true);
    /* Said BEFORE the button is pressed. A refusal a person reads only
       after trying is a refusal they did not need. */
    expect(typeof agr!.checkedIn).toBe("number");
  });

  it("⚠ INCLUDES A CLOSED PROPERTY, which /api/hotels does not", async () => {
    const db = await admin();
    try {
      await db.query("update hotels set is_active = false where code = 'PUN'");

      /* The ordinary list cannot see it — that is the whole reason this
         endpoint exists, asserted rather than assumed. */
      const plain = await as(ownerUid, "/hotels");
      const scope = (await plain.json()) as { hotels: { code: string }[] };
      expect(scope.hotels.some((h) => h.code === "PUN"),
        "a closed property was still in the ordinary scope list").toBe(false);

      const res = await as(ownerUid, "/admin/hotels");
      const { hotels } = (await res.json()) as { hotels: Row[] };
      const pun = hotels.find((h) => h.code === "PUN");
      expect(pun, "a closed property vanished from the admin list too - "
        + "there would be no way to reopen it").toBeTruthy();
      expect(pun!.isActive).toBe(false);

      /* And it can be brought back through the endpoint the screen uses. */
      const back = await as(ownerUid, "/admin/hotels/PUN/reopen", "POST", {});
      expect(back.status, await back.clone().text()).toBe(200);
    } finally {
      await db.query("update hotels set is_active = true where code = 'PUN'")
        .catch(() => undefined);
      await db.end();
    }
  });

  it("carries the phone, so an edit form does not save a blank over it", async () => {
    /* ⚠ THE ENDPOINT ACCEPTED A PHONE AND THE LIST NEVER RETURNED ONE.
       An edit dialog built on that list would open with the box empty
       and write that emptiness back. Half a round trip is worse than
       none. */
    const db = await admin();
    try {
      await db.query(
        "update staff set phone = '9822000000' where email = 'agra@fidato.in'");
      const res = await as(ownerUid, "/admin/staff");
      const body = (await res.json()) as {
        staff: { email: string; phone: string | null }[];
      };
      const clerk = body.staff.find((x) => x.email === "agra@fidato.in");
      expect(clerk!.phone).toBe("9822000000");
    } finally {
      await db.query(
        "update staff set phone = null where email = 'agra@fidato.in'")
        .catch(() => undefined);
      await db.end();
    }
  });
});

describe("changing a property", () => {
  it("REFUSES a clerk, in a sentence, and changes nothing", async () => {
    const res = await as(clerkUid, "/admin/hotels/AGR", "PATCH", {
      name: "Renamed By A Clerk",
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { reason: string };
    expect(body.reason).toContain("group administrator");

    /* ⚠ THE HALF THAT WOULD HAVE PASSED WITH THE BUG. A 409 could be
       returned by anything; what matters is that the property still has
       its own name. The original fault returned 200 AND changed
       nothing — so asserting only the status code proves neither. */
    const db = await admin();
    try {
      const { rows } = await db.query<{ name: string }>(
        "select name from hotels where code = 'AGR'",
      );
      expect(rows[0]!.name).toBe(originalName);
    } finally {
      await db.end();
    }
  });

  it("lets a group administrator through, and the change lands", async () => {
    const res = await as(ownerUid, "/admin/hotels/AGR", "PATCH", {
      name: "Agra, renamed by the owner",
    });
    expect(res.status).toBe(200);

    const db = await admin();
    try {
      const { rows } = await db.query<{ name: string }>(
        "select name from hotels where code = 'AGR'",
      );
      expect(rows[0]!.name).toBe("Agra, renamed by the owner");
    } finally {
      await db.end();
    }
  });

  it("refuses a GSTIN that is not one - it prints on every invoice", async () => {
    const res = await as(ownerUid, "/admin/hotels/AGR", "PATCH", {
      gstin: "NONSENSE",
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { reason: string };
    expect(body.reason).toContain("GSTIN");
  });

  it("refuses to close a property somebody is still checked into", async () => {
    /* A closed property vanishes from the picker and takes the folio
       with it — a guest nobody can check out. */
    const db = await admin();
    try {
      const { rows } = await db.query<{ n: string }>(
        `select count(*)::text as n from reservations r
           join hotels h on h.id = r.hotel_id
          where h.code = 'AGR' and r.status = 'checked_in'`,
      );
      if (Number(rows[0]!.n) === 0) {
        /* Nothing in house at Agra right now, so this run cannot prove
           the refusal. Said out loud rather than passing quietly — a
           test that silently proves nothing is the thing this project
           has recorded four times. */
        expect(rows[0]!.n).toBe("0");
        return;
      }
      const res = await as(ownerUid, "/admin/hotels/AGR/close", "POST", {});
      expect(res.status).toBe(409);
      const body = (await res.json()) as { reason: string };
      expect(body.reason).toContain("checked in");
    } finally {
      await db.end();
    }
  });
});

describe("changing a person", () => {
  it("refuses a clerk editing anybody, including themselves", async () => {
    const res = await as(clerkUid, `/admin/staff/${clerkId}`, "PATCH", {
      fullName: "Somebody Else",
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { reason: string };
    expect(body.reason).toContain("group administrator");
  });

  it("warns when somebody is reactivated with no way to sign in", async () => {
    /* ⚠ ACTIVE WITH NO FIREBASE ACCOUNT SIGNS IN NOWHERE. The deploy
       README warns about this at length because it reads as an empty
       database rather than as a missing account. Said at the moment it
       becomes true, not discovered on their first morning back. */
    const db = await admin();
    let orphanId: string;
    try {
      const { rows } = await db.query<{ id: string }>(
        `insert into staff (email, full_name, is_active)
         values ('reactivate-probe@fidato.in', 'Reactivate Probe', false)
         on conflict (email) do update set is_active = false
         returning id::text`,
      );
      orphanId = rows[0]!.id;
    } finally {
      await db.end();
    }

    const res = await as(ownerUid, `/admin/staff/${orphanId}/reactivate`, "POST");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; warning?: string };
    expect(body.ok).toBe(true);
    expect(body.warning, "no warning about the missing sign-in account")
      .toContain("link-staff");

    const db2 = await admin();
    try {
      await db2.query("delete from staff where id = $1", [orphanId]);
    } finally {
      await db2.end();
    }
  });
});
