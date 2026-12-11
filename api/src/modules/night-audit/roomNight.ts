import type { Client } from "../../db.ts";
import { POSTING_NIGHTS } from "../reports/index.ts";

/* ══════════════════════════════════════════════════════════════════
   ONE NIGHT'S ROOM CHARGE, IN ONE PLACE (the owner's D27-204, 30 September)

   The first night is posted at check-in, dated that business date; the night
   audit posts each later night. Both call THIS - who is charged for a night,
   what the charge is, and the insert that writes it - moved here from
   nightAudit.ts as they stood, so the two cannot come to differ.

   NEVER THE SAME NIGHT TWICE: a night is keyed by the stay and the night a
   room line pays for (POSTS_TONIGHT's "not exists"), not by who wrote the
   line. The night check-in posted is a night the audit finds charged.
   ══════════════════════════════════════════════════════════════════ */

/** Whether a room line already pays for the night `night` (SQL, a date) of
    the stay `r`: any of its lines on any bill - a reversed one too, so a night
    somebody took off is not charged again - read the way the reports read it.
    The run's rule, and the Bill tab's count of nights to come (FIN-24).
    Except a night whose AUDIT was cancelled (D27-390): its line and the
    cancel's reversal are not a charge, so the day's audit, run again, charges
    the night again. And a first night whose CHECK-IN was undone (D27-397):
    checked in again, or still in at the audit, the night is charged again. */
const CHARGED = (night: string) => `exists (
            select 1 from folio_postings fp
             where fp.reservation_id = r.id
               and fp.category = 'room'
               and fp.business_date <= ${night}
               and fp.business_date + ${POSTING_NIGHTS} > ${night}
               and coalesce(fp.source_type, '') not in ('night_audit_undo', 'check_in_undo')
               and not exists (select 1 from folio_postings u
                                where u.reverses_id = fp.id
                                  and u.source_type in ('night_audit_undo', 'check_in_undo'))
          )`;

/** The stays tonight's run charges a room night for, as SQL over `r` with
    $1 the hotel and $2 the night; the run then skips the complimentary ones.
    One text for the run and the checklist's count (QA NA-5: the checklist
    counted every stay in house and the run then posted none). */
const CHARGEABLE = `
          r.hotel_id = $1
          and r.status = 'checked_in'
          /* AN OPEN FOLIO, ASKED - NOT JOINED (28 September, the release
             review). A join to every open folio gave a stay with a second
             folio (a split bill) two rows, the "not exists" below ran for
             both before either insert, and the night was charged twice.
             Where the charge goes is folio_for_room_charge's answer. */
          and exists (select 1 from folios f
                       where f.reservation_id = r.id and f.status = 'open')
          /* Not already charged for tonight. This is what makes an
             interrupted audit safe to restart: the charge is the thing
             that must not happen twice, so the check is on the charge,
             not on the run.

             PER STAY, NOT PER FOLIO. It used to ask whether the folio
             held a room charge for tonight, which is identical while
             every stay has its own folio - and silently wrong the moment
             a group routes twelve rooms to one master: charge the first,
             skip the other eleven, every night, and the run's summary
             reports what it posted so nothing looks amiss.

             AND NOT ONLY A LINE DATED TONIGHT (D24-14). A walk-in posts
             its whole stay on arrival, "Room 201 · 2 nights" (D17-33), and
             this asked only for a line dated tonight - so every night
             after the first was charged twice. A line counts for every
             night it pays for, read the way the reports read it. */
          and not ${CHARGED("$2::date")}`;

/** The run's stays: as above, and never a day-use room. A day use is sold and
    vacated inside one day, so it has no night for the run to charge: its
    check-in charges its day (the owner's D27-225). */
export const POSTS_TONIGHT = `${CHARGEABLE}
          and not r.is_day_use`;

/** A stay whose night is still to be charged, as `roomNightsDue` answers it. */
export interface RoomNight {
  reservation_id: string; folio_id: string; room: string;
  rate: string; comp: boolean; routed: boolean;
  gst: string | null; tax: string | null;
  /** A day-use stay (check-out the day of check-in): charged its day at
      check-in, never by the run (D27-225). */
  day_use: boolean;
}

