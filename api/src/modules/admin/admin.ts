import { Hono } from "hono";
import { createHash, randomUUID } from "node:crypto";
import { withSession } from "../../auth.ts";
import {
  ensureAccount, setAccountPassword, setSignIn, passwordProblem, minPasswordFor, MIN_MANAGER_PASSWORD,
  AccountExists, addressForUserId, isInternalAddress, userIdProblem, setAccountEmail, deleteAccount,
} from "../../identity.ts";
import { TEST_PEOPLE } from "./testHotelRoutes.ts";
import { isTestHotelCodeIn } from "../../testHotels.ts";
import type { PoolClient as Client } from "pg";
import { env } from "../../env.ts";
import { markSignedOut } from "../../signIns.ts";
import { passwordFits, tooOften, TOO_OFTEN } from "../../routes/signInByEmail.ts";
import { askSignInsAgain } from "./twoStep.ts";
import { phoneProblem } from "../../validate.ts";

/* No Firebase service account on this server (QA AD-5): the account calls
   throw, and the person read "Something went wrong". */
const NO_SIGN_IN =
  "Sign-in accounts cannot be made on this server: it has no Firebase service account.";

/* ══════════════════════════════════════════════════════════════════
   ADMINISTRATION — the writes

   Everything under /admin was READ-ONLY until this file existed. The
   screens listed staff, roles, the audit log and the properties, and
   nothing could be changed: `grep -c '<input|<form'` on the admin page
   returned 0, and there was not a single admin write endpoint.

   The database was ready the whole time — app.provision_property()
   creates a property, its room types and its rooms in one transaction,
   and pms_app could already execute it. What was missing was a door.

   TWO GUARDS, ANSWERING DIFFERENT QUESTIONS

     app.require_group_admin()       WHO is asking
     app.require_provisioning_key()  whether this DEPLOYMENT permits it

   Both run inside the database, on every structural call. A stolen
   admin session passes the first and must not pass the second, which
   is the entire reason the second exists.

   THE KEY NEVER REACHES POSTGRES. This file hashes it and sends the
   digest, so the key does not appear in a query log, a slow-query
   report, or `pg_stat_activity`.
   ══════════════════════════════════════════════════════════════════ */

export const admin = new Hono<{ Variables: { subject: string; authTime?: number } }>();

const refuse = (reason: string) => ({ ok: false as const, reason });

/* A user ID (287): one sentence for a taken one, whoever holds it - the same
   for a person the caller cannot see, so it tells them nothing more. */
const takenUserId = (userId: string) =>
  `The user ID ${userId} is taken. Choose another - add a letter of their surname, like ${userId.replace(".", "k.")}.`;
const INTERNAL_ADDRESS =
  "That is not an email address anybody reads. Type their real email, or leave it empty and give a user ID.";

/** Thrown inside a session so its transaction rolls back, and answered as
    this refusal outside it. */
class Refused extends Error {}

/** D27-296 (8): what a test hotel's profile says to a GSTIN, a PAN or an FSSAI number. */
const TEST_TAX_IDS =
  "A test hotel carries no GSTIN, PAN or FSSAI number: its documents are not valid ones.";

/* SIGN-IN FOLLOWS ACTIVE (the owner's D27-275 part 4). Asked AFTER the
   database has committed: Firebase is not in the transaction, so a failure
   leaves the person as the database has them and the answer says the
   sign-in did not follow. No Firebase on this server (a developer's copy):
   nothing to switch, and the request still succeeds. */
async function switchSignIn(uid: string | null, on: boolean): Promise<string | undefined> {
  if (!uid) return undefined;
  if (!env.firebaseServiceAccount) {
    console.log(`[admin] no Firebase service account: sign-in not switched ${on ? "on" : "off"}`);
    return undefined;
  }
  try {
    await setSignIn(uid, on);
    return undefined;
  } catch (e) {
    console.error("[admin] sign-in not switched:", e instanceof Error ? e.message : e);
    return on
      ? "They are active again, but their sign-in could not be switched back on. "
        + "Ask whoever runs the server to enable their account in Firebase."
      : "They are deactivated, and the system refuses them, but their sign-in could not "
        + "be switched off. Ask whoever runs the server to disable their account in Firebase.";
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * The provisioning key for this request.
 *
 * Read from the header the admin screen sends. It is NOT read from the
 * server's environment: a key baked into the deployment would make
 * every session that reaches this API a provisioning session, which is
 * exactly the thing the key exists to prevent. A person types it, or
 * their client holds it.
 */
const keyDigest = (raw: string | undefined): string | null =>
  raw && raw.trim() ? sha256(raw.trim()) : null;

async function hotelFor(client: Client, code: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    "select id from hotels where code = $1", [code.toUpperCase()],
  );
  return rows[0]?.id ?? null;
}

/** A refusal the database raised, turned into a reason a person reads. */
function reasonFor(error: unknown): string | null {
  const e = error as { code?: string; message?: string } | undefined;
  if (!e?.code) return null;
  /* 42501 insufficient_privilege — either guard. P0001 raise exception.
     23505 unique_violation — the code is taken. Everything else is a
     fault, not an answer, and belongs in the log rather than on screen. */
  if (e.code === "42501" || e.code === "P0001") return e.message ?? "Refused.";
  if (e.code === "23505") {
    return "That code is already in use by another property.";
  }
  return null;
}

/* ── Properties ───────────────────────────────────────────────────── */

admin.post("/admin/hotels", async (c) => {
  type Body = {
    code?: string; name?: string; city?: string; state?: string;
    gstin?: string; templateSet?: string; timezone?: string;
  };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const code = input.code?.trim().toUpperCase();
  const name = input.name?.trim();
  const city = input.city?.trim();

  if (!code) return c.json(refuse("A property needs a code."), 409);
  if (!name) return c.json(refuse("A property needs a name."), 409);
  if (!city) return c.json(refuse("Which city is it in?"), 409);

  /* The code appears in every URL, every invoice series and every
     folio reference. It is not renameable in practice, so it is worth
     refusing a bad one now rather than living with it. */
  if (!/^[A-Z0-9]{2,8}$/.test(code)) {
    return c.json(refuse(
      "A code is 2–8 letters or digits, no spaces - it appears in every " +
      "URL and every invoice number, and it cannot be changed later.",
    ), 409);
  }

  const digest = keyDigest(c.req.header("x-provisioning-key"));
  if (!digest) {
    return c.json(refuse(
      "This action needs the provisioning key. Creating a property makes " +
      "the hotel and its invoice series, so being signed in is not " +
      "enough on its own.",
    ), 403);
  }

  try {
    const result = await withSession(c.get("subject"), async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `select app.provision_property(
           p_code => $1, p_name => $2, p_city => $3, p_key_hash => $4,
           p_state => $5, p_gstin => $6, p_template_set => $7
         )::text as id`,
        [code, name, city, digest, input.state ?? null, input.gstin ?? null,
         input.templateSet ?? "standard"],
      );

      /* D27-369: a hotel added here starts with Bar stock off, until the
         owner or an Admin turns it on in Admin, Properties. The hotels open
         before it keep it on: no row reads on (239). The six modules of 287
         the same way (the owner, 2 December: "a configuration setting"). */
      await client.query(
        `insert into hotel_modules (hotel_id, module, is_enabled, changed_by)
         select $1::uuid, m, false, app.current_user_id()
           from unnest(array['bar_stock', 'minibar', 'wake_up_calls', 'lost_property',
                             'work_orders', 'checklists', 'guest_requests']) as m`, [rows[0]!.id]);

      /* Neither room TYPES nor ROOMS arrive: provision_property() asks
         for no template (D27-263), and both are added in Set up this
         hotel. The count stays in the reply for callers that read it. */
      const { rows: made } = await client.query<{ types: string }>(
        `select count(*)::text as types from room_types where hotel_id = $1`,
        [rows[0]!.id],
      );

      return {
        ok: true as const,
        id: rows[0]!.id,
        code, name,
        roomTypes: Number(made[0]!.types),
        rooms: 0,
        /* D27-322: a new hotel has no room types (D27-263), and the old
           "0 room types from the template" read like a failure. */
        next: "No room types yet - add them in Set up this hotel.",
      };
    });
    return c.json(result, "ok" in result && result.ok ? 200 : 409);
  } catch (error) {
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

/* ── Staff ────────────────────────────────────────────────────────── */

/* ⚠ WRITTEN AFTER THE ENDPOINTS BELOW WERE FOUND UNGUARDED.
   `provision_property` and the access grant raise from inside the
   DATABASE if the caller is not a group admin, which is why those held.
   The four routes added for §2 wrote through plain UPDATEs instead —
   and a plain UPDATE under row level security that matches nothing
   returns rowCount 0 and no error at all.

   So a receptionist calling PATCH /admin/hotels/5EL got **200 ok**, the
   property was not renamed, and the screen would have shown a saved
   change that never happened. Silently doing nothing and reporting
   success is worse than a refusal: nobody goes looking.

   Two things fix it, and both are needed. This says WHY, in a sentence,
   where a person will read it. `changedOrRefuse` makes it impossible
   for a write that touched nothing to report success — because the day
   a policy changes, the check that matters is the one on the result.  */
async function requireGroupAdmin(
  client: Client,
): Promise<{ ok: false; reason: string } | null> {
  const { rows } = await client.query<{ is_group_admin: boolean }>(
    "select is_group_admin from staff where id = app.current_user_id()",
  );
  if (rows[0]?.is_group_admin) return null;
  return refuse(
    "Only a group administrator can change properties and people. " +
    "Ask whoever holds that access.",
  );
}

/* ── Who may change a PERSON (the owner's D22-3, 22 September) ──────
   "People works for the GM, for their own hotel only." Each answer is the
   database's (127), asked before anything is written (root MEMORY 243). */

/** Their name and phone: a group administrator, or the manager of every
    hotel they work at - never a group administrator's (app.manages_person). */
async function mayEditPerson(client: Client, staffId: string) {
  const { rows } = await client.query<{ ok: boolean }>(
    "select app.manages_person($1) as ok", [staffId]);
  return rows[0]?.ok === true ? null : refuse(
    "Only a group administrator, or the manager of every property they work at, "
    + "can change somebody's name or phone.");
}

/** Switching them off or back on stops or starts them at EVERY hotel, so a
    manager may do it only for somebody who works nowhere else
    (app.may_switch_person). */
async function maySwitchPerson(client: Client, staffId: string) {
  const { rows } = await client.query<{ ok: boolean }>(
    "select app.may_switch_person($1) as ok", [staffId]);
  return rows[0]?.ok === true ? null : refuse(
    "Only a group administrator, or the manager of every property they work "
    + "at, can switch somebody off or back on. If they also work somewhere you "
    + "do not manage, take them off your property instead.");
}

/** D24-28, in D24-19's words: who can do it instead. */
const OWN_ROLE =
  "You cannot change your own role. Ask the owner or an administrator to do it.";

/** D22-2, D27-140: the sentence for a GM or a hotel's Admin asking to make
    an Admin. Null for any other refusal, which keeps its own words. */
const adminRefusal = (role: string, allowed: string[]): string | null =>
  role === "admin" && !allowed.includes("admin") && allowed.length > 0
    ? "Only the owner can make somebody an Admin. "
      + `You may give: ${allowed.join(", ")}.`
    : null;

/** A write that matched no row did not happen, whatever it returned. */
function changedOrRefuse(
  rowCount: number | null, what: string,
): { ok: false; reason: string } | null {
  if (rowCount && rowCount > 0) return null;
  return refuse(
    `Nothing was changed - ${what}. This is not a saved change; it is a ` +
    `write that matched nothing.`,
  );
}

/* ── Editing a property ────────────────────────────────────────────
   §2 asks for it and there was nothing. Note what is NOT editable: the
   code. It appears in every URL, every invoice number and every folio
   reference, so changing it would orphan documents a hotel has already
   given to guests and to an assessor. Creating a property refuses a bad
   code loudly for exactly this reason.
   ═══════════════════════════════════════════════════════════════════ */
/* ── Every property, closed ones included ──────────────────────────
   ⚠ WITHOUT THIS, "CLOSE" IS A ONE-WAY DOOR. `GET /api/hotels` ends
   `where is_active`, so a closed property disappears from every list
   the interface has — including the one carrying the Reopen button.
   Building close/reopen against that endpoint would have shipped a
   button that deletes a property from the screen and a reopen endpoint
   nothing could reach, which is the exact defect this session has been
   closing all day.

   Group admins only, because it also carries the GSTIN and the contact
   details of every property in the group — the thing migration 031 was
   written to stop leaking to a clerk at one hotel.
   ═══════════════════════════════════════════════════════════════════ */
admin.get("/admin/hotels", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const denied = await requireGroupAdmin(client);
    if (denied) return denied;

    const { rows } = await client.query<{
      id: string; code: string; name: string;
      city: string | null; state: string | null; gstin: string | null;
      phone: string | null; email: string | null; address_line: string | null;
      is_active: boolean; rooms: string; room_types: string | null;
      checked_in: string; test_of: string | null; test_hotel: string | null;
    }>(
      `select h.id::text, h.code, h.name, h.city, h.state, h.gstin,
              h.phone, h.email::text, h.address_line, h.is_active,
              /* D27-296: the real hotel a test hotel copies, and a real
                 hotel's test hotel - both by code. */
              (select r.code from hotels r where r.id = h.test_of) as test_of,
              (select t.code from hotels t where t.test_of = h.id) as test_hotel,
              (select count(*) from rooms r
                where r.hotel_id = h.id and r.is_active)::text as rooms,
              (select string_agg(rt.name, ', ' order by rt.sort_order)
                 from room_types rt
                where rt.hotel_id = h.id and rt.is_active) as room_types,
              /* What Close would refuse over, shown BEFORE the button is
                 pressed rather than as a refusal afterwards. */
              (select count(*) from reservations res
                where res.hotel_id = h.id
                  and res.status = 'checked_in')::text as checked_in
         from hotels h
        order by h.is_active desc, h.code`);

    return {
      hotels: rows.map((r) => ({
        id: r.id, code: r.code, name: r.name,
        city: r.city, state: r.state, gstin: r.gstin,
        phone: r.phone, email: r.email, addressLine: r.address_line,
        isActive: r.is_active,
        rooms: Number(r.rooms),
        /* Empty rather than null: a property with no room types is a
           property nobody has set up yet, and the screen says so. */
        roomTypes: (r.room_types ?? "").split(", ").filter(Boolean),
        checkedIn: Number(r.checked_in),
        testOf: r.test_of,
        testHotel: r.test_hotel,
      })),
    };
  });

  if (body && "ok" in body && body.ok === false) return c.json(body, 403);
  return c.json(body);
});

