import type { Client } from "../../../db.ts";
import { col, row, total, band, round2, reportDate, type ReportDoc, type ReportRow } from "../document.ts";
import { heading, type Property } from "../figures.ts";

/* ══════════════════════════════════════════════════════════════════
   NC BILLS (the owner, 16 November: "date wise NC order list, approval
   comment")

   Every bill given free (D27-351) over a range of days, by outlet and day:
   the bill, its table and section, its value at menu prices (D27-394), the
   reason, the waiter who asked (a request to the GM, D27-363), who gave it,
   when, and the GM's note on the yes. Close restaurant day shows one day's;
   this is the same list over any days. Read only; no sales figure counts
   these bills (they read `status = 'settled'`).

   What was given (the owner, 2 December): each bill's items in a column,
   and every item given free added up by item. The live lines only - a
   struck line is in no bill's value (app.pos_order_by_tax reads `not
   voided`), so it is in neither. A bill's number opens it in Bill history.
   ══════════════════════════════════════════════════════════════════ */

interface Nc {
  id: string; outlet: string; day: string; order_no: string; table_ref: string | null; section: string | null;
  value: string; reason: string | null; asked: string | null; given: string | null;
  at: string | null; note: string | null;
}

/* UTC with a Z: the renderers print it in the property's time (voids.ts). */
const AT = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;

