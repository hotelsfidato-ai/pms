import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   THE SUPPLIER'S BILL ON A DELIVERY (the owner, 5 December)

   Whoever may receive attaches a photo of the bill to the delivery; whoever
   sees the Store opens it; a role that sees the Store but may not receive
   (the chef) is refused and leaves nothing behind.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const TAG = "BILLPHOTO";
let keeper = "";
let chef = "";
let receipt = "";

/* The smallest PNG there is: a 1x1 pixel. */
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const attach = (who: string) => {
  const form = new FormData();
  form.set("file", new File([png], "bill.png", { type: "image/png" }));
  return app.request(`/api/hotels/5EL/stores/deliveries/${receipt}/photo`, {
    method: "POST", headers: { "x-dev-staff-id": who }, body: form });
};
const photos = async () => (await sql(
  "select count(*)::int as n from attachments where subject_table = 'stock_movements' and subject_id = lpad(to_hex($1::bigint), 32, '0')::uuid",
  [receipt]))[0].n as number;

beforeAll(async () => {
  const person = async (email: string, role: string) => {
    const [s] = await sql(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [email, `${TAG} ${role}`]);
    await sql(
      `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = '5EL'
       on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s.id, role]);
    return s.id as string;
  };
  keeper = await person("billphoto-keeper@fidato.in", "stores");
  chef = await person("billphoto-chef@fidato.in", "chef");

  const call = (path: string, body: unknown) => app.request(`/api/hotels/5EL/stores${path}`, {
    method: "POST", headers: { "x-dev-staff-id": keeper, "content-type": "application/json" },
    body: JSON.stringify(body) });
  const item = (await (await call("/items", { name: `${TAG} rice ${Date.now()}`, unit: "kg" })).json()) as { id: string };
  const [main] = await sql(
    "select l.id::text from locations l join hotels h on h.id = l.hotel_id where h.code = '5EL' and l.name = 'Main store'");
  const got = await call("/movements", { itemId: item.id, locationId: main.id, kind: "receipt", quantity: 5, unitCost: 80 });
  expect(got.status, await got.clone().text()).toBe(200);
  receipt = ((await got.json()) as { id: string }).id;
});

afterAll(async () => {
  await sql("delete from attachments where subject_table = 'stock_movements' and subject_id = lpad(to_hex($1::bigint), 32, '0')::uuid", [receipt]);
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [[keeper, chef]]);
  await closePool();
});

describe("a photo of the supplier's bill on a delivery", () => {
  it("the chef, who may not receive, is refused and nothing is kept", async () => {
    const res = await attach(chef);
    expect(res.status).toBe(403);
    expect(await photos()).toBe(0);
  });

  it("the Inventory Manager attaches it; the history says so; the chef opens it", async () => {
    const res = await attach(keeper);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await photos()).toBe(1);

    const [m] = await sql("select item_id::text from stock_movements where id = $1", [receipt]);
    const history = (await (await app.request(`/api/hotels/5EL/stores/items/${m.item_id}/movements`,
      { headers: { "x-dev-staff-id": keeper } })).json()) as { movements: { id: string; photo: boolean }[] };
    expect(history.movements.find((x) => x.id === receipt)?.photo).toBe(true);

    const back = await app.request(`/api/hotels/5EL/stores/deliveries/${receipt}/photo`,
      { headers: { "x-dev-staff-id": chef } });
    expect([back.status, back.headers.get("content-type")]).toEqual([200, "image/png"]);
  });
});
