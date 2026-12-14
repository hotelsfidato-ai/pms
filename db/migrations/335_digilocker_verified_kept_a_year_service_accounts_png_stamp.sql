-- =============================================================================
-- 335 · Four follow-ups to 14 December (the owner's D14-22, D14-24, D14-26, D14-27)
-- =============================================================================
--   1 · DIGILOCKER SKIPS THE DESK TOO (D14-24). A DigiLocker submission whose
--       name is the booking's (the QR's rule, D14-20, decided in the API:
--       api/src/aadhaarQr.ts sameName) is 'verified' and written to
--       guest_documents at once, as a QR-verified one is (332). The desk sees
--       it and marks it seen at the key handover. A second DigiLocker sign-in
--       rewrites the stay's card rather than adding a second one.
--   2 · THE KEPT COPY GOES AFTER A YEAR (D14-22). Every hour the API withdraws
--       a kept Aadhaar record a year after the guest's consent, deletes its
--       file, and the row says when and why (`withdrawn_why`). A withdrawal by
--       the guest and a replacement say theirs too. The owner's full reset
--       lists the kept files with the ID photos (owner_reset.drive_files).
--   3 · SERVICE ACCOUNTS ARE NOBODY'S NAME IN A LIST (D14-26). An account at
--       `@service.invalid` ("The guest's page", 333) is never offered as a
--       person: app.hotel_people says it is not active, so every picker that
--       reads active people leaves it out, while a bill it rang still names it.
--   4 · A NEW STAMP IS A PNG (D14-27). A stamp already kept stays as it is and
--       can still be ended; a new one must be a PNG.
--
-- Re-runnable. MEMORY 317: no earlier function changes its arguments or what
-- it returns.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · DigiLocker skips the desk too (D14-24)
-- -----------------------------------------------------------------------------
alter table guest_detail_submissions drop constraint if exists gds_verified_is_qr;
alter table guest_detail_submissions drop constraint if exists gds_verified_is_signed;
alter table guest_detail_submissions add constraint gds_verified_is_signed
  check (status <> 'verified' or source in ('aadhaar_qr', 'digilocker'));

