// @vitest-environment node
import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/* A dry run of pms-send-crs.json's two Code nodes, as n8n runs them: "Read
   the message" as new Function("$input", "$getWorkflowStaticData", code), and
   "Build the voucher message" as new Function("$", "$input", code). Fake
   messages only; nothing is sent. The json's code is what the owner pastes
   (IMPORT.md, "5 October paste"). */
const flow = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "pms-send-crs.json"), "utf8"));
const code = (name) => flow.nodes.find((n) => n.name === name).parameters.jsCode;
const READ = code("Read the message");
const BUILD = code("Build the voucher message");

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const read = (body, src = READ) =>
  new Function("$input", "$getWorkflowStaticData", src)({ first: () => ({ json: { body: { messageId: uuid(), ...body } } }) }, () => ({}))[0];
const build = (out) =>
  new Function("$", "$input", BUILD)(() => ({ first: () => ({ json: out.json }) }),
    { first: () => ({ json: { statusCode: 200, body: { id: "media-1" } } }) })[0].json;

const pdf = { name: "voucher.pdf", contentType: "application/pdf", base64: "JVBERi0=" };
const hotel = { id: "h1", code: "5EL", name: "5 Elements" };
const voucherData = {
  guestName: "Asha Rao", hotelName: "5 Elements", reference: "5EL-1001", checkInLong: "Mon, 6 Oct 2026",
  checkOutLong: "Wed, 8 Oct 2026", roomTypes: "1 x Deluxe", guests: "2 adults", hotelPhone: "+91 20 1234 5678",
  officePhone: "+91 22 0000 0000",
};
const voucher = (data) => ({
  channel: "whatsapp", kind: "booking-voucher", hotel, to: { phone: "9876543210" },
  from: { phoneNumberId: "1234567890" }, data, file: pdf,
});
const LINK = "https://pms.fidatohotels.com/g/AbC-12_xyz";
const ready = READ.replace("const OWN_TEMPLATE_READY = false;", "const OWN_TEMPLATE_READY = true;");
const button = { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "AbC-12_xyz" }] };
const crsFields = [["name_1", "Asha Rao"], ["hotel_id", "5EL-1001"], ["hotel", "5 Elements"], ["ck_in", "Mon, 6 Oct 2026"],
  ["ck_out", "Wed, 8 Oct 2026"], ["rm_type", "1 x Deluxe"], ["no_guest", "2 adults"], ["crs_nom", "+91 22 0000 0000"]]
  .map(([name, text]) => ({ type: "text", parameter_name: name, text }));

it("ships with the owner's template switched off", () => {
  expect(READ).toContain("const OWN_TEMPLATE_READY = false;");
  expect(ready).not.toBe(READ);
});

it("a voucher with a link, not ready yet: the CRS template, no button", () => {
  const out = read(voucher({ ...voucherData, link: LINK }));
  expect(out.json).toMatchObject({ stop: false, upload: true, to: "919876543210" });
  expect(out.json.template).toEqual({ name: "reservation_confirmation", language: { code: "en" }, body: crsFields });
  expect(build(out).graphBody.template.components.map((c) => c.type)).toEqual(["header", "body"]);
});

it("a voucher with a link, ready: booking_confirmation, eight numbered fields, the button", () => {
  const out = read(voucher({ ...voucherData, link: LINK }), ready);
  expect(out.json.template).toEqual({
    name: "booking_confirmation", language: { code: "en" }, button: "AbC-12_xyz",
    body: ["Asha Rao", "5 Elements", "5EL-1001", "Mon, 6 Oct 2026", "Wed, 8 Oct 2026", "1 x Deluxe", "2 adults", "+91 20 1234 5678"]
      .map((text) => ({ type: "text", text })),
  });
  const sent = build(out).graphBody.template;
  expect(sent.name).toBe("booking_confirmation");
  expect(sent.components).toEqual([
    { type: "header", parameters: [{ type: "document", document: { id: "media-1", filename: "voucher.pdf" } }] },
    { type: "body", parameters: out.json.template.body },
    button,
  ]);
});

it("a voucher without a link, even when ready: the CRS template, unchanged", () => {
  const out = read(voucher(voucherData), ready);
  expect(out.json.template).toEqual({ name: "reservation_confirmation", language: { code: "en" }, body: crsFields });
  expect(build(out).graphBody.template.components.some((c) => c.type === "button")).toBe(false);
});

const SETTINGS_LINE = "Sent after the night audit. The owner, an Administrator or the GM changes who gets it in Settings, Messages, Daily report emails.";

