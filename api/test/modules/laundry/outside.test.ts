import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { app } from "../../../src/server.ts";
import { closePool } from "../../../src/db.ts";
import { differencesOf, expectedPaise, LINEN_ROLES } from "../../../src/modules/laundry/outside.ts";

/* ══════════════════════════════════════════════════════════════════
   LINEN TO AN OUTSIDE LAUNDRY AND BACK (release 44, migration 325)

   Each rule is a refusal, and a refusal is not a guard until it has refused:
     WHO MAY: housekeeping and its managers; reception is refused.
     A BLANK OR ZERO RATE is refused - on the list and on a bill.
     NOTHING COMES BACK THAT WAS NOT SENT: more than is out is refused.
     A SHORT ITEM STAYS PENDING, until it is closed short with a reason.
     A RECEIPT IS BILLED ONCE.
     THE BILL IS COMPARED, and the differences come back in words.
     MONEY IS PAISE, exact.
   Made through the API at a property this file provisions and removes.
   ══════════════════════════════════════════════════════════════════ */

let ownerId: string, housekeeperId: string, deskId: string, hotelId: string;
const CODE = `OL${String(process.pid).slice(-1)}${String(process.pid).slice(-2, -1)}`;
const items: Record<string, string> = {};

const admin = async () =>
  new (await import("pg")).default.Pool({
    connectionString: process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato",
  });

const as = (who: string, path: string, init?: RequestInit) =>
  app.request(`/api/hotels/${CODE}/laundry/outside${path}`, {
    ...init, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
  });
const get = (path: string, who = ownerId) => as(who, path);
const post = (path: string, body: unknown, who = ownerId) =>
  as(who, path, { method: "POST", body: JSON.stringify(body) });
const json = async <T = any>(r: Response) => (await r.json()) as T;

let laundryId: string;

beforeAll(async () => {
  const db = await admin();
  ownerId = (await db.query("select id from staff where email = 'owner@fidato.in'")).rows[0].id;
  await db.query("select set_config('app.user_id', $1, false)", [ownerId]);
  hotelId = (await db.query("select app.provision_property_unchecked($1,'Linen Test','Nowhere') as id", [CODE])).rows[0].id;
  await db.query(`insert into hotel_modules (hotel_id, module, is_enabled) values ($1,'laundry',true)
                  on conflict (hotel_id, module) do update set is_enabled = true`, [hotelId]);
  for (const [email, role] of [[`ol-hk-${process.pid}@fidato.in`, "housekeeping"], [`ol-desk-${process.pid}@fidato.in`, "front_desk"]] as const) {
    const id = (await db.query(
      "insert into staff (email, full_name) values ($1, $2) on conflict (email) do update set is_active = true returning id",
      [email, role])).rows[0].id;
    await db.query("delete from staff_hotels where staff_id = $1", [id]);
    await db.query("insert into staff_hotels (staff_id, hotel_id, role) values ($1,$2,$3)", [id, hotelId, role]);
    if (role === "housekeeping") housekeeperId = id; else deskId = id;
  }
  for (const [name, category] of [["Bedsheet", "Housekeeping"], ["Towel", "Housekeeping"], ["Pillow cover", "Housekeeping"], ["Rice", "Kitchen"]] as const) {
    items[name] = (await db.query(
      "insert into stock_items (hotel_id, name, unit, category) values ($1,$2,'pcs',$3) returning id::text",
      [hotelId, name, category])).rows[0].id;
  }
  await db.end();

  const made = await json(await post("/laundries", { name: "Sparkle Dhobi", phone: "9876543210" }));
  laundryId = made.data.id;
});

afterAll(async () => {
  const db = await admin();
  await db.query("select set_config('app.user_id', $1, false)", [ownerId]);
  /* Children first: the store's items are referenced by the notes (no cascade on purpose). */
  for (const t of ["laundry_bill_lines", "laundry_short_lines", "laundry_back_lines", "laundry_back_notes", "laundry_bills",
                   "laundry_sent_lines", "laundry_sent_notes", "outside_laundry_rates", "outside_laundries"]) {
    await db.query(`delete from ${t} where hotel_id = $1`, [hotelId]);
  }
  await db.query("alter table hotels disable trigger hotels_no_delete");
  await db.query("delete from hotels where id = $1", [hotelId]);
  await db.query("alter table hotels enable trigger hotels_no_delete");
  await db.query("delete from staff where id in ($1, $2)", [housekeeperId, deskId]);
  await db.end();
  await closePool();
});

