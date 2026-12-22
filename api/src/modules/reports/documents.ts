import { Hono } from "hono";
import { withSession } from "../../auth.ts";
import { noteFileTaken } from "../../filesTaken.ts";
import { BUILT_KEYS, buildReport, paramsProblem, switchedOff } from "./build.ts";
import { BAR_STOCK_OFF } from "../stores/index.ts";
import { propertyFor, isoDateParam } from "./figures.ts";
import { gstr1Data, gstr1Json } from "./builders/gst.ts";
import type { ReportParams } from "./document.ts";
import { applyView, readView } from "./view.ts";

/* ══════════════════════════════════════════════════════════════════
   GET /:code/reports/<key> — a report, as the screen draws it

   One route per report, each spelled out rather than one `:key` route,
   so the master's `/:code/reports/<key>.pdf` (and .xlsx, .csv) can
   never be answered here by mistake.

   Every parameter is optional and checked: as on the property's
   business date, in its month and its year. A malformed one is refused
   in a sentence, never guessed at.
   ══════════════════════════════════════════════════════════════════ */

export const documents = new Hono<{ Variables: { subject: string } }>();

/** A report's question, checked: everything but the as-on date, which is the
    property's business date when absent. The screen's route and the email's
    (emails.ts) read it alike. A malformed part is refused in a sentence. */
export function readQuery(
  key: string, q: Record<string, string | undefined>,
): { error: string } | { asOn: string | undefined; rest: Omit<ReportParams, "asOn"> } {
  const asOn = q["asOn"] === undefined ? undefined : isoDateParam(q["asOn"]);
  if (asOn === null) return { error: "The date must be written YYYY-MM-DD." };
  if (q["month"] !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(q["month"])) {
    return { error: "The month must be written YYYY-MM." };
  }
  if (q["year"] !== undefined && !/^\d{4}$/.test(q["year"])) return { error: "The year must be four digits." };
  const from = q["from"] === undefined ? undefined : isoDateParam(q["from"]);
  if (from === null) return { error: "The first date must be written YYYY-MM-DD." };
  const missing = paramsProblem(key, q["supplier"], q["account"]);
  if (missing) return { error: missing };
  if (q["by"] !== undefined && !["business", "settlement", "collection"].includes(q["by"])) {
    return { error: "Business activity is by business, settlement or collection." };
  }
  if (q["per"] !== undefined && !["day", "month"].includes(q["per"])) {
    return { error: "The columns are day-wise or month-wise." };
  }
  const sales = itemSalesQuery(q);
  if ("error" in sales) return sales;
  return {
    asOn,
    rest: {
      ...(q["month"] ? { month: q["month"] } : {}),
      ...(q["year"] ? { year: Number(q["year"]) } : {}),
      ...(from ? { from } : {}),
      ...(q["ignoreZero"] !== undefined ? { ignoreZero: q["ignoreZero"] === "1" } : {}),
      ...(q["supplier"] ? { supplier: q["supplier"] } : {}),
      ...(q["account"] ? { account: q["account"] } : {}),
      ...(q["by"] ? { by: q["by"] as NonNullable<ReportParams["by"]> } : {}),
      ...(q["per"] ? { per: q["per"] as NonNullable<ReportParams["per"]> } : {}),
      ...sales,
    },
  };
}

/** Item sales' filters (release 44), checked: ids are ids, the rest from
    their lists. The file routes (routes/reportFiles.ts) read them here too. */