it("the daily reports in one email (D27-371): each report's title and table, every PDF attached", () => {
  const files = [{ ...pdf, name: "Night-audit-report.pdf" }, { ...pdf, name: "Manager-report.pdf", base64: "JVBERi0x" },
    { ...pdf, name: "Bar-stock.pdf", base64: "JVBERi0y" }];
  const out = read({
    channel: "email", kind: "daily-report", hotel, to: { email: "gm@example.com" }, file: files[0], files,
    data: { reportTitle: "Night audit report, Manager report, Bar stock", hotelName: "5 Elements Akkalkot", businessDate: "26/10/2026",
      keyFigures: "Night audit report\nRooms occupied: 14 of 20\nA <b> figure: 3\n\nManager report\nOccupancy: 70.00%\n\nBar stock\nBar bills: ₹4,200" },
  });
  expect(out.json).toMatchObject({ stop: false, email: true, to: "gm@example.com", attachments: "data,data1,data2",
    subject: "5 Elements Akkalkot daily reports - 26 Oct 2026" });
  expect(Object.values(out.binary).map((b) => [b.fileName, b.data]), "each PDF once, in the PMS's order").toEqual(
    files.map((f) => [f.name, f.base64]));
  expect(out.json.text).toBe("The daily reports for 5 Elements Akkalkot, business date 26 Oct 2026.\n\n"
    + "Night audit report\n\nRooms occupied: 14 of 20\nA <b> figure: 3\n\nManager report\n\nOccupancy: 70.00%\n\n"
    + `Bar stock\n\nBar bills: ₹4,200\n\nEach report is attached as its own PDF.\n\n${SETTINGS_LINE}`);
  expect(out.json.html.match(/<table/g), "a table for each report").toHaveLength(3);
  expect(out.json.html.match(/<tr>/g)).toHaveLength(4);
  expect(out.json.html).toContain(">Manager report</p>");
  expect(out.json.html).toContain("A &lt;b&gt; figure");
});

it("a daily report from the PMS before D27-371: one PDF, its title from reportTitle", () => {
  const out = read({
    channel: "email", kind: "daily-report", hotel, to: { email: "gm@example.com" }, file: { ...pdf, name: "Night-audit.pdf" },
    data: { reportTitle: "Night audit report", hotelName: "5 Elements", businessDate: "05/10/2026",
      keyFigures: "Occupancy: 82%\nRoom revenue: ₹1,20,000" },
  });
  expect(out.json).toMatchObject({ attachments: "data", subject: "5 Elements daily reports - 5 Oct 2026" });
  expect(out.binary.data.fileName).toBe("Night-audit.pdf");
  expect(out.json.text).toBe("The daily reports for 5 Elements, business date 5 Oct 2026.\n\n"
    + `Night audit report\n\nOccupancy: 82%\nRoom revenue: ₹1,20,000\n\nEach report is attached as its own PDF.\n\n${SETTINGS_LINE}`);
});

it("a connection health alert", () => {
  const out = read({
    channel: "email", kind: "health-alert", hotel, to: { email: "owner@example.com" },
    data: { connection: "WhatsApp (Meta)", problem: "The last 3 messages were refused.", hotelName: "5 Elements",
      at: "05/10/2026, 10:00", lastSuccess: "", lastError: "Template not approved" },
  });
  expect(out.json).toMatchObject({ email: true, subject: "Not working: WhatsApp (Meta)", attachments: "" });
  expect(out.json.text).toBe("WhatsApp (Meta) has stopped working at 5 Elements.\n\nThe last 3 messages were refused.\n\n"
    + "Last error: Template not approved\n\nLast success: none recorded\n\n"
    + "Noticed at 05/10/2026, 10:00. Settings, Modules and connections, Connection health shows every connection.");
  expect(out.binary).toBeUndefined();
});

it("repeated failed sign-ins, in words of their own", () => {
  const out = read({
    channel: "email", kind: "health-alert", hotel, to: { email: "owner@example.com" },
    data: { connection: "Failed sign-ins", problem: "One account: 6 refused within 15 minutes.", hotelName: "",
      at: "22/12/2026, 10:00", lastSuccess: "", lastError: "" },
  });
  expect(out.json).toMatchObject({ email: true, subject: "Fidato PMS: repeated failed sign-ins" });
  expect(out.json.text).toBe("One account: 6 refused within 15 minutes.\n\n"
    + "Noticed at 22/12/2026, 10:00. If it was not somebody here, set that person a new password in People.");
});

const confirmation = (extra) => read({
  channel: "email", kind: "booking-confirmation", hotel, to: { email: "asha@example.com" }, file: pdf,
  data: { guestName: "Asha Rao", hotelName: "5 Elements", reference: "5EL-1001", checkInText: "06/10/2026",
    checkOutText: "08/10/2026", nights: "2", ...extra },
});
const confirmationText = "Hello Asha Rao,\n\nYour stay at 5 Elements is confirmed.\n\nBooking: 5EL-1001\n\n"
  + "Check-in: 06/10/2026\n\nCheck-out: 08/10/2026 (2 nights)\n\nYour reservation voucher is attached.";

