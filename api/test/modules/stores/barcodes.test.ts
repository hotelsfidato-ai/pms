import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";

/* ══════════════════════════════════════════════════════════════════
   BARCODES ON STORE ITEMS (migration 305, the owner, 6 December)

   One code names one item at a property; another property may use the same
   code. Adding or taking one off is changing an item: `edit`. The Store's
   list carries each item's codes, and only this hotel's.
   ══════════════════════════════════════════════════════════════════ */

const SUPER =
  process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

const TAG = "BARCODE";
const CODE = `8901${Date.now()}`;
let keeper = "";
let kitchen = "";

const call = (hotel: string, who: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/hotels/${hotel}/stores${path}`, {
    method,
    headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response, status: number) => {
  expect(res.status, await res.clone().text()).toBe(status);
  return res.json() as Promise<Record<string, unknown>>;
};
const newItem = async (hotel: string, name: string) =>
  (await json(await call(hotel, keeper, "POST", "/items", { name: `${TAG} ${name} ${Date.now()}`, unit: "kg" }), 200))
    .id as string;
type Item = { id: string; barcodes: { code: string; addedBy: string | null; addedAt: string }[] };
const listed = async (hotel: string) =>
  ((await json(await call(hotel, keeper, "GET", ""), 200)).items as Item[]);

beforeAll(async () => {
  const person = async (email: string, role: string, hotels: string[]) => {
    const [s] = await sql(
      `insert into staff (email, full_name) values ($1, $2)
       on conflict (email) do update set is_active = true returning id::text`, [email, `${TAG} ${role}`]);
    await sql(
      `insert into staff_hotels (staff_id, hotel_id, role) select $1, id, $2 from hotels where code = any($3)
       on conflict (staff_id, hotel_id) do update set role = excluded.role`, [s.id, role, hotels]);
    return s.id as string;
  };
  keeper = await person("barcode-keeper@fidato.in", "stores", ["5EL", "AGR"]);
  kitchen = await person("barcode-kitchen@fidato.in", "kitchen_manager", ["5EL"]);
});

afterAll(async () => {
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [[keeper, kitchen]]);
  await closePool();
});

describe("barcodes on store items (305)", () => {
  it("the store keeper adds one; the list shows it with who added it; a second item cannot take it", async () => {
    const rice = await newItem("5EL", "rice");
    const dal = await newItem("5EL", "dal");
    await json(await call("5EL", keeper, "POST", `/items/${rice}/barcodes`, { code: CODE }), 200);

    const r = (await listed("5EL")).find((i) => i.id === rice)!;
    expect(r.barcodes.map((b) => [b.code, b.addedBy])).toEqual([[CODE, `${TAG} stores`]]);
    expect(r.barcodes[0]!.addedAt).toBeTruthy();

    const again = await json(await call("5EL", keeper, "POST", `/items/${dal}/barcodes`, { code: CODE }), 409);
    expect(again.reason).toMatch(/^That barcode is already on BARCODE rice/);
    expect((await listed("5EL")).find((i) => i.id === dal)!.barcodes).toEqual([]);
  });

  it("a code is this hotel's: another hotel's list does not carry it, and that hotel may use it too", async () => {
    expect((await listed("AGR")).some((i) => i.barcodes.some((b) => b.code === CODE))).toBe(false);
    const theirs = await newItem("AGR", "rice");
    await json(await call("AGR", keeper, "POST", `/items/${theirs}/barcodes`, { code: CODE }), 200);
    expect((await listed("5EL")).filter((i) => i.barcodes.some((b) => b.code === CODE))).toHaveLength(1);
  });

  it("refuses an item of another hotel, a code with a space or of marks alone, and a kitchen manager", async () => {
    const theirs = await newItem("AGR", "salt");
    expect((await json(await call("5EL", keeper, "POST", `/items/${theirs}/barcodes`, { code: "111" }), 409)).reason)
      .toBe("No such item in this store.");
    const mine = await newItem("5EL", "salt");
    for (const code of ["12 34", "..", "-/."]) {
      expect((await json(await call("5EL", keeper, "POST", `/items/${mine}/barcodes`, { code }), 409)).reason, code)
        .toBe('A barcode is the digits, letters, "-", "/" and "." the scanner reads, up to 64.');
    }
    expect((await call("5EL", kitchen, "POST", `/items/${mine}/barcodes`, { code: "222" })).status).toBe(403);
    expect((await call("5EL", kitchen, "DELETE", `/items/${mine}/barcodes/222`)).status).toBe(403);
  });

  it("⚠ takes Code 128's \"-\", \"/\" and \".\" (D14-30 BC-1), and takes such a code off again", async () => {
    const flour = await newItem("5EL", "flour");
    const code = `AB-12/3.${Date.now()}`;
    await json(await call("5EL", keeper, "POST", `/items/${flour}/barcodes`, { code }), 200);
    expect((await listed("5EL")).find((i) => i.id === flour)!.barcodes.map((b) => b.code)).toEqual([code]);
    /* The web's removeBarcode sends the code encoded: a "/" stays one segment. */
    await json(await call("5EL", keeper, "DELETE", `/items/${flour}/barcodes/${encodeURIComponent(code)}`), 200);
    expect((await listed("5EL")).find((i) => i.id === flour)!.barcodes).toEqual([]);
  });

  it("takes one off, after which another item may have it", async () => {
    const oil = await newItem("5EL", "oil");
    const ghee = await newItem("5EL", "ghee");
    const code = `OIL${Date.now()}`;
    await json(await call("5EL", keeper, "POST", `/items/${oil}/barcodes`, { code }), 200);
    await json(await call("5EL", keeper, "DELETE", `/items/${oil}/barcodes/${code}`), 200);
    await json(await call("5EL", keeper, "DELETE", `/items/${oil}/barcodes/${code}`), 409);
    await json(await call("5EL", keeper, "POST", `/items/${ghee}/barcodes`, { code }), 200);
  });
});
