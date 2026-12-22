-- =============================================================================
-- 347 · Holds with a release date (D22D-6) and required fields per hotel for
--       bookings and walk-ins (D22D-7) - the owner, 22 December 2026: "Add all
--       the options, but don't make it default right now. Don't break the
--       current system."
-- =============================================================================
-- HOLDS. Fidato's hold is the Waiting booking (status 'tentative', 146).
--   1 · Three switches per hotel, all OFF, new hotels too:
--         holds_release_on      New booking and the stay panel offer "Release
--                               on" and "Remind the guest N days before" on a
--                               Waiting booking; the lists, the calendar and
--                               the bell show it. Off: nothing shows, the API
--                               refuses the two fields, as before they existed.
--         holds_auto_release    at the release time a still-Waiting booking is
--                               cancelled, "Hold released", no fee (a Waiting
--                               booking never had terms applied, D27-64).
--                               Off: it is only marked past its release.
--         holds_guest_reminder  the reminder email goes, through the one door
--                               out (api/src/sending.ts). Off: nothing is sent.
--      The two automatic ones work only with holds_release_on too.
--   2 · reservations.hold_release_at and .hold_remind_days, both optional.
--   3 · app.release_due_holds() and app.hold_reminders_owed(): the sweep in
--      guest-messaging/jobs.ts runs as nobody (FORCE row security), so it reads
--      and writes through these two definers and nothing else. A confirmed,
--      cancelled or checked-in booking is never released or reminded: both
--      ask status = 'tentative'.
--
-- REQUIRED FIELDS. 192's required_booking_fields gains four fields the forms
-- already have; required_walk_in_fields is new, for a booking whose source is
-- a walk-in. So a walk-in is held for exactly what it was held for before,
-- the walk-in list starts as a COPY of the booking list, once, the day the
-- column is made (nothing new is switched on; a hotel with nothing ticked
-- gets nothing).
--
-- A test hotel copies its real hotel's switches (271's way).
-- Re-runnable. MEMORY 317: no earlier function changes its arguments.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · The three switches
-- -----------------------------------------------------------------------------
alter table hotels add column if not exists holds_release_on boolean not null default false;
alter table hotels add column if not exists holds_auto_release boolean not null default false;
alter table hotels add column if not exists holds_guest_reminder boolean not null default false;
comment on column hotels.holds_release_on is
  'D22D-6: a Waiting booking may carry a release date and time and a guest reminder. Off (the default): neither is offered or kept.';
comment on column hotels.holds_auto_release is
  'D22D-6: at its release time a still-Waiting booking is cancelled, reason "Hold released", no fee; never one with a payment held. Off (the default): it is only marked past its release.';
comment on column hotels.holds_guest_reminder is
  'D22D-6: the guest is emailed N days before the release of their Waiting booking. Off (the default): nothing is sent.';
grant update (holds_release_on, holds_auto_release, holds_guest_reminder) on hotels to pms_app;

-- -----------------------------------------------------------------------------
-- 2 · The hold on the booking
-- -----------------------------------------------------------------------------
alter table reservations add column if not exists hold_release_at timestamptz;
alter table reservations add column if not exists hold_remind_days smallint;
alter table reservations drop constraint if exists reservations_hold_remind_days;
alter table reservations add constraint reservations_hold_remind_days check (
  hold_remind_days is null or (hold_release_at is not null and hold_remind_days between 1 and 90));
comment on column reservations.hold_release_at is
  'D22D-6: when a Waiting booking is let go. Null: no release set (every booking before 347).';
comment on column reservations.hold_remind_days is
  'D22D-6: email the guest this many days before hold_release_at. Null: no reminder.';

-- -----------------------------------------------------------------------------
-- 3 · Required fields: four more on the booking list, and the walk-in list
-- -----------------------------------------------------------------------------
alter table hotels drop constraint if exists hotels_required_booking_fields_valid;
alter table hotels add constraint hotels_required_booking_fields_valid
  check (required_booking_fields <@ array['phone', 'email', 'nationality', 'address',
         'expectedArrival', 'marketSegment', 'businessSource', 'salesPerson',
         'title', 'expectedDeparture', 'company', 'companyGstin']);

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'hotels'
                    and column_name = 'required_walk_in_fields') then
    alter table hotels add column required_walk_in_fields text[] not null default '{}';
    -- Once, the day it is made: a walk-in keeps what it was held for.
    update hotels set required_walk_in_fields = required_booking_fields;
  end if;
