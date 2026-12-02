-- =============================================================================
-- A booking arriving is announced (the owner, 2 December, lane A)
-- =============================================================================
-- When a booking comes in - the channel manager, the website/CRS, another
-- desk, a group, an old system's file - the desk sees a toast, the bell, and
-- the room flashes once. Refer to this file by what it does, never by its
-- number.
--
-- ON THE ROW, NOT IN THE ROUTES: every booking ends in the one insert in
-- makeBooking (api/src/modules/reservations/book.ts), but the fact is "a
-- reservation row was inserted", so the trigger is on the row - a door written
-- tomorrow announces itself (075's and 103's reasoning, the same shape).
--
-- WHAT TRAVELS: "<hotel id>:booking:<reservation id>" on the existing
-- `pos_changed` channel. No guest, no phone, no email. The API's listener
-- (realtime.ts) hands the topic "booking:<id>" to the watchers of THAT hotel
-- only, and the live stream (routes/live.ts) reads the booking under the
-- watcher's OWN session, so row level security and the role still decide what
-- anybody sees. A screen watching orders or housekeeping ignores the topic.
--
-- Sent on COMMIT (Postgres queues NOTIFY): a booking refused part-way and
-- rolled back is never announced.
--
-- Re-runnable.
-- =============================================================================

create or replace function app.booking_arrived()
returns trigger
language plpgsql
as $$
begin
  perform pg_notify('pos_changed', new.hotel_id::text || ':booking:' || new.id::text);
  return null;                                    -- AFTER trigger; ignored
end $$;

comment on function app.booking_arrived() is
  'Tells listeners that a booking was made at this hotel. Carries '
  '"<hotel id>:booking:<reservation id>" and nothing else -- the live stream '
  're-reads it under the watcher''s own session, so RLS still decides.';

drop trigger if exists reservations_booking_arrived on reservations;
create trigger reservations_booking_arrived
  after insert on reservations
  for each row execute function app.booking_arrived();
