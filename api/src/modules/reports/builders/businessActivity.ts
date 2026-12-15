import type { Client } from "../../../db.ts";
import { col, row, total, band, round2, type ReportDoc, type ReportRow, type ReportSection } from "../document.ts";
import { dailyFigures, dailyExtras, dailyPayments, heading, LIVE, type Property } from "../figures.ts";
import { EXTRA_KINDS, PAY_METHODS, POS_METHODS, posRows } from "./manager.ts";

/* ══════════════════════════════════════════════════════════════════
   BUSINESS ACTIVITY (release 42, pan-old-soft build 9)

   HotelMate's daily screen at Hill Top, in three tabs over any From and To,
   a column per day or per month and a Total:
     business     what was sold, by outlet: rooms, the front office's other
                  charges, and each restaurant outlet's dine-in, parcel and
                  room service - without tax, as the Manager report's
                  Revenue Summary
     settlement   how it was paid, by way of payment: the Manager report's
                  Payment (front office) and POS Payment Summary (restaurant),
                  then the money taken across both
     collection   who took that money, way by way

   THE MANAGER REPORT'S OWN FIGURES. Every series here is read by the same
   functions the Manager report reads - dailyFigures, dailyExtras,
   dailyPayments and posRows - so a day's column is that day's "Today" there.
   api/test/modules/reports/businessActivity.test.ts holds the two together.
   The one read of its own is who took front-office money, which is
   dailyPayments' definition with the person kept (the Cashier shift's).
   ══════════════════════════════════════════════════════════════════ */

export type ActivityTab = "business" | "settlement" | "collection";
export const ACTIVITY_TABS: readonly ActivityTab[] = ["business", "settlement", "collection"];
export type ActivityPer = "day" | "month";
/** Day-wise columns for at most this many days; a longer window is month-wise, and says so. */
export const MAX_DAY_COLUMNS = 62;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const addDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** A figure per column: a day (YYYY-MM-DD) or a month (YYYY-MM). */
type Series = Map<string, number>;

const TAB_TITLE: Record<ActivityTab, string> = {
  business: "Business", settlement: "Settlement", collection: "Collection",
};

/* What the restaurant's order kinds are called here (pos_orders.order_type). */
const KIND_LINES: Array<[string, readonly string[]]> = [
  ["Dine-in", ["dine_in"]],
  ["Parcel", ["takeaway", "delivery"]],
  ["Room service", ["room_service"]],
];

/* Money in the hand: the front office's ways, and the till's three that are money. */
const MONEY_LABEL = new Map(PAY_METHODS.map(([k, label]) => [k, label]));
MONEY_LABEL.set("unrecorded", "Method not recorded");
const POS_MONEY = ["cash", "card", "upi"];