/* ── One property, for whoever runs it ─────────────────────────────
   `GET /admin/hotels` is group-admin only, because it carries the
   GSTIN and contact details of every property in the group — which is
   what migration 031 was written to stop leaking to a clerk at one
   hotel. A general manager needs the same detail for THEIR hotel and
   must not get it for anybody else's, so the scope is the hotel rather
   than the caller's rank.

   The numbers are NOT here. `/statistics/snapshot` and
   `/statistics/period` already answer them, and a second implementation
   on this route would be a second answer to drift from the first — the
   shape that cost five copies of the booking-source label.
   ═══════════════════════════════════════════════════════════════════ */
admin.get("/admin/hotels/:code", async (c) => {
  try {
  const result = await withSession(c.get("subject"), async (client) => {
    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;
    await client.query("select app.require_hotel_admin($1)", [hotelId]);

    const { rows } = await client.query<{
      id: string; code: string; name: string;
      city: string | null; state: string | null; gstin: string | null;
      phone: string | null; email: string | null; address_line: string | null;
      is_active: boolean; rooms: string; room_types: string | null;
      checked_in: string; fssai_number: string | null;
      address_line_2: string | null; pin: string | null; website: string | null;
      pan: string | null; legal_name: string | null; reservations_phone: string | null;
      property_type: string | null; star_rating: number | null;
      latitude: string | null; longitude: string | null;
      reservations_contact: string | null; house_policies: string[];
    }>(
      `select h.id::text, h.code, h.name, h.city, h.state, h.gstin,
              h.phone, h.email::text, h.address_line, h.is_active,
              (select count(*) from rooms r
                where r.hotel_id = h.id and r.is_active)::text as rooms,
              (select string_agg(rt.name, ', ' order by rt.sort_order)
                 from room_types rt
                where rt.hotel_id = h.id and rt.is_active) as room_types,
              (select count(*) from reservations res
                where res.hotel_id = h.id
                  and res.status = 'checked_in')::text as checked_in,
              h.fssai_number,
              h.address_line_2, h.pin, h.website, h.pan, h.legal_name, h.reservations_phone,
              h.property_type, h.star_rating,
              h.latitude::text, h.longitude::text,
              h.reservations_contact, h.house_policies
         from hotels h where h.id = $1`, [hotelId]);

    /* Everyone rostered HERE, whatever else they can reach. The
       property screen is about this hotel's team, so somebody who also
       works at Pune appears once, with the role they hold at this one. */
    const { rows: staff } = await client.query<{
      id: string; name: string; email: string | null; user_id: string | null; role: string;
      is_active: boolean; can_sign_in: boolean; is_group_admin: boolean;
      home_screen: string;
    }>(
      `select s.id::text, s.full_name as name, s.email::text, s.user_id, sh.role,
              s.is_active, (s.firebase_uid is not null) as can_sign_in,
              s.is_group_admin,
              /* Not chosen: My shift for Reception and the Hotel Manager,
                 the Dashboard for everybody else (295). */
              app.home_screen_of(s.id) as home_screen
         from staff_hotels sh join staff s on s.id = sh.staff_id
        where sh.hotel_id = $1 and not app.is_service_account(s.email::text)
        order by s.is_active desc, s.full_name`, [hotelId]);

    /* What THIS caller may hand out here — an owner sees every role, a
       gm sees everything but `owner`. Sent so the picker offers exactly
       what the server will accept, rather than offering everything and
       refusing afterwards. */
    const { rows: roles } = await client.query<{ roles: string[] }>(
      "select app.grantable_roles($1) as roles", [hotelId]);

    const h = rows[0]!;
    return {
      ok: true as const,
      property: {
        id: h.id, code: h.code, name: h.name,
        city: h.city, state: h.state, gstin: h.gstin,
        phone: h.phone, email: h.email, addressLine: h.address_line,
        isActive: h.is_active,
        rooms: Number(h.rooms),
        roomTypes: (h.room_types ?? "").split(", ").filter(Boolean),
        checkedIn: Number(h.checked_in),
        fssaiNumber: h.fssai_number,
        /* The profile (D27-214, migration 168): null is "nobody has said". */
        addressLine2: h.address_line_2, pin: h.pin, website: h.website,
        pan: h.pan, reservationsPhone: h.reservations_phone,
        /* The name on the GST certificate (296): the invoice's supplier when set. */
        legalName: h.legal_name,
        propertyType: h.property_type, starRating: h.star_rating,
        latitude: h.latitude, longitude: h.longitude,
        /* What the voucher prints (D27-215, migration 169). */
        reservationsContact: h.reservations_contact, housePolicies: h.house_policies,
      },
      staff: staff.map((r) => ({
        id: r.id, name: r.name, email: r.email, userId: r.user_id, role: r.role,
        isActive: r.is_active, canSignIn: r.can_sign_in,
        isGroupAdmin: r.is_group_admin, homeScreen: r.home_screen,
      })),
      grantableRoles: roles[0]!.roles,
    };
  });

  if (result === null) return c.json({ error: "No such property." }, 404);
  return c.json(result);
  } catch (error) {
    /* `app.require_hotel_admin` RAISES. Without this the refusal a
       manager reads is "Something went wrong", which is the exact
       failure 078 was written about. */
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

/* ── The hotel's FSSAI licence number (A16; the owner, 26 September) ──
   Typed by the owner, an administrator or the GM (the role gate: room
   setup). Fourteen digits, spaces allowed while typing; blank clears it
   and the bills print a dash. */
admin.put("/hotels/:code/fssai", async (c) => {
  const { fssai } = await c.req.json<{ fssai?: string | null }>()
    .catch(() => ({}) as { fssai?: string | null });
  const digits = (fssai ?? "").replace(/\s/g, "");
  if (digits !== "" && !/^\d{14}$/.test(digits)) {
    return c.json(refuse("An FSSAI licence number is 14 digits."), 409);
  }
  const done = await withSession(c.get("subject"), async (client) => {
    /* D27-296 (8): a test hotel takes no licence number to print. */
    if (digits && await isTestHotelCodeIn(client, c.req.param("code"))) return "test" as const;
    const { rowCount } = await client.query(
      "update hotels set fssai_number = $2 where code = upper($1)",
      [c.req.param("code"), digits || null]);
    return rowCount === 1;
  });
  if (done === "test") return c.json(refuse(TEST_TAX_IDS), 409);
  return done ? c.json({ ok: true, fssaiNumber: digits || null })
    : c.json({ error: "No such property." }, 404);
});

/* ── The hotel's profile (the owner's D27-214, migration 168) ────────
   The owner's list of property types: a word here and in the table's
   constraint, its label on the screen. */
const PROPERTY_TYPES = ["hotel", "resort", "boutique_hotel", "heritage_hotel", "homestay",
  "villa", "serviced_apartment", "guest_house", "other"];

/** The profile fields that were SENT, as column and value, or the sentence
    that refuses one. Unlike the seven older fields, a key sent blank CLEARS
    the value (a wrong website must be removable); a key not sent is left
    alone. The table's constraints say the same, without the words. */
function profileFields(input: Record<string, unknown>):
  { set: Record<string, string | number | string[] | null> } | { reason: string } {
  const set: Record<string, string | number | string[] | null> = {};
  const sent = (key: string): string | undefined => {
    const v = input[key];
    return v === undefined ? undefined : v === null ? "" : String(v).trim();
  };

  const line2 = sent("addressLine2");
  if (line2 !== undefined) set["address_line_2"] = line2 || null;

  const pin = sent("pin");
  if (pin !== undefined) {
    if (pin && !/^[1-9][0-9]{5}$/.test(pin)) {
      return { reason: "A PIN code is six digits, and does not start with 0." };
    }
    set["pin"] = pin || null;
  }

  const pan = sent("pan")?.toUpperCase();
  if (pan !== undefined) {
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      return { reason: "A PAN is ten characters: five letters, four digits, then a letter." };
    }
    set["pan"] = pan || null;
  }

  /* The name on the GST certificate (296), printed beside the GSTIN. */
  const legalName = sent("legalName");
  if (legalName !== undefined) {
    if (legalName.length > 200) {
      return { reason: `The legal name is ${legalName.length} characters. The most is 200.` };
    }
    set["legal_name"] = legalName || null;
  }

  const website = sent("website");
  if (website !== undefined) {
    if (website && !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(website)) {
      return { reason: "A website is an address such as www.example.com." };
    }
    set["website"] = website || null;
  }

  const reservationsPhone = sent("reservationsPhone");
  if (reservationsPhone !== undefined) set["reservations_phone"] = reservationsPhone || null;

  /* Printed on the booking voucher as "Contact" (D27-215). */
  const contact = sent("reservationsContact");
  if (contact !== undefined) {
    if (contact.length > 80) {
      return { reason: `The reservations contact is ${contact.length} characters. The most is 80.` };
    }
    set["reservations_contact"] = contact || null;
  }

  /* The hotel's house policies, in its order, printed on the voucher after the
     booking's own terms (D27-215). A list: a policy a line, blank lines
     dropped. Eight of 200 characters at most - the voucher is one page. An
     empty list is a hotel with none, and it stays so. */
  if (input["housePolicies"] !== undefined) {
    if (!Array.isArray(input["housePolicies"])) {
      return { reason: "House policies are a list, one policy a line." };
    }
    const lines = input["housePolicies"].map((line) => String(line ?? "").trim()).filter(Boolean);
    if (lines.length > 8) {
      return { reason: `A hotel has at most 8 house policies. This is ${lines.length}.` };
    }
    const long = lines.findIndex((line) => line.length > 200);
    if (long >= 0) {
      return { reason: `House policy ${long + 1} is ${lines[long]!.length} characters. The most is 200.` };
    }
    set["house_policies"] = lines;
  }

  const type = sent("propertyType");
  if (type !== undefined) {
    if (type && !PROPERTY_TYPES.includes(type)) {
      return { reason: "Pick the property type from the list." };
    }
    set["property_type"] = type || null;
  }

  const stars = sent("starRating");
  if (stars !== undefined) {
    if (stars && !/^[1-5]$/.test(stars)) {
      return { reason: "Stars are a whole number from 1 to 5, or not set." };
    }
    set["star_rating"] = stars ? Number(stars) : null;
  }

  /* A map point is two figures or none. */
  const latitude = sent("latitude");
  const longitude = sent("longitude");
  if (latitude !== undefined || longitude !== undefined) {
    if (!latitude !== !longitude) {
      return { reason: "A map point is both a latitude and a longitude, or neither." };
    }
    const within = (value: string, limit: number) =>
      Number.isFinite(Number(value)) && Math.abs(Number(value)) <= limit;
    if (latitude && !within(latitude, 90)) {
      return { reason: "The latitude is a number between -90 and 90." };
    }
    if (longitude && !within(longitude, 180)) {
      return { reason: "The longitude is a number between -180 and 180." };
    }
    set["latitude"] = latitude ? Number(latitude).toFixed(6) : null;
    set["longitude"] = longitude ? Number(longitude).toFixed(6) : null;
  }

  return { set };
}

admin.patch("/admin/hotels/:code", async (c) => {
  type Body = {
    name?: string; city?: string; state?: string; gstin?: string;
    phone?: string; email?: string; addressLine?: string;
  };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const result = await withSession(c.get("subject"), async (client) => {
    /* WHO (the owner's D27-213, D27-214): a group administrator, or the
       owner, GM or Admin AT THIS HOTEL - app.manages_hotel, the same
       question the row's write policy asks since 168. Asked before anything
       else, so a person who may not is told so whichever hotel they named
       (another hotel's GM cannot even see this one). Until 1 October only a
       group administrator could, and a GM could not fix their own address. */
    const hotelId = await hotelFor(client, c.req.param("code"));
    const { rows: who } = await client.query<{ manages: boolean; group_admin: boolean }>(
      `select coalesce(app.manages_hotel($1), false) as manages,
              app.is_group_admin() as group_admin`, [hotelId]);
    if (!who[0]?.manages) {
      return refuse(
        "A hotel's details are changed by its owner, general manager or Admin, "
        + "or by a group administrator. Ask one of them.");
    }
    if (!hotelId) return null;

    const name = input.name?.trim();
    const city = input.city?.trim();
    if (name !== undefined && !name) {
      return refuse("A property needs a name.");
    }
    /* THE NAME STAYS THE GROUP OWNER'S, like the code (D27-214). The form
       sends it back unchanged, which is fine; a different one is refused. */
    if (name !== undefined && !who[0].group_admin) {
      const { rows: now } = await client.query<{ name: string }>(
        "select name from hotels where id = $1", [hotelId]);
      if (now[0]?.name !== name) {
        return refuse(
          "The hotel's name is changed by the group's owner. Everything else "
          + "here is yours to change.");
      }
    }
    if (city !== undefined && !city) {
      return refuse("Which city is it in?");
    }

    /* ⚠ THE GSTIN PRINTS ON EVERY INVOICE THIS PROPERTY ISSUES. A typo
       here is a typo on documents already in a guest's hands, so the
       shape is checked rather than trusted — fifteen characters, the
       state code first. Not a checksum: that would refuse a valid
       number if the algorithm here were subtly wrong, and refusing a
       real GSTIN is worse than accepting a malformed one somebody can
       correct. */
    const gstin = input.gstin?.trim().toUpperCase();
    if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
      return refuse(
        "That does not look like a GSTIN - fifteen characters, starting " +
        "with the two-digit state code. It prints on every invoice this " +
        "property issues, so it is worth checking now.",
      );
    }

    const profile = profileFields(input as Record<string, unknown>);
    if ("reason" in profile) return refuse(profile.reason);
    /* The column names are this file's own (profileFields), never the caller's. */
    const columns = Object.keys(profile.set);

    /* D27-296 (8): a test hotel's documents are not valid ones, so it takes no
       tax number (the database refuses one too; this says so in a sentence). */
    if ((gstin || profile.set["pan"]) && await isTestHotelCodeIn(client, c.req.param("code"))) {
      return refuse(TEST_TAX_IDS);
    }

    const updated = await client.query(
      `update hotels set
         name         = coalesce($2, name),
         city         = coalesce($3, city),
         state        = coalesce($4, state),
         gstin        = coalesce($5, gstin),
         phone        = coalesce($6, phone),
         email        = coalesce($7, email),
         address_line = coalesce($8, address_line)
         ${columns.map((column, i) => `, ${column} = $${9 + i}`).join("")}
       where id = $1`,
      [hotelId, name ?? null, city ?? null,
       input.state?.trim() || null, gstin || null,
       input.phone?.trim() || null, input.email?.trim() || null,
       input.addressLine?.trim() || null,
       ...columns.map((column) => profile.set[column])],
    );
    const nothing = changedOrRefuse(
      updated.rowCount, "that property is not one you can write to");
    if (nothing) return nothing;

    return { ok: true as const };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

/* ── Closing and reopening a property ──────────────────────────────
   NOT the same as deleting one, which 066 already handles and which
   refuses the moment a property has traded. A hotel that has taken a
   booking must never disappear — its folios, invoices and Form C
   filings are records somebody may have to produce years later. A hotel
   that is closed for the season simply stops appearing in pickers.
   ═══════════════════════════════════════════════════════════════════ */
admin.post("/admin/hotels/:code/:state", async (c) => {
  const state = c.req.param("state");
  if (state !== "close" && state !== "reopen") {
    return c.json(refuse("A property is closed or reopened."), 409);
  }

  const result = await withSession(c.get("subject"), async (client) => {
    const denied = await requireGroupAdmin(client);
    if (denied) return denied;

    const hotelId = await hotelFor(client, c.req.param("code"));
    if (!hotelId) return null;

    if (state === "close") {
      /* ⚠ A CLOSED PROPERTY WITH SOMEBODY STILL IN IT is a guest nobody
         can check out — the property vanishes from the picker and the
         folio with it. Named rather than silently allowed. */
      const { rows } = await client.query<{ n: string }>(
        `select count(*)::text as n from reservations
          where hotel_id = $1 and status = 'checked_in'`,
        [hotelId],
      );
      if (Number(rows[0]!.n) > 0) {
        return refuse(
          `${rows[0]!.n} guest(s) are still checked in. Check them out ` +
          `first - a closed property leaves a folio nobody can reach.`,
        );
      }
    }

    const { rowCount } = await client.query(
      "update hotels set is_active = $2 where id = $1",
      [hotelId, state === "reopen"],
    );
    const nothing = changedOrRefuse(
      rowCount, "that property is not one you can write to");
    if (nothing) return nothing;

    return { ok: true as const, isActive: state === "reopen" };
  });

  if (!result) return c.json({ error: "No such property." }, 404);
  return c.json(result, "ok" in result && result.ok ? 200 : 409);
});

/* ── Editing a person ──────────────────────────────────────────────
   Their name, their phone. NOT their email: that is what a Firebase
   account is keyed on, and changing it here without changing it there
   leaves somebody who can sign in and reaches nothing — the silent
   empty-database failure the deploy README warns about at length.
   ═══════════════════════════════════════════════════════════════════ */
admin.patch("/admin/staff/:id", async (c) => {
  type Body = { fullName?: string; phone?: string; userId?: string };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const fullName = input.fullName?.trim();
  if (fullName !== undefined && !fullName) {
    return c.json(refuse("A person needs a name."), 409);
  }
  /* X-2, AD-3 (round D): a phone "abc" was saved. */
  const badPhone = phoneProblem(input.phone);
  if (badPhone) return c.json(refuse(badPhone), 409);
  /* A user ID given later (287): from then on they sign in with it. */
  const userId = input.userId?.trim().toLowerCase() || undefined;
  const badId = userId === undefined ? null : userIdProblem(userId);
  if (badId) return c.json(refuse(badId), 409);

  try {
    const result = await withSession(c.get("subject"), async (client) => {
      /* A GM too, for somebody at their hotel (D22-3). */
      const denied = await mayEditPerson(client, c.req.param("id"));
      if (denied) return denied;

      const { rowCount } = await client.query(
        `update staff set
           full_name = coalesce($2, full_name),
           phone     = coalesce($3, phone)
         where id = $1`,
        [c.req.param("id"), fullName ?? null, input.phone?.trim() || null],
      );
      if (!rowCount) return refuse("No such person.");
      if (userId) {
        const no = await giveUserId(client, c.req.param("id"), userId);
        /* Thrown, not returned: the name and phone above roll back with it. */
        if (no) throw new Refused(no);
      }
      return { ok: true as const };
    });
    return c.json(result!, "ok" in result! && result!.ok ? 200 : 409);
  } catch (e) {
    if (e instanceof Refused) return c.json(refuse(e.message), 409);
    throw e;
  }
});

/* Giving somebody a user ID, or another one (287). Their sign-in changes, so
   it is asked as setting their password is: app.may_set_password, which never
   lets a manager aim at a group administrator. The row first, then Firebase,
   in the same transaction: a refusal is thrown, so the row goes back. */
async function giveUserId(client: Client, staffId: string, userId: string): Promise<string | null> {
  const { rows } = await client.query<{ uid: string | null; user_id: string | null; allowed: boolean }>(
    `select firebase_uid as uid, user_id, app.may_set_password(id) as allowed
       from staff where id = $1`, [staffId]);
  if (!rows[0]?.allowed) {
    return "You can give a user ID to somebody who works only at properties you manage, "
      + "in a role you could give. Not to a group administrator.";
  }
  if (rows[0].user_id === userId) return null;
  const { rows: taken } = await client.query<{ t: boolean }>(
    "select app.user_id_taken($1) as t", [userId]);
  if (taken[0]!.t) return takenUserId(userId);
  await client.query("select app.give_user_id($1, $2)", [staffId, userId]);
  /* No account yet: the next password set makes it, at this address. */
  if (rows[0].uid) {
    try {
      await setAccountEmail(rows[0].uid, addressForUserId(userId));
    } catch (e) {
      if (!env.firebaseServiceAccount) return NO_SIGN_IN;
      if ((e as { code?: string }).code === "auth/email-already-exists") return takenUserId(userId);
      throw e;
    }
  }
  return null;
}

/* ── The first screen after sign-in ─────────────────────────────────
   Owner's decision, 14 September: the GM sets it for each person, and
   the person can change their own. Both go through one function each
   (087) that can touch only these columns — the GM's through
   app.may_manage_person, so a GM reaches their own staff and never a
   group administrator. */
const HOME_SCREENS = ["my-shift", "dashboard", "rooms", "calendar"] as const;
const ROOM_GROUPINGS = ["type", "floor"] as const;

const screenProblem = (v: unknown): string | null =>
  v === undefined || (HOME_SCREENS as readonly unknown[]).includes(v)
    ? null
    : "The first screen is My shift, Dashboard, Rooms or Calendar.";

admin.put("/admin/staff/:id/home-screen", async (c) => {
  const input = await c.req.json<{ homeScreen?: string }>()
    .catch(() => ({}) as { homeScreen?: string });
  const problem = input.homeScreen === undefined
    ? "Which screen should they start on?"
    : screenProblem(input.homeScreen);
  if (problem) return c.json(refuse(problem), 409);

  try {
    await withSession(c.get("subject"), (client) =>
      client.query("select app.set_home_screen($1, $2)",
                   [c.req.param("id"), input.homeScreen]));
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (e.code === "P0002") return c.json(refuse("No such person."), 404);
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
  return c.json({ ok: true as const, homeScreen: input.homeScreen });
});

/* Somebody's sign-ins, 90 days: when, and on what device (D27-243 5.4). The
   owner reads anybody's; an Admin the people at a hotel where they hold Admin
   (D27-245 Q-B). The address is kept and never sent: the function does not
   return it. Who may is `app.devices_of` (190)'s answer. */
admin.get("/admin/staff/:id/sign-ins", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "No such person." }, 404);
  try {
    const signIns = await withSession(c.get("subject"), async (client) =>
      (await client.query<{
        id: string; at: string; device: string | null;
        signedOutAt: string | null; signedOutBy: string | null;
      }>(
        `select id::text, signed_in::text as at, device,
                signed_out_at::text as "signedOutAt", signed_out_by as "signedOutBy"
           from app.devices_of($1)`, [id])).rows);
    return c.json({ signIns });
  } catch (error) {
    if ((error as { code?: string }).code === "42501") {
      return c.json(refuse((error as Error).message), 403);
    }
    throw error;
  }
});

/* Sign out the device of one sign-in (P7, D27-255). The server refuses that
   sign-in's tokens from the next request (api/src/signIns.ts); the password
   still works. Who may is `app.sign_out_device`'s answer, the same as reading. */
admin.post("/admin/sign-ins/:id/sign-out", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9]+$/.test(id)) return c.json({ error: "No such sign-in." }, 404);
  try {
    /* One row per login of the person: the password one and each Google one (310). */
    const rows = await withSession(c.get("subject"), async (client) =>
      (await client.query<{ firebase_uid: string | null; t: string }>(
        `select firebase_uid, extract(epoch from auth_time)::bigint::text as t
           from app.sign_out_device($1)`, [id])).rows);
    for (const row of rows) {
      if (row.firebase_uid) await markSignedOut(row.firebase_uid, Number(row.t));
    }
    return c.json({ ok: true as const });
  } catch (error) {
    if ((error as { code?: string }).code === "42501") {
      return c.json(refuse((error as Error).message), 403);
    }
    throw error;
  }
});

