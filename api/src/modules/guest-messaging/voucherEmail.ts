import type { Client } from "../../db.ts";
import { dateReport, inr } from "../../reportRender.ts";
import type { SendableFile } from "../../sending.ts";
import {
  fileOf, money, voucherBlocks, voucherFacts, voucherFigures, voucherTerms, type VoucherFacts,
} from "./voucherDocument.ts";

/* ══════════════════════════════════════════════════════════════════
   THE BOOKING CONFIRMATION EMAIL - the whole booking, laid out
   (the owner, 2 December: "properly aligned and show all the details")

   The body of the voucher email, in eZee's order and our design: a header
   box, the greeting, Booking details, Your details, Rooms, Inclusions and
   Extras (only when there are any), Rates, the Booking amount beside who
   books and pays, Conditions & policies, the online check-in button (only
   when the message carries a link), and the foot. The voucher PDF still
   goes with it, attached.

   FROM THE VOUCHER'S OWN FACTS AND FIGURES (voucherDocument.ts): nothing is
   worked out here; a figure the system does not have prints "-". The guest's
   email and phone are partly hidden, as eZee's are - the message can be
   forwarded.

   For every mail client: tables for the layout, inline styles, system fonts,
   at most 640 px wide; a plain-text part from the same rows. Every value is
   escaped; the only link is the PMS's own check-in link.

   A DEMO banner (lane X) goes at the very top, where `BANNER` is.
   ══════════════════════════════════════════════════════════════════ */

/** Where a banner may be put at send time: the first thing in the body. */
export const BANNER = "<!--pms:banner-->";

const INK = "#142B3A";
const ORANGE = "#FE611F";
const GREY = "#67737E";
const LINE = "#DFE3E6";
const WASH = "#FAFBFB";
const PEACH = "#FFF6F1";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "v***@***.com", as eZee hides it. */
export function maskEmail(email: string | null | undefined): string {
  const e = (email ?? "").trim();
  const at = e.indexOf("@");
  if (at < 1) return "-";
  const tld = e.slice(at + 1).split(".").pop();
  return `${e[0]}***@***${tld && e.slice(at + 1).includes(".") ? `.${tld}` : ""}`;
}