/** The stays whose night of `date` is still to be charged: every one at the
    hotel (the audit's run, never a day use), or `stayId` alone (check-in,
    the printed bill) - which may be a day-use stay, its day charged at
    check-in like a first night (D27-225). The caller skips the
    complimentary ones. */
export async function roomNightsDue(
  client: Client, hotelId: string, date: string, stayId?: string,
): Promise<RoomNight[]> {
  const { rows } = await client.query<RoomNight>(
    `select r.id::text as reservation_id,
            /* WHERE THE CHARGE GOES, in one definition. A stay routed to
               its group posts to the master folio; everything else posts
               to its own. */
            app.folio_for_room_charge(r.id)::text as folio_id,
            coalesce(a.number, '-') as room,
            /* THE NIGHT'S OWN KEPT PRICE (D17-82, 313), else the stay's one
               agreed rate - a booking from before 313, or a typed rate. */
            n.rate::text as rate,
            r.is_complimentary as comp,
            (r.route_room_to_group and r.group_id is not null) as routed,
            r.is_day_use as day_use,
            /* Read-only, for a caller that shows the charge before it is
               posted: null where the property has no GST rule for rooms. */
            app.gst_rate_or_null($1, 'room', n.rate)::text as gst,
            round(n.rate * app.gst_rate_or_null($1, 'room', n.rate)
                  / 100.0, 2)::text as tax
       from reservations r
       cross join lateral (select app.night_rate(r.id, $2::date) as rate) n
       /* THE ROOM THIS STAY IS IN **TONIGHT**, and exactly one of them.

          ⚠ THIS WAS A PLAIN LEFT JOIN ON "released_at is null", WITH NO
          DATE, AND IT POSTED THE NIGHT TWICE.

          A room move does not release anything. It is modelled as two
          live assignments over adjoining half-open ranges - 302 for
          [5 Sep, 6 Sep), then 303 for [6 Sep, 10 Sep) - because both
          are true, on different nights. "released_at is null" is true
          of both, so one stay came back as TWO rows, the "not exists"
          guard below was evaluated once per row before either insert,
          and the loop inserted a room charge for each.

          One guest, one night, charged twice, every night for the rest
          of the stay. It was invisible here only because the one moved
          stay at Akkalkot happens to be complimentary, so the loop
          skips before posting and the miscount surfaced as
          "complimentary: 2" for a property with one complimentary
          room. Make that guest a paying one and it is money.

          The predicate is the half-open range this schema uses
          everywhere: "from <= D < to". LATERAL with "limit 1" on top,
          because a query that posts money must not depend on the data
          never producing an overlap - belt and braces are cheap here
          and a double charge on a guest's bill is not. */
       left join lateral (
         select rm.number
           from room_assignments ra
           join rooms rm on rm.id = ra.room_id
          where ra.reservation_id = r.id
            and ra.released_at is null
            and ra.from_date <= $2::date
            /* A day-use hold starts and ends the same day (015): it is that
               day's room too. Only a day use holds a room that way, and the
               run never charges one. */
            and (ra.to_date is null or ra.to_date > $2::date or ra.to_date = ra.from_date)
          order by ra.from_date desc
          limit 1
       ) a on true
      where ${stayId ? `${CHARGEABLE}\n          and r.id = $3::uuid` : POSTS_TONIGHT}
      order by a.number collate app.room_order`,
    stayId ? [hotelId, date, stayId] : [hotelId, date],
  );
  return rows;
}

/** HOW MANY NIGHTS ARE STILL TO COME ON THE STAY'S OWN BILL (the review of
    1 October; FIN-24): its nights from the business date on that no room line
    pays for yet, by the run's own rule - so a night on the group's master and
    a night somebody reversed are not "to come". None for a room whose charge
    goes to its group's bill (the company pays it), a complimentary or day-use
    room, or a stay not booked or in house. The Bill tab counts nothing. */
export async function nightsToCome(client: Client, hotelId: string, stayId: string): Promise<number> {
  return (await nightsToComePriced(client, hotelId, stayId)).length;
}