export async function ncBillsReport(client: Client, property: Property, from: string, to: string): Promise<ReportDoc> {
  const { rows } = await client.query<Nc>(
    `with who as (
       /* A colleague's name through app.hotel_people (149), as the voids report. */
       select distinct on (id) id, full_name
         from (select id, full_name from app.hotel_people($1) union all select id, full_name from staff) p
        order by id)
     select o.id::text, ou.name as outlet, to_char(o.business_date, 'YYYY-MM-DD') as day, o.order_no, o.table_ref,
            sec.name as section, (select net from app.pos_order_total(o.id))::text as value,
            /* ...or app.colleague_name's (096): who leaves out the Owner, a group
               administrator rostered at no hotel (D19-2). */
            o.nc_reason as reason, coalesce(a.full_name, app.colleague_name(rq.requested_by, $1)) as asked,
            coalesce(g.full_name, app.colleague_name(o.nc_by, $1)) as given,
            to_char(o.nc_at at time zone 'UTC', ${AT}) as at, rq.decision_note as note
       from pos_orders o
       join pos_outlets ou on ou.id = o.outlet_id
       left join pos_tables t on t.id = o.table_id
       left join pos_sections sec on sec.id = t.section_id
       left join lateral (
         /* The approver's note is on the approval (076); a rejection's on the request. */
         select r.requested_by, coalesce(ap.decision_note, r.decision_note) as decision_note
           from pos_requests r left join approvals ap on ap.id = r.approval_id
          where r.order_id = o.id and r.kind = 'no_charge' and r.status = 'approved'
          order by r.decided_at desc limit 1) rq on true
       left join who a on a.id = rq.requested_by
       left join who g on g.id = o.nc_by
      where o.hotel_id = $1 and o.status = 'no_charge'
        and o.business_date between $2::date and $3::date
      order by ou.name, o.business_date, o.nc_at, o.order_no`,
    [property.id, from, to]);

  /* The bills' live lines, named as Item sales names them (a size in brackets). */
  const { rows: lines } = await client.query<{
    order_id: string; item: string; category: string; qty: string; amount: string;
  }>(
    `select l.order_id::text, coalesce(i.name || coalesce(' (' || v.label || ')', ''), l.name) as item,
            case when l.charge then 'Other charges' else coalesce(c.name, 'Other') end as category, l.qty::text, round(l.qty * l.unit_price, 2)::text as amount
       from pos_order_lines l
       join pos_orders o on o.id = l.order_id
       left join pos_menu_items i on i.id = l.item_id
       left join pos_item_variations v on v.id = l.variation_id
       left join pos_menu_categories c on c.id = i.category_id
      where o.hotel_id = $1 and o.status = 'no_charge' and not l.voided
        and o.business_date between $2::date and $3::date
      order by l.id`,
    [property.id, from, to]);
  const itemsOf = new Map<string, string[]>();
  const given = new Map<string, { item: string; category: string; qty: number; value: number }>();
  for (const l of lines) {
    itemsOf.set(l.order_id, [...(itemsOf.get(l.order_id) ?? []), `${Number(l.qty)} × ${l.item}`]);
    const key = JSON.stringify([l.item, l.category]);
    const g = given.get(key) ?? { item: l.item, category: l.category, qty: 0, value: 0 };
    g.qty += Number(l.qty);
    g.value += Number(l.amount);
    given.set(key, g);
  }
  const byItem = [...given.values()]
    .map((g) => ({ ...g, qty: round2(g.qty), value: round2(g.value) }))
    .sort((a, b) => b.value - a.value || a.item.localeCompare(b.item));
  /* The bill, opened in Bill history (the owner, 2 December). */
  const billPath = (id: string) => `/pos/${property.code}/bill-history?order=${id}`;

  const sum = (list: Nc[]) => round2(list.reduce((s, r) => s + Number(r.value), 0));
  const outlets = [...new Set(rows.map((r) => r.outlet))];
  const summary: ReportRow[] = [];
  const detail: ReportRow[] = [];
  for (const outlet of outlets) {
    const mine = rows.filter((r) => r.outlet === outlet);
    for (const day of [...new Set(mine.map((r) => r.day))]) {
      const today = mine.filter((r) => r.day === day);
      summary.push(row({ outlet, day, bills: today.length, value: sum(today) }));
      detail.push(band("bill", `${outlet}, ${reportDate(day)}`));
      for (const r of today) {
        detail.push(row({
          bill: r.order_no, table: r.table_ref, section: r.section, items: itemsOf.get(r.id)?.join(", ") ?? null,
          value: round2(Number(r.value)), reason: r.reason, asked: r.asked, given: r.given, at: r.at, note: r.note,
        }, { links: { bill: billPath(r.id) } }));
      }
    }
    summary.push(total({ outlet: `${outlet}, all days`, day: null, bills: mine.length, value: sum(mine) }));
  }
  if (outlets.length > 1) summary.push(total({ outlet: "All outlets", day: null, bills: rows.length, value: sum(rows) }));

  return {
    report: "nc-bills", title: "NC bills", property: heading(property), orientation: "landscape",
    facts: [{ label: "From", value: from, kind: "date" }, { label: "To", value: to, kind: "date" }],
    sections: [
      { key: "nc-summary", title: "Totals, by outlet and day",
        columns: [col("outlet", "Outlet", "text"), col("day", "Day", "date"),
          col("bills", "Bills", "count"), col("value", "Value at menu prices", "money")],
        rows: summary,
        empty: "No bill was given free in these days." },
      { key: "nc-detail", title: "Every NC bill, by outlet and day",
        columns: [
          col("bill", "Bill", "text"), col("table", "Table", "text"), col("section", "Section", "text"),
          col("items", "Items", "text"), col("value", "Value", "money"), col("reason", "Reason", "text"), col("asked", "Asked by", "text"),
          col("given", "Given / approved by", "text"), col("at", "When", "datetime"),
          col("note", "Approval comment", "text"),
        ],
        rows: detail,
        empty: "Nothing to list for these days." },
      { key: "nc-items", title: "Items given free, by item",
        columns: [col("item", "Item", "text"), col("category", "Category", "text"),
          col("qty", "Quantity", "ratio"), col("value", "Value at menu prices", "money")],
        rows: byItem.length ? [
          ...byItem.map((g) => row({ item: g.item, category: g.category, qty: g.qty, value: g.value })),
          total({
            item: "All items", category: null,
            qty: round2(byItem.reduce((s, g) => s + g.qty, 0)), value: round2(byItem.reduce((s, g) => s + g.value, 0)),
          }),
        ] : [],
        empty: "No item was given free in these days." },
    ],
    footnotes: [
      "Value is the bill at menu prices before GST: what it would have been had it been charged. It is in no sales or tax figure.",
      "Items are the bill's lines as given, a dish's size in brackets; a line struck off the bill is not among them. Items given free adds them up by item at menu prices before GST, the most valuable first.",
      "A bill's number opens it in Bill history.",
      "Asked by is the waiter or cashier whose request it was, when it was one; Given / approved by is the owner, Admin or GM who gave it or said yes. Approval comment is what they wrote on the yes, when they wrote one.",
      "Days are business days. A voided bill is not NC and is in the Voids report.",
    ],
  };
}