/* The shortest password somebody may set: by their role (D27-243), and 10 while
   a longer one is due, whatever their role now. Somebody given a manager's
   role and taken off it again still owes it (188 clears it only for 10): asked
   for 8, they would set one and be asked again, for ever (D23D-5). */
const ownMin = (roles: string[], isGroupAdmin: boolean, longerDue: boolean) =>
  longerDue ? MIN_MANAGER_PASSWORD : minPasswordFor(roles, isGroupAdmin);

/* A person's own: must they set a longer password before going on (D27-245),
   and how long. The screen asks this once after signing in. */
admin.get("/me/password", async (c) => {
  const body = await withSession(c.get("subject"), async (client, session) => {
    const { rows } = await client.query<{
      due: boolean; temporary: boolean; is_group_admin: boolean; roles: string[];
    }>(
      `select s.must_change_password as due, s.password_temporary as temporary, s.is_group_admin,
              array(select sh.role from staff_hotels sh where sh.staff_id = s.id) as roles
         from staff s where s.id = $1`, [session.staffId]);
    /* Or a temporary one, set for them from People (287). */
    return {
      due: rows[0]!.due || rows[0]!.temporary, temporary: rows[0]!.temporary,
      min: ownMin(rows[0]!.roles, rows[0]!.is_group_admin, rows[0]!.due),
    };
  });
  return c.json(body);
});

