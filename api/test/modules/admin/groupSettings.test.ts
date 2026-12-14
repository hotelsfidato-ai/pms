import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { WRITE_RULES, whoMay } from "../../../src/roleGate.ts";

/* ══════════════════════════════════════════════════════════════════
   THE GROUP'S NAME AND LOGO (the owner's D27-53 and D27-65, 27 September)

   One setting for the whole group, printed on every bill: "by <group
   name>" under the property's name, and the logo. Changed by the owner,
   an administrator or the GM (the owner's answer, 27 September); read by
   everybody who prints a bill. A name of up to 80 characters; a logo that
   is a PNG or an SVG by its CONTENT, 200 KB at most, never an SVG that
   carries a script. Every refusal leaves what was there. The database's
   own guard, without this route in front of it, is
   db/tests/modules/admin.sql ("group settings").
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const TAG = "GROUPTEST";
const people: Record<"gm" | "desk" | "nowhere", string> = { gm: "", desk: "", nowhere: "" };

async function sql<T>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, values)).rows as T[]; } finally { await db.end(); }
}

const call = (who: string, method: string, body?: unknown, path = "/group/logo") =>
  app.request(`/api/hotels/5EL${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const upload = (who: string, bytes: Buffer) => call(who, "PUT", { data: bytes.toString("base64") });
const read = (who: string) => call(who, "GET", undefined, "/group");
const stored = async () => {
  const row = (await sql<{ logo_type: string | null; logo: Buffer | null }>(
    "select logo_type, logo from group_settings"))[0];
  return row?.logo ? { image_type: row.logo_type, image: row.logo } : null;
};
const storedName = async () =>
  (await sql<{ name: string | null }>("select name from group_settings"))[0]?.name ?? null;
const reason = async (res: Response) => ((await res.json()) as { reason: string }).reason;
/* The group's office details (D27-215) ride on the same read: none typed here. */
const OFFICE = { office: { address: null, phone: null, email: null, website: null, gstin: null, instagram: null } };

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("a tiny picture"),
]);
const SVG = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
  + '<rect width="10" height="10" fill="#FE611F"/></svg>\n');

