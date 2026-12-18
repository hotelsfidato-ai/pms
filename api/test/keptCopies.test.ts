import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { app } from "../src/server.ts";
import { closePool, withUser } from "../src/db.ts";
import { keepCopy } from "../src/keptCopies.ts";
import { removeKept, put } from "../src/storage.ts";

/* ══════════════════════════════════════════════════════════════════
   THE COPY WE KEPT (the owner, 2 December; api/src/keptCopies.ts)

     · a tax invoice, and a credit note, each kept as a PDF when issued,
       against itself, with its sha256 - and read back through the
       attachments routes
     · never written over: the original's copy is untouched by its credit
       note; the same bytes are not kept twice
     · never in the way: a copy that cannot be drawn leaves the issue alone
     · the owner's full reset takes the rows (its steps) and the files
   ══════════════════════════════════════════════════════════════════ */

const STORE_DIR = vi.hoisted(() => {
  const dir = `${process.env["TEMP"] ?? process.env["TMPDIR"] ?? "/tmp"}/fidato-kept-test-${process.pid}`;
  process.env["UPLOAD_DIR"] = dir;
  return dir;
});

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Pool({ connectionString: SUPER });
  try { return await db.query(text, params); } finally { await db.end(); }
};

let ownerId: string;
let hotelId: string;
const call = (path: string, method = "GET", body?: unknown) =>
  app.request(`/api/hotels${path}`, {
    method,
    headers: { "x-dev-staff-id": ownerId, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const keptFor = async (table: string, id: string) => (await sql(
  `select id::text, filename, content_type, sha256, storage_key, storage_backend, uploaded_at
     from attachments where subject_table = $1 and subject_id = $2 order by uploaded_at`, [table, id])).rows;

beforeAll(async () => {
  ownerId = (await sql("select id::text as id from staff where email = 'owner@fidato.in'")).rows[0].id;
  hotelId = (await sql("select id::text as id from hotels where code = '5EL'")).rows[0].id;
});

afterAll(async () => {
  await closePool();
  rmSync(STORE_DIR, { recursive: true, force: true });
});

describe("a tax invoice and its credit note", () => {
  it("are each kept once as issued, read back as they were, and never written over", async () => {
    const { rows: [stay] } = await sql(
      `select r.id::text from reservations r
         join folios f on f.reservation_id = r.id
         join folio_postings fp on fp.folio_id = f.id
        where r.hotel_id = $1 and fp.category not in ('payment', 'refund') and fp.tax_scheme = 'gst'
          and not exists (select 1 from invoices i where i.folio_id = f.id)
          and (select count(*) from folios o where o.reservation_id = r.id) = 1
        group by r.id having sum(fp.amount) > 0 limit 1`, [hotelId]);
    expect(stay, "an un-invoiced stay with charges in the demo").toBeTruthy();

    const issued = (await (await call(`/5EL/stays/${stay.id}/invoice`, "POST", {})).json()) as { ok: boolean; id: string; number: string };
    expect(issued.ok, JSON.stringify(issued)).toBe(true);

    const [copy, ...more] = await keptFor("invoices", issued.id);
    expect(more, "one copy").toEqual([]);
    expect(copy).toMatchObject({ content_type: "application/pdf", storage_backend: "disk" });
    expect(copy.filename).toMatch(/^Invoice-5EL-.*\.pdf$/);
    expect(copy.storage_key).toMatch(new RegExp(`^${hotelId}/kept/[0-9a-f-]{36}\\.pdf$`));
    const bytes = readFileSync(`${STORE_DIR}/${copy.storage_key}`);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(copy.sha256);

    /* Through the attachments routes, under the person's own sign-in. */
    const listed = (await (await call(`/5EL/attachments?table=invoices&id=${issued.id}`)).json()) as { files: { id: string }[] };
    expect(listed.files.map((f) => f.id)).toEqual([copy.id]);
    const served = await call(`/5EL/attachments/${copy.id}/file`);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await served.arrayBuffer()).equals(bytes)).toBe(true);

    /* The credit note is its own copy; the invoice's stays as it was. */
    const note = (await (await call(`/5EL/invoices/${issued.number}/credit-note`, "POST", { reason: "Kept-copy test" })).json()) as { ok: boolean; number: string };
    expect(note.ok, JSON.stringify(note)).toBe(true);
    const { rows: [noteRow] } = await sql("select id::text from invoices where number = $1", [note.number]);
    const [noteCopy] = await keptFor("invoices", noteRow.id);
    expect(noteCopy!.storage_key).not.toBe(copy.storage_key);
    expect(readFileSync(`${STORE_DIR}/${copy.storage_key}`).equals(bytes), "untouched").toBe(true);
    expect((await keptFor("invoices", issued.id)).map((r) => r.sha256)).toEqual([copy.sha256]);

    /* Audit 18 Dec, item 3: nobody attaches a file to an invoice through the
       shared route, and Save PDF serves the kept copy even if a newer file
       sits against the invoice (put there as the old route allowed). */
    const fake = Buffer.from(`%PDF-1.7\nnot the invoice ${Date.now()}\n`);
    const form = new FormData();
    form.set("table", "invoices");
    form.set("id", issued.id);
    form.set("file", new File([new Uint8Array(fake)], "swap.pdf", { type: "application/pdf" }));
    const refused = await app.request("/api/hotels/5EL/attachments",
      { method: "POST", headers: { "x-dev-staff-id": ownerId }, body: form });
    expect(refused.status).toBe(409);
    expect((await keptFor("invoices", issued.id)).length).toBe(1);
    const stored = await put(hotelId, "application/pdf", fake);
    await sql(
      `insert into attachments (hotel_id, subject_table, subject_id, filename, content_type,
         byte_size, sha256, storage_backend, storage_key, uploaded_by, uploaded_at)
       values ($1, 'invoices', $2, 'swap.pdf', 'application/pdf', $3, $4, 'disk', $5, $6, now() + interval '1 minute')`,
      [hotelId, issued.id, stored.byteSize, stored.sha256, stored.key, ownerId]);
    const saved = await call(`/5EL/invoice-pdf/${issued.number}`);
    expect(saved.status).toBe(200);
    expect(Buffer.from(await saved.arrayBuffer()).equals(bytes), "the kept copy, not the newer file").toBe(true);
    await sql("delete from attachments where storage_key = $1", [stored.key]);
  });
});

describe("keeping a copy", () => {
  /* A real booking of this hotel's (app.keep_copy, release 29, refuses any
     other): a departed demo stay, which no sweep or desk sends a voucher. */
  const SUBJECT = { table: "reservations" as const, id: "" };
  beforeAll(async () => {
    SUBJECT.id = (await sql(
      `select r.id::text as id from reservations r
        where r.hotel_id = $1 and r.status = 'checked_out'
          and not exists (select 1 from attachments a where a.subject_id = r.id)
        order by r.check_in, r.id limit 1`, [hotelId])).rows[0].id;
  });
  const pdf = (text: string) => ({ name: "Voucher-TEST.pdf", contentType: "application/pdf", bytes: Buffer.from(`%PDF-1.7 ${text}`) });

  it("keeps the same bytes once, and something new as a new file", async () => {
    await withUser(ownerId, async (client) => {
      expect(await keepCopy(client, hotelId, SUBJECT, async () => pdf("one"))).toBe(true);
      expect(await keepCopy(client, hotelId, SUBJECT, async () => pdf("one")), "the same bytes").toBe(false);
      expect(await keepCopy(client, hotelId, SUBJECT, async () => pdf("two"))).toBe(true);
    });
    const rows = await keptFor("reservations", SUBJECT.id);
    expect(rows).toHaveLength(2);
    expect(readdirSync(`${STORE_DIR}/${hotelId}/kept`).filter((f) => rows.some((r) => r.storage_key.endsWith(f))))
      .toHaveLength(2);
  });

  it("is never in the way: a copy that cannot be drawn or stored leaves the transaction going", async () => {
    await withUser(ownerId, async (client) => {
      expect(await keepCopy(client, hotelId, SUBJECT, async () => { throw new Error("no renderer"); })).toBe(false);
      expect(await keepCopy(client, hotelId, SUBJECT, async () =>
        ({ name: "x.pdf", contentType: "application/pdf", bytes: Buffer.from("not a pdf") }))).toBe(false);
      expect((await client.query("select 1 as one")).rows[0].one, "the transaction is still usable").toBe(1);
    });
  });
});

describe("the owner's full reset", () => {
  it("clears the kept copies' rows with the invoices and bookings, and the files after", async () => {
    const { rows } = await sql("select where_sql from owner_reset.steps(true) where table_name = 'attachments'");
    expect(rows.map((r) => r.where_sql)).toEqual(["hotel_id = $1 and subject_table in ('invoices', 'reservations')"]);
    const { rows: order } = await sql(
      "select table_name from owner_reset.steps(true) where table_name in ('attachments', 'invoices', 'reservations') order by step");
    expect(order.map((r) => r.table_name)).toEqual(["invoices", "attachments", "reservations"]);

    expect(existsSync(`${STORE_DIR}/${hotelId}/kept`)).toBe(true);
    await removeKept(hotelId);
    expect(existsSync(`${STORE_DIR}/${hotelId}/kept`)).toBe(false);
    await expect(removeKept("../etc")).rejects.toThrow();
  });
});