/* A person's own — the first screen and how they like the house grouped.
   Either may be sent alone; what is not sent is left as it was. */
admin.put("/me/preferences", async (c) => {
  type Body = { homeScreen?: string; roomGrouping?: string; startHereDismissed?: boolean };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const problem = screenProblem(input.homeScreen)
    ?? (input.roomGrouping === undefined
        || (ROOM_GROUPINGS as readonly unknown[]).includes(input.roomGrouping)
        ? null : "Rooms group by room type or by floor.")
    ?? (input.startHereDismissed === undefined || typeof input.startHereDismissed === "boolean"
        ? null : "Put the card away, or bring it back.");
  if (problem) return c.json(refuse(problem), 409);
  if (input.homeScreen === undefined && input.roomGrouping === undefined
      && input.startHereDismissed === undefined) {
    return c.json(refuse("Nothing to change."), 409);
  }

  await withSession(c.get("subject"), async (client) => {
    if (input.homeScreen !== undefined || input.roomGrouping !== undefined) {
      await client.query("select app.set_my_preferences($1, $2)",
                         [input.homeScreen ?? null, input.roomGrouping ?? null]);
    }
    /* The Start here card (089) — the person's own, set only by them. */
    if (input.startHereDismissed !== undefined) {
      await client.query("select app.set_start_here($1)", [input.startHereDismissed]);
    }
  });
  return c.json({ ok: true as const });
});

