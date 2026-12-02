-- =============================================================================
-- Release 27 · Fidato Xpress Viman Nagar starts afresh, today day 1
-- (the owner, 2 December 2026: "like new, today is day 1")
-- =============================================================================
-- The owner's full reset of FXVM (owner_reset.clear, 250), as release 23's A5c
-- did it for Shimla, in ONE transaction - an error anywhere and nothing
-- changed. FXVM is not locked against a reset (258 locks SHI and AMR only).
--
--   * prints owner_reset.counts first: what goes (the dry run, again)
--   * a guest still marked checked in is marked checked out (the reset refuses
--     a hotel with one, and every stay goes anyway)
--   * clears every booking, bill, invoice, payment, restaurant order, cash
--     shift, night audit and stock movement, and the guests who stayed nowhere
--     else; the business date becomes today, every room vacant and clean
--   * KEPT: the hotel, its rooms and room types, rates, menu, tables, staff,
--     sign-ins and settings. Invoice numbers carry on (never reused, GST).
--   * one OWNER_RESET line in the audit trail, naming the backup
--
-- The guests' ID photo files in Google Drive, if any: the reset lists them
-- (owner_reset.id_photos_in_drive) and the API deletes them from Drive within
-- the hour (ownerReset.ts's retry); the count is printed below.
--
-- Run on the server, AFTER the backup (release27-hotels-steps.md):
--   sudo -u postgres psql -d fidato -v ON_ERROR_STOP=1 -f /opt/fidato/deploy/release-27-reset-fxvm.sql
-- =============================================================================

begin;

select jsonb_pretty(owner_reset.counts('FXVM')) as what_goes;

update reservations set status = 'checked_out'
 where hotel_id = (select id from hotels where code = 'FXVM') and status = 'checked_in';

select r ->> 'removed' as removed, r ->> 'guests' as guests,
       jsonb_array_length(r -> 'idPhotos') as id_photos_for_drive, r ->> 'businessDate' as business_date
  from (select owner_reset.clear('FXVM', true, null, 'release 27: FXVM afresh, after the step 1 backup') as r) x;

select h.code, h.name, h.business_date, h.is_active as open,
       (select count(*) from rooms where hotel_id = h.id) as rooms,
       (select count(*) from reservations where hotel_id = h.id) as bookings,
       (select count(*) from staff_hotels where hotel_id = h.id) as staff
  from hotels h where h.code = 'FXVM';

commit;