export async function businessActivity(
  client: Client, property: Property, from: string, to: string,
  tab: ActivityTab = "business", asked: ActivityPer = "day",
): Promise<ReportDoc> {
  const hotelId = property.id;
  const days: string[] = [];
  for (let d = from; d <= to; d = addDay(d)) days.push(d);
  const per: ActivityPer = asked === "day" && days.length > MAX_DAY_COLUMNS ? "month" : asked;
  const keyOf = (date: string) => (per === "day" ? date : date.slice(0, 7));
  const keys = [...new Set(days.map(keyOf))];
  const labelOf = (k: string) => per === "day"
    ? `${k.slice(8, 10)}/${k.slice(5, 7)}`
    : `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;

  const columns = [
    col("label", "Particulars", "text"),
    ...keys.map((k) => col(k, labelOf(k), "money")),
    col("total", "Total", "money"),
  ];
  const put = (s: Series, date: string, v: number) => s.set(keyOf(date), (s.get(keyOf(date)) ?? 0) + v);
  const sum = (...xs: Series[]) => {
    const s: Series = new Map();
    for (const x of xs) for (const [k, v] of x) s.set(k, (s.get(k) ?? 0) + v);
    return s;
  };
  const cells = (label: string, s: Series) => {
    const c: Record<string, number | string> = { label };
    let t = 0;
    for (const k of keys) { const v = round2(s.get(k) ?? 0); c[k] = v; t += v; }
    c["total"] = round2(t);
    return c;
  };
  const line = (label: string, s: Series, indent?: 1): ReportRow => row(cells(label, s), indent ? { indent } : {});
  const sumLine = (label: string, s: Series): ReportRow => total(cells(label, s));
  const any = (s: Series) => [...s.values()].some((v) => round2(v) !== 0);
  const section = (key: string, title: string, rows: ReportRow[], empty?: string): ReportSection =>
    ({ key, title, columns, rows, ...(empty ? { empty } : {}) });

  /* ── The restaurant, outlet by outlet ─────────────────────────────── */
  const pos = await posRows(client, hotelId, from, to);

  /* ── Money: the front office by way, the till by way ──────────────── */
  const foByWay = async () => {
    const byWay = new Map<string, Series>();
    for (const p of await dailyPayments(client, hotelId, from, to)) {
      if (p.method === "city_ledger") continue;  // a bill sent to a company: no money (D17-74)
      if (!byWay.has(p.method)) byWay.set(p.method, new Map());
      put(byWay.get(p.method)!, p.date, p.amount);
    }
    return byWay;
  };
  const posByWay = () => {
    const byWay = new Map<string, Series>();
    for (const t of pos.tenders) {
      if (!byWay.has(t.method)) byWay.set(t.method, new Map());
      put(byWay.get(t.method)!, t.date, Number(t.amount));
    }
    return byWay;
  };

  let sections: ReportSection[];
  const notes: string[] = [];

  if (tab === "business") {
    const rooms: Series = new Map();
    for (const d of await dailyFigures(client, hotelId, from, to)) put(rooms, d.date, d.room);
    /* The Manager report's Extra Revenue: its kinds and the discount. */
    const extraKeys = new Set([...EXTRA_KINDS.map(([k]) => k), "discount"]);
    const others: Series = new Map();
    for (const e of await dailyExtras(client, hotelId, from, to)) if (extraKeys.has(e.bucket)) put(others, e.date, e.amount);

    const rows: ReportRow[] = [line("Rooms", rooms), line("Other charges (front office)", others)];
    const outletTotals: Series[] = [];
    for (const outlet of pos.outlets) {
      rows.push(band("label", outlet.name));
      const ofKinds = (kinds: readonly string[]) => {
        const s: Series = new Map();
        const mine = <T extends { outlet: string; kind: string }>(xs: T[]) =>
          xs.filter((x) => x.outlet === outlet.id && kinds.includes(x.kind));
        for (const c of mine(pos.cats)) put(s, c.date, Number(c.net));
        for (const r of mine(pos.rates)) put(s, r.date, Number(r.service) - Number(r.discount));
        for (const o of mine(pos.offs)) put(s, o.date, Number(o.round_off));
        return s;
      };
      const parts = KIND_LINES.map(([label, kinds]) => ({ label, s: ofKinds(kinds) }));
      for (const p of parts) rows.push(line(p.label, p.s, 1));
      const outletTotal = sum(...parts.map((p) => p.s));
      rows.push(sumLine(`Total ${outlet.name}`, outletTotal));
      outletTotals.push(outletTotal);
    }
    rows.push(sumLine("Total business (without tax)", sum(rooms, others, ...outletTotals)));
    sections = [section("business", "Business, by outlet", rows)];
    notes.push(
      "Without tax, as the Manager report's Revenue Summary: Rooms is its Room Revenue, Other charges its Extra Revenue (the discount given at the front office inside it), each outlet its Total Revenue without Tax, here split by the kind of order.",
      "A restaurant bill charged to a room is counted once, in its outlet, never again under Other charges.",
    );
  } else if (tab === "settlement") {
    const fo = await foByWay();
    const till = posByWay();
    const foRows: ReportRow[] = [];
    for (const [key, label, always] of PAY_METHODS) {
      const s = fo.get(key) ?? new Map();
      if (always || any(s)) foRows.push(line(label, s));
    }
    if (any(fo.get("unrecorded") ?? new Map())) foRows.push(line("Method not recorded", fo.get("unrecorded")!));
    foRows.push(sumLine("Total", sum(...fo.values())));

    const posRowsOut: ReportRow[] = [];
    for (const [key, label] of POS_METHODS) {
      const s = till.get(key) ?? new Map();
      if (key !== "function" || any(s)) posRowsOut.push(line(label, s));
    }
    posRowsOut.push(sumLine("Total", sum(...till.values())));

    const moneyRows: ReportRow[] = [];
    const money: Series[] = [];
    for (const key of [...MONEY_LABEL.keys()]) {
      const s = sum(fo.get(key) ?? new Map(), POS_MONEY.includes(key) ? till.get(key) ?? new Map() : new Map());
      money.push(s);
      if (any(s) || ["cash", "upi", "card"].includes(key)) moneyRows.push(line(MONEY_LABEL.get(key)!, s));
    }
    moneyRows.push(sumLine("Money taken", sum(...money)));
    sections = [
      section("front-office", "Front office", foRows),
      section("restaurant", "Restaurant", posRowsOut),
      section("money", "Money taken, by way of payment", moneyRows),
    ];
    notes.push(
      "Front office is the Manager report's Payment, net of refunds; Restaurant its POS Payment Summary, every outlet together.",
      "Money taken is the front office's money and the restaurant's cash, card and UPI. A restaurant bill posted to a room or a function is paid at the front office, and the owner's allowance is not money, so neither is counted twice.",
      "A bill sent to a company (the City ledger) is not money taken.",
    );
  } else {
    /* Who took the front office's money: dailyPayments' rows with the person. */
    const { rows: foPeople } = await client.query<{ date: string; by: string | null; method: string; amount: string }>(
      `select to_char(fp.business_date, 'YYYY-MM-DD') as date, fp.posted_by::text as by,
              coalesce(p.method, rf.method, 'unrecorded') as method, (-sum(fp.amount))::text as amount
         from folio_postings fp
         left join payments p on p.posting_id = fp.id
         left join refunds rf on rf.posting_id = fp.id
        where fp.hotel_id = $1 and fp.category in ('payment', 'refund') and ${LIVE}
          and fp.business_date between $2::date and $3::date
          and coalesce(p.method, '') <> 'city_ledger'
        group by 1, 2, 3`,
      [hotelId, from, to],
    );
    const people = new Map<string, Map<string, Series>>();  // person -> way -> series
    const take = (by: string | null, method: string, date: string, v: number) => {
      const who = by ?? "";
      if (!people.has(who)) people.set(who, new Map());
      const ways = people.get(who)!;
      if (!ways.has(method)) ways.set(method, new Map());
      put(ways.get(method)!, date, v);
    };
    for (const r of foPeople) take(r.by, r.method, r.date, Number(r.amount));
    for (const t of pos.tenders) if (POS_MONEY.includes(t.method)) take(t.by, t.method, t.date, Number(t.amount));

    const ids = [...people.keys()].filter(Boolean);
    const { rows: names } = await client.query<{ id: string; name: string | null }>(
      /* app.colleague_name (096), not app.hotel_people: the Owner is a group
         administrator, rostered at no hotel, so the GM read the Owner's own
         takings as "Not on record" (D15-9). */
      `select x.id::text, coalesce(s.full_name, app.colleague_name(x.id, $1)) as name
         from unnest($2::uuid[]) as x(id)
         left join staff s on s.id = x.id`,
      [hotelId, ids],
    );
    const nameOf = new Map(names.map((n) => [n.id, n.name ?? "Not on record"]));
    const order = [...people.keys()].sort((a, b) =>
      (a ? nameOf.get(a) ?? "" : "￿").localeCompare(b ? nameOf.get(b) ?? "" : "￿"));

    const rows: ReportRow[] = [];
    const all: Series[] = [];
    for (const who of order) {
      const name = who ? nameOf.get(who) ?? "Not on record" : "Not on record";
      rows.push(band("label", name));
      const ways = people.get(who)!;
      for (const key of [...MONEY_LABEL.keys()].filter((k) => ways.has(k))) rows.push(line(MONEY_LABEL.get(key)!, ways.get(key)!, 1));
      const theirs = sum(...ways.values());
      rows.push(sumLine(`Total ${name}`, theirs));
      all.push(theirs);
    }
    rows.push(sumLine("Money taken", sum(...all)));
    sections = [section("collection", "Collection, by the person who took it", rows, "Nobody took any money in these days.")];
    notes.push(
      "The same money as Settlement's Money taken, by the person who took it: at the front office who posted the receipt (a refund comes off the hand that gave it), at the restaurant who took the tender.",
      "\"Not on record\" is money posted before this system recorded who took it.",
    );
  }

  if (per !== asked) notes.unshift(`Day-wise columns are for up to ${MAX_DAY_COLUMNS} days; these ${days.length} days are shown month by month.`);
  notes.push("A \"-\" means the figure is not held in this system. It is not a zero.");

  return {
    report: "business-activity",
    title: `Business activity - ${TAB_TITLE[tab]}`,
    property: heading(property),
    orientation: "landscape",
    facts: [
      { label: "From", value: from, kind: "date" },
      { label: "To", value: to, kind: "date" },
      { label: "Columns", value: per === "day" ? "Day-wise" : "Month-wise", kind: "text" },
      { label: "Currency", value: property.currency, kind: "text" },
    ],
    sections,
    footnotes: notes,
  };
}