-- 182's answer, and one change: the stay's waiting card, else the verified one
-- not yet seen at the handover, takes DigiLocker's ID and waits again (332's
-- rule for a second QR scan); the API then verifies it if the name is the
-- booking's.
create or replace function app.guest_digilocker_answer(
  p_state_hash text, p_mobile text, p_masked_aadhaar text, p_name text, p_unlock_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_attempt guest_digilocker_attempts%rowtype;
  v_stay uuid; v_guest uuid; v_phone text; v_id uuid;
  v_mobile text := right(regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g'), 10);
  v_last4  text := substring(coalesce(p_masked_aadhaar, '') from '([0-9]{4})$');
begin
  delete from guest_digilocker_attempts
   where state_hash = p_state_hash and taken_at is not null and expires_at > now()
  returning * into v_attempt;

  if v_attempt.id is null or coalesce(length(p_unlock_hash), 0) <> 64
     or length(v_mobile) <> 10 or v_last4 is null then
    return false;
  end if;

  select s.reservation_id, r.guest_id,
         right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10)
    into v_stay, v_guest, v_phone
    from guest_links l
    cross join lateral app.guest_link_stay(l.token_hash) s
    join reservations r on r.id = s.reservation_id
    join guests g       on g.id = r.guest_id
   where l.id = v_attempt.link_id;

  if v_stay is null or v_phone is distinct from v_mobile then
    return false;
  end if;

  update guest_links set verified_at = now() where id = v_attempt.link_id;
  insert into guest_unlocks (link_id, reservation_id, unlock_hash, expires_at)
  values (v_attempt.link_id, v_stay, p_unlock_hash, now() + interval '24 hours');

  select d.id into v_id from guest_detail_submissions d
   where d.reservation_id = v_stay and d.status in ('waiting', 'verified')
   order by (d.status = 'waiting') desc, d.submitted_at desc
   limit 1;

  update guest_detail_submissions
     set id_type = 'aadhaar', id_number = 'xxxxxxxx' || v_last4,
         source = 'digilocker', id_name = nullif(btrim(p_name), ''),
         verified_at = null, status = 'waiting'
   where id = v_id;
  if v_id is null then
    insert into guest_detail_submissions
      (hotel_id, reservation_id, guest_id, id_type, id_number, source, id_name)
    values (v_attempt.hotel_id, v_stay, v_guest, 'aadhaar', 'xxxxxxxx' || v_last4,
            'digilocker', nullif(btrim(p_name), ''));
  end if;
  return true;
end
$fn$;

-- The booking's name, for the API's name rule, by the unlock DigiLocker's
-- answer just made. Null for an unlock that no longer reaches its stay.
create or replace function app.guest_digilocker_booking_name(p_unlock_hash text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select g.full_name
    from guest_unlocks u
    join guest_links l on l.id = u.link_id
    cross join lateral app.guest_unlocked(l.token_hash, p_unlock_hash) v
    join reservations r on r.id = v.reservation_id
    join guests g       on g.id = r.guest_id
   where u.unlock_hash = p_unlock_hash
   limit 1;
$fn$;

-- The name is the booking's: the stay's waiting DigiLocker card is verified and
-- on the guest's record now, nobody on the staff named (332's QR insert).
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

comment on function app.guest_digilocker_verify(text) is
  'D14-24: a DigiLocker ID whose name the API found to be the booking''s skips the desk, as a QR-verified one (D14-6).';

revoke all on function app.guest_digilocker_booking_name(text) from public;
revoke all on function app.guest_digilocker_verify(text) from public;
grant execute on function app.guest_digilocker_booking_name(text) to pms_app;
grant execute on function app.guest_digilocker_verify(text) to pms_app;

-- -----------------------------------------------------------------------------
-- 2 · The kept copy goes after a year (D14-22)
-- -----------------------------------------------------------------------------
alter table guest_aadhaar_records add column if not exists withdrawn_why text;
alter table guest_aadhaar_records drop constraint if exists gar_withdrawn_why;
alter table guest_aadhaar_records add constraint gar_withdrawn_why check (
  withdrawn_why is null
  or (withdrawn_at is not null and withdrawn_why in ('the guest', 'replaced', 'kept a year')));
comment on column guest_aadhaar_records.withdrawn_why is
  'Why it was withdrawn: the guest, replaced by a newer one, or kept a year (D14-22). Null before 335.';

-- 332's two, each now saying why.
create or replace function app.guest_aadhaar_kept(
  p_token_hash text, p_unlock_hash text, p_id uuid, p_submission uuid, p_words text,
  p_store text, p_file_id text, p_sha256 text, p_bytes integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v   record;
  v_old jsonb;
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null or not exists (
       select 1 from guest_detail_submissions
        where id = p_submission and reservation_id = v.reservation_id and source = 'aadhaar_qr') then
    return null;
  end if;

  with gone as (
    update guest_aadhaar_records set withdrawn_at = now(), withdrawn_why = 'replaced'
     where reservation_id = v.reservation_id and withdrawn_at is null
    returning id, store, file_id)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'store', store, 'fileId', file_id)), '[]')
    into v_old from gone;

  insert into guest_aadhaar_records
    (id, hotel_id, reservation_id, submission_id, consent_words, store, file_id, cipher_sha256, cipher_bytes)
  values (p_id, v.hotel_id, v.reservation_id, p_submission, p_words, p_store, p_file_id, p_sha256, p_bytes);
  return jsonb_build_object('replaced', v_old);
end
$fn$;

