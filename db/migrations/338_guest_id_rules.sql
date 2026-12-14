-- =============================================================================
-- The guest's ID rules of 14 December (the owner's D14-30: K-9, K-10, K-12)
-- =============================================================================
-- 1 · K-9  AN ID PHOTO GOES A YEAR AFTER THE STAY. The API's hourly timer (the
--          one that deletes the kept Aadhaar copies a year on, 335) asks
--          app.id_photo_year_sweep: every stored ID photo whose stay's departure
--          (reservations.check_out) is more than a year and a day ago is marked
--          removed, 'kept a year after the stay', with no person; then its file
--          is deleted and app.id_photo_swept writes whether that worked. A
--          no-show, a cancelled or a voided booking counts from the departure it
--          was booked for; a stay still checked in is never swept. The register
--          line (guest_documents: name, ID type, number as kept) is untouched.
-- 2 · K-10 A CHILD IS A NAME AND AN AGE. stay_children has no column for an ID,
--          a nationality or an address, and refuses 18 or over.
-- 3 · K-12 THE GUESTS' DATA PROTECTION CONTACT, one for the group (the
--          company that runs the hotels is the data fiduciary; the privacy
--          notice's draft names its contact under the company), shown on the
--          guest's page by app.guest_data_contact; nothing while blank.
--
-- Re-runnable: replayed on every deploy (db/migrate.sh, one transaction).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1 · An ID photo, a year after the stay (K-9)
-- -----------------------------------------------------------------------------
-- Marked "not yet deleted" (drive_delete_failed_at) as it is removed, so a
-- crash before the delete leaves it on the keepers' list and in the next
-- hour's sweep; app.id_photo_swept clears it once the store has deleted the
-- file. Every removed photo whose delete failed - a person's removal too - is
-- tried again each hour.
create or replace function app.id_photo_year_sweep()
returns table (id uuid, hotel_code text, store text, file_id text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  update guest_id_photos p
     set status = 'removed', removed_at = now(), removed_by = null,
         removed_reason = 'kept a year after the stay', drive_delete_failed_at = now()
    from reservations r
   where r.id = p.reservation_id and p.status = 'stored'
     and r.status <> 'checked_in'
     and r.check_out + interval '1 year 1 day' <= now();
  return query
    select p.id, p.hotel_code, p.store, p.drive_file_id
      from guest_id_photos p
     where p.status = 'removed' and p.drive_delete_failed_at is not null
       and p.drive_file_id is not null;
end
$fn$;

create or replace function app.id_photo_swept(p_id uuid, p_ok boolean)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $fn$
  update guest_id_photos
     set drive_delete_failed_at = case when p_ok then null else now() end
   where id = p_id and status = 'removed'
  returning true;
$fn$;

revoke all on function app.id_photo_year_sweep() from public;
revoke all on function app.id_photo_swept(uuid, boolean) from public;
grant execute on function app.id_photo_year_sweep() to pms_app;
grant execute on function app.id_photo_swept(uuid, boolean) to pms_app;


-- -----------------------------------------------------------------------------
-- 2 · Children on a stay: a name and an age, never an ID (K-10)
-- -----------------------------------------------------------------------------
create table if not exists stay_children (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id),
  -- With the stay: nothing about a child outlives the booking's own row.
  reservation_id uuid not null references reservations(id) on delete cascade,
  full_name      text not null,
  age            smallint not null,
  added_by       uuid references staff(id),
  added_at       timestamptz not null default now(),

  constraint stay_children_name check (char_length(btrim(full_name)) between 1 and 120),
  constraint stay_children_under_18 check (age between 0 and 17)
);

comment on table stay_children is
  'A child on a stay (the owner''s D14-30, K-10): a name and an age only. '
  'No ID is taken from anybody under 18, so there is no column to hold one.';

create index if not exists stay_children_by_stay on stay_children (reservation_id);

alter table stay_children enable row level security;
alter table stay_children force  row level security;
drop policy if exists hotel_isolation on stay_children;
create policy hotel_isolation on stay_children
  for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );

-- Added or taken off; never edited.
grant select, insert, delete on stay_children to pms_app;
revoke update on stay_children from pms_app;

drop trigger if exists stay_children_audit on stay_children;
create trigger stay_children_audit
  after insert or update or delete on stay_children
  for each row execute function app.write_audit();

-- A test hotel's trade, as the other adults are (212's classes); its rows go
-- with the stay in every reset (the cascade above).
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('stay_children' in d) = 0 then
    if position($q$('stay_companions', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('stay_companions', 'trading')$q$,
      $q$('stay_companions', 'trading'), ('stay_children', 'trading')$q$);
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 3 · The guests' data protection contact (K-12)
-- -----------------------------------------------------------------------------
alter table group_settings add column if not exists data_contact_name  text;
alter table group_settings add column if not exists data_contact_email text;
alter table group_settings add column if not exists data_contact_phone text;

alter table group_settings drop constraint if exists group_settings_data_contact_fit;
alter table group_settings add constraint group_settings_data_contact_fit check (
  (data_contact_name  is null or char_length(btrim(data_contact_name))  between 1 and 80)
  and (data_contact_email is null or char_length(btrim(data_contact_email)) between 3 and 120)
  and (data_contact_phone is null or char_length(btrim(data_contact_phone)) between 1 and 40));

-- The link alone opens it, as the logo (174): the contact is the group's, the
-- same on every link, and nothing of the stay. No row while all three are blank.
create or replace function app.guest_data_contact(p_token_hash text)
returns table (name text, email text, phone text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select gs.data_contact_name, gs.data_contact_email, gs.data_contact_phone
    from app.guest_link_stay(p_token_hash) s
    cross join group_settings gs
   where coalesce(gs.data_contact_name, gs.data_contact_email, gs.data_contact_phone) is not null;
$fn$;

revoke all on function app.guest_data_contact(text) from public;
grant execute on function app.guest_data_contact(text) to pms_app;
