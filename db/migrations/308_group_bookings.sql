-- =============================================================================
-- 308 · Big group bookings on one group page (the owner, 8 December, D8-2, D8-3)
-- =============================================================================
-- 1. `group_bookings`, a per-hotel module switch (Settings -> Modules), OFF
--    until the hotel turns it on: an absent row is off (app.module_enabled
--    names only the modules that are on by default, and this is not one).
-- 2. The group's organiser or leader, name and phone, both optional: who the
--    hotel calls about the group's rooms that have no guest's name yet.
-- 3. A room booked as part of a group booking, with no guest's name yet, is
--    marked `awaiting_name`. It holds the calendar like any booking; its guest
--    is a record of its own named "Guest 3 · Sharma Wedding" with no phone or
--    email, so nothing is ever sent to it. Naming the room clears the mark.
--    A room awaiting its name can never be checked in or out: the constraint
--    below holds it for every way in, so an unnamed guest never reaches the
--    guest register, Form C or a police report (they read checked-in stays).
-- Re-runnable.
-- =============================================================================

-- ── 1. The switch's name (283's way: added once, never narrowed) ────────────
do $$
declare def text;
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conrelid = 'hotel_modules'::regclass and conname = 'hotel_modules_known';
  if def not like '%''group_bookings''%' then
    alter table hotel_modules drop constraint hotel_modules_known;
    execute 'alter table hotel_modules add constraint hotel_modules_known '
         || replace(def, 'ARRAY[', 'ARRAY[''group_bookings''::text, ');
  end if;
end $$;

-- ── 2. The organiser ────────────────────────────────────────────────────────
alter table reservation_groups add column if not exists organiser_name  text;
alter table reservation_groups add column if not exists organiser_phone text;

alter table reservation_groups drop constraint if exists reservation_groups_organiser_sane;
alter table reservation_groups add constraint reservation_groups_organiser_sane check (
  (organiser_name is null or length(organiser_name) between 1 and 120)
  and (organiser_phone is null or length(organiser_phone) between 1 and 30));

comment on column reservation_groups.organiser_name is
  'The group''s organiser or leader (D8-2), optional: who the hotel speaks to about the group.';
comment on column reservation_groups.organiser_phone is
  'The organiser''s phone (D8-2), optional: the contact of the group''s rooms with no guest''s name yet (D8-3).';

-- ── 3. A room awaiting its guest's name ─────────────────────────────────────
alter table reservations add column if not exists awaiting_name boolean not null default false;

alter table reservations drop constraint if exists reservations_named_before_arrival;
alter table reservations add constraint reservations_named_before_arrival
  check (not (awaiting_name and status in ('checked_in', 'checked_out')));

comment on column reservations.awaiting_name is
  'A group booking''s room with no guest''s name yet (D8-3): its guest reads "Guest 3 · <group>" and '
  'it cannot be checked in until the name is typed (reservations_named_before_arrival).';