create or replace function app.guest_aadhaar_withdraw(p_token_hash text, p_unlock_hash text)
returns table (id uuid, store text, file_id text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v record;
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null then
    return;
  end if;
  update guest_aadhaar_records r set withdrawn_at = now(), withdrawn_why = 'the guest'
   where r.reservation_id = v.reservation_id and r.withdrawn_at is null;
  return query
    select r.id, r.store, r.file_id from guest_aadhaar_records r
     where r.reservation_id = v.reservation_id and r.withdrawn_at is not null and r.deleted_at is null;
end
$fn$;

-- The hourly sweep (api/src/routes/guestAadhaarQr.ts, run by the API's hourly
-- timer): every record kept a year since the guest's consent is withdrawn,
-- 'kept a year'; then every withdrawn record whose file is not yet deleted,
-- whatever withdrew it, is handed back with its hotel's code for deleting.
create or replace function app.guest_aadhaar_year_sweep()
returns table (id uuid, hotel_code text, store text, file_id text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  update guest_aadhaar_records r set withdrawn_at = now(), withdrawn_why = 'kept a year'
   where r.withdrawn_at is null and r.consented_at <= now() - interval '1 year';
  return query
    select r.id, h.code::text, r.store, r.file_id
      from guest_aadhaar_records r join hotels h on h.id = r.hotel_id
     where r.withdrawn_at is not null and r.deleted_at is null;
end
$fn$;

-- The sweep's delete, as it went (332's guest_aadhaar_deleted, without a guest).
create or replace function app.guest_aadhaar_swept(p_id uuid, p_ok boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if p_ok then
    update guest_aadhaar_records
       set deleted_at = now(), file_id = null, cipher_sha256 = null, cipher_bytes = null,
           delete_failed_at = null
     where id = p_id and withdrawn_at is not null and deleted_at is null;
  else
    update guest_aadhaar_records set delete_failed_at = now()
     where id = p_id and withdrawn_at is not null and deleted_at is null;
  end if;
  return found;
end
$fn$;

revoke all on function app.guest_aadhaar_year_sweep() from public;
revoke all on function app.guest_aadhaar_swept(uuid, boolean) from public;
grant execute on function app.guest_aadhaar_year_sweep() to pms_app;
grant execute on function app.guest_aadhaar_swept(uuid, boolean) to pms_app;

-- The owner's full reset (250): the kept records' files go with the ID photos'.
-- Their rows go with the stays (on delete cascade); their files are listed here
-- first, and deleted after the commit as the photos are (idPhotos.removeListed,
-- which tells a file store key from a Drive id).
create or replace function owner_reset.drive_files(p_hotel uuid)
returns table (drive_file_id text, hotel_code text)
language sql
stable
as $fn$
  select p.drive_file_id, p.hotel_code
    from guest_id_photos p
   where p.hotel_id = p_hotel and p.drive_file_id is not null
     and (p.status = 'stored' or p.drive_delete_failed_at is not null)
  union
  select r.file_id, h.code::text
    from guest_aadhaar_records r join hotels h on h.id = r.hotel_id
   where r.hotel_id = p_hotel and r.file_id is not null
  union
  select l.drive_file_id, l.hotel_code
    from owner_reset.id_photos_in_drive l
   where l.hotel_id = p_hotel
$fn$;
alter function owner_reset.drive_files(uuid) owner to pms_migrate;
revoke all on function owner_reset.drive_files(uuid) from public;

-- -----------------------------------------------------------------------------
-- 3 · Service accounts are nobody's name in a list (D14-26)
-- -----------------------------------------------------------------------------
-- `.invalid` is reserved (RFC 2606): no person has such an address.
create or replace function app.is_service_account(p_email text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $fn$
  select coalesce(lower(p_email) like '%@service.invalid', false);
$fn$;

-- 149's people, and `is_active` false for a service account: the pickers read
-- active people only, and a name looked up by id is still found.
create or replace function app.hotel_people(p_hotel uuid)
returns table (id uuid, full_name text, role text, is_active boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.full_name, sh.role, s.is_active and not app.is_service_account(s.email::text)
    from staff_hotels sh
    join staff s on s.id = sh.staff_id
   where sh.hotel_id = p_hotel
     and p_hotel in (select app.auth_hotel_ids())
$$;

-- -----------------------------------------------------------------------------
-- 4 · A new stamp is a PNG (D14-27)
-- -----------------------------------------------------------------------------
-- A trigger on insert, not a check: a check is asked again when a stamp kept
-- from before (334 took SVG) is ended, and that must still work.
create or replace function app.hotel_stamp_is_png()
returns trigger
language plpgsql
as $fn$
begin
  if new.stamp_type is distinct from 'image/png' then
    raise exception 'A hotel stamp must be a PNG (D14-27).' using errcode = 'check_violation';
  end if;
  return new;
end
$fn$;

drop trigger if exists hotel_stamps_png on hotel_stamps;
create trigger hotel_stamps_png before insert on hotel_stamps
  for each row execute function app.hotel_stamp_is_png();
