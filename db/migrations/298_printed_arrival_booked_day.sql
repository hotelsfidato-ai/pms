-- =============================================================================
-- 298 · The printed arrival is the booked day (Viman Nagar, 4 December)
-- =============================================================================
-- Kapil, 4 Dec 13:22: "on top data of arrival is showing wrong, it picking date
-- of departure". FH-FXVM-2612-5017 stayed 2 -> 3 December; its tax invoice said
-- "Date of Arrival 03 Dec 2026, 14:08": the moment the stay was typed in, the
-- day after the guest came (20 of Viman Nagar's first 29 stays were entered so).
--
-- app.stay_facts (241) now prints the booked day, and adds the time from the
-- audit trail only when the check-in (check-out) happened on that day. The
-- same for departure. Nothing is stored: the tax invoice, the proforma bill and
-- the registration card read this when they print. No amount, number, tax or
-- invoice row changes.
-- =============================================================================

create or replace function app.stay_facts(p_reservation_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $fn$
  select jsonb_build_object(
    'reference', r.reference,
    -- The registration card's number, given at check-in (230).
    'grCardNo', r.gr_card_no,
    'guest', g.full_name,
    'roomType', rt.name,
    'room', (select rm.number from room_assignments ra join rooms rm on rm.id = ra.room_id
              where ra.reservation_id = r.id
              order by ra.released_at desc nulls first, ra.from_date desc limit 1),
    'adults', r.adults, 'children', r.children,
    'plan', r.meal_plan,
    'nights', case when r.is_day_use then 0 else greatest(r.check_out - r.check_in, 0) end,
    -- The BOOKED day, with the time from the trail only when the guest was
    -- checked in (out) on that day. A stay entered later - Viman Nagar's
    -- 2 December stays, typed in on 3 December at 14:08 - printed the moment
    -- of typing as its arrival, the same day as its departure (298).
    'arrival', case when app.hotel_clock(r.hotel_id, cin.at, 'YYYY-MM-DD') = to_char(r.check_in, 'YYYY-MM-DD')
                    then app.hotel_clock(r.hotel_id, cin.at, 'DD Mon YYYY, HH24:MI')
                    else to_char(r.check_in, 'DD Mon YYYY') end,
    'departure', case when app.hotel_clock(r.hotel_id, cout.at, 'YYYY-MM-DD') = to_char(r.check_out, 'YYYY-MM-DD')
                    then app.hotel_clock(r.hotel_id, cout.at, 'DD Mon YYYY, HH24:MI')
                    else to_char(r.check_out, 'DD Mon YYYY') end,
    'source', app.booking_source_label(bs.name, co.name, r.source),
    'checkedInBy', cin.who,
    'checkedOutBy', cout.who)
    from reservations r
    join guests g on g.id = r.guest_id
    join room_types rt on rt.id = r.room_type_id
    left join booking_sources bs on bs.id = r.booking_source_id
    left join companies co on co.id = r.company_id
    left join lateral (
      select a.at, s.full_name as who from audit_log a left join staff s on s.id = a.actor
       where a.table_name = 'reservations' and a.row_id = r.id::text
         and a.after->>'status' = 'checked_in' and a.before->>'status' is distinct from 'checked_in'
       order by a.at desc limit 1) cin on true
    left join lateral (
      select a.at, s.full_name as who from audit_log a left join staff s on s.id = a.actor
       where a.table_name = 'reservations' and a.row_id = r.id::text
         and a.after->>'status' = 'checked_out' and a.before->>'status' is distinct from 'checked_out'
       order by a.at desc limit 1) cout on true
   where r.id = p_reservation_id;
$fn$;

comment on function app.stay_facts(uuid) is
  'The stay as the printed documents show it (D27-342, D27-344): booking, room, '
  'guests, plan, nights, arrival and departure, who checked the guest in and out. '
  'Invoker rights: row security decides who may read it.';

grant execute on function app.stay_facts(uuid) to pms_app;