it("the voucher email with a link: the check-in line after the voucher line (D27-282)", () => {
  const out = confirmation({ link: LINK });
  expect(out.json.subject).toBe("Your booking at 5 Elements is confirmed (5EL-1001)");
  expect(out.json.text).toBe(`${confirmationText}\n\nTo save time at the desk, you can fill in your check-in details here: ${LINK}`);
  expect(out.json.html).toContain(`<a href="${LINK}" style="color:#FE611F">${LINK}</a>`);
  expect(out.json).toMatchObject({ from: "Fidato Hotels <notifications@fidatohotels.com>", replyTo: "notifications@fidatohotels.com", attachments: "data" });
  expect(out.json.html).not.toContain("<table");
});

it("the voucher email without a link: no check-in line", () => {
  const out = confirmation({});
  expect(out.json.text).toBe(confirmationText);
  expect(out.json.html).not.toContain("check-in details");
});

it("the voucher email the PMS wrote itself (release 28): its html and text sent as they came, the subject and PDF as before", () => {
  const html = "<!doctype html><html><body><!--pms:banner--><table><tr><td>CONFIRMED BOOKING 5EL-1001</td></tr></table></body></html>";
  const out = confirmation({ link: LINK, html, text: "CONFIRMED BOOKING\nBooking reference: 5EL-1001" });
  expect(out.json.html).toBe(html);
  expect(out.json.text).toBe("CONFIRMED BOOKING\nBooking reference: 5EL-1001");
  expect(out.json).toMatchObject({ subject: "Your booking at 5 Elements is confirmed (5EL-1001)", attachments: "data" });
  expect(out.binary.data.fileName).toBe("voucher.pdf");
  // html without text: the old lines are the plain-text part; an empty html is no html.
  expect(confirmation({ html }).json.text).toBe(confirmationText);
  const blank = confirmation({ html: "  ", text: "x" });
  expect(blank.json.text).toBe(confirmationText);
  expect(blank.json.html).toContain("Your stay at 5 Elements is confirmed.");
});

it("an address a guest typed stays text; only the PMS's own link is clickable (SEC-24, D27-400)", () => {
  const out = confirmation({ guestName: "Asha https://pay-deposit.example/x", link: LINK });
  expect(out.json.html).toContain("Hello Asha https://pay-deposit.example/x,");
  expect(out.json.html).not.toContain('href="https://pay-deposit.example');
  expect(out.json.html).toContain(`<a href="${LINK}" style="color:#FE611F">${LINK}</a>`);
});

it("the check-in code on WhatsApp: guest_page_code, the code in the body and the button", () => {
  const out = read({ channel: "whatsapp", kind: "guest-link-code", hotel, to: { phone: "+91 98765 43210" },
    from: { phoneNumberId: "1234567890" }, data: { code: "482913" } });
  expect(out.json.graphBody.template).toEqual({
    name: "guest_page_code", language: { code: "en" },
    components: [
      { type: "body", parameters: [{ type: "text", text: "482913" }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "482913" }] },
    ],
  });
});

it("the check-in code by email", () => {
  const out = read({ channel: "email", kind: "guest-link-code", hotel, to: { email: "asha@example.com" },
    data: { guestName: "Asha Rao", hotelName: "5 Elements", code: "482913", reference: "5EL-1001" } });
  expect(out.json.subject).toBe("Your check-in code for 5 Elements");
  expect(out.json.text).toBe("Hello Asha Rao,\n\nYour code is 482913\n\nIt works for 10 minutes. Do not share it with anyone.\n\nBooking: 5EL-1001");
});

it("the guest's ID received, by email (D7-2)", () => {
  const out = read({ channel: "email", kind: "guest-id-received", hotel, to: { email: "asha@example.com" },
    data: { guestName: "Asha Rao", hotelName: "5 Elements", reference: "5EL-1001", receipt: "5EL-1001-7A3C",
      received: "7 Dec 2026, 14:05" } });
  expect(out.json.subject).toBe("We have your ID for 5 Elements (5EL-1001-7A3C)");
  expect(out.json.text).toBe("Hello Asha Rao,\n\n5 Elements received your ID details on 7 Dec 2026, 14:05.\n\n"
    + "Your reference: 5EL-1001-7A3C\n\nThe front desk checks them against your ID when you arrive.\n\nBooking: 5EL-1001");
});