/* ── Bringing somebody back ────────────────────────────────────────
   Deactivating existed; reactivating did not, so a person switched off
   by mistake needed somebody with database access to undo it.
   ═══════════════════════════════════════════════════════════════════ */
admin.post("/admin/staff/:id/reactivate", async (c) => {
  const result = await withSession(c.get("subject"), async (client) => {
    /* A GM too, for somebody who works only at their hotels (D22-3). */
    const denied = await maySwitchPerson(client, c.req.param("id"));
    if (denied) return denied;

    const { rows } = await client.query<{ uid: string | null }>(
      `update staff set is_active = true where id = $1
       returning firebase_uid as uid`,
      [c.req.param("id")],
    );
    if (!rows[0]) return refuse("No such person.");

    /* ⚠ ACTIVE WITH NO FIREBASE ACCOUNT SIGNS IN NOWHERE. Said at the
       moment it becomes true rather than discovered by the person on
       their first morning back. */
    if (!rows[0].uid) {
      return {
        ok: true as const,
        warning:
          "They are active again, but they have no sign-in account linked. " +
          "Add them in Firebase and run `npm run link-staff`, or they will " +
          "reach a sign-in page that accepts nothing.",
      };
    }
    return { ok: true as const, uid: rows[0].uid };
  });

  if (!("ok" in result! && result!.ok)) return c.json(result!, 409);
  /* Their sign-in back on (D27-275), after the commit. */
  const warning = "uid" in result ? await switchSignIn(result.uid, true) : result.warning;
  return c.json(warning ? { ok: true as const, warning } : { ok: true as const });
});

admin.get("/admin/staff", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const { rows } = await client.query<{
      id: string; email: string | null; user_id: string | null; full_name: string;
      phone: string | null; is_group_admin: boolean; is_active: boolean; hotels: string | null;
      can_sign_in: boolean; home_screen: string; test_only: boolean; last_sign_in: string | null;
      may_edit: boolean; may_switch: boolean; may_password: boolean;
      two_step: boolean | null; may_two_step_off: boolean; google: boolean;
    }>(
      /* RLS decides what comes back. A group admin sees everyone; a
         clerk sees themselves and the colleagues they share a property
         with. This query does not filter — migration 027 does. */
      /* ⚠ AND THE PHONE. `PATCH /admin/staff/:id` has always accepted
         one and this query never returned it, so an edit form would
         open with the box empty and save that emptiness over whatever
         was there. Half a round trip is worse than none. */
      `select s.id::text, s.email::text, s.user_id, s.full_name, s.phone,
              s.is_group_admin, s.is_active,
              /* 287: the time only, for whoever may manage them or see their sign-ins. */
              app.last_sign_in(s.id)::text as last_sign_in,
              /* D27-296 (6): added with Test on - test hotels only. */
              s.test_only,
              /* ⚠ THE THING NOBODY COULD SEE. A staff row with no
                 firebase_uid is a person who appears on this list,
                 with a role and a property, and cannot sign in at all.
                 Until the API created accounts that was EVERY person
                 added through the screen, and the only way to find out
                 was to walk to a terminal and try. */
              (s.firebase_uid is not null) as can_sign_in,
              app.home_screen_of(s.id) as home_screen,
              /* code:role:testOf - testOf the real hotel's code for a test
                 hotel (D27-296), empty for a real one. */
              (select string_agg(h.code || ':' || sh.role || ':'
                                 || coalesce(app.real_hotel_code(h.id), '')
                                 /* :HH:MI~HH:MI, the shift (294); nothing when none. */
                                 || coalesce(':' || to_char(sh.shift_start, 'HH24:MI') || '~'
                                             || to_char(sh.shift_end, 'HH24:MI'), ''),
                                 ',' order by h.code)
                 from staff_hotels sh join hotels h on h.id = sh.hotel_id
                where sh.staff_id = s.id) as hotels,
              /* What THIS caller may do to them (D22-3): the same three
                 questions the write routes ask, so the screen offers a
                 button only where the server will take it. */
              app.manages_person(s.id)    as may_edit,
              /* Never your own row: the deactivate route refuses it (D24-19). */
              (app.may_switch_person(s.id) and s.id <> app.current_user_id()) as may_switch,
              app.may_set_password(s.id)  as may_password,
              /* D27-396: two-step on - told to whoever may switch it off. */
              app.has_two_step(s.id)      as two_step,
              app.may_see_sign_ins(s.id)  as may_two_step_off,
              /* 310: a Google login joined to them. */
              app.signs_in_with_google(s.id) as google
         from staff s
        /* D14-26: never a service account ("The guest's page", 335). */
        where not app.is_service_account(s.email::text)
        order by s.is_group_admin desc, s.full_name`,
    );

    /* Where THIS caller may roster somebody, and as what: every property for
       a group administrator, the GM's own for a GM, none for anybody else.
       app.grantable_roles is the one list (084, 127), so a GM's picker never
       holds Owner or Admin (D22-2). */
    const { rows: places } = await client.query<{
      code: string; name: string; roles: string[]; testOf: string | null;
    }>(
      /* D27-296: a test hotel names the real one it copies; null for a real one. */
      `select h.code, h.name, app.grantable_roles(h.id) as roles,
              app.real_hotel_code(h.id) as "testOf"
         from hotels h
        where h.is_active and cardinality(app.grantable_roles(h.id)) > 0
        order by h.code`);

    return {
      rosterAt: places,
      staff: rows.map((r) => ({
        id: r.id,
        email: r.email,
        userId: r.user_id,
        name: r.full_name,
        phone: r.phone,
        lastSignIn: r.last_sign_in,
        canSignIn: r.can_sign_in,
        isGroupAdmin: r.is_group_admin,
        isActive: r.is_active,
        testOnly: r.test_only,
        homeScreen: r.home_screen,
        mayEdit: r.may_edit,
        maySwitch: r.may_switch,
        maySetPassword: r.may_password,
        twoStepOn: r.two_step === true,
        mayTwoStepOff: r.may_two_step_off && r.two_step === true,
        googleToo: r.google,
        access: (r.hotels ?? "").split(",").filter(Boolean).map((pair) => {
          const [code, role, testOf, ...time] = pair.split(":");
          const [start, end] = time.length ? time.join(":").split("~") : [];
          return { code: code!, role: role!, testOf: testOf || null,
                   ...(start && end ? { shift: { start, end } } : {}) };
        }),
      })),
    };
  });
  return c.json(body);
});

/* ── Adding somebody who can actually sign in ──────────────────────
   ⚠ THIS ENDPOINT USED TO WRITE A ROW AND STOP. The person appeared on
   the People screen with a role and a property, walked to a terminal,
   and found a sign-in page that would never accept them — because no
   Firebase account existed and no password had ever been set. Filling
   the gap meant `npm run link-staff` in a terminal on the server after
   creating the account by hand in the console.

   The password is REQUIRED for somebody new, and that is the fix
   rather than a policy: an optional one would recreate the same hole
   for anybody who left the box empty, and they would find out at a
   terminal in front of a guest.

   A GM MAY USE THIS, for their own property. They pass `hotelCode` and
   `role`, the person is created and rostered in one act, and
   `app.require_hotel_admin` refuses a hotel they do not run. A group
   administrator too names the property and the role, since the owner's
   answer of 6 December: nobody is added to reach nothing.
   ═══════════════════════════════════════════════════════════════════ */