describe("who may", () => {
  it("lets housekeeping and the owner in, and refuses reception, in words", async () => {
    expect((await get("/laundries", housekeeperId)).status).toBe(200);
    expect((await get("/laundries", ownerId)).status).toBe(200);
    const r = await get("/laundries", deskId);
    expect(r.status).toBe(403);
    expect((await json(r)).reason).toMatch(/housekeeping, the hotel manager/i);
    const w = await post("/sent", { laundryId, lines: [{ itemId: items["Towel"], quantity: 1 }] }, deskId);
    expect(w.status).toBe(403);
  });

  it("names the same roles the menu does", () => {
    expect([...LINEN_ROLES]).toEqual(["owner", "admin", "gm", "hotel_manager", "housekeeping"]);
  });

  it("is off where the property runs no laundry", async () => {
    const db = await admin();
    await db.query("update hotel_modules set is_enabled = false where hotel_id = $1 and module = 'laundry'", [hotelId]);
    const r = await get("/laundries");
    await db.query("update hotel_modules set is_enabled = true where hotel_id = $1 and module = 'laundry'", [hotelId]);
    await db.end();
    expect(r.status).toBe(403);
    expect((await json(r)).reason).toMatch(/does not run a laundry/i);
  });
});

describe("laundries and rates", () => {
  it("offers the store's housekeeping items, not the kitchen's", async () => {
    const out = await json(await get("/laundries"));
    expect(out.items.map((i: { name: string }) => i.name).sort()).toEqual(["Bedsheet", "Pillow cover", "Towel"]);
  });

  it("refuses a blank, zero, fractional-paise or text rate; keeps an exact one", async () => {
    for (const bad of [null, undefined, 0, -5, 12.5, "12"]) {
      const r = await post(`/laundries/${laundryId}/rates`, { itemId: items["Bedsheet"], ratePaise: bad });
      expect(r.status, String(bad)).toBe(409);
      expect((await json(r)).reason).toMatch(/blank or zero rate is not a rate/i);
    }
    expect((await post(`/laundries/${laundryId}/rates`, { itemId: items["Bedsheet"], ratePaise: 2000 })).status).toBe(200);
    expect((await post(`/laundries/${laundryId}/rates`, { itemId: items["Bedsheet"], ratePaise: 2050 })).status).toBe(200);
    expect((await post(`/laundries/${laundryId}/rates`, { itemId: items["Towel"], ratePaise: 1000 })).status).toBe(200);
    const l = (await json(await get("/laundries"))).laundries[0];
    expect(l.rates.find((r: { itemName: string }) => r.itemName === "Bedsheet").ratePaise).toBe(2050);
  });

  it("refuses the same laundry name twice", async () => {
    expect((await post("/laundries", { name: "sparkle dhobi" })).status).toBe(409);
    expect((await post("/laundries", { name: "  " })).status).toBe(409);
  });
});