export function itemSalesQuery(q: Record<string, string | undefined>):
  { error: string } | Pick<ReportParams, "outlet" | "billType" | "takenBy" | "kitchen" | "mode" | "till" | "timeFrom" | "timeTo"> {
  for (const k of ["outlet", "takenBy", "kitchen", "till"] as const) {
    if (q[k] !== undefined && !UUID.test(q[k])) return { error: `The ${k === "takenBy" ? "person" : k} picked is not one this system knows.` };
  }
  /* Release 45: a time of day is two clock times together, 24-hour. */
  for (const k of ["timeFrom", "timeTo"] as const) {
    if (q[k] !== undefined && !CLOCK.test(q[k])) return { error: "A time of day must be written HH:MM, on the 24-hour clock." };
  }
  if ((q["timeFrom"] === undefined) !== (q["timeTo"] === undefined)) {
    return { error: "Give both the time to start and the time to end, or neither." };
  }
  if (q["billType"] !== undefined && !["dine_in", "parcel", "room_service"].includes(q["billType"])) {
    return { error: "The bill type is dine-in, parcel or room service." };
  }
  if (q["mode"] !== undefined && !["group", "detail"].includes(q["mode"])) {
    return { error: "Item sales is by group or detailed." };
  }
  return {
    ...(q["outlet"] ? { outlet: q["outlet"] } : {}),
    ...(q["billType"] ? { billType: q["billType"] as NonNullable<ReportParams["billType"]> } : {}),
    ...(q["takenBy"] ? { takenBy: q["takenBy"] } : {}),
    ...(q["kitchen"] ? { kitchen: q["kitchen"] } : {}),
    ...(q["mode"] ? { mode: q["mode"] as NonNullable<ReportParams["mode"]> } : {}),
    ...(q["till"] ? { till: q["till"] } : {}),
    ...(q["timeFrom"] && q["timeTo"] ? { timeFrom: q["timeFrom"], timeTo: q["timeTo"] } : {}),
  };
}
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

for (const key of BUILT_KEYS) {
  documents.get(`/:code/reports/${key}`, async (c) => {
    const query = readQuery(key, c.req.query());
    if ("error" in query) return c.json({ error: query.error }, 400);
    /* The search and the sort (2 December), as the file routes apply them. */
    const view = readView(c.req.query());
    if ("error" in view) return c.json({ error: view.error }, 400);

    const doc = await withSession(c.get("subject"), async (client) => {
      const property = await propertyFor(client, c.req.param("code"));
      if (!property) return null;
      const params: ReportParams = { asOn: query.asOn ?? property.businessDate, ...query.rest };
      if (await switchedOff(client, property.id, key)) return "off" as const;
      return buildReport(client, property.id, key, params);
    });

    if (doc === "off") return c.json({ error: BAR_STOCK_OFF }, 403);
    return doc ? c.json(applyView(doc, view)) : c.json({ error: "No such property." }, 404);
  });
}

/* ══════════════════════════════════════════════════════════════════
   GET /:code/reports/gstr-1.json?month=YYYY-MM — the GSTR-1 file
   (D27-383 item 4)

   The GST Returns Offline Tool's JSON for one GSTIN and month, from the
   same figures the GSTR-1 screen draws (gstr1Data), so the file and the
   screen cannot differ. Refused, in sentences, while anything on the
   screen's "To put right" list stands: a file that does not match the
   invoices issued is worse than no file. Who: roleGate (`report` export).
   ══════════════════════════════════════════════════════════════════ */
documents.get("/:code/reports/gstr-1.json", async (c) => {
  const month = c.req.query("month");
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return c.json({ error: "The month must be written YYYY-MM." }, 400);
  }
  const result = await withSession(c.get("subject"), async (client) => {
    const property = await propertyFor(client, c.req.param("code"));
    if (!property) return null;
    return { property, data: await gstr1Data(client, property, month ?? property.businessDate.slice(0, 7)) };
  });
  if (!result) return c.json({ error: "No such property." }, 404);
  const { property, data } = result;
  if (data.problems.length) {
    return c.json({ error: `The GSTR-1 file was not made. ${data.problems.join(" ")}`, problems: data.problems }, 409);
  }
  await noteFileTaken(c.get("subject"), property.id, `GSTR-1 file, ${data.month}`, "json", null);
  return c.body(JSON.stringify(gstr1Json(data)), 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${property.code}-GSTR1-${data.gstin}-${data.month}.json"`,
    "Cache-Control": "no-store",
  });
});