admin.post("/admin/staff", async (c) => {
  type Body = {
    email?: string; userId?: string; name?: string; isGroupAdmin?: boolean;
    password?: string; hotelCode?: string; role?: string;
  };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  /* A USER ID, OR AN EMAIL (the owner, 2 December; 287). With a user ID the
     email is optional and only kept on their record; without one, the email
     is how they sign in, as before. */
  const userId = input.userId?.trim().toLowerCase() || undefined;
  const email = input.email?.trim().toLowerCase() || undefined;
  const name = input.name?.trim();
  if (!userId && !email) {
    return c.json(refuse("Give them a user ID, or the email they will sign in with."), 409);
  }
  const badId = userId ? userIdProblem(userId) : null;
  if (badId) return c.json(refuse(badId), 409);
  if (email && !email.includes("@")) {
    return c.json(refuse("That email address is not a working one - it needs an @."), 409);
  }
  /* ⚠ A user ID's sign-in address typed as an email would adopt THAT person's
     account and set its password - 088's takeover by another door. Refused
     here by its shape; 287's may_claim_address refuses it in the database too. */
  if (isInternalAddress(email)) return c.json(refuse(INTERNAL_ADDRESS), 409);
  /* Audit 18 Dec, item 4: that ending is a service account's (335), which
     People never shows. Those are made by the database alone (333). */
  if (email?.endsWith("@service.invalid")) return c.json(refuse(INTERNAL_ADDRESS), 409);
  /* What Firebase knows them by. */
  const signInAddress = userId ? addressForUserId(userId) : email!;
  if (!name) return c.json(refuse("What is their name?"), 409);

  const password = input.password ?? "";
  if (!password) {
    return c.json(refuse(
      "Set them a password. Without one there is no way for them to sign "
      + "in, and they will find that out standing at a terminal."), 409);
  }
  const hotelCode = input.hotelCode?.trim().toUpperCase();
  const role = input.role?.trim();
  /* D27-243 (5.3): the length follows the role they are given. */
  const bad = passwordProblem(password, minPasswordFor(role ? [role] : [], input.isGroupAdmin === true));
  if (bad) return c.json(refuse(bad), 409);
  /* EVERYBODY IS ADDED AT A PROPERTY, IN A ROLE (the owner, 6 December) -
     the owner too: nobody is added to reach nothing. */
  if (!hotelCode) return c.json(refuse("Which property do they work at? Choose one."), 409);
  if (!role) return c.json(refuse("Which role at that property? Choose one."), 409);

  /* A group admin can reach every property's data. Minting one is a
     structural act, so it takes the key; an ordinary clerk does not. */
  const wantsAdmin = input.isGroupAdmin === true;
  const digest = keyDigest(c.req.header("x-provisioning-key"));
  if (wantsAdmin && !digest) {
    return c.json(refuse(
      "Making somebody a group administrator needs the provisioning key. " +
      "They would be able to reach every property.",
    ), 403);
  }

  /* An account this call made (never one it adopted), deleted if the
     transaction then fails (audit 9). */
  let made: string | null = null;
  try {
    const result = await withSession(c.get("subject"), async (client, session) => {
      /* D27-296: added at a test hotel - a tester, who works only in test hotels.
         (10) the owner and the group administrators add people to a test
         hotel: anybody else is refused before anything is read or written.
         By its code: a GM cannot read a test hotel's row to look it up. */
      const testHotel = await isTestHotelCodeIn(client, hotelCode);
      if (testHotel && !session.isGroupAdmin) return { ...refuse(TEST_PEOPLE), forbidden: true as const };
      const hotelId = await hotelFor(client, hotelCode);
      if (!hotelId) return refuse(`No property with code ${hotelCode}.`);
      /* A GM's route in. Raises for a hotel they do not run, and a
         group administrator passes it everywhere. */
      await client.query("select app.require_hotel_admin($1)", [hotelId]);

      const { rows: allowed } = await client.query<{ roles: string[] }>(
        "select app.grantable_roles($1) as roles", [hotelId]);
      if (!allowed[0]!.roles.includes(role)) {
        return refuse(
          adminRefusal(role, allowed[0]!.roles)
          ?? (allowed[0]!.roles.length === 0
            ? "You cannot give anybody a role at this property."
            : `You may give: ${allowed[0]!.roles.join(", ")}.`));
      }

      /* D24-28's other door: "adding" your own address with a property
         would set your own role there. Asked before Firebase is touched. */
      if (email) {
        const { rows: self } = await client.query<{ me: boolean }>(
          "select email = $2::citext as me from staff where id = $1",
          [session.staffId, email]);
        if (self[0]?.me) return refuse(OWN_ROLE);
      }

      if (wantsAdmin) {
        await client.query("select app.require_provisioning_key($1)", [digest]);
      }

      /* ⚠ WHOSE ADDRESS IS THIS — ASKED BEFORE FIREBASE IS TOUCHED (088).
         `ensureAccount` adopts an account that already exists and SETS
         ITS PASSWORD. Without this, a general manager "adding" the owner's
         own email took over the owner's login: every check above passed,
         Firebase changed the password, and the refusal at the staff row
         below came too late to undo it. Live 9–15 September; found by the
         security review. The database answers, because under the caller's
         own row policies a manager cannot even see the owner's row. */
      if (email) await client.query("select app.require_claimable_address($1)", [email]);

      /* A USER ID IS NEW OR REFUSED (287) - never adopted, never brought back.
         Asked of every person in the group (security definer), before Firebase
         is touched. An email given with it must be nobody's yet: that person
         is given a user ID from Edit on their card, not added again. */
      if (userId) {
        const { rows: taken } = await client.query<{ t: boolean }>(
          "select app.user_id_taken($1) as t", [userId]);
        if (taken[0]!.t) return refuse(takenUserId(userId));
        if (email) {
          const { rows: had } = await client.query(
            "select 1 from staff where email = $1::citext", [email]);
          if (had[0]) {
            return refuse(`${email} is already somebody here. To give them a user ID, `
              + "use Edit on their card.");
          }
        }
      }

      /* ⚠ D27-296: A TESTER IS NEVER MADE OUT OF SOMEBODY ELSE'S SIGN-IN.
         `ensureAccount` adopts an account and SETS ITS PASSWORD; a person
         already here keeps theirs, and is given a test hotel by Give access,
         which touches no account at all. Asked before Firebase is touched. */
      if (testHotel) {
        if (wantsAdmin) return refuse("A tester is never a group administrator.");
        const { rows: had } = email ? await client.query(
          "select 1 from staff where email = $1::citext", [email]) : { rows: [] };
        if (had[0]) {
          return refuse(
            `${email} already has a sign-in. To give them this test hotel as a second place, `
            + "use Give access: their password and their account stay as they are.");
        }
      }
      /* ⚠ SOMEBODY WHO SIGNS IN WITH A USER ID IS NOT ADDED AGAIN BY THEIR
         EMAIL (the audit of 2 December). Their account moved to the user ID's
         address, so the email is free in Firebase: `ensureAccount` would make
         a new account there and the update below would point their row at it -
         and their user ID would sign in as nobody. Asked before Firebase. */
      if (!userId && email) {
        const { rows: had } = await client.query<{ user_id: string | null }>(
          "select user_id from staff where email = $1::citext", [email]);
        if (had[0]?.user_id) return refuse(`${email} signs in with the user ID ${had[0].user_id}. Use their card.`);
      }

      /* ⚠ THE ACCOUNT FIRST, THE ROW SECOND. Firebase is not in the
         transaction — nothing can roll it back — so the order is chosen
         so the survivable failure is the one that happens.

         Account then row: a failed insert leaves a Firebase account
         with no staff row. An account this call MADE is deleted then
         (below, audit 9): a user ID's is never adopted, so a leftover one
         would block the ID - or be handed, by Edit > password, to whoever
         is given it next. An ADOPTED one is somebody's and is kept.

         Row then account: a failed account leaves exactly the defect
         this endpoint exists to fix — a person on the People screen
         who cannot sign in. */
      let account;
      try {
        /* A tester's account is made new, never adopted (D27-296), and so is a
           user ID's: an account already at its address belongs to nobody we
           know, and is not handed over with a new password (287). */
        account = await ensureAccount(signInAddress, name, password, { adopt: !testHotel && !userId });
        if (!account.existed) made = account.uid;
      } catch (e) {
        if (e instanceof AccountExists && userId) return refuse(takenUserId(userId));
        if (e instanceof AccountExists) {
          return refuse(
            `${email} already has a sign-in account, and a tester is never made by changing `
            + "its password. Use another address.");
        }
        if (!env.firebaseServiceAccount) return refuse(NO_SIGN_IN);
        throw e;
      }

      /* Somebody already here is brought back, because a person re-invited
         is the common case and an error there teaches an admin to avoid
         the screen (their property access is a separate act); anybody
         else is added.

         ⚠ NOT ONE `insert … on conflict do update … returning` (ADM-6).
         Both halves make Postgres check the row against staff's READ
         policies, and a brand-new person is nobody a GM or a hotel's
         Admin can read yet - rostered nowhere - so it failed with "new
         row violates row-level security", AFTER the account above was
         made. The address check above means an existing person is one
         the caller may manage, so the update sees them; the insert asks
         only the insert policy, with an id made here. */
      /* A user ID is always somebody new (asked above), so only an email
         brings somebody back. */
      const { rows: known } = userId ? { rows: [] as { id: string }[] } : await client.query<{ id: string }>(
        `update staff set full_name = $2, is_active = true, firebase_uid = $3,
                          long_password = $4, must_change_password = false
          where email = $1 returning id::text`,
        [email, name, account.uid, password.length >= MIN_MANAGER_PASSWORD]);
      const id = known[0]?.id ?? randomUUID();
      /* D23D-4: typed for them, so theirs to change at their first sign-in, as
         a later reset is (287). Somebody with an email only keeps it, as then. */
      const temporary = Boolean(userId);
      if (!known[0]) {
        await client.query(
          `insert into staff (id, email, user_id, full_name, is_group_admin, firebase_uid,
                              long_password, test_only, password_temporary)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [id, email ?? null, userId ?? null, name, wantsAdmin, account.uid,
           password.length >= MIN_MANAGER_PASSWORD, testHotel, temporary]);
      }

      await client.query(
        `insert into staff_hotels (staff_id, hotel_id, role)
         values ($1, $2, $3)
         on conflict (staff_id, hotel_id) do update set role = excluded.role`,
        [id, hotelId, role]);

      return {
        ok: true as const,
        id,
        email: email ?? null, userId: userId ?? null, name,
        existed: known.length > 0,
        /* Said plainly, because it changes what the manager tells them.
           An adopted account keeps whatever password it already had
           unless this call set one — and this call always sets one. */
        accountExisted: account.existed,
        temporary,
        testOnly: testHotel,
        hotelCode, role,
      };
    });
    /* ⚠ THE STATUS FOLLOWS THE ANSWER. This was a bare `c.json(result)`,
       so a refusal from inside the session — "No property with code
       PUN", "You may give: …" — went back as 200 OK carrying
       `ok: false`. The browser's helper reads the body and coped, which
       is why nobody noticed; anything reading the status code saw a
       success. Every other route in this file answers 409 - and 403 for
       somebody who may not add people to a test hotel at all (D27-296). */
    const { forbidden, ...answer } = result as typeof result & { forbidden?: true };
    return c.json(answer, "ok" in answer && answer.ok ? 200 : forbidden ? 403 : 409);
  } catch (error) {
    if (made) {
      const uid = made;
      await deleteAccount(uid).catch((e: unknown) =>
        console.error(`[admin] add failed, and the account it made (${uid}) was not deleted`, e));
    }
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

/* ── Setting somebody's password ───────────────────────────────────
   The owner's answer on 9 September: a manager resets anybody rostered
   at their own hotel, so a password forgotten on a Sunday does not
   stop somebody working.

   ⚠ WHO MAY DO IT IS THE DATABASE'S ANSWER. `app.may_set_password`
   holds for any caller — this route, a script, a later endpoint — and
   it refuses a property manager who aims at a group administrator,
   because resetting that password is how a gm becomes an owner of
   seven hotels. A check written here would protect this endpoint and
   nothing else.
   ═══════════════════════════════════════════════════════════════════ */
admin.post("/admin/staff/:id/password", async (c) => {
  type Body = { password?: string; current?: unknown };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const password = input.password ?? "";
  const current = typeof input.current === "string" && input.current.length <= 1024 ? input.current : "";
  if (!password) return c.json(refuse("What should it be?"), 409);

  const result = await withSession(c.get("subject"), async (client, session) => {
    const { rows } = await client.query<{
      email: string | null; user_id: string | null; full_name: string; uid: string | null;
      allowed: boolean; is_group_admin: boolean; roles: string[]; due: boolean; longer: boolean;
    }>(
      `select s.email::text, s.user_id, s.full_name, s.firebase_uid as uid,
              app.may_set_password(s.id) as allowed, s.is_group_admin,
              s.must_change_password or s.password_temporary as due, s.must_change_password as longer,
              array(select sh.role from staff_hotels sh where sh.staff_id = s.id) as roles
         from staff s where s.id = $1`,
      [c.req.param("id")]);
    if (!rows[0]) return refuse("No such person.");
    /* Audit 18 Dec, item 2: your own password needs a sign-in under 5
       minutes old, so whoever sits down at a desk left signed in cannot
       set it. When the server itself asks for a new one (PasswordDue), the
       box sends the current password and Firebase's yes to it is the proof
       (D18-9). Checked HERE, not by signing in again in the browser: that is a
       new sign-in, which would owe the two-step code before this could run. A
       test sign-in with no time (x-dev-sign-in unset) counts as recent: it
       cannot exist in production (env.ts). */
    const at = c.get("authTime") ?? 0;
    const recent = (env.allowDevAuth && at === 0) || Date.now() / 1000 - at <= 300;
    if (c.req.param("id") === session.staffId) {
      const { due, uid, user_id, email } = rows[0];
      /* No web key on this server: nothing can check it, so the sign-in's age decides. */
      if (due && current && uid && env.firebaseWebApiKey) {
        if (tooOften(`own-password:${session.staffId}`, 10)) return refuse(TOO_OFTEN);
        if (!(await passwordFits(user_id ? addressForUserId(user_id) : email!, uid, current))) {
          return refuse("That is not your current password, or it could not be checked. "
            + "Try again, or sign out and sign in again.");
        }
      } else if (!recent) {
        return refuse(due
          ? "Sign out, sign in again, and set it straight away."
          : "To change your own password, use Change my password in your account menu, "
            + "or sign out and sign in again first.");
      }
    }
    /* D27-243 (5.3): the length follows THEIR role, so it is asked here. Their
       own, while a longer one is due: 10 (ownMin). */
    const own = c.req.param("id") === session.staffId;
    const bad = passwordProblem(password,
      ownMin(rows[0].roles, rows[0].is_group_admin, own && rows[0].longer));
    if (bad) return refuse(bad);
    /* Whether it is long enough for a manager's role, and nothing more (D27-245). */
    /* 287: set by somebody else for a user-ID login, it is temporary - they
       set their own at their next sign-in (there is no email to send to). */
    const temporary = rows[0].user_id !== null && !own;
    /* D23D-3: Google ends every sign-in made with that account, so the website
       goes to the sign-in page. A sign-in with Google is another account (310)
       and carries on. */
    const signedOut = own && rows[0].uid === c.get("subject");
    const noteSet = (cl: typeof client) => cl.query("select app.note_password_set($1, $2, $3)",
      [c.req.param("id"), password.length >= MIN_MANAGER_PASSWORD, temporary]);
    if (!rows[0].allowed) {
      return refuse(
        "You can set a password for yourself, and for somebody who works only "
        + "at properties you manage, in a role you could give. Not for a group "
        + "administrator.");
    }

    /* ⚠ NO ACCOUNT YET IS THE ORDINARY CASE HERE, not an error. Anybody
       added before this endpoint existed has a staff row and no
       Firebase account at all, and this is exactly the screen somebody
       would use to fix that. `ensureAccount` creates or adopts, and the
       uid is written back — without that last step the account exists
       and resolves to nobody. */
    try {
      if (!rows[0].uid) {
        /* A user ID's account is made new, never adopted (287; audit 9): one
           already at its address is a leftover nobody here owns, and is not
           handed over with a new password. */
        const account = await ensureAccount(
          rows[0].user_id ? addressForUserId(rows[0].user_id) : rows[0].email!,
          rows[0].full_name, password, { adopt: !rows[0].user_id });
        await client.query("update staff set firebase_uid = $2 where id = $1",
          [c.req.param("id"), account.uid]);
        await noteSet(client);
        return { ok: true as const, linked: true, temporary, signedOut };
      }

      await setAccountPassword(rows[0].uid, password);
      await noteSet(client);
      return { ok: true as const, linked: false, temporary, signedOut };
    } catch (e) {
      if (e instanceof AccountExists && rows[0].user_id) return refuse(takenUserId(rows[0].user_id));
      if (!env.firebaseServiceAccount) return refuse(NO_SIGN_IN);
      throw e;
    }
  });

  /* From their next request, not the end of a sign-in's free minute. */
  if ("temporary" in result && result.temporary) askSignInsAgain();
  return c.json(result!, "ok" in result! && result!.ok ? 200 : 409);
});

/* ⚠ NO "EMAIL THEM A LINK" ENDPOINT, AND THAT IS A DECISION. One was
   written and removed the same afternoon: asked how a new person gets
   a password, the owner chose a typed one — "you type one, and can
   reset it later" — over the option that offered both. Half of a
   hotel's staff have no address they read, and this deployment has no
   mail server, so a link would have been an endpoint nobody called.
   Firebase's generatePasswordResetLink is the whole of it, the day it is
   asked for.
   ═══════════════════════════════════════════════════════════════════ */

/* ── Who may see which property ───────────────────────────────────── */

admin.post("/admin/staff/:id/access", async (c) => {
  type Body = { code?: string; role?: string };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);

  const code = input.code?.trim().toUpperCase();
  const role = input.role?.trim();
  if (!code) return c.json(refuse("Which property?"), 409);
  if (!role) return c.json(refuse("Which role at that property?"), 409);

  /* ⚠ THIS PASSED ANYTHING STRAIGHT THROUGH TO THE CHECK CONSTRAINT, and
     three of the roles the screen offered were not in it. Assigning
     Admin, Manager or Viewer returned

         500  "Something went wrong. Nothing was changed."

     which tells a person nothing and reads as the system being broken.
     078 gave the database and the interface one list; this asks it, so
     an unknown role is a sentence naming what IS allowed. */
  /* ⚠ THE LIST IS NOW PER HOTEL AND PER CALLER. `app.assignable_roles()`
     answers "what roles exist"; `app.grantable_roles(hotel)` answers
     "which of them may YOU hand out HERE", which is a different
     question the moment a general manager can roster their own staff.
     A gm gets everything except `owner` — see 084 for why. */
  try {
    const result = await withSession(c.get("subject"), async (client, session) => {
      /* D24-28: nobody changes their own role, as nobody switches their own
         access off (D24-19). Before anything is read or written. */
      if (c.req.param("id") === session.staffId) return refuse(OWN_ROLE);

      /* D27-296 (10): the owner and the group administrators give somebody a
         test hotel. It touches no sign-in account: their password stays. By
         its code: a GM cannot read a test hotel's row to look it up. */
      if (await isTestHotelCodeIn(client, code) && !session.isGroupAdmin) {
        return { ...refuse(TEST_PEOPLE), forbidden: true as const };
      }

      const hotelId = await hotelFor(client, code);
      if (!hotelId) return refuse(`No property with code ${code}.`);

      /* Raises for a hotel this caller does not run. A group
         administrator passes everywhere; the manager of Akkalkot does
         not pass in Pune, which `app.is_manager()` would have allowed
         because it has no hotel_id in it at all. */
      await client.query("select app.require_hotel_admin($1)", [hotelId]);

      /* ⚠ TWO DIFFERENT REFUSALS, and collapsing them into one sentence
         loses the half that helps. "wizard" is a typo; "owner" is a
         real role this caller may not hand out. Both used to answer
         "You may give: …", which reads to somebody who typed a typo as
         though the system had an opinion about their authority.

         078 exists because three roles the screen offered were not in
         the constraint, and assigning one answered "Something went
         wrong". The lesson was to name what IS allowed — and naming
         what was ASKED FOR is the other half of it. */
      const { rows: lists } = await client.query<{
        exists: string[]; allowed: string[];
      }>(
        `select app.assignable_roles() as exists,
                app.grantable_roles($1) as allowed`, [hotelId]);
      const { exists, allowed } = lists[0]!;

      if (!exists.includes(role)) {
        return refuse(
          `There is no "${role}" role. You may give: ${allowed.join(", ")}.`);
      }
      if (!allowed.includes(role)) {
        return refuse(
          adminRefusal(role, allowed)
          ?? (allowed.length === 0
            ? "You cannot give anybody a role at this property."
            : `"${role}" is not yours to give here. You may give: `
              + `${allowed.join(", ")}.`));
      }

      /* THIS ROW IS THE ISOLATION.

         `app.auth_hotel_ids()` reads staff_hotels, and every RLS policy
         on every scoped table is built on it. Writing here is what
         actually decides which property's data a person can see —
         the navigation and the route guard are the courtesy layer. */
      await client.query(
        `insert into staff_hotels (staff_id, hotel_id, role)
         values ($1, $2, $3)
         on conflict (staff_id, hotel_id) do update set role = excluded.role`,
        [c.req.param("id"), hotelId, role],
      );

      return { ok: true as const, code, role };
    });
    const { forbidden, ...answer } = result as typeof result & { forbidden?: true };
    return c.json(answer, "ok" in answer && answer.ok ? 200 : forbidden ? 403 : 409);
  } catch (error) {
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

admin.delete("/admin/staff/:id/access/:code", async (c) => {
  try {
    const result = await withSession(c.get("subject"), async (client, session) => {
      /* D24-19: nobody switches their own access off - a GM or a hotel's
         Admin who did would be locked out of the hotel they run. */
      if (c.req.param("id") === session.staffId) {
        return refuse(
          "You cannot take away your own access. Ask the owner or an "
          + "administrator to do it.");
      }

      const hotelId = await hotelFor(client, c.req.param("code"));
      if (!hotelId) return refuse("No such property.");

      /* Taking access away is scoped exactly as giving it is. A gate on
         one and not the other is a gate. */
      await client.query("select app.require_hotel_admin($1)", [hotelId]);

      /* A role the caller cannot give is not theirs to take away (133's
         row policy). Asked first, so the refusal says that - the delete
         matching no row used to answer "They did not have access". */
      const { rows: held } = await client.query<{ may: boolean }>(
        `select role = any (app.grantable_roles(hotel_id)) as may
           from staff_hotels where staff_id = $1 and hotel_id = $2`,
        [c.req.param("id"), hotelId],
      );
      if (!held[0]) return refuse("They did not have access to that property.");
      if (!held[0].may) {
        return refuse(
          "You may not remove their access: their role here is one you "
          + "cannot give. Ask the owner or an administrator to do it.");
      }

      const { rowCount } = await client.query(
        "delete from staff_hotels where staff_id = $1 and hotel_id = $2",
        [c.req.param("id"), hotelId],
      );
      if (!rowCount) return refuse("They did not have access to that property.");

      return { ok: true as const };
    });
    return c.json(result, "ok" in result && result.ok ? 200 : 409);
  } catch (error) {
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

/* A PERSON'S SHIFT AT A HOTEL (the owner, 4 December 2026, after Viman
   Nagar's drawer left open overnight): a start and an end, hotel time; an end
   before the start runs past midnight. Both null clears it. Set by whoever may
   edit that roster line - the same checks as taking it away, and 133's row
   policy - and never your own, as your own role is not yours to change. */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
admin.put("/admin/staff/:id/access/:code/shift", async (c) => {
  type Body = { start?: string | null; end?: string | null };
  const input = await c.req.json<Body>().catch(() => ({}) as Body);
  const start = input.start || null;
  const end = input.end || null;
  if ((start === null) !== (end === null)) {
    return c.json(refuse("A shift has a start and an end - give both, or clear both."), 409);
  }
  if (start !== null && (!HHMM.test(start) || !HHMM.test(end!))) {
    return c.json(refuse("A time is written HH:MM, for example 21:00."), 409);
  }
  if (start !== null && start === end) {
    return c.json(refuse("A shift ends at a different time from when it starts."), 409);
  }
  try {
    const result = await withSession(c.get("subject"), async (client, session) => {
      if (c.req.param("id") === session.staffId) {
        return refuse("You cannot change your own shift. Ask the owner or your manager to do it.");
      }
      const hotelId = await hotelFor(client, c.req.param("code"));
      if (!hotelId) return refuse("No such property.");
      await client.query("select app.require_hotel_admin($1)", [hotelId]);

      const { rows: held } = await client.query<{ may: boolean }>(
        `select role = any (app.grantable_roles(hotel_id)) as may
           from staff_hotels where staff_id = $1 and hotel_id = $2`,
        [c.req.param("id"), hotelId]);
      if (!held[0]) return refuse("They do not work at that property.");
      if (!held[0].may) {
        return refuse(
          "You may not change their shift: their role here is one you cannot give. "
          + "Ask the owner or an administrator to do it.");
      }
      await client.query(
        "update staff_hotels set shift_start = $3, shift_end = $4 where staff_id = $1 and hotel_id = $2",
        [c.req.param("id"), hotelId, start, end]);
      return { ok: true as const, start, end };
    });
    return c.json(result, "ok" in result && result.ok ? 200 : 409);
  } catch (error) {
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

admin.post("/admin/staff/:id/deactivate", async (c) => {
  try {
    const result = await withSession(c.get("subject"), async (client, session) => {
      /* Locking yourself out is not a thing the system should help with,
         and on a single-admin deployment it is unrecoverable from the
         interface. */
      if (c.req.param("id") === session.staffId) {
        return refuse(
          "You cannot deactivate your own account. Somebody else with " +
          "administrator access has to do it.",
        );
      }

      /* A GM too, for somebody who works only at their hotels (D22-3). It
         was app.require_group_admin(), whose sentence a GM read on People:
         "Only a group administrator may provision a property." */
      const denied = await maySwitchPerson(client, c.req.param("id"));
      if (denied) return denied;

      /* Deactivated, never deleted. Their name is on folio postings,
         invoices and the audit log, and a deleted row makes every one
         of those unattributable. */
      const { rows } = await client.query<{ uid: string | null }>(
        "update staff set is_active = false where id = $1 and is_active returning firebase_uid as uid",
        [c.req.param("id")],
      );
      if (!rows[0]) return refuse("That account is already inactive.");

      return { ok: true as const, uid: rows[0].uid };
    });
    if (!("ok" in result && result.ok)) return c.json(result, 409);
    /* Their sign-in off too (D27-275), after the commit: the database first. */
    const warning = await switchSignIn(result.uid, false);
    return c.json(warning ? { ok: true as const, warning } : { ok: true as const });
  } catch (error) {
    const reason = reasonFor(error);
    if (reason) return c.json(refuse(reason), 403);
    throw error;
  }
});

/* ── The administrator's own dashboard ────────────────────────────── */

/**
 * Not the group dashboard.
 *
 * That one answers "how did the hotels trade" — occupancy, ADR, RevPAR.
 * This answers "who is using this system and what did they change",
 * which is a different question with a different audience, and the data
 * for it was already being written: 16 tables carry an audit trail with
 * an actor and a timestamp.
 */
admin.get("/admin/overview", async (c) => {
  const body = await withSession(c.get("subject"), async (client) => {
    const { rows: staff } = await client.query<{
      total: string; active: string; admins: string; unassigned: string;
    }>(
      `select count(*)::text as total,
              count(*) filter (where is_active)::text as active,
              count(*) filter (where is_group_admin)::text as admins,
              count(*) filter (
                where is_active and not is_group_admin
                  and not exists (select 1 from staff_hotels sh
                                   where sh.staff_id = staff.id)
              )::text as unassigned
         from staff`,
    );

    const { rows: hotels } = await client.query<{
      total: string; rooms: string;
    }>(
      `select count(*)::text as total,
              (select count(*) from rooms)::text as rooms
         from hotels`,
    );

    /* Fourteen days, by day. Enough to see a weekend, short enough that
       a quiet Tuesday is visible rather than averaged away. */
    const { rows: activity } = await client.query<{
      day: string; actions: string; people: string;
    }>(
      `select to_char(at::date,'YYYY-MM-DD') as day,
              count(*)::text as actions,
              count(distinct actor)::text as people
         from audit_log
        where at >= now() - interval '14 days'
        group by at::date
        order by at::date`,
    );

    const { rows: byTable } = await client.query<{
      table_name: string; action: string; n: string;
    }>(
      `select table_name, action, count(*)::text as n
         from audit_log
        where at >= now() - interval '30 days'
        group by table_name, action
        order by count(*) desc
        limit 12`,
    );

    /* Who did what, most recent first. The actor is joined rather than
       shown as a uuid: an audit trail nobody can read is a compliance
       artefact, not a tool. */
    const { rows: recent } = await client.query<{
      at: string; actor: string | null; table_name: string;
      action: string; hotel: string | null;
    }>(
      `select to_char(a.at at time zone coalesce(h.timezone, 'Asia/Kolkata'), 'DD Mon HH24:MI') as at,
              s.full_name as actor, a.table_name, a.action, h.code as hotel
         from audit_log a
         left join staff s on s.id = a.actor
         left join hotels h on h.id = a.hotel_id
        order by a.at desc
        limit 25`,
    );

    return {
      staff: {
        total: Number(staff[0]!.total),
        active: Number(staff[0]!.active),
        admins: Number(staff[0]!.admins),
        /* Somebody who can sign in and reach nothing. A real state, and
           one nobody notices without being told. */
        unassigned: Number(staff[0]!.unassigned),
      },
      properties: {
        total: Number(hotels[0]!.total),
        rooms: Number(hotels[0]!.rooms),
      },
      activity: activity.map((r) => ({
        day: r.day, actions: Number(r.actions), people: Number(r.people),
      })),
      byTable: byTable.map((r) => ({
        table: r.table_name, action: r.action, count: Number(r.n),
      })),
      recent: recent.map((r) => ({
        at: r.at,
        /* Null when a migration or the demo loader acted. Shown as a
           dash rather than invented as "System". */
        actor: r.actor,
        table: r.table_name,
        action: r.action,
        hotel: r.hotel,
      })),
    };
  });
  return c.json(body);
});
