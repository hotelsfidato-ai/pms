import type { Client } from "../../../db.ts";
import { col, row, total, band, round2, pct, type ReportDoc, type ReportRow, type ReportParams } from "../document.ts";
import { heading, type Property } from "../figures.ts";

/* ══════════════════════════════════════════════════════════════════
   ITEM SALES (the owner, 16 November: "we are getting sale as per
   category; we need the sale of each item sold")

   Each dish, drink and add-on sold over a range of days, by outlet and
   menu category: how many, gross, the discount on it, net and its
   share of the net. A dish's sizes are separate lines - "Paneer Tikka
   (Half)", "(Full)". Paid bills only. Gross is read the way the Manager
   report's "Category -" figures are (price x quantity, before the bill's
   discount and GST). An item's own discount (353) is on that item, and the
   bill's, as the till resolved both (app.pos_order_by_tax), is shared over
   its lines by what each has left, so
   a category's gross and an outlet's discount here are the Manager
   report's for the same days.

   Release 45: the till (who took the payment) and a time of day, each day
   of the range, on the hotel's clock. The time is when the bill was PAID
   (settled_at): the report's date is the business day, a day that can run
   past midnight, so the time says when within it. A range such as 22:00 to
   02:00 runs across midnight; both ends are inclusive to the minute.

   Items given free (the owner, 28 December: "NC Items also should be
   included in itemised sale") are a section of their own, at menu prices,
   and never in gross, discount, net or % share: an NC bill is no sale
   (D27-394). The same filters, but for the till, which took no payment for
   them; their time of day is when the bill was given free (nc_at).

   Release 44 (pan-old-soft gap 2, HotelMate's item summary): filters by
   outlet, bill type, the person who took the order and kitchen, and a
   group (by category) or detailed (every item) view.
   ══════════════════════════════════════════════════════════════════ */

/** What the bill types are called here (pos_orders.order_type), as Business activity names them. */
export const BILL_TYPES: Record<NonNullable<ReportParams["billType"]>, { label: string; kinds: string[] }> = {
  dine_in: { label: "Dine-in", kinds: ["dine_in"] },
  parcel: { label: "Parcel", kinds: ["takeaway", "delivery"] },
  room_service: { label: "Room service", kinds: ["room_service"] },
};

interface Sold { outlet: string; category: string; item: string; qty: string; gross: string; discount: string }
type Choice = { value: string; label: string };