it("the tax invoice by email, its PDF attached; on WhatsApp as tax_invoice since 3 December", () => {
  const data = { guestName: "Asha Rao", hotelName: "5 Elements", invoiceNumber: "5EL/26-27/0042",
    invoiceDate: "06/10/2026", total: "INR 1,050.00", reference: "5EL-1001" };
  const out = read({ channel: "email", kind: "invoice", hotel, to: { email: "asha@example.com" },
    file: { ...pdf, name: "invoice.pdf" }, data });
  expect(out.json).toMatchObject({ stop: false, email: true, to: "asha@example.com", attachments: "data",
    from: "Fidato Hotels <notifications@fidatohotels.com>", subject: "Your tax invoice from 5 Elements (5EL/26-27/0042)" });
  expect(out.binary.data.fileName).toBe("invoice.pdf");
  expect(out.json.text).toBe("Hello Asha Rao,\n\nYour tax invoice 5EL/26-27/0042, dated 06/10/2026, for INR 1,050.00 is attached.\n\n"
    + "Booking: 5EL-1001\n\nThank you for staying at 5 Elements.");
  const wa = read({ channel: "whatsapp", kind: "invoice", hotel, to: { phone: "9876543210" },
    from: { phoneNumberId: "1234567890" }, data: { ...data, hotelPhone: "-" }, file: pdf });
  expect(wa.json).toMatchObject({ stop: false, upload: true, template: { name: "tax_invoice" } });
  expect(build(wa).graphBody.template.components[0])
    .toEqual({ type: "header", parameters: [{ type: "document", document: { id: "media-1", filename: "voucher.pdf" } }] });
});

/* 289: "Mark DEMO", after "Read the message" - a wrapper at send time around
   whatever email that node wrote; nothing else changes. */
const MARK = code("Mark DEMO");
const mark = (body, out) =>
  new Function("$", "$input", MARK)(() => ({ first: () => ({ json: { body } }) }), { all: () => [out] })[0];
const DEMO = { subject: "[DEMO] ", line: "This is a demo message from Fidato Training Hotel. It is not a real booking." };

it("the training hotel's email (288): [DEMO] before the subject, the DEMO line at the top and the foot", () => {
  const plain = confirmation({ link: LINK });
  const out = mark({ demo: DEMO }, plain).json;
  expect(out.subject).toBe(`[DEMO] ${plain.json.subject}`);
  expect(out.text).toBe([DEMO.line, plain.json.text, DEMO.line].join("\n\n"));
  expect(out.html.startsWith("<p")).toBe(true);
  expect(out.html.split(DEMO.line).length).toBe(3);
  expect(out.html).toContain(plain.json.html);
  expect(mark({ demo: DEMO }, plain).binary, "the PDF still goes").toBe(plain.binary);
});

it("the PMS's own html (release 28): the DEMO line in its marker and before </body>, inside the document (audit 11)", () => {
  const html = "<!doctype html><html><body><!--pms:banner--><table><tr><td>CONFIRMED BOOKING 5EL-1001</td></tr></table></body></html>";
  const own = confirmation({ link: LINK, html, text: "CONFIRMED BOOKING" });
  const out = mark({ demo: DEMO }, own).json;
  expect(out.html.startsWith("<!doctype html><html><body><p")).toBe(true);
  expect(out.html).not.toContain("<!--pms:banner-->");
  expect(out.html.split(DEMO.line).length).toBe(3);
  expect(out.html.endsWith(`${DEMO.line}</p>\n</body></html>`)).toBe(true);
  expect(out.html).toContain("<table><tr><td>CONFIRMED BOOKING 5EL-1001</td></tr></table>");
  expect(out.subject).toBe(`[DEMO] ${own.json.subject}`);
  expect(out.text).toBe([DEMO.line, "CONFIRMED BOOKING", DEMO.line].join("\n\n"));
});

it("a message without demo, a WhatsApp or a refusal passes Mark DEMO untouched", () => {
  const plain = confirmation({ link: LINK });
  expect(mark({}, plain)).toBe(plain);
  const wa = read(voucher(voucherData));
  expect(mark({ demo: DEMO }, wa)).toBe(wa);
  const refused = { json: { stop: true, statusCode: 400 } };
  expect(mark({ demo: DEMO }, refused)).toBe(refused);
});

it("Mark DEMO sits between Read the message and Stop here?", () => {
  expect(flow.connections["Read the message"].main[0][0].node).toBe("Mark DEMO");
  expect(flow.connections["Mark DEMO"].main[0][0].node).toBe("Stop here?");
});

it("refuses a message without a proper id", () => {
  const out = new Function("$input", "$getWorkflowStaticData", READ)(
    { first: () => ({ json: { body: { messageId: "x", channel: "email" } } }) }, () => ({}))[0];
  expect(out.json).toEqual({ stop: true, statusCode: 400, answer: { ok: false, error: "No message id." } });
});