/** THE SAME NIGHTS, EACH AT ITS OWN PRICE (release 42, lane FIN; 313): the
    night's kept price (`app.night_rate`) and its GST by the slab on that
    price, a night rounded as the audit rounds it. `tax` is null where no GST
    rule prices the night. The Bill tab's charges to come, the stay panel's
    Due and refunds read these, never one rate times the count. */
export async function nightsToComePriced(
  client: Client, hotelId: string, stayId: string,
): Promise<{ date: string; rate: number | null; pct: number | null; tax: number | null }[]> {
  const { rows } = await client.query<{ date: string; rate: string | null; pct: string | null; tax: string | null }>(
    `select night::date::text as date, n.rate::text as rate,
            app.gst_rate_or_null(r.hotel_id, 'room', n.rate)::text as pct,
            round(n.rate * app.gst_rate_or_null(r.hotel_id, 'room', n.rate) / 100.0, 2)::text as tax
       from reservations r
      cross join generate_series(greatest(r.check_in, app.business_date(r.hotel_id)),
                                 r.check_out - 1, interval '1 day') as night
      cross join lateral (select app.night_rate(r.id, night::date) as rate) n
      where r.hotel_id = $1 and r.id = $2
        and r.status in ('confirmed', 'checked_in')
        and not r.is_complimentary and not r.is_day_use
        and not exists (select 1 from folios m
                         where m.id = app.folio_for_room_charge(r.id) and m.group_id is not null)
        and not ${CHARGED("night::date")}
      order by night`,
    [hotelId, stayId],
  );
  return rows.map((r) => ({
    /* No price (a booking brought in with none): a null, never ₹0. */
    date: r.date, rate: r.rate === null ? null : Number(r.rate),
    pct: r.pct === null ? null : Number(r.pct), tax: r.tax === null ? null : Number(r.tax),
  }));
}

/** A guest checking out before the booked departure (the owner's D27-315, Part A). */
export interface LeavingEarly {
  /** The booked departure, the business date, and the departure check-out writes. */
  departure: string; today: string; newDeparture: string;
  /** The nights from `newDeparture` to `departure`: not charged, back on sale. */
  nightsFreed: number;
  /** A booking-site stay: the desk tells the site the guest left early. */
  bookingSite: boolean;
}

/** WHERE AN EARLY LEAVER'S STAY NOW ENDS (D27-315): the later of the business
    date and the day after the last night a room line pays for, by the run's own
    rule (CHARGED) - so a night on the group's master bill and a line covering
    several nights count, and no night posted is ever left outside the stay. A
    same-day leave keeps its first night (D27-204): never before the day after
    arrival. Null when no night is freed: a stay not in house, a day use, or one
    whose remaining nights are already charged. */
export async function leavingEarly(
  client: Client, hotelId: string, stayId: string,
): Promise<LeavingEarly | null> {
  const { rows } = await client.query<LeavingEarly>(
    `select to_char(d.departure, 'YYYY-MM-DD') as departure,
            to_char(d.today, 'YYYY-MM-DD') as "today",
            to_char(d.new_departure, 'YYYY-MM-DD') as "newDeparture",
            (d.departure - d.new_departure)::int as "nightsFreed",
            d.booking_site as "bookingSite"
       from (select r.check_out as departure,
                    app.business_date(r.hotel_id) as today,
                    greatest(app.business_date(r.hotel_id), r.check_in + 1,
                             (select max(night)::date + 1
                                from generate_series(r.check_in, r.check_out - 1,
                                                     interval '1 day') as night
                               where ${CHARGED("night::date")})) as new_departure,
                    coalesce(bs.kind, r.source) = 'ota' as booking_site
               from reservations r
               left join booking_sources bs on bs.id = r.booking_source_id
              where r.hotel_id = $1 and r.id = $2
                and r.status = 'checked_in' and not r.is_day_use) d
      where d.new_departure < d.departure`,
    [hotelId, stayId],
  );
  return rows[0] ?? null;
}

/** The line's words. The room number is on every line, and it has to be: a
    master folio holding twelve of these is unreadable otherwise. */
export const roomNightWords = (stay: RoomNight) =>
  `Room ${stay.room} · ${stay.day_use ? "day use" : "1 night"}`;