export async function itemSalesReport(
  client: Client, property: Property, from: string, to: string, p: Partial<ReportParams> = {},
): Promise<ReportDoc> {
  const kinds = p.billType ? BILL_TYPES[p.billType].kinds : null;
  /* Each bill's discount once (the till's), and its lines' value, then each
     line's share by value. "Taken by" is the waiter named on the bill; where
     none was named, whoever put the dish on (decided under D27-396). */
  const { rows } = await client.query<Sold>(
    `with bills as (
       select o.id, o.outlet_id, o.order_type, o.waiter_id, o.settled_by,
              app.hotel_clock(o.hotel_id, o.settled_at, 'HH24:MI') as clk,
              (select coalesce(sum(r.discount), 0) from app.pos_order_by_tax(o.id) r) as disc,
              (select coalesce(sum(round(x.qty * x.unit_price, 2)), 0)
                 from pos_order_lines x where x.order_id = o.id and not x.voided
                  /* No bill discount is on a charge with no tax (354). */
                  and x.tax_scheme <> 'none') as value,
              app.pos_order_item_discount(o.id) as own
         from pos_orders o
        where o.hotel_id = $1 and o.status = 'settled'
          and o.business_date between $2::date and $3::date
          and ($4::uuid is null or o.outlet_id = $4::uuid)
          and ($5::text[] is null or o.order_type = any($5::text[]))
     )
     select ou.name as outlet, case when l.charge then 'Other charges' else coalesce(c.name, 'Other') end as category,
            coalesce(i.name || coalesce(' (' || v.label || ')', ''), l.name) as item,
            sum(l.qty)::text as qty, sum(round(l.qty * l.unit_price, 2))::text as gross,
            sum(d.own + case when l.tax_scheme = 'none' or b.value = b.own then 0
                     else (round(l.qty * l.unit_price, 2) - d.own) * (b.disc - b.own) / (b.value - b.own) end)::text as discount
       from bills b
       join pos_outlets ou on ou.id = b.outlet_id
       join pos_order_lines l on l.order_id = b.id and not l.voided
       cross join lateral (select app.pos_line_discount(l.discount_type, l.discount_value, l.qty, l.unit_price) as own) d
       left join pos_menu_items i on i.id = l.item_id
       left join pos_item_variations v on v.id = l.variation_id
       left join pos_menu_categories c on c.id = i.category_id
      where ($6::uuid is null or coalesce(b.waiter_id, l.added_by) = $6::uuid)
        and ($8::uuid is null or b.settled_by = $8::uuid)
        and ($9::text is null
             or case when $9 <= $10 then b.clk between $9 and $10 else b.clk >= $9 or b.clk <= $10 end)
        /* The KOT it went on; a line from before 211 stamped none, so its dish's kind now. */
        and ($7::uuid is null
             or coalesce(l.kot_kind_id, case when l.item_id is not null
                                            then app.pos_kot_kind_for(l.hotel_id, l.item_id) end) = $7::uuid)
      group by 1, 2, 3
      order by 1, 2, 3`,
    [property.id, from, to, p.outlet ?? null, kinds, p.takenBy ?? null, p.kitchen ?? null,
     p.till ?? null, p.timeFrom ?? null, p.timeTo ?? null]);

  const { rows: free } = await client.query<Pick<Sold, "outlet" | "category" | "item" | "qty"> & { value: string }>(
    `select ou.name as outlet, case when l.charge then 'Other charges' else coalesce(c.name, 'Other') end as category,
            coalesce(i.name || coalesce(' (' || v.label || ')', ''), l.name) as item,
            sum(l.qty)::text as qty, sum(round(l.qty * l.unit_price, 2))::text as value
       from pos_orders o
       join pos_outlets ou on ou.id = o.outlet_id
       join pos_order_lines l on l.order_id = o.id and not l.voided
       cross join lateral (select app.hotel_clock(o.hotel_id, o.nc_at, 'HH24:MI') as clk) t
       left join pos_menu_items i on i.id = l.item_id
       left join pos_item_variations v on v.id = l.variation_id
       left join pos_menu_categories c on c.id = i.category_id
      where o.hotel_id = $1 and o.status = 'no_charge'
        and o.business_date between $2::date and $3::date
        and ($4::uuid is null or o.outlet_id = $4::uuid)
        and ($5::text[] is null or o.order_type = any($5::text[]))
        and ($6::uuid is null or coalesce(o.waiter_id, l.added_by) = $6::uuid)
        and ($7::uuid is null
             or coalesce(l.kot_kind_id, case when l.item_id is not null
                                            then app.pos_kot_kind_for(l.hotel_id, l.item_id) end) = $7::uuid)
        and ($8::text is null
             or case when $8 <= $9 then t.clk between $8 and $9 else t.clk >= $8 or t.clk <= $9 end)
      group by 1, 2, 3
      order by 1, 2, 3`,
    [property.id, from, to, p.outlet ?? null, kinds, p.takenBy ?? null, p.kitchen ?? null,
     p.timeFrom ?? null, p.timeTo ?? null]);

  /* What the filters offer: every outlet and kitchen, and whoever took an
     order in these days - whatever is picked, so the lists do not shrink.
     A name is `staff`'s, or app.colleague_name's (096) for the Owner: a group
     administrator is rostered at no hotel, so a GM cannot read their `staff`
     row and could not pick the Owner's till (MEMORY 518, as D15-9). */
  const whoIn = (ids: string) =>
    `select x.id::text as value, coalesce(s.full_name, app.colleague_name(x.id, $1::uuid)) as label
       from (${ids}) x
       left join staff s on s.id = x.id
      where coalesce(s.full_name, app.colleague_name(x.id, $1::uuid)) is not null
      order by 2`;
  const inDays = "o.hotel_id = $1::uuid and o.business_date between $2::date and $3::date";
  const [{ rows: outlets }, { rows: kitchens }, { rows: people }, { rows: tills }] = await Promise.all([
    client.query<Choice>(
      "select id::text as value, name as label from pos_outlets where hotel_id = $1 order by name", [property.id]),
    client.query<Choice>(
      "select id::text as value, name as label from pos_kot_kinds where hotel_id = $1 order by name", [property.id]),
    client.query<Choice>(
      whoIn(`select distinct coalesce(o.waiter_id, l.added_by) as id
               from pos_orders o
               join pos_order_lines l on l.order_id = o.id and not l.voided
              where o.status in ('settled', 'no_charge') and ${inDays}`), [property.id, from, to]),
    client.query<Choice>(
      whoIn(`select distinct o.settled_by as id from pos_orders o where o.status = 'settled' and ${inDays}`), [property.id, from, to]),
  ]);

  /* Unrounded until printed, so the totals are the bills' own to the paisa. */
  const sold = rows.map((r) => ({
    outlet: r.outlet, category: r.category, item: r.item,
    qty: Number(r.qty), gross: Number(r.gross), discount: Number(r.discount),
  }));
  const allNet = sold.reduce((s, x) => s + x.gross - x.discount, 0);
  const sum = (list: typeof sold) => {
    const gross = list.reduce((s, x) => s + x.gross, 0);
    const discount = list.reduce((s, x) => s + x.discount, 0);
    return {
      qty: round2(list.reduce((s, x) => s + x.qty, 0)),
      gross: round2(gross), discount: round2(discount), net: round2(gross - discount),
      share: pct(gross - discount, allNet),
    };
  };

  const out: ReportRow[] = [];
  const summary: ReportRow[] = [];
  const outletNames = [...new Set(sold.map((x) => x.outlet))];
  for (const outlet of outletNames) {
    const mine = sold.filter((x) => x.outlet === outlet);
    for (const category of [...new Set(mine.map((x) => x.category))]) {
      const these = mine.filter((x) => x.category === category);
      out.push(band("item", `${outlet}, ${category}`));
      for (const x of these) out.push(row({ item: x.item, ...sum([x]) }));
      out.push(total({ item: `${category}, all items`, ...sum(these) }));
      summary.push(row({ outlet, category, ...sum(these) }));
    }
    summary.push(total({ outlet: `${outlet}, all categories`, category: null, ...sum(mine) }));
  }
  if (outletNames.length > 1) summary.push(total({ outlet: "All outlets", category: null, ...sum(sold) }));

  /* The items given free, laid out the same way: quantity and value only. */
  const worth = (list: typeof free) => ({
    qty: round2(list.reduce((s, x) => s + Number(x.qty), 0)), value: round2(list.reduce((s, x) => s + Number(x.value), 0)),
  });
  const freeItems: ReportRow[] = [];
  const freeGroups: ReportRow[] = [];
  for (const [outlet, category] of new Map(free.map((x) => [`${x.outlet}\n${x.category}`, [x.outlet, x.category] as const])).values()) {
    const these = free.filter((x) => x.outlet === outlet && x.category === category);
    freeItems.push(band("item", `${outlet}, ${category}`));
    for (const x of these) freeItems.push(row({ item: x.item, ...worth([x]) }));
    freeItems.push(total({ item: `${category}, all items`, ...worth(these) }));
    freeGroups.push(row({ outlet, category, ...worth(these) }));
  }
  if (free.length) {
    freeItems.push(total({ item: "All items given free", ...worth(free) }));
    freeGroups.push(total({ outlet: "All items given free", category: null, ...worth(free) }));
  }

  const figures = [col("qty", "Quantity", "ratio"), col("gross", "Gross", "money"),
    col("discount", "Discount", "money"), col("net", "Net", "money"), col("share", "% share", "percent")];
  const named = (list: Choice[], id: string | undefined) => (id ? list.find((c) => c.value === id)?.label ?? id : "All");
  const detail = p.mode !== "group";

  return {
    report: "item-sales", title: "Item sales", property: heading(property), orientation: "portrait",
    facts: [
      { label: "From", value: from, kind: "date" }, { label: "To", value: to, kind: "date" },
      { label: "Outlet", value: named(outlets, p.outlet), kind: "text" },
      { label: "Bill type", value: p.billType ? BILL_TYPES[p.billType].label : "All", kind: "text" },
      { label: "Taken by", value: named(people, p.takenBy), kind: "text" },
      { label: "Kitchen", value: named(kitchens, p.kitchen), kind: "text" },
      { label: "Till", value: named(tills, p.till), kind: "text" },
      { label: "Time of day", value: p.timeFrom && p.timeTo ? `${p.timeFrom} to ${p.timeTo}` : "All day", kind: "text" },
    ],
    choices: { outlet: outlets, takenBy: people, kitchen: kitchens, till: tills },
    sections: [
      { key: "item-sales-summary", title: "By outlet and category",
        columns: [col("outlet", "Outlet", "text"), col("category", "Category", "text"), ...figures],
        rows: summary,
        empty: "Nothing was sold on a paid bill in these days." },
      ...(detail ? [{ key: "item-sales-items", title: "Every item sold, by outlet and category",
        columns: [col("item", "Item", "text"), ...figures],
        rows: out,
        empty: "Nothing to list for these days." }] : []),
      { key: "item-sales-nc", title: "Items given free (NC)",
        columns: [...(detail ? [col("item", "Item", "text")] : [col("outlet", "Outlet", "text"), col("category", "Category", "text")]),
          col("qty", "Quantity", "ratio"), col("value", "Value at menu prices", "money")],
        rows: detail ? freeItems : freeGroups,
        empty: "No item was given free in these days.",
        note: `The dishes and drinks on NC bills, at menu prices. They are not sales: none of this is in the quantities, gross, discount, net or % share above.${
          p.till ? " The till picked does not narrow this list: nobody took a payment for an NC bill." : ""}` },
    ],
    footnotes: [
      "Sales are paid bills only. A bill given free (NC) is listed apart, under Items given free (NC); a voided bill, an order closed unpaid and a struck dish are not here at all.",
      "Gross is price x quantity, before any discount, service charge and GST: the same figure the Manager report's categories add up, so a category's gross here is its figure there for the same days.",
      "Discount is an item's own discount, on that item, and the bill's discount shared over its lines by what each has left; net is gross less it, before service charge and GST. % share is of the net of everything shown.",
      "Taken by is the waiter named on the bill, or, where none was named, whoever put the dish on. Kitchen is the KOT the dish went on (for a bill from before KOT kinds were recorded, the kind its dish prints on now); a line with no dish, such as a packing charge, is left out when a kitchen is picked.",
      "Till is the cashier who took the payment (the system records no other till). Time of day is when the bill was paid (or given free), on the hotel's clock, on each day of the range; both ends count, to the minute, and a range such as 22:00 to 02:00 runs across midnight.",
      "A charge added to a bill, such as Decoration, is under Other charges, by its name. An add-on charged as a line of its own is an item of its own. An item no longer on the menu, or typed in at the till, is under Other.",
      "Days are business days.",
    ],
  };
}
