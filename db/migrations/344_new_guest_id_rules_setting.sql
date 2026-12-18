-- =============================================================================
-- 344 · The new guest ID rules, one switch per hotel, off (the owner's D18-2,
--       18 December 2026: "Don't change old things, keep it like this.
--       Implement the new feature, but keep it as a setting.")
-- =============================================================================
-- The rules of 14 and 15 December (D14-1, D14-2, D14-6, D14-18, D14-24, D14-30
-- K-7, K-9, K-10, D15-2, D15-5) wait for the lawyer's review of the guests'
-- notices. Until a hotel switches them on, it works as at release 44.
--
--   1 · hotels.new_guest_id_rules, OFF for every hotel, new ones too; who
--       switched it and when. app.new_guest_id_rules_on asks it.
--       app.set_new_guest_id_rules is the only writer and the guard: the
--       owner, the GM or an Admin at that hotel, or a group administrator
--       (app.manages_hotel). The API has no update grant on the column.
--   2 · LAST FOUR ONLY, FOR NEW NUMBERS AT A HOTEL WITH THE RULES ON (D14-1):
--       a guest's details and a backfilled stay keep an Aadhaar as
--       'xxxxxxxx' and its last four. A trigger, so every writer is covered.
--       Nothing already kept is cut (332 was edited: it no longer cuts or
--       checks). The guest's record (guest_documents, group-wide, no hotel)
--       is cut by its writers, who know the hotel (formIII.ts saveIdentity).
--   3 · THE ID PHOTOS' YEAR (K-9): 338's sweep, only at a hotel with the
--       rules on - at any other it removes nothing and deletes nothing.
--       (The kept Aadhaar QR copies' year, 335, is unchanged: a copy exists
--       only where the rules were on when the guest ticked.)
--   4 · DIGILOCKER SKIPS THE DESK (D14-24) only where the rules are on.
--   5 · A test hotel follows its real hotel's switch.
--
-- Re-runnable. MEMORY 317: no earlier function changes its arguments or what
-- it returns.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · The switch
-- -----------------------------------------------------------------------------
alter table hotels add column if not exists new_guest_id_rules boolean not null default false;
alter table hotels add column if not exists new_guest_id_rules_by uuid references staff(id);
alter table hotels add column if not exists new_guest_id_rules_at timestamptz;
comment on column hotels.new_guest_id_rules is
  'D18-2: the guest ID rules of 14-15 December (Aadhaar by its QR, last four kept, no Aadhaar photo, '
  'ID photos deleted a year after the stay, the kept QR copy, children by name and age, DigiLocker '
  'skipping the desk). Off: as at release 44. Set only through app.set_new_guest_id_rules.';

create or replace function app.new_guest_id_rules_on(p_hotel uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select coalesce((select h.new_guest_id_rules from hotels h where h.id = p_hotel), false)
$fn$;

-- True when switched; false when this person may not (nothing changes).
create or replace function app.set_new_guest_id_rules(p_hotel uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if p_on is null or not app.manages_hotel(p_hotel) then
    return false;
  end if;
  update hotels
     set new_guest_id_rules = p_on, new_guest_id_rules_by = app.current_user_id(), new_guest_id_rules_at = now()
   where id = p_hotel;
  return found;
end
$fn$;

revoke all on function app.new_guest_id_rules_on(uuid) from public;
revoke all on function app.set_new_guest_id_rules(uuid, boolean) from public;
grant execute on function app.new_guest_id_rules_on(uuid) to pms_app;
grant execute on function app.set_new_guest_id_rules(uuid, boolean) to pms_app;

-- -----------------------------------------------------------------------------
-- 2 · An Aadhaar's last four, at a hotel with the rules on
-- -----------------------------------------------------------------------------
create or replace function app.aadhaar_last_four_where_on()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if new.id_type = 'aadhaar' and app.new_guest_id_rules_on(new.hotel_id) then
    new.id_number := app.aadhaar_last_four(new.id_number);
  end if;
  return new;
end
$fn$;

drop trigger if exists gds_aadhaar_last_four on guest_detail_submissions;
create trigger gds_aadhaar_last_four
  before insert or update of id_type, id_number on guest_detail_submissions
  for each row execute function app.aadhaar_last_four_where_on();
drop trigger if exists backfill_stays_aadhaar_last_four on backfill_stays;
create trigger backfill_stays_aadhaar_last_four
  before insert or update of id_type, id_number on backfill_stays
  for each row execute function app.aadhaar_last_four_where_on();

-- -----------------------------------------------------------------------------
-- 3 · An ID photo, a year after the stay (K-9) - where the rules are on
-- -----------------------------------------------------------------------------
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
     and r.check_out + interval '1 year 1 day' <= now()
     and app.new_guest_id_rules_on(p.hotel_id);
  return query
    select p.id, p.hotel_code, p.store, p.drive_file_id
      from guest_id_photos p
     where p.status = 'removed' and p.drive_delete_failed_at is not null
       and p.drive_file_id is not null
       and app.new_guest_id_rules_on(p.hotel_id);
end
$fn$;

-- -----------------------------------------------------------------------------
-- 4 · DigiLocker skips the desk (D14-24) - where the rules are on
-- -----------------------------------------------------------------------------
-- 335's function and one condition: at a hotel with the rules off, a
-- DigiLocker ID waits for the desk as at release 44 (182), whatever its name.
create or replace function app.guest_digilocker_verify(p_unlock_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare v_id uuid;
begin
  select d.id into v_id
    from guest_unlocks u
    join guest_links l on l.id = u.link_id
    cross join lateral app.guest_unlocked(l.token_hash, p_unlock_hash) v
    join guest_detail_submissions d on d.reservation_id = v.reservation_id
   where u.unlock_hash = p_unlock_hash and d.source = 'digilocker' and d.status = 'waiting'
     and app.new_guest_id_rules_on(d.hotel_id)
   limit 1;
  if v_id is null then
    return false;
  end if;

  update guest_detail_submissions set status = 'verified' where id = v_id;
  insert into guest_documents
    (guest_id, id_type, id_number, gender, date_of_birth, address_line, city, country,
     captured_by, captured_at)
  select guest_id, id_type, id_number, gender, date_of_birth, address_line, city, country,
         null, now()
    from guest_detail_submissions where id = v_id
  on conflict (guest_id) do update set
    id_type       = excluded.id_type,
    id_number     = excluded.id_number,
    gender        = coalesce(excluded.gender, guest_documents.gender),
    date_of_birth = coalesce(excluded.date_of_birth, guest_documents.date_of_birth),
    address_line  = coalesce(excluded.address_line, guest_documents.address_line),
    city          = coalesce(excluded.city, guest_documents.city),
    country       = coalesce(excluded.country, guest_documents.country),
    captured_by   = null,
    captured_at   = excluded.captured_at;
  return true;
end
$fn$;

-- -----------------------------------------------------------------------------
-- 5 · A test hotel follows its real hotel's switch (212's columns); who and
--     when stay the real hotel's own
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('new_guest_id_rules' in d) = 0 then
    if position($q$('id', false)$q$ in d) = 0 then
      raise exception 'test_hotel_hotels_columns has changed: patch it by hand';
    end if;
    execute replace(d, $q$('id', false)$q$,
      $q$('new_guest_id_rules', true), ('new_guest_id_rules_by', false), ('new_guest_id_rules_at', false), ('id', false)$q$);
  end if;
end $$;
