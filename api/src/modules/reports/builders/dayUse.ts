import type { Client } from "../../../db.ts";
import { col, row, total, round2, type ReportDoc } from "../document.ts";
import { heading, type Property } from "../figures.ts";

/* ══════════════════════════════════════════════════════════════════
   DAY USE (the owner's D7-1, 7 December 2026)

   Every day use over a range of days: the day, the room, the guest, where
   it came from, the hours booked (301: the expected check-in and check-out),
   the real in and out (the check-in and check-out in the audit trail, as
   the registration card reads them), the hours stayed and the day's price.
   Totals: how many, the hours, the amount.

   Not those cancelled, voided or never come. A day use not yet in, or still
   in, has no hours stayed: a dash, and left out of the hours' total. The
   amount is the price typed on the booking, before tax; none (a booking
   brought in with no rate) is a dash, never 0. A complimentary one is 0.
   ══════════════════════════════════════════════════════════════════ */

/** Hours between two instants, to two places; null unless both are known. */
export function hoursStayed(inAt: string | null, outAt: string | null): number | null {
  if (!inAt || !outAt) return null;
  return round2((Date.parse(outAt) - Date.parse(inAt)) / 3_600_000);
}

/* UTC with a Z: the renderers print it in the property's time (ncBills.ts). */
const AT = `'YYYY-MM-DD"T"HH24:MI:SS"Z"'`;

export async function dayUseReport(client: Client, property: Property, from: string, to: string): Promise<ReportDoc> {
  const { rows } = await client.query<{
    day: string; room: string | null; guest: string; source: string | null;
    booked_from: string | null; booked_to: string | null; in_at: string | null; out_at: string | null;
    rate: string | null; comp: boolean;
  }>(
    `select to_char(r.check_in, 'YYYY-MM-DD') as day,
            (select rm.number from room_assignments ra join rooms rm on rm.id = ra.room_id
              where ra.reservation_id = r.id
              order by ra.released_at desc nulls first, ra.from_date desc limit 1) as room,
            g.full_name as guest,
            app.booking_source_label(bs.name, co.name, r.source) as source,
            to_char(r.expected_arrival, 'HH24:MI') as booked_from,
            to_char(r.expected_departure, 'HH24:MI') as booked_to,
            (select to_char(a.at at time zone 'UTC', ${AT}) from audit_log a
              where a.table_name = 'reservations' and a.row_id = r.id::text
                and a.after->>'status' = 'checked_in' and a.before->>'status' is distinct from 'checked_in'
              order by a.at desc limit 1) as in_at,
            (select to_char(a.at at time zone 'UTC', ${AT}) from audit_log a
              where a.table_name = 'reservations' and a.row_id = r.id::text
                and a.after->>'status' = 'checked_out' and a.before->>'status' is distinct from 'checked_out'
              order by a.at desc limit 1) as out_at,
            r.agreed_rate::text as rate, r.is_complimentary as comp
       from reservations r
       join guests g on g.id = r.guest_id
       left join companies co on co.id = r.company_id
       left join booking_sources bs on bs.id = r.booking_source_id
      where r.hotel_id = $1 and r.is_day_use
        and r.status not in ('cancelled', 'void', 'no_show')
        and r.check_in between $2::date and $3::date
      order by r.check_in, r.expected_arrival nulls last, r.reference`,
    [property.id, from, to]);

  const lines = rows.map((r) => ({
    day: r.day, room: r.room, guest: r.guest, source: r.source,
    booked: r.booked_from && r.booked_to ? `${r.booked_from}–${r.booked_to}` : null,
    in: r.in_at, out: r.out_at,
    hours: hoursStayed(r.in_at, r.out_at),
    amount: r.comp ? 0 : r.rate === null ? null : round2(Number(r.rate)),
  }));
  const hours = lines.filter((l) => l.hours !== null);
  const priced = lines.filter((l) => l.amount !== null);

  return {
    report: "day-use", title: "Day use", property: heading(property), orientation: "landscape",
    facts: [{ label: "From", value: from, kind: "date" }, { label: "To", value: to, kind: "date" }],
    sections: [{
      key: "day-use", title: "Day use",
      columns: [
        col("day", "Date", "date"), col("room", "Room", "text"), col("guest", "Guest", "text"),
        col("source", "Source", "text"), col("booked", "Booked", "text"),
        col("in", "In", "datetime"), col("out", "Out", "datetime"),
        col("hours", "Hours stayed", "ratio"), col("amount", "Amount", "money"),
      ],
      rows: [
        ...lines.map((l) => row(l)),
        ...(lines.length ? [total({
          day: null, room: null, guest: `${lines.length} day ${lines.length === 1 ? "use" : "uses"}`,
          source: null, booked: null, in: null, out: null,
          hours: hours.length ? round2(hours.reduce((s, l) => s + l.hours!, 0)) : null,
          amount: priced.length ? round2(priced.reduce((s, l) => s + l.amount!, 0)) : null,
        })] : []),
      ],
      empty: "No day use in these days.",
    }],
    footnotes: [
      "Booked: the hours on the booking. In and out: the check-in and check-out. Amount: the day's price, before tax.",
    ],
  };
}
