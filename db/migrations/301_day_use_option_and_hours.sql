-- =============================================================================
-- 301 · Day use is a per-hotel option, booked with its hours
--       (the owner's D7-1, 7 December 2026, release 39)
-- =============================================================================
-- "Day use is a per-hotel option, OFF unless the hotel switches it on. Its
-- price stays OPEN: typed on each booking, as today (no slabs, no default).
-- New: booked from/to times, the real in/out times, hours stayed, and a Day
-- use report."
--
-- THE SWITCH. `hotels.day_use_on`, off unless the hotel turns it on
-- (Settings > Front desk). Off, the server refuses a NEW day use (api
-- reservations/book.ts makeBooking, whoever asks); the stays already booked
-- keep working and showing, as they are.
--
-- THE BOOKED HOURS ARE THE TWO COLUMNS THE BOOKING ALREADY HAS. A day use is
-- booked from an hour to an hour: that is `expected_arrival` (064, "the hour
-- they said they would arrive") and `expected_departure` (146, "the hour they
-- said they would leave"), which New booking has written since September. A
-- second pair of columns would be a second answer to the same question, so
-- none is added. For a NEW day use both are required and the leaving hour
-- after the coming one - asked by makeBooking in a sentence, and held here by
-- a check so nothing else writes one wrong. NOT VALID: a day use booked
-- before today may have neither or one, and keeps it (it shows a dash).
--
-- THE REAL IN AND OUT are not stored: they are the check-in and check-out in
-- the audit trail, as the registration card (operations.ts) and the tax
-- invoice (app.stay_facts, 298) read them.
--
-- A test hotel copies the switch, as every front desk setting (271's way).
-- Re-runnable.
-- =============================================================================

alter table hotels add column if not exists day_use_on boolean not null default false;
comment on column hotels.day_use_on is
  'On: New booking offers a day use, booked from an hour to an hour at a typed price (D7-1, '
  '7 December 2026). Off (the default): a new day use is refused; old ones keep working.';
grant update (day_use_on) on hotels to pms_app;

alter table reservations drop constraint if exists reservations_day_use_hours;
alter table reservations add constraint reservations_day_use_hours check (
  check_out <> check_in or expected_arrival is null or expected_departure is null
  or expected_departure > expected_arrival) not valid;

do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('day_use_on' in d) = 0 then
    execute replace(d, $q$('id', false)$q$, $q$('day_use_on', true), ('id', false)$q$);
  end if;
end $$;