end $$;
alter table hotels drop constraint if exists hotels_required_walk_in_fields_valid;
alter table hotels add constraint hotels_required_walk_in_fields_valid
  check (required_walk_in_fields <@ array['phone', 'email', 'nationality', 'address',
         'expectedArrival', 'marketSegment', 'businessSource', 'salesPerson',
         'title', 'expectedDeparture', 'company', 'companyGstin']);
comment on column hotels.required_walk_in_fields is
  'D22D-7: what New booking needs, beyond the name and the source, when the source is a walk-in. '
  'required_booking_fields is the same for every other booking made at the desk.';
grant update (required_walk_in_fields) on hotels to pms_app;

-- -----------------------------------------------------------------------------
-- 4 · The sweep's two doors
-- -----------------------------------------------------------------------------
-- Releases every hold due, at hotels with both switches on. Answers what it
-- released, so the sweep can log it; the desk reads it on the bell.
create or replace function app.release_due_holds()
returns table (reservation_id uuid, hotel_id uuid, reference text)
language sql
security definer
set search_path = pg_catalog, public
as $fn$
  update reservations r
     set status = 'cancelled', cancelled_at = now(), cancelled_by = null,
         cancel_reason = 'Hold released'
    from hotels h
   where h.id = r.hotel_id and h.is_active
     and h.holds_release_on and h.holds_auto_release
     and r.status = 'tentative'
     and r.hold_release_at is not null and r.hold_release_at <= now()
     -- MONEY HELD IS A PERSON'S DECISION. An advance may be taken on a Waiting
     -- booking (315): with any still held on its bill, on another room of its
     -- group or on the group's bill, it is not released, only marked past its
     -- release, until somebody confirms it or refunds and cancels it.
     and not exists (
       select 1 from folio_postings fp
         join folios f on f.id = fp.folio_id
         left join reservations o on o.id = f.reservation_id
        where fp.category in ('payment', 'refund')
          and (f.reservation_id = r.id
               or (r.group_id is not null and (f.group_id = r.group_id or o.group_id = r.group_id)))
       having sum(fp.amount) < 0)
  returning r.id, r.hotel_id, r.reference
$fn$;

-- The reminders owed now: one per booking (a group's first room), by email,
-- never to a booking saved as record only (288), at most three tries, and
-- only between N days before the release and the release itself.
create or replace function app.hold_reminders_owed()
returns table (reservation_id uuid, reference text, hotel_id uuid, hotel_code text,
               hotel_name text, hotel_phone text, guest_name text, guest_email text,
               check_in date, check_out date, release_local text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select distinct on (coalesce(r.group_id, r.id))
         r.id, r.reference, h.id, h.code, h.name, h.phone, g.full_name, g.email::text,
         r.check_in, r.check_out,
         to_char(r.hold_release_at at time zone h.timezone, 'YYYY-MM-DD HH24:MI')
    from reservations r
    join hotels h on h.id = r.hotel_id
    join guests g on g.id = r.guest_id
   where h.is_active and h.holds_release_on and h.holds_guest_reminder
     and r.status = 'tentative'
     and r.hold_release_at is not null and r.hold_remind_days is not null
     and now() >= r.hold_release_at - make_interval(days => r.hold_remind_days)
     and now() < r.hold_release_at
     and nullif(btrim(g.email::text), '') is not null
     and not coalesce(r.messages_off, false)
     and not exists (select 1 from messages_sent m
                      where m.hotel_id = h.id and m.kind = 'hold-reminder'
                        and m.about_kind = 'reservation' and m.about_id = r.id::text
                        and m.status = 'sent')
     and (select count(*) from messages_sent m
           where m.hotel_id = h.id and m.kind = 'hold-reminder'
             and m.about_kind = 'reservation' and m.about_id = r.id::text) < 3
   order by coalesce(r.group_id, r.id), r.reference
$fn$;

revoke all on function app.release_due_holds() from public;
revoke all on function app.hold_reminders_owed() from public;
grant execute on function app.release_due_holds() to pms_app;
grant execute on function app.hold_reminders_owed() to pms_app;

-- -----------------------------------------------------------------------------
-- 5 · A test hotel copies its real hotel's switches and lists (212's columns)
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('holds_release_on' in d) = 0 then
    if position($q$('id', false)$q$ in d) = 0 then
      raise exception 'test_hotel_hotels_columns has changed: patch it by hand';
    end if;
    execute replace(d, $q$('id', false)$q$,
      $q$('holds_release_on', true), ('holds_auto_release', true), ('holds_guest_reminder', true), ('required_walk_in_fields', true), ('id', false)$q$);
  end if;
end $$;