/** "******1234": the last four digits only. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length < 4 ? "-" : `******${digits.slice(-4)}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export interface VoucherEmail { html: string; text: string }

export function voucherEmail(f: VoucherFacts): VoucherEmail {
  const fig = voucherFigures(f.rooms, f.extras ?? []);
  const b = voucherBlocks(f, fig);
  const address = f.hotel.address || [f.hotel.city, f.hotel.state].filter(Boolean).join(", ") || null;
  const title = f.sample ? "SAMPLE · NOT VALID" : f.test ? "TEST · NOT VALID" : "CONFIRMED BOOKING";
  const promo = b.details.find(([k]) => k === "Promotion")?.[1] ?? "None";

  const booking: [string, string][] = [
    ["Booking date", dateReport(f.bookedOn)],
    ["Check-in", `${dateReport(f.checkIn)}${f.hotel.checkInTime ? `, from ${f.hotel.checkInTime}` : ""}`],
    ["Check-out", `${dateReport(f.checkOut)}${f.hotel.checkOutTime ? `, by ${f.hotel.checkOutTime}` : ""}`],
    ["Nights", f.nights === 0 ? "Day use" : String(f.nights)],
    ["Expected arrival", f.arrivalTime || "-"],
    ["Special request", f.specialRequest || "-"],
  ];
  const you: [string, string][] = [
    ["Name", f.guest.name], ["Email", maskEmail(f.guest.email)], ["Phone", maskPhone(f.guest.phone)],
  ];
  const rooms = fig.lines.map((l, i) => ({
    name: l.roomType,
    sub: [l.mealPlan, b.extras[i], b.meals[i]].filter((x): x is string => Boolean(x)),
    cells: [
      `${plural(l.adults, "adult", "adults")} & ${plural(l.children, "child", "children")}`,
      "1", "None", promo,
    ],
  }));
  const inclusions = fig.extras.filter((e) => e.rate === null).map((e) => [e.name, String(e.quantity), "Included"]);
  const extras = fig.extras.filter((e) => e.rate !== null)
    .map((e) => [e.name, String(e.quantity), money(e.rate), money(e.amount)]);
  const [paid, due] = b.due;
  const rates: [string, string, boolean?][] = [
    ["Total room charges", money(fig.roomCharges)],
    ["Room tax (GST)", money(fig.gst)],
    /* An inclusion is at no charge (its rate is null): nothing to add. */
    ["Inclusions, with tax", money(0)],
    ["Extras, with tax", money(fig.extrasTotal)],
    /* The voucher's total is not rounded. */
    ["Round off", fig.total === null ? "-" : money(0)],
    ["Grand total", money(fig.total), true],
    ["Total paid", paid![1]],
    ["Amount due at check-in", due![1], true],
  ];
  const amount = fig.total === null ? "-" : `₹${inr(fig.total)}`;
  const payer = f.company
    ? [f.company, f.companyGstin ? `GSTIN ${f.companyGstin}` : null]
    : [f.guest.name, maskEmail(f.guest.email)];
  const payerLines = payer.filter((x): x is string => Boolean(x) && x !== "-");
  const policies = f.housePolicies ?? [];
  const times: [string, string][] = [
    ["Check-in time", f.hotel.checkInTime ?? "-"], ["Check-out time", f.hotel.checkOutTime ?? "-"],
  ];
  const query = [f.hotel.email, f.hotel.phone, address].filter(Boolean).join(" · ");
  const office = [b.footer.name, b.footer.address, ...b.footer.lines].filter(Boolean).join(" · ");
  const thanks = `Thank you for choosing ${f.hotel.name} for your stay. We are pleased to tell you that your `
    + "reservation is CONFIRMED and your details are below.";
  const automated = "This email was sent by an automated system - please do not reply to it.";

  /* ── The plain-text part: the same rows, a line each ── */
  const pairs = (rows: [string, string, boolean?][]) => rows.map(([k, v]) => `${k}: ${v}`);
  const text = [
    [title, `Booking reference: ${f.reference}`, "Please keep this confirmation for check-in."],
    [f.hotel.name, address, f.hotel.email, f.hotel.phone].filter(Boolean),
    [`Dear ${f.guest.name},`, thanks],
    ["BOOKING DETAILS", ...pairs(booking)],
    ["YOUR DETAILS", ...pairs(you)],
    ["ROOMS", ...rooms.map((r, i) => `Room ${i + 1}: ${[r.name, ...r.sub].join(" - ")} - ${r.cells[0]}`
      + ` - ${r.cells[1]} room - package ${r.cells[2]} - promotion ${r.cells[3]}`)],
    inclusions.length ? ["INCLUSIONS", ...inclusions.map(([n, q, v]) => `${n} x ${q}: ${v}`)] : [],
    extras.length ? ["EXTRAS", ...extras.map(([n, q, each, a]) => `${n} x ${q} at ${each}: ${a}`)] : [],
    ["RATES", ...pairs(rates)],
    [`BOOKING AMOUNT: ${amount} (INR)`, `Booked & payable by: ${payerLines.join(", ")}`],
    ["CONDITIONS & POLICIES", "Cancellation policy:", ...voucherTerms(f),
      ...(policies.length ? ["Hotel policies:", ...policies] : []), ...pairs(times)],
    b.checkIn ? ["CHECK IN ONLINE", `Fill in your details and ID before you arrive: ${b.checkIn}`] : [],
    [automated, `For any query: ${query}`, office],
  ].filter((block) => block.length).map((block) => block.filter(Boolean).join("\n")).join("\n\n");

  /* ── The HTML ── */
  const td = (style: string, inner: string, attrs = "") => `<td${attrs} style="font-family:${FONT};${style}">${inner}</td>`;
  const section = (heading: string, inner: string) =>
    `<tr><td style="padding:22px 28px 0">`
    + `<div style="font-family:${FONT};font-size:15px;font-weight:700;color:${INK};padding-bottom:6px;`
    + `border-bottom:2px solid ${INK}">${esc(heading)}</div>${inner}</td></tr>`;
  const table = (rows: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">${rows}</table>`;
  const keyValues = (rows: [string, string, boolean?][], right = false) => table(rows.map(([k, v, strong]) =>
    `<tr>${td(`padding:8px 0;border-bottom:1px solid ${LINE};font-size:14px;color:${strong ? INK : GREY};`
      + `${strong ? "font-weight:700;" : ""}width:45%;vertical-align:top`, esc(k))}`
    + `${td(`padding:8px 0;border-bottom:1px solid ${LINE};font-size:${strong ? 16 : 14}px;color:${INK};`
      + `font-weight:${strong ? 700 : 600};vertical-align:top${right ? ";text-align:right;white-space:nowrap" : ""}`, esc(v))}</tr>`).join(""));
  /* A table with a header row; the columns from `numeric` on are right-aligned. */
  const grid = (head: string[], rows: string[][], numeric: number, first?: (i: number) => string) => table(
    `<tr>${head.map((h, i) => td(`padding:8px 6px;background:${WASH};border-bottom:1px solid ${LINE};font-size:12px;`
      + `color:${GREY};font-weight:700${i >= numeric ? ";text-align:right" : ""}`, esc(h))).join("")}</tr>`
    + rows.map((r, ri) => `<tr>${r.map((c, i) => td(`padding:9px 6px;border-bottom:1px solid ${LINE};font-size:14px;`
      + `color:${INK};vertical-align:top${i === 0 ? ";font-weight:700" : ""}${i >= numeric ? ";text-align:right;white-space:nowrap" : ""}`,
      i === 0 && first ? first(ri) : esc(c))).join("")}</tr>`).join(""));
  const small = (s: string) => `<div style="font-weight:400;font-size:12px;color:${GREY};padding-top:2px">${s}</div>`;
  const para = (s: string, style = "") =>
    `<p style="font-family:${FONT};font-size:14px;line-height:1.5;color:${INK};margin:0 0 10px;${style}">${s}</p>`;
  const sub = (s: string) => para(esc(s), "font-weight:700;margin:14px 0 4px");

  const html = [
    "<!doctype html>",
    `<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<title>${esc(`${title} ${f.reference}`)}</title></head>`,
    `<body style="margin:0;padding:0;background:#F2F4F5">`,
    BANNER,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F2F4F5"><tr><td align="center" style="padding:16px 8px">`,
    `<!--[if mso]><table role="presentation" width="640" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background:#FFFFFF;border:1px solid ${LINE};border-collapse:collapse">`,
    `<tr><td style="height:5px;background:${ORANGE};font-size:0;line-height:0">&nbsp;</td></tr>`,

    /* The header box: the booking on the left, the hotel on the right. */
    `<tr><td style="padding:24px 28px 0">${table(`<tr>`
      + td(`width:50%;vertical-align:top;padding-right:12px`,
        `<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:${ORANGE}">${esc(title)}</div>`
        + `<div style="font-size:13px;color:${GREY};padding-top:10px">Booking reference</div>`
        + `<div style="font-size:22px;font-weight:700;color:${INK};padding-top:2px">${esc(f.reference)}</div>`
        + `<div style="font-size:12px;color:${GREY};padding-top:8px">Please keep this confirmation for check-in.</div>`)
      + td(`width:50%;vertical-align:top;text-align:right;font-size:13px;line-height:1.5;color:${GREY}`,
        `<div style="font-size:17px;font-weight:700;color:${INK};padding-bottom:4px">${esc(f.hotel.name)}</div>`
        + [address, f.hotel.email, f.hotel.phone].filter(Boolean).map((x) => `<div>${esc(x)}</div>`).join(""))
      + `</tr>`)}</td></tr>`,

    `<tr><td style="padding:24px 28px 0">${para(`Dear ${esc(f.guest.name)},`)}${para(esc(thanks), "margin:0")}</td></tr>`,

    section("Booking details", keyValues(booking)),
    section("Your details", keyValues(you)),
    section("Rooms", grid(["Room type", "Guests", "Rooms", "Package", "Promotion"],
      rooms.map((r) => [r.name, ...r.cells]), 2,
      (i) => `${esc(rooms[i]!.name)}${rooms[i]!.sub.map((s) => small(esc(s))).join("")}`)),
    inclusions.length ? section("Inclusions", grid(["Inclusion", "How many", "Charge"], inclusions, 1)) : "",
    extras.length ? section("Extras", grid(["Extra", "How many", "Each", "Amount"], extras, 1)) : "",
    section("Rates", keyValues(rates, true)),

    /* The booking amount, beside who books and pays. */
    `<tr><td style="padding:22px 28px 0">${table(`<tr>`
      + td(`width:50%;vertical-align:top;padding-right:12px`,
        `<div style="border:1px solid ${LINE};border-left:4px solid ${ORANGE};background:${PEACH};padding:14px 16px">`
        + `<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:${ORANGE}">BOOKING AMOUNT</div>`
        + `<div style="font-size:24px;font-weight:700;color:${INK};padding-top:4px;white-space:nowrap">${esc(amount)}`
        + ` <span style="font-size:13px;font-weight:400;color:${GREY}">(INR)</span></div></div>`)
      + td(`width:50%;vertical-align:top;text-align:right;font-size:13px;line-height:1.5;color:${GREY}`,
        `<div style="font-weight:700;color:${INK}">Booked &amp; payable by</div>`
        + payerLines.map((x) => `<div>${esc(x)}</div>`).join(""))
      + `</tr>`)}</td></tr>`,

    section("Conditions & policies",
      sub("Cancellation policy") + voucherTerms(f).map((l) => para(esc(l), "margin:0 0 4px")).join("")
      + (policies.length ? sub("Hotel policies") + policies.map((l) => para(esc(l), "margin:0 0 4px")).join("") : "")
      + `<div style="padding-top:8px">${keyValues(times)}</div>`),

    /* Online check-in: only when the message carries the guest's own link. */
    b.checkIn ? `<tr><td style="padding:22px 28px 0">`
      + `<div style="border:1px solid ${LINE};padding:16px 18px">`
      + para("<strong>Check in online</strong> - fill in your details and ID before you arrive, and save time at the desk.")
      + `<a href="${esc(b.checkIn)}" style="display:inline-block;background:${ORANGE};color:#FFFFFF;font-family:${FONT};`
      + `font-size:14px;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:6px">Check in online</a>`
      + `<div style="font-family:${FONT};font-size:12px;color:${GREY};padding-top:8px;word-break:break-all">${esc(b.checkIn)}</div>`
      + `</div></td></tr>` : "",

    /* The foot. */
    `<tr><td style="padding:26px 28px 24px">`
      + `<div style="border-top:1px solid ${LINE};padding-top:14px">`
      + para(esc(automated), `font-size:12px;color:${GREY};font-weight:700;text-align:center`)
      + para(`For any query: ${esc(query)}`, `font-size:12px;color:${GREY};text-align:center`)
      + para(esc(office), `font-size:11px;color:${GREY};text-align:center;margin:0`)
      + `</div></td></tr>`,
    "</table>",
    "<!--[if mso]></td></tr></table><![endif]-->",
    "</td></tr></table>",
    "</body></html>",
  ].filter(Boolean).join("\n");

  return { html, text };
}

/** The voucher email's PDF and body, from one reading of the booking's facts -
    or null where the booking is not confirmed. The message's check-in link is
    in both (D27-264). */
export async function confirmationEmail(
  client: Client, reservationId: string, checkInLink: string | null,
): Promise<(VoucherEmail & { file: SendableFile }) | null> {
  const facts = await voucherFacts(client, reservationId);
  if (!facts) return null;
  const f = { ...facts, checkInLink };
  return { file: await fileOf(f), ...voucherEmail(f) };
}
