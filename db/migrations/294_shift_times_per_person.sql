-- =============================================================================
-- 294 · A person's shift at a hotel (the owner, 4 December 2026)
-- =============================================================================
-- Viman Nagar, 3-4 December: a drawer was left open overnight because the PMS
-- did not know anyone's shift, so nothing reminded the holder and nothing told
-- the manager. The owner's decision: each person's shift at a hotel is set
-- under Settings > People - a start and an end time of day; an end before the
-- start runs past midnight (Night, 21:00 - 09:00). Optional: a roster line
-- with no shift behaves exactly as before.
--
-- Who may set it is who may already edit that roster line: 133's update policy
-- on staff_hotels (a role the caller may give, at a hotel they run).
--
-- app.drawer_shift_end: the end of the holder's shift that a drawer belongs to
-- - the first shift end after it opened, on the hotel's own clock. Compared
-- with now() where it is read (the bell, the Night audit): computed on read,
-- no scheduled job. Re-runnable.
-- =============================================================================

alter table staff_hotels add column if not exists shift_start time;
alter table staff_hotels add column if not exists shift_end time;

alter table staff_hotels drop constraint if exists staff_hotels_shift_whole;
alter table staff_hotels add constraint staff_hotels_shift_whole check (
  (shift_start is null and shift_end is null)
  or (shift_start is not null and shift_end is not null and shift_start <> shift_end));

comment on column staff_hotels.shift_start is
  'When this person''s shift at this hotel starts, hotel time; null with '
  'shift_end when no shift is set (the owner, 4 December 2026).';
comment on column staff_hotels.shift_end is
  'When it ends, hotel time; before shift_start means it runs past midnight.';

create or replace function app.drawer_shift_end(p_shift uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (o.local::date + sh.shift_end
          + case when sh.shift_end <= o.local::time then interval '1 day' else interval '0' end)
         at time zone h.timezone
    from cashier_shifts cs
    join hotels h on h.id = cs.hotel_id
    join staff_hotels sh on sh.staff_id = cs.staff_id and sh.hotel_id = cs.hotel_id
    cross join lateral (select cs.opened_at at time zone h.timezone as local) o
   where cs.id = p_shift
     and sh.shift_end is not null
     and cs.hotel_id in (select app.auth_hotel_ids())
$$;

comment on function app.drawer_shift_end(uuid) is
  'The end of the drawer holder''s shift the drawer was opened in: the first '
  'shift end after it opened, on the hotel''s clock. Null when the holder has '
  'no shift set. SECURITY DEFINER because staff_hotels shows a clerk only their '
  'own line; a hotel the caller works at only (the owner, 4 December 2026).';

revoke all on function app.drawer_shift_end(uuid) from public;
grant execute on function app.drawer_shift_end(uuid) to pms_app;
