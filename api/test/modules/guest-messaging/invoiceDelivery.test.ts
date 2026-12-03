import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, rmSync } from "node:fs";
import { app } from "../../../src/server.ts";
import { closePool, withUser } from "../../../src/db.ts";
import { runInvoices } from "../../../src/modules/guest-messaging/invoices.ts";
import { NOT_DELIVERED, runReportEmails } from "../../../src/modules/guest-messaging/reportEmails.ts";
import { MAY_HAVE_GONE } from "../../../src/sending.ts";
import { keepCopy } from "../../../src/keptCopies.ts";

/* ══════════════════════════════════════════════════════════════════
   THE TAX INVOICE: DELIVERED, NEVER SILENTLY LOST (the owner, 3 December;
   lane EQ, migration 291)

   A stand-in for the CRS's n8n that behaves as the workflow does: it answers
   only after "sending", says what the mail server answered, refuses a wrong
   secret, and answers a message id it has sent already as a duplicate
   without sending it again. `delivered` is what really reached a guest.
   Nothing leaves this machine.
   ══════════════════════════════════════════════════════════════════ */

const STORE_DIR = vi.hoisted(() => {
  const dir = `${process.env["TEMP"] ?? process.env["TMPDIR"] ?? "/tmp"}/fidato-eq-test-${process.pid}`;
  process.env["UPLOAD_DIR"] = dir;
  return dir;
});

const SUPER = process.env["SUPER_DATABASE_URL"] ?? "postgres://postgres:pw@127.0.0.1:55432/fidato";
const SECRET = "the-eq-lane-secret-for-this-run-only";
const TAG = "EQDLV";

const sql = async (text: string, params: unknown[] = []) => {
  const db = new (await import("pg")).default.Client({ connectionString: SUPER });
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};

let hotelId: string;
let otherHotelId: string;
let otherCode: string;
let gmId: string;
let deskId: string;
let folioId: string;
let otherFolioId: string;
let server: Server;

type Posted = { messageId: string; kind: string; channel: string; data: Record<string, string>; file?: { base64: string } };
/** Every POST that arrived, and the ids that really went to a guest. */
let posted: Posted[] = [];
let delivered: string[] = [];
let mode: "ok" | "refuse" | "say-no" | "drop" = "ok";

const call = (who: string, method: string, path: string, code = "5EL") =>
  app.request(`/api/hotels/${code}${path}`, {
    method, headers: { "x-dev-staff-id": who, "content-type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
  });

async function person(email: string, role: string): Promise<string> {
  const [row] = await sql(
    `insert into staff (email, full_name, firebase_uid) values ($1, $2, $3)
     on conflict (email) do update set is_active = true returning id::text as id`,
    [email, `${TAG} ${email.split("@")[0]}`, `test-uid-${email}`]);
  await sql("delete from staff_hotels where staff_id = $1", [row!.id]);
  await sql("insert into staff_hotels (staff_id, hotel_id, role) values ($1, $2, $3)", [row!.id, hotelId, role]);
  return row!.id as string;
}

async function aStay(hotel: string, reference: string): Promise<string> {
  const [guest] = await sql(
    "insert into guests (full_name, phone, email) values ($1, '9876501299', 'eq.guest@example.test') returning id::text as id",
    [`${TAG} Guest`]);
  const [stay] = await sql(
    `insert into reservations (hotel_id, guest_id, room_type_id, reference, check_in, check_out, adults,
                               status, source, agreed_rate, whatsapp_agreed)
     select $1, $2, (select id from room_types where hotel_id = $1 limit 1), $3,
            app.business_date($1) + 500, app.business_date($1) + 501, 1, 'confirmed', 'direct', 1000, true
     returning id::text as id`, [hotel, guest!.id, reference]);
  return (await sql("insert into folios (hotel_id, reservation_id) values ($1, $2) returning id::text as id",
    [hotel, stay!.id]))[0]!.id as string;
}

/** A tax invoice issued now (or on `day`), made here: what is under test is what happens after it exists. */
async function anInvoice(number: string, { folio = folioId, hotel = hotelId, day = null as string | null } = {}) {
  const [row] = await sql(
    `insert into invoices (hotel_id, folio_id, fin_year, number, total, tax_total, taxable_value,
                           cgst_total, sgst_total, recipient_name, place_of_supply, issued_by, business_date)
     values ($1, $2, '2026-27', $3, 1050, 50, 1000, 25, 25, $4, 'Maharashtra', $5, $6::date)
     returning id::text as id`, [hotel, folio, number, `${TAG} Guest`, hotel === hotelId ? deskId : null, day]);
  return row!.id as string;
}

type State = { number: string; channel: string; state: string; tries: number; detail: string | null };
const states = async (): Promise<State[]> => {
  const res = await call(deskId, "GET", "/guest-messages");
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { invoices: State[] }).invoices.filter((i) => i.number.startsWith(TAG));
};
const stateOf = async (number: string, channel = "email") =>
  (await states()).find((s) => s.number === number && s.channel === channel)?.state;