/** Post that night's charge and answer its amount. `source` is who wrote it:
    the audit's run, or the check-in (the first night). */
export async function postRoomNight(
  client: Client, hotelId: string, date: string, stay: RoomNight,
  source: "night_audit" | "check_in",
): Promise<number> {
  const amount = Number(stay.rate);

  await client.query(
    /* The rate and the tax it produces are BOTH derived here, from
       this room's own charge. Computing the rate in TypeScript and
       the amount in SQL is how the two stop agreeing. */
    `insert into folio_postings
       (hotel_id, folio_id, reservation_id, business_date, category,
        description, amount, tax_rate, tax_amount, source_type, posted_by)
     select $1::uuid, $2::uuid, $3::uuid, $4::date, 'room',
            $5::text, $6::numeric,
            t.rate, round($6::numeric * t.rate / 100.0, 2),
            $7::text, app.current_user_id()
       from (select app.gst_rate($1, 'room', $6::numeric) as rate) t`,
    [hotelId, stay.folio_id, stay.reservation_id, date,
     roomNightWords(stay),
     amount, source],
  );
  return amount;
}

/* ══════════════════════════════════════════════════════════════════
   EACH NIGHT ITS OWN PRICE, AS A STAY CHANGES (D17-82, migration 313;
   release 42, lane STAY)

   A night no room line pays for yet is priced again when its stay is
   changed - never a night already charged: that is history, and the
   ledger is append-only.
   - A GUEST ADDED OR TAKEN OFF (an adult or a child): each remaining night
     gains or loses what the calendar adds for that party on that night -
     the extra adult or child, or the second guest on a one-guest price -
     on top of the night's own kept price, so a discount on the room stays.
     The desk may do it; no GM is needed.
   - NEW NIGHTS (dates changed): a stay priced night by night takes each new
     night's calendar price (its contract's, under one), with the booking's
     discount; a stay on one rate (a typed rate, a booking from before 313)
     keeps that one rate for them, as it always did.
   - A night with no price for the party on the calendar refuses the change,
     naming the night. Never a default.
   ══════════════════════════════════════════════════════════════════ */

/** The party and dates before the change. */
export interface StayBefore { checkIn: string; checkOut: string; adults: number; children: number }
export interface StayAfter { checkIn: string; checkOut: string; adults: number; children: number }

const longDate = (d: string) => new Date(`${d}T00:00:00Z`)
  .toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The prices the changed stay's uncharged nights take: read only, asked
    before anything is written. Null when nothing is repriced (a gift, a day
    use, a stay with no rate yet, or a change that touches no price). */
