-- =============================================================================
-- 332 · Aadhaar: the last four digits only, and the Secure QR
--       (the owner's D14-1, D14-2, D14-6 and D14-18, 14 December)
-- =============================================================================
-- Four things, all re-runnable (every deploy replays from 001):
--
--   1 · LAST FOUR ONLY (D14-1, superseding D21-17). Wherever an Aadhaar
--       number is kept - guest_documents, guest_detail_submissions,
--       backfill_stays - only its last four digits are, as 'xxxxxxxx1234'
--       (182's DigiLocker shape). Every full number already kept is cut to
--       that here, and a check on each table refuses a full one from now on.
--       The audit log's copies of those rows (011, 016, 266) are cut the
--       same way: a full number left in the trail would be a full number
--       kept. Staff records (304) already keep four digits.
--   2 · A SUBMISSION UIDAI VOUCHED FOR (D14-2, D14-6). The guest's page checks
--       the Aadhaar Secure QR's signature on the server
--       (api/src/aadhaarQr.ts). Such a submission records `source`
--       'aadhaar_qr' and `verified_at`; when the QR's name is the booking's it
--       is `verified` and written to guest_documents at once, without the
--       desk's confirm (D21-8 changed for these only). The desk still sees it
--       and marks it seen at the key handover (the existing confirm).
--   3 · THE KEPT SIGNED RECORD (D14-18). With the guest's own tick, the signed
--       QR is kept, encrypted as the ID photos are (the hotel's password,
--       Drive or the file store; this table holds where, never what). The
--       consent's words and time are on the row. Withdrawn from the guest's
--       page: the file is deleted and the row keeps when.
--   4 · A test hotel's trade: the new table is cleared with the guest's rows.
--
-- MEMORY 317: no earlier function changes its arguments or what it returns.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · The last four digits only
-- -----------------------------------------------------------------------------
-- An Aadhaar number as it may be kept: 'xxxxxxxx' and its last four digits.
-- Anything with four digits or fewer is already that, and is left alone.
create or replace function app.aadhaar_last_four(p_number text)
returns text
language sql
immutable
set search_path = pg_catalog
as $fn$
  select case when length(regexp_replace(coalesce(p_number, ''), '[^0-9]', '', 'g')) > 4
              then 'xxxxxxxx' || right(regexp_replace(p_number, '[^0-9]', '', 'g'), 4)
              else p_number end;
$fn$;

-- The cut, once. Each table's own triggers (the audit trail, backfill's guard
-- that refuses a correction without a reason) are stood aside for it: this is
-- not a correction anybody made, and its audit rows would carry the full
-- number in `before`.
alter table guest_documents disable trigger user;
update guest_documents set id_number = app.aadhaar_last_four(id_number)
 where id_type = 'aadhaar' and id_number is distinct from app.aadhaar_last_four(id_number);
alter table guest_documents enable trigger user;

alter table guest_detail_submissions disable trigger user;
update guest_detail_submissions set id_number = app.aadhaar_last_four(id_number)
 where id_type = 'aadhaar' and id_number is distinct from app.aadhaar_last_four(id_number);
alter table guest_detail_submissions enable trigger user;

alter table backfill_stays disable trigger user;
update backfill_stays set id_number = app.aadhaar_last_four(id_number)
 where id_type = 'aadhaar' and id_number is distinct from app.aadhaar_last_four(id_number);
alter table backfill_stays enable trigger user;

-- The trail's copies: only the number, only where that row said Aadhaar.
update audit_log
   set before = jsonb_set(before, '{id_number}', to_jsonb(app.aadhaar_last_four(before ->> 'id_number')))
 where table_name in ('guest_documents', 'guest_detail_submissions', 'backfill_stays')
   and before ->> 'id_type' = 'aadhaar'
   and before ->> 'id_number' is distinct from app.aadhaar_last_four(before ->> 'id_number');
update audit_log
   set after = jsonb_set(after, '{id_number}', to_jsonb(app.aadhaar_last_four(after ->> 'id_number')))
 where table_name in ('guest_documents', 'guest_detail_submissions', 'backfill_stays')
   and after ->> 'id_type' = 'aadhaar'
   and after ->> 'id_number' is distinct from app.aadhaar_last_four(after ->> 'id_number');

-- And never again: a full number is refused by the table itself.
alter table guest_documents drop constraint if exists gd_aadhaar_last_four;
alter table guest_documents add constraint gd_aadhaar_last_four check (
  id_type is distinct from 'aadhaar' or id_number is null
  or length(regexp_replace(id_number, '[^0-9]', '', 'g')) <= 4);
alter table guest_detail_submissions drop constraint if exists gds_aadhaar_last_four;
alter table guest_detail_submissions add constraint gds_aadhaar_last_four check (
  id_type is distinct from 'aadhaar'
  or length(regexp_replace(id_number, '[^0-9]', '', 'g')) <= 4);
alter table backfill_stays drop constraint if exists backfill_stays_aadhaar_last_four;
alter table backfill_stays add constraint backfill_stays_aadhaar_last_four check (
  id_type is distinct from 'aadhaar'
  or length(regexp_replace(id_number, '[^0-9]', '', 'g')) <= 4);

comment on constraint gd_aadhaar_last_four on guest_documents is
  'D14-1: an Aadhaar number is kept as its last four digits only, never whole.';

-- -----------------------------------------------------------------------------
-- 2 · A submission UIDAI vouched for
-- -----------------------------------------------------------------------------
alter table guest_detail_submissions add column if not exists verified_at timestamptz;
comment on column guest_detail_submissions.verified_at is
  'When UIDAI''s signature on the Aadhaar Secure QR was checked (source aadhaar_qr).';

alter table guest_detail_submissions drop constraint if exists gds_source_valid;
alter table guest_detail_submissions add constraint gds_source_valid
  check (source in ('typed', 'digilocker', 'aadhaar_qr'));
alter table guest_detail_submissions drop constraint if exists gds_qr_has_time;
alter table guest_detail_submissions add constraint gds_qr_has_time
  check ((source = 'aadhaar_qr') = (verified_at is not null));

-- 'verified': written to guest_documents without the desk (D14-6); the desk
-- marks it seen at the key handover, which makes it 'confirmed' with its name.
alter table guest_detail_submissions drop constraint if exists gds_status_valid;
alter table guest_detail_submissions add constraint gds_status_valid
  check (status in ('waiting', 'verified', 'confirmed', 'set_aside'));
alter table guest_detail_submissions drop constraint if exists gds_handled_says_who;
alter table guest_detail_submissions add constraint gds_handled_says_who check (
  (status in ('waiting', 'verified')) = (handled_by is null and handled_at is null));
alter table guest_detail_submissions drop constraint if exists gds_verified_is_qr;
alter table guest_detail_submissions add constraint gds_verified_is_qr
  check (status <> 'verified' or source = 'aadhaar_qr');

-- The QR's details, already checked on the server against UIDAI's key
-- (api/src/aadhaarQr.ts). A waiting submission takes the QR's ID, as
-- DigiLocker's does (182), and keeps the rest it says; so does a verified one
-- not yet seen at the handover (no second card for a second scan). `p_skip_desk` (the
-- QR's name is the booking's): 'verified', and written to guest_documents
-- now - the one place a guest's details reach the register without a clerk,
-- and only because UIDAI signed them. Null when this phone is not unlocked.
create or replace function app.guest_aadhaar_qr_submit(
  p_token_hash text, p_unlock_hash text, p_details jsonb, p_skip_desk boolean)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v      record;
  v_id   uuid;
  v_four text := p_details ->> 'lastFour';
  v_stat text := case when p_skip_desk then 'verified' else 'waiting' end;
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null or coalesce(v_four, '') !~ '^[0-9]{4}$' then
    return null;
  end if;

  -- The stay's waiting submission, else the verified one not yet seen at the
  -- handover: a second scan rewrites it rather than adding a second card.
  select d.id into v_id from guest_detail_submissions d
   where d.reservation_id = v.reservation_id and d.status in ('waiting', 'verified')
   order by (d.status = 'waiting') desc, d.submitted_at desc
   limit 1;

  update guest_detail_submissions set
         id_type = 'aadhaar', id_number = 'xxxxxxxx' || v_four,
         source = 'aadhaar_qr', verified_at = now(), status = v_stat,
         id_name = nullif(btrim(p_details ->> 'name'), ''),
         gender = coalesce(nullif(p_details ->> 'gender', ''), gender),
         date_of_birth = coalesce(nullif(p_details ->> 'dateOfBirth', '')::date, date_of_birth),
         address_line = coalesce(nullif(btrim(p_details ->> 'addressLine'), ''), address_line),
         city = coalesce(nullif(btrim(p_details ->> 'city'), ''), city),
         country = coalesce(nullif(btrim(p_details ->> 'country'), ''), country),
         submitted_at = now()
   where id = v_id;

  if v_id is null then
    insert into guest_detail_submissions
      (hotel_id, reservation_id, guest_id, id_type, id_number, source, verified_at, status,
       id_name, gender, date_of_birth, address_line, city, country)
    values
      (v.hotel_id, v.reservation_id, v.guest_id, 'aadhaar', 'xxxxxxxx' || v_four,
       'aadhaar_qr', now(), v_stat,
       nullif(btrim(p_details ->> 'name'), ''),
       nullif(p_details ->> 'gender', ''),
       nullif(p_details ->> 'dateOfBirth', '')::date,
       nullif(btrim(p_details ->> 'addressLine'), ''),
       nullif(btrim(p_details ->> 'city'), ''),
       nullif(btrim(p_details ->> 'country'), ''))
    returning id into v_id;
  end if;

  if p_skip_desk then
    -- Nobody on the staff saw it: `captured_by` is empty, and the submission
    -- says UIDAI's signature did, and when.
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
  end if;
  return v_id;
end
$fn$;

comment on function app.guest_aadhaar_qr_submit(text, text, jsonb, boolean) is
  'D14-2, D14-6: the details of an Aadhaar Secure QR whose signature the API checked. '
  'Verified (to guest_documents now) only when the API found the QR''s name to be the booking''s.';

revoke all on function app.guest_aadhaar_qr_submit(text, text, jsonb, boolean) from public;
grant execute on function app.guest_aadhaar_qr_submit(text, text, jsonb, boolean) to pms_app;

-- -----------------------------------------------------------------------------
-- 3 · The kept signed record (D14-18)
-- -----------------------------------------------------------------------------
create table if not exists guest_aadhaar_records (
  id              uuid primary key,
  hotel_id        uuid not null references hotels(id) on delete cascade,
  reservation_id  uuid not null references reservations(id) on delete cascade,
  submission_id   uuid references guest_detail_submissions(id) on delete set null,
  -- The words the guest ticked, as shown, and when.
  consent_words   text not null check (length(btrim(consent_words)) between 1 and 2000),
  consented_at    timestamptz not null default now(),
  -- WHERE the encrypted bundle is, never what is in it (idPhotos.ts's put).
  store           text not null check (store in ('drive', 'disk')),
  file_id         text,
  cipher_sha256   text,
  cipher_bytes    integer,
  -- Withdrawn by the guest (or replaced by a newer one): the file is deleted
  -- and `deleted_at` says when; `delete_failed_at` until it is.
  withdrawn_at    timestamptz,
  deleted_at      timestamptz,
  delete_failed_at timestamptz,

  constraint gar_deleted_after_withdrawn check (deleted_at is null or withdrawn_at is not null),
  constraint gar_file_until_deleted check ((deleted_at is null) = (file_id is not null))
);

comment on table guest_aadhaar_records is
  'D14-18: the guest''s signed Aadhaar QR, kept encrypted with their consent. The '
  'row says where and since when; withdrawn, the file is deleted and the row says when.';

create unique index if not exists guest_aadhaar_records_one_kept
  on guest_aadhaar_records (reservation_id) where withdrawn_at is null;

alter table guest_aadhaar_records enable row level security;
alter table guest_aadhaar_records force  row level security;
drop policy if exists guest_aadhaar_records_by_hotel on guest_aadhaar_records;
create policy guest_aadhaar_records_by_hotel on guest_aadhaar_records
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
-- The desk reads; only the guest's definer functions write.
revoke all on guest_aadhaar_records from pms_app;
grant select on guest_aadhaar_records to pms_app;

-- Kept: the bundle is stored (the API stored it first, named by p_id). Any
-- record of the stay kept before is withdrawn - one at a time - and handed
-- back so its file can be deleted at once. Null when this phone is not
-- unlocked or the submission is not this stay's.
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
    update guest_aadhaar_records set withdrawn_at = now()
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

-- Withdrawn: every live record of the stay, at once; and every withdrawn one
-- whose file is not yet deleted is handed back for the API to delete.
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
  update guest_aadhaar_records r set withdrawn_at = now()
   where r.reservation_id = v.reservation_id and r.withdrawn_at is null;
  return query
    select r.id, r.store, r.file_id from guest_aadhaar_records r
     where r.reservation_id = v.reservation_id and r.withdrawn_at is not null and r.deleted_at is null;
end
$fn$;

-- The file's delete, as it went: deleted (the row forgets where it was) or not
-- yet (tried again at the next withdraw).
create or replace function app.guest_aadhaar_deleted(
  p_token_hash text, p_unlock_hash text, p_id uuid, p_ok boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v record;
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null then
    return false;
  end if;
  if p_ok then
    update guest_aadhaar_records
       set deleted_at = now(), file_id = null, cipher_sha256 = null, cipher_bytes = null,
           delete_failed_at = null
     where id = p_id and reservation_id = v.reservation_id and withdrawn_at is not null
       and deleted_at is null;
  else
    update guest_aadhaar_records set delete_failed_at = now()
     where id = p_id and reservation_id = v.reservation_id and withdrawn_at is not null
       and deleted_at is null;
  end if;
  return found;
end
$fn$;

-- What the guest's page says: the stay's latest record, kept or withdrawn.
create or replace function app.guest_aadhaar_state(p_token_hash text, p_unlock_hash text)
returns table (consented_at timestamptz, withdrawn_at timestamptz, deleted_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select r.consented_at, r.withdrawn_at, r.deleted_at
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join guest_aadhaar_records r on r.reservation_id = v.reservation_id
   order by r.consented_at desc
   limit 1;
$fn$;

revoke all on function app.guest_aadhaar_kept(text, text, uuid, uuid, text, text, text, text, integer) from public;
revoke all on function app.guest_aadhaar_withdraw(text, text) from public;
revoke all on function app.guest_aadhaar_deleted(text, text, uuid, boolean) from public;
revoke all on function app.guest_aadhaar_state(text, text) from public;
grant execute on function app.guest_aadhaar_kept(text, text, uuid, uuid, text, text, text, text, integer) to pms_app;
grant execute on function app.guest_aadhaar_withdraw(text, text) to pms_app;
grant execute on function app.guest_aadhaar_deleted(text, text, uuid, boolean) to pms_app;
grant execute on function app.guest_aadhaar_state(text, text) to pms_app;

-- -----------------------------------------------------------------------------
-- 4 · A test hotel's trade, as the guest's other rows are (212's classes)
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('guest_aadhaar_records' in d) = 0 then
    execute replace(d, $q$('guest_desk_replies', 'trading')$q$,
      $q$('guest_desk_replies', 'trading'), ('guest_aadhaar_records', 'trading')$q$);
  end if;
end $$;