beforeAll(async () => {
  await sql("delete from group_settings");
  for (const [who, role] of [["gm", "gm"], ["desk", "front_desk"], ["nowhere", null]] as const) {
    const [row] = await sql<{ id: string }>(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`,
      [`logo-${who}@fidato.in`, `${TAG} ${who}`]);
    people[who] = row!.id;
    await sql("delete from staff_hotels where staff_id = $1", [row!.id]);
    if (role) {
      await sql(
        "insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = '5EL'",
        [row!.id, role]);
    }
  }
});

afterAll(async () => {
  await sql("delete from group_settings");
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [Object.values(people)]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [Object.values(people)]);
  await closePool();
});

describe("the group's name and logo", () => {
  it("are changed by exactly the owner, an administrator and the GM (the owner, 27 September)", () => {
    for (const route of ["PUT /api/hotels/:code/group/name", "PUT /api/hotels/:code/group/logo",
                         "DELETE /api/hotels/:code/group/logo"]) {
      expect(whoMay(WRITE_RULES[route]!), route).toEqual(["owner", "admin", "gm"]);
    }
  });

  it("are none to begin with: a new copy prints the hotel's name alone", async () => {
    const res = await read(people.desk);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: null, logo: null, hotelLogo: null, stamp: null, ...OFFICE });
  });

  it("take the group's name from the GM, trimmed, and reception reads it", async () => {
    const res = await call(people.gm, "PUT", { name: "  Fidato Hotels " }, "/group/name");
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await storedName()).toBe("Fidato Hotels");
    expect(await (await read(people.desk)).json()).toEqual({ name: "Fidato Hotels", logo: null, hotelLogo: null, stamp: null, ...OFFICE });
  });

  it("refuse the name to reception, in the gate's words, and keep the one there", async () => {
    const res = await call(people.desk, "PUT", { name: "Somebody Else" }, "/group/name");
    expect(res.status).toBe(403);
    expect(await reason(res)).toBe(
      "Changing the group's name is for the owner, an administrator or the general manager. "
      + "Ask one of them.");
    expect(await storedName()).toBe("Fidato Hotels");
  });

  it("refuse a name over 80 characters, and keep the one there", async () => {
    const res = await call(people.gm, "PUT", { name: "x".repeat(81) }, "/group/name");
    expect(res.status).toBe(409);
    expect(await reason(res)).toBe("The group's name is 81 characters. The most is 80.");
    expect(await storedName()).toBe("Fidato Hotels");
  });

  it("is refused to reception, in the gate's words, and nothing is written", async () => {
    const res = await upload(people.desk, PNG);
    expect(res.status).toBe(403);
    expect(await reason(res)).toBe(
      "Changing the group's logo is for the owner, an administrator or the general manager. "
      + "Ask one of them.");
    expect(await stored()).toBeNull();
  });

  it("is refused to somebody rostered nowhere, as no such property, and nothing is written", async () => {
    expect((await upload(people.nowhere, PNG)).status).toBe(404);
    expect((await read(people.nowhere)).status).toBe(404);
    expect(await stored()).toBeNull();
  });

  it("takes a PNG from the GM, and reception reads it back as it was sent", async () => {
    const res = await upload(people.gm, PNG);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await stored()).toEqual({ image_type: "image/png", image: PNG });
    expect(await (await read(people.desk)).json())
      .toEqual({ name: "Fidato Hotels", logo: { type: "image/png", data: PNG.toString("base64") }, hotelLogo: null, stamp: null, ...OFFICE });
  });

  it.each([
    ["a text file", Buffer.from("just some words, not a picture")],
    ["a JPEG", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])],
    ["a web page", Buffer.from("<html><body><svg></svg></body></html>")],
    ["nothing at all", Buffer.alloc(0)],
  ])("refuses %s, whatever it was called, and keeps the logo there", async (_, bytes) => {
    const res = await upload(people.gm, bytes);
    expect(res.status).toBe(409);
    expect(await reason(res)).toMatch(/^(The logo must be a PNG or an SVG picture\.|No file was sent\.)$/);
    expect((await stored())?.image).toEqual(PNG);
  });

  it("answers at once for a file of many comments and no picture (it held the API for minutes)", async () => {
    const began = Date.now();
    const res = await upload(people.gm, Buffer.from("<!---->".repeat(40) + "x"));
    expect(res.status).toBe(409);
    expect(Date.now() - began).toBeLessThan(2000);
    expect((await stored())?.image).toEqual(PNG);
  });

  it("refuses a file over 200 KB, and keeps the logo there", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(200 * 1024)]);
    const res = await upload(people.gm, big);
    expect(res.status).toBe(409);
    expect(await reason(res)).toBe("The logo is 201 KB. The most is 200 KB.");
    expect((await stored())?.image).toEqual(PNG);
  });

  it.each([
    ["a script", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ["an event handler", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'],
    ["an embedded page", '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><p>x</p></foreignObject></svg>'],
    ["a javascript link", '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>'],
    ["an entity", '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>'],
    /* SEC-25 */
    ["an encoded javascript link", '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)"><rect/></a></svg>'],
    ["a link out of the picture", '<svg xmlns="http://www.w3.org/2000/svg"><a xlink:href=\'https://x.test\'><rect/></a></svg>'],
    /* A picture inside it may be PNG, JPEG, GIF or WebP data - never an SVG or a page (D27-400). */
    ["an SVG inside it", '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,PHN2Zz4="/></svg>'],
    ["a page inside it", '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:text/html;base64,PGI+"/></svg>'],
  ])("refuses an SVG carrying %s, and keeps the logo there", async (_, text) => {
    const res = await upload(people.gm, Buffer.from(text));
    expect(res.status).toBe(409);
    expect((await stored())?.image).toEqual(PNG);
  });

  it("takes an SVG with a PNG inside it, as Canva and Illustrator export one (D27-400)", async () => {
    const withPhoto = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,iVBORw0KGgo="/></svg>');
    const res = await upload(people.gm, withPhoto);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await stored()).toEqual({ image_type: "image/svg+xml", image: withPhoto });
  });

  it("takes an SVG, known by its content, in place of the PNG", async () => {
    const res = await upload(people.gm, SVG);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await stored()).toEqual({ image_type: "image/svg+xml", image: SVG });
  });

  it("is not removed by reception", async () => {
    expect((await call(people.desk, "DELETE")).status).toBe(403);
    expect((await stored())?.image).toEqual(SVG);
  });

  it("is removed by the GM, and the name stays", async () => {
    expect((await call(people.gm, "DELETE")).status).toBe(200);
    expect(await stored()).toBeNull();
    expect(await (await read(people.desk)).json()).toEqual({ name: "Fidato Hotels", logo: null, hotelLogo: null, stamp: null, ...OFFICE });
  });

  it("clears the name with a blank: bills print the hotel's name alone", async () => {
    expect((await call(people.gm, "PUT", { name: " " }, "/group/name")).status).toBe(200);
    expect(await storedName()).toBeNull();
  });
});