describe("sent, back and pending", () => {
  let noteId: string; let sheetLine: string; let towelLine: string;

  it("refuses an empty note, a repeated item, a zero count and an item of nobody's", async () => {
    const t = items["Towel"];
    expect((await post("/sent", { laundryId, lines: [] })).status).toBe(409);
    expect((await post("/sent", { laundryId, lines: [{ itemId: t, quantity: 1 }, { itemId: t, quantity: 2 }] })).status).toBe(409);
    expect((await post("/sent", { laundryId, lines: [{ itemId: t, quantity: 0 }] })).status).toBe(409);
    expect((await post("/sent", { laundryId, lines: [{ itemId: "00000000-0000-0000-0000-000000000000", quantity: 1 }] })).status).toBe(409);
  });

  it("numbers notes in order and keeps their lines", async () => {
    const a = await json(await post("/sent", { laundryId, notes: "Floor 2", lines: [
      { itemId: items["Bedsheet"], quantity: 10 }, { itemId: items["Towel"], quantity: 6 }] }));
    expect(a.data.number).toBe("LS-0001");
    noteId = a.data.id;
    const b = await json(await post("/sent", { laundryId, lines: [{ itemId: items["Pillow cover"], quantity: 4 }] }));
    expect(b.data.number).toBe("LS-0002");
    const note = (await json(await get(`/sent/${noteId}`))).data;
    expect(note.sent).toBe(16);
    sheetLine = note.lines.find((l: { itemName: string }) => l.itemName === "Bedsheet").id;
    towelLine = note.lines.find((l: { itemName: string }) => l.itemName === "Towel").id;
  });

  it("refuses more back than is out, in words, and writes nothing", async () => {
    const r = await post(`/sent/${noteId}/back`, { lines: [{ lineId: towelLine, quantity: 2 }, { lineId: sheetLine, quantity: 11 }] });
    expect(r.status).toBe(409);
    expect((await json(r)).reason).toMatch(/Bedsheet: 11 came back but only 10 are still out/);
    expect((await json(await get(`/sent/${noteId}`))).data.receipts).toHaveLength(0);
  });

  it("keeps a short receipt, and the short items stay pending", async () => {
    const r = await json(await post(`/sent/${noteId}/back`, { lines: [{ lineId: sheetLine, quantity: 8 }, { lineId: towelLine, quantity: 6 }] }));
    expect(r.data.number).toBe("LB-0001");
    expect(r.data.pending).toBe(2);
    const note = (await json(await get(`/sent/${noteId}`))).data;
    expect(note.lines.find((l: { itemName: string }) => l.itemName === "Bedsheet").pending).toBe(2);
    const pending = await json(await get("/pending"));
    expect(pending.rows.map((p: { itemName: string; pending: number }) => [p.itemName, p.pending]))
      .toEqual(expect.arrayContaining([["Bedsheet", 2], ["Pillow cover", 4]]));
    expect(pending.rows.some((p: { itemName: string }) => p.itemName === "Towel")).toBe(false);
  });

  it("closes short what will not come back: how many and why, who and when; then it is not pending", async () => {
    const short = (body: unknown, who = housekeeperId) => post(`/sent/${noteId}/short`, body, who);
    const noWhy = await short({ lineId: sheetLine, quantity: 2, reason: "  " });
    expect(noWhy.status).toBe(409);
    expect((await json(noWhy)).reason).toMatch(/Say why/);
    const tooMany = await short({ lineId: sheetLine, quantity: 3, reason: "Lost" });
    expect(tooMany.status).toBe(409);
    expect((await json(tooMany)).reason).toMatch(/Bedsheet: only 2 are still out/);
    expect((await short({ lineId: sheetLine, quantity: 2, reason: "Lost" }, deskId)).status).toBe(403);

    expect((await short({ lineId: sheetLine, quantity: 2, reason: "Lost at the laundry" })).status).toBe(200);
    const note = (await json(await get(`/sent/${noteId}`))).data;
    const sheet = note.lines.find((l: { itemName: string }) => l.itemName === "Bedsheet");
    expect([sheet.back, sheet.short, sheet.pending]).toEqual([8, 2, 0]);
    expect(note.pending).toBe(0);
    expect(note.shorts).toEqual([expect.objectContaining({
      itemName: "Bedsheet", quantity: 2, reason: "Lost at the laundry", by: "housekeeping" })]);
    expect(note.shorts[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const pending = await json(await get("/pending"));
    expect(pending.rows.some((p: { itemName: string }) => p.itemName === "Bedsheet")).toBe(false);
    /* Nothing comes back that was closed short, and nothing is closed twice. */
    expect((await post(`/sent/${noteId}/back`, { lines: [{ lineId: sheetLine, quantity: 1 }] })).status).toBe(409);
    expect((await short({ lineId: sheetLine, quantity: 1, reason: "Again" })).status).toBe(409);
  });

  it("will not cancel a note with linen back, but cancels one with none", async () => {
    expect((await post(`/sent/${noteId}/cancel`, {})).status).toBe(409);
    const list = (await json(await get("/sent"))).notes;
    const second = list.find((n: { number: string }) => n.number === "LS-0002");
    expect((await post(`/sent/${second.id}/cancel`, {})).status).toBe(200);
    expect((await post(`/sent/${second.id}/back`, { lines: [{ lineId: "x", quantity: 1 }] })).status).toBe(409);
    const pending = await json(await get("/pending"));
    expect(pending.rows.some((p: { itemName: string }) => p.itemName === "Pillow cover")).toBe(false);
  });

  it("refuses an inactive laundry for a new note, and bad dates for the report", async () => {
    const other = (await json(await post("/laundries", { name: "Retired Wash" }))).data.id;
    await post(`/laundries/${other}`, { isActive: false });
    expect((await post("/sent", { laundryId: other, lines: [{ itemId: items["Towel"], quantity: 1 }] })).status).toBe(409);
    expect((await get("/report?from=2026-12-10&to=2026-12-01")).status).toBe(409);
    expect((await get("/report?from=x&to=y")).status).toBe(409);
  });

  it("reports sent, back and billed over a From-To", async () => {
    const day = (await json(await get("/sent"))).businessDate as string;
    const rep = await json(await get(`/report?from=${day}&to=${day}`));
    const sheet = rep.rows.find((r: { itemName: string }) => r.itemName === "Bedsheet");
    expect([sheet.sent, sheet.back]).toEqual([10, 8]);
    expect(rep.totals.sent).toBe(16);
    const empty = await json(await get("/report?from=2000-01-01&to=2000-01-02"));
    expect(empty.rows).toHaveLength(0);
  });
});

describe("the laundry's bill", () => {
  let receiptId: string;

  it("lists the receipts no bill has taken, with the agreed rates", async () => {
    const u = await json(await get(`/unbilled?laundryId=${laundryId}`));
    expect(u.receipts).toHaveLength(1);
    receiptId = u.receipts[0].id;
    expect(u.rates.find((r: { itemId: string }) => r.itemId === items["Bedsheet"]).ratePaise).toBe(2050);
  });

  it("refuses a blank or zero billed rate, a count of nothing, and no receipt", async () => {
    const ok = { laundryId, billNumber: "B-77", billDate: "2026-12-11", receiptIds: [receiptId] };
    for (const rate of [undefined, 0, 12.5]) {
      const r = await post("/bills", { ...ok, lines: [{ itemId: items["Bedsheet"], qtyBilled: 8, ratePaise: rate }] });
      expect(r.status).toBe(409);
      expect((await json(r)).reason).toMatch(/blank or zero rate/i);
    }
    expect((await post("/bills", { ...ok, lines: [{ itemId: items["Bedsheet"], qtyBilled: 0, ratePaise: 2050 }] })).status).toBe(409);
    expect((await post("/bills", { ...ok, receiptIds: [], lines: [{ itemId: items["Bedsheet"], qtyBilled: 8, ratePaise: 2050 }] })).status).toBe(409);
  });

  it("keeps a bill and says every difference in words, in exact paise", async () => {
    /* Came back: 8 bedsheets (agreed 20.50), 6 towels (agreed 10.00).
       The laundry billed: 9 bedsheets at 22.00, and a pillow cover that never
       went; and left the towels off. */
    const r = await json(await post("/bills", {
      laundryId, billNumber: "B-77", billDate: "2026-12-11", receiptIds: [receiptId],
      lines: [
        { itemId: items["Bedsheet"], qtyBilled: 9, ratePaise: 2200 },
        { itemId: items["Pillow cover"], qtyBilled: 3, ratePaise: 500 },
      ] }));
    expect(r.ok).toBe(true);
    const bill = (await json(await get(`/bills/${r.data.id}`))).data;
    expect(bill.billedPaise).toBe(9 * 2200 + 3 * 500);                // 21,300 paise
    expect(bill.expectedPaise).toBeNull();                              // no rate agreed for a pillow cover
    const said = bill.differences.join("\n");
    expect(said).toMatch(/Bedsheet: billed for 9, but 8 came back - 1 more than came back/);
    expect(said).toMatch(/Bedsheet: billed at ₹22\.00 a piece, agreed ₹20\.50 - ₹1\.50 more a piece/);
    expect(said).toMatch(/Pillow cover: billed for 3, but none came back/);
    expect(said).toMatch(/Pillow cover: no rate was agreed/);
    expect(said).toMatch(/Towel: 6 came back and it is not on the bill/);
  });

  it("will not take a receipt twice", async () => {
    const again = await post("/bills", {
      laundryId, billNumber: "B-78", billDate: "2026-12-11", receiptIds: [receiptId],
      lines: [{ itemId: items["Bedsheet"], qtyBilled: 8, ratePaise: 2050 }] });
    expect(again.status).toBe(409);
    expect((await json(again)).reason).toMatch(/already on a bill/i);
    expect((await json(await get(`/unbilled?laundryId=${laundryId}`))).receipts).toHaveLength(0);
  });

  it("puts the billed amount into the report, exactly", async () => {
    const rep = await json(await get("/report?from=2026-12-11&to=2026-12-11"));
    expect(rep.totals.billedPaise).toBe(21300);
    expect(rep.rows.find((r: { itemName: string }) => r.itemName === "Bedsheet").billedPaise).toBe(19800);
  });
});

describe("the wording, without a database", () => {
  it("says a clean bill has no differences, and a short one how much", () => {
    const line = { itemName: "Towel", qtyBilled: 5, ratePaise: 1000, agreedRatePaise: 1000, qtyCameBack: 5 };
    expect(differencesOf([line], [])).toEqual([]);
    expect(expectedPaise([line])).toEqual({ paise: 5000, complete: true });
    expect(differencesOf([{ ...line, qtyBilled: 4 }], [])[0]).toMatch(/5 came back but 4 billed - 1 not on the bill/);
    expect(differencesOf([{ ...line, ratePaise: 900 }], [])[0]).toMatch(/₹9\.00 a piece, agreed ₹10\.00 - ₹1\.00 less a piece/);
    expect(expectedPaise([{ ...line, agreedRatePaise: null }]).complete).toBe(false);
  });
});