export async function planNightPrices(
  client: Client, hotelId: string, stayId: string, was: StayBefore, now: StayAfter,
): Promise<{ ok: true; nights: { night: string; rate: number }[] | null } | { ok: false; reason: string }> {
  const { rows } = await client.query<{
    night: string; was: boolean; kept: string; by_night: boolean;
    new_total: string | null; new_unpriced: string | null;
    old_total: string | null; old_unpriced: string | null;
    pct: string | null; off: string | null;
  }>(
    `select to_char(d, 'YYYY-MM-DD') as night,
            (d >= $3::date and d < $4::date) as was,
            app.night_rate(r.id, d::date)::text as kept,
            exists (select 1 from reservation_nights n where n.reservation_id = r.id) as by_night,
            nw.total::text as new_total, nw.unpriced as new_unpriced,
            od.total::text as old_total, od.unpriced as old_unpriced,
            r.discount_percent::text as pct, r.discount_amount::text as off
       from reservations r
      cross join generate_series($5::date, $6::date - 1, interval '1 day') d
      cross join lateral (
        select c.total, c.unpriced from app.contract_price(r.contract_id, r.room_type_id, coalesce(r.meal_plan, 'EP'), d::date, $7, $8) c
         where r.contract_id is not null
        union all
        select t.total, t.unpriced from app.tariff_for(r.room_type_id, coalesce(r.meal_plan, 'EP'), d::date, $7, $8) t
         where r.contract_id is null) nw
      cross join lateral (
        select c.total, c.unpriced from app.contract_price(r.contract_id, r.room_type_id, coalesce(r.meal_plan, 'EP'), d::date, $9, $10) c
         where r.contract_id is not null
        union all
        select t.total, t.unpriced from app.tariff_for(r.room_type_id, coalesce(r.meal_plan, 'EP'), d::date, $9, $10) t
         where r.contract_id is null) od
      where r.hotel_id = $1 and r.id = $2
        and not r.is_complimentary and not r.is_day_use and r.agreed_rate is not null
        and not ${CHARGED("d::date")}
      order by d`,
    [hotelId, stayId, was.checkIn, was.checkOut, now.checkIn, now.checkOut,
     now.adults, now.children, was.adults, was.children],
  );
  const partyChanged = was.adults !== now.adults || was.children !== now.children;
  const out: { night: string; rate: number }[] = [];
  let changed = false;
  for (const n of rows) {
    let rate = Number(n.kept);
    if (!n.was && n.by_night) {
      /* A new night of a stay priced night by night: the calendar's. */
      if (n.new_total === null) {
        return { ok: false, reason: `No price for ${n.new_unpriced ?? "this party"} on ${longDate(n.night)}. `
          + "Set it on Rates first." };
      }
      rate = Number(n.new_total);
      if (n.off !== null && rate > 0) rate = Math.round((rate - Number(n.off)) * 100) / 100;
      else if (n.pct !== null && rate > 0) rate = Math.round(rate * (100 - Number(n.pct))) / 100;
      if (rate < 0) return { ok: false, reason: `The booking's discount would leave nothing of ${longDate(n.night)}.` };
      changed = true;
    } else if (partyChanged) {
      /* What the calendar adds or takes off for the party, on this night. */
      if (n.new_total === null || n.old_total === null) {
        const what = n.new_total === null ? n.new_unpriced : n.old_unpriced;
        return { ok: false, reason: `No price for ${what ?? "this party"} on ${longDate(n.night)}. `
          + "Set it on Rates first, or ask the GM to change the rate." };
      }
      rate = Math.round((rate + Number(n.new_total) - Number(n.old_total)) * 100) / 100;
      if (rate < 0) return { ok: false, reason: `${longDate(n.night)} would cost less than nothing.` };
      changed = true;
    }
    out.push({ night: n.night, rate });
  }
  return { ok: true, nights: changed ? out : null };
}

/** Keep the planned prices (after the stay changed) and drop any kept night
    now outside the stay. */
export async function keepNightPrices(
  client: Client, hotelId: string, stayId: string, nights: { night: string; rate: number }[] | null,
): Promise<void> {
  if (nights) {
    await client.query(
      `insert into reservation_nights (hotel_id, reservation_id, for_date, price_before_tax)
       select $1, $2, n.night, n.rate from jsonb_to_recordset($3::jsonb) as n(night date, rate numeric)
       on conflict (reservation_id, for_date) do update set price_before_tax = excluded.price_before_tax
        where reservation_nights.price_before_tax is distinct from excluded.price_before_tax`,
      [hotelId, stayId, JSON.stringify(nights)]);
  }
  await client.query(
    `delete from reservation_nights n using reservations r
      where n.reservation_id = r.id and r.id = $1
        and (n.for_date < r.check_in or n.for_date >= r.check_out)`,
    [stayId]);
}

/** The stay's nights, each with its price and whether a room line pays for
    it yet: the booking's and the bill's night-by-night view (D17-82). */
export async function stayNights(client: Client, hotelId: string, stayId: string) {
  const { rows } = await client.query<{ night: string; rate: string | null; charged: boolean }>(
    `select to_char(d, 'YYYY-MM-DD') as night,
            app.night_rate(r.id, d::date)::text as rate,
            ${CHARGED("d::date")} as charged
       from reservations r
      cross join generate_series(r.check_in, r.check_out - 1, interval '1 day') d
      where r.hotel_id = $1 and r.id = $2 and not r.is_complimentary
      order by d`,
    [hotelId, stayId]);
  return rows.map((n) => ({ night: n.night, rate: n.rate === null ? null : Number(n.rate), charged: n.charged }));
}
