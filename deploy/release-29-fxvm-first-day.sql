-- =============================================================================
-- Release 29 · Fidato Xpress Viman Nagar starts on its real opening day
-- (the owner's choice "B", 3 December 2026)
-- =============================================================================
-- The owner's full reset of FXVM (owner_reset.clear, 250) with a chosen FIRST
-- DAY (migration "after midnight, kept copies, first day"), in ONE transaction
-- - an error anywhere and nothing changed. Then the past bookings are entered
-- as normal bookings, invoiced at check-out (each invoice dated the day it is
-- issued), and Night audit closes the days one at a time up to today.
--
--   * prints owner_reset.counts first: what goes (the dry run, again)
--   * a guest still marked checked in is marked checked out (the reset refuses
--     a hotel with one, and every stay goes anyway)
--   * clears every booking, bill, invoice, payment, restaurant order, cash
--     shift, night audit and stock movement, and the guests who stayed nowhere
--     else; every room vacant and clean; the business date becomes FIRST_DAY
--   * refused, with nothing changed: a first day after today, or more than
--     400 days before it
--   * KEPT: the hotel, its rooms and room types, rates, menu, tables, staff,
--     sign-ins and settings. Invoice numbers carry on (never reused, GST).
--   * one OWNER_RESET line in the audit trail, naming the backup and the day
--
-- Run on the server, AFTER the backup, with the opening date as YYYY-MM-DD:
--   sudo -u postgres psql -d fidato -v ON_ERROR_STOP=1 -v first_day=2026-11-15 \
--        -f /opt/fidato/deploy/release-29-fxvm-first-day.sql
-- =============================================================================

\set ON_ERROR_STOP on

\if :{?first_day}
\else
  do $$ begin raise exception 'Give the opening date: -v first_day=YYYY-MM-DD'; end $$;
\endif

begin;

select jsonb_pretty(owner_reset.counts('FXVM')) as what_goes;

update reservations set status = 'checked_out'
 where hotel_id = (select id from hotels where code = 'FXVM') and status = 'checked_in';

select r ->> 'removed' as removed, r ->> 'guests' as guests,
       jsonb_array_length(r -> 'idPhotos') as id_photos_for_drive, r ->> 'businessDate' as business_date
  from (select owner_reset.clear('FXVM', true, null,
                 'release 29: FXVM from its first day ' || :'first_day' || ', after the backup',
                 :'first_day'::date) as r) x;

select h.code, h.name, app.business_date(h.id) as business_date, h.is_active as open,
       (select count(*) from rooms where hotel_id = h.id) as rooms,
       (select count(*) from reservations where hotel_id = h.id) as bookings,
       (select count(*) from staff_hotels where hotel_id = h.id) as staff
  from hotels h where h.code = 'FXVM';

commit;