beforeAll(async () => {
  hotelId = (await sql("select id::text as id from hotels where code = '5EL'"))[0]!.id as string;
  const [other] = await sql("select id::text as id, code from hotels where code <> '5EL' order by code limit 1");
  [otherHotelId, otherCode] = [other!.id as string, other!.code as string];
  gmId = await person("eqdlv-gm@fidato.in", "gm");
  deskId = await person("eqdlv-desk@fidato.in", "front_desk");
  folioId = await aStay(hotelId, `${TAG}-1`);
  otherFolioId = await aStay(otherHotelId, `${TAG}-2`);

  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      if (req.headers["x-fidato-secret"] !== SECRET) { res.writeHead(401).end("Authorization data is wrong!"); return; }
      const m = JSON.parse(raw) as Posted;
      posted.push(m);
      if (mode === "refuse") { res.writeHead(502).end(JSON.stringify({ ok: false, error: "The email did not go: 421 try later" })); return; }
      if (mode === "say-no") { res.writeHead(200).end(JSON.stringify({ ok: false, error: "No email address for the guest." })); return; }
      if (delivered.includes(m.messageId)) { res.writeHead(200).end(JSON.stringify({ ok: true, duplicate: true })); return; }
      delivered.push(m.messageId);
      /* Sent, and the answer lost on the way back. */
      if (mode === "drop") { req.socket.destroy(); return; }
      res.writeHead(200).end(JSON.stringify(m.channel === "email"
        ? { ok: true, mail: "250 2.0.0 OK 1701 - gsmtp" } : { ok: true, whatsapp: "wamid.EQ1" }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});

beforeEach(async () => {
  posted = [];
  delivered = [];
  mode = "ok";
  process.env["CRS_N8N_URL"] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/pms-send`;
  process.env["CRS_N8N_SECRET"] = SECRET;
  process.env["WHATSAPP_PHONE_NUMBER_ID"] = "100000000000001";
  process.env["GUEST_MESSAGES_PER_MINUTE"] = "50";
  await sql("delete from guest_message_settings where hotel_id = $1", [hotelId]);
  await sql("delete from messages_sent where hotel_id = any($1::uuid[]) and about_kind in ('invoice', 'night-audit')",
    [[hotelId, otherHotelId]]);
  expect((await switchOn("invoice")).status).toBe(200);
});

afterAll(async () => {
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  for (const k of ["CRS_N8N_URL", "CRS_N8N_SECRET", "WHATSAPP_PHONE_NUMBER_ID", "GUEST_MESSAGES_PER_MINUTE"]) delete process.env[k];
  await sql("delete from guest_message_settings where hotel_id = $1", [hotelId]);
  await sql("delete from daily_report_emails where hotel_id = $1", [hotelId]);
  await sql("delete from messages_sent where hotel_id = any($1::uuid[]) and about_kind in ('invoice', 'night-audit')",
    [[hotelId, otherHotelId]]);
  await sql("delete from night_audit_runs where hotel_id = $1 and business_date = '2000-03-05'", [hotelId]);
  await sql("delete from staff_hotels where staff_id = any($1::uuid[])", [[gmId, deskId]]);
  await sql("update staff set is_active = false where id = any($1::uuid[])", [[gmId, deskId]]);
  rmSync(STORE_DIR, { recursive: true, force: true });
  await closePool();
});

const switchOn = (kind: string, isOn = true) => app.request(`/api/hotels/5EL/guest-message-settings/${kind}`, {
  method: "PUT", headers: { "x-dev-staff-id": gmId, "content-type": "application/json" }, body: JSON.stringify({ isOn }),
});

describe("the tax invoice's delivery (3 December)", () => {
  it("is queued, then delivered with the mail server's answer, and never sent again", async () => {
    await anInvoice(`${TAG}-D1`);
    expect(await stateOf(`${TAG}-D1`), "owed, not tried yet").toBe("queued");

    await runInvoices();
    expect(posted.map((m) => `${m.kind} ${m.channel}`)).toEqual(["invoice email"]);
    expect(await stateOf(`${TAG}-D1`)).toBe("delivered");
    expect((await states()).find((s) => s.number === `${TAG}-D1`)!.detail)
      .toBe("Delivered to the mail server, which answered: 250 2.0.0 OK 1701 - gsmtp");

    posted = [];
    await runInvoices();
    const again = await call(deskId, "POST", `/invoices/${TAG}-D1/send`);
    expect(again.status, "the desk's press: delivered already").toBe(409);
    expect(posted, "never twice").toEqual([]);
  });

  it("failed is retried at the next sweep, three tries, then Failed in red - and the desk sends it again", async () => {
    await anInvoice(`${TAG}-F1`);
    mode = "refuse";
    await runInvoices();
    expect(await stateOf(`${TAG}-F1`), "one try gone").toBe("retrying");
    await runInvoices();
    await runInvoices();
    const [failed] = (await states()).filter((s) => s.number === `${TAG}-F1`);
    expect(failed).toMatchObject({ state: "failed", tries: 3 });
    expect(failed!.detail).toContain("421 try later");

    posted = [];
    await runInvoices();
    expect(posted, "the sweep stops at three").toEqual([]);

    mode = "ok";
    const res = await call(deskId, "POST", `/invoices/${TAG}-F1/send`);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await stateOf(`${TAG}-F1`)).toBe("delivered");
    expect(delivered).toHaveLength(1);
  });

  it("a 200 that says it was not sent is not delivered", async () => {
    await anInvoice(`${TAG}-N1`);
    mode = "say-no";
    await runInvoices();
    const [s] = (await states()).filter((x) => x.number === `${TAG}-N1`);
    expect(s).toMatchObject({ state: "retrying" });
    expect(s!.detail).toContain("No email address for the guest.");
  });

  it("stuck - sent, but no answer came back - is tried again with the same id and resolved, the guest getting it once", async () => {
    await anInvoice(`${TAG}-S1`);
    mode = "drop";
    await runInvoices();
    const [stuck] = (await states()).filter((x) => x.number === `${TAG}-S1`);
    expect(stuck!.state).toBe("retrying");
    expect(stuck!.detail).toContain(MAY_HAVE_GONE);

    mode = "ok";
    await runInvoices();
    expect(await stateOf(`${TAG}-S1`)).toBe("delivered");
    expect(posted.map((m) => m.messageId), "the same message both times").toEqual([posted[0]!.messageId, posted[0]!.messageId]);
    expect(delivered, "the guest got it once").toHaveLength(1);
    expect((await states()).find((x) => x.number === `${TAG}-S1`)!.detail).toBe(
      "Delivered on an earlier try: the workflow had sent it already.");
  });

  it("a wrong secret is refused by the workflow, and the invoice stays owed", async () => {
    await anInvoice(`${TAG}-W1`);
    process.env["CRS_N8N_SECRET"] = "not-the-secret";
    await runInvoices();
    const [s] = (await states()).filter((x) => x.number === `${TAG}-W1`);
    expect(s).toMatchObject({ state: "retrying" });
    expect(s!.detail).toContain("401");
    expect(posted, "nothing taken").toEqual([]);
  });

  it("another hotel's invoice: not shown, and its Send invoice refused", async () => {
    await anInvoice(`${TAG}-O1`, { folio: otherFolioId, hotel: otherHotelId });
    expect((await states()).some((s) => s.number === `${TAG}-O1`)).toBe(false);
    const res = await call(deskId, "POST", `/invoices/${TAG}-O1/send`, otherCode);
    expect(res.status).not.toBe(200);
    expect((await call(deskId, "POST", `/invoices/${TAG}-O1/send`)).status, "nor through this hotel's address").toBe(404);
    expect(posted).toEqual([]);
  });
});

describe("the tax invoice on WhatsApp (291, the owner 3 December)", () => {
  it("goes only while the hotel's switch is on, only for invoices issued after, through the same queue", async () => {
    await anInvoice(`${TAG}-WA0`);
    await runInvoices();
    expect(posted.map((m) => m.channel), "off: email only").toEqual(["email"]);

    expect((await switchOn("invoice-whatsapp")).status).toBe(200);
    posted = [];
    await runInvoices();
    expect(posted, "issued before it was switched on: never by itself").toEqual([]);

    await anInvoice(`${TAG}-WA1`);
    await runInvoices();
    expect(posted.map((m) => `${m.kind} ${m.channel}`).sort()).toEqual(["invoice email", "invoice whatsapp"]);
    const wa = posted.find((m) => m.channel === "whatsapp")!;
    expect(wa.data).toMatchObject({ guestName: `${TAG} Guest`, invoiceNumber: `${TAG}-WA1`, total: "INR 1,050.00" });
    expect(wa.data["hotelPhone"]).toBeTruthy();
    expect(Buffer.from(wa.file!.base64, "base64").subarray(0, 5).toString("latin1"), "the PDF").toBe("%PDF-");
    expect(await stateOf(`${TAG}-WA1`, "whatsapp")).toBe("delivered");

    posted = [];
    await runInvoices();
    expect(posted, "once each way").toEqual([]);
    /* The desk's press sends the old one's WhatsApp now the switch is on. */
    expect((await call(deskId, "POST", `/invoices/${TAG}-WA0/send`)).status).toBe(200);
    expect(posted.map((m) => m.channel)).toEqual(["whatsapp"]);
  });
});

describe("the day's undelivered invoices in the daily report email", () => {
  it("lists the day's queued, retrying and failed invoices, not the delivered", async () => {
    const DAY = "2000-03-05";
    await switchOn("invoice", false);
    const late = await anInvoice(`${TAG}-R1`, { day: DAY });
    const fine = await anInvoice(`${TAG}-R2`, { day: DAY });
    for (let i = 0; i < 3; i++) {
      await sql(`select app.record_message_sent($1, 'email', 'invoice', null, null, 'eq.guest@example.test',
                 'invoice', $2, null, null, 'failed', 'The receiver refused it (502).', null)`, [hotelId, late]);
    }
    await sql(`select app.record_message_sent($1, 'email', 'invoice', null, null, 'eq.guest@example.test',
               'invoice', $2, null, null, 'sent', 'The receiver took it (200).', null)`, [hotelId, fine]);
    await app.request("/api/hotels/5EL/report-emails", {
      method: "PUT", headers: { "x-dev-staff-id": gmId, "content-type": "application/json" },
      body: JSON.stringify({ reports: [{ key: "night-audit", isOn: true, addresses: ["owner@example.com"] }] }),
    });
    await sql(`insert into night_audit_runs (hotel_id, business_date, status, started_at, completed_at)
               values ($1, $2::date, 'completed', now(), now())`, [hotelId, DAY]);
    await runReportEmails();
    const report = posted.find((m) => m.kind === "daily-report");
    expect(report, "the day's email went").toBeTruthy();
    const figures = report!.data["keyFigures"]!;
    expect(figures).toContain(`\n\n${NOT_DELIVERED}\n${TAG}-R1 by email: Failed after 3 tries`);
    expect(figures).not.toContain(`${TAG}-R2`);
  });
});

describe("Save PDF: the PDF the guest is emailed", () => {
  it("is the kept copy when there is one, else drawn by the same renderer; another hotel's is not found", async () => {
    const id = await anInvoice(`${TAG}-P1`);
    const drawn = await call(deskId, "GET", `/invoice-pdf/${TAG}-P1`);
    expect(drawn.status, await drawn.clone().text()).toBe(200);
    expect(drawn.headers.get("content-type")).toBe("application/pdf");
    expect(drawn.headers.get("content-disposition")).toBe(`attachment; filename="Tax-invoice-${TAG}-P1.pdf"`);
    expect(Buffer.from(await drawn.arrayBuffer()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

    const kept = Buffer.from("%PDF-1.4 the copy kept at issue");
    await withUser(deskId, (c) => keepCopy(c, hotelId, { table: "invoices", id },
      async () => ({ name: "kept.pdf", contentType: "application/pdf", bytes: kept }), deskId));
    const served = await call(deskId, "GET", `/invoice-pdf/${TAG}-P1`);
    expect(Buffer.from(await served.arrayBuffer()).equals(kept), "byte for byte the kept copy").toBe(true);

    await anInvoice(`${TAG}-P2`, { folio: otherFolioId, hotel: otherHotelId });
    expect((await call(deskId, "GET", `/invoice-pdf/${TAG}-P2`)).status).toBe(404);
    expect((await call(deskId, "GET", `/invoice-pdf/${TAG}-P2`, otherCode)).status).not.toBe(200);
  });
});

describe("migration 291", () => {
  it("replays twice: one copy by default, a hotel set back to 2 stays at 2, and the queue still answers", async () => {
    const file = readFileSync(new URL("../../../../db/migrations/291_invoice_by_whatsapp_and_one_copy.sql",
      import.meta.url), "utf8");
    expect(await sql(`select column_default from information_schema.columns
                       where table_name = 'hotels' and column_name = 'invoice_copies'`)).toEqual([{ column_default: "1" }]);
    await sql("update hotels set invoice_copies = 2 where id = $1", [hotelId]);
    await sql(file);
    await sql(file);
    expect(await sql("select invoice_copies from hotels where id = $1", [hotelId])).toEqual([{ invoice_copies: 2 }]);
    await sql("update hotels set invoice_copies = 1 where id = $1", [hotelId]);
    await anInvoice(`${TAG}-M1`);
    expect((await sql("select channel from app.guest_invoices_owed(3, $1, null) where number = $2",
      [hotelId, `${TAG}-M1`])).map((r) => r.channel)).toEqual(["email"]);
  });
});
