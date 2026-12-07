-- =============================================================================
-- 302 · The guest's page: consent before the ID, two phones only, messages to
--       the room (the owner's D7-2 and D7-3, 7 December)
-- =============================================================================
-- Three things, all re-runnable (every deploy replays from 001):
--
--   1 · CONSENT (D7-2, DPDP Act 2023). Before the guest gives an ID - details,
--       photo or DigiLocker - they read the notice and tick "I agree". One row
--       per agreement: the stay, when, the notice's version, how they came in
--       (a code by email, Google, the room's card or the room and the phone,
--       DigiLocker). The door refuses those POSTs without one for the notice's
--       current version (api/src/routes/guestConsent.ts holds the words).
--   2 · TWO PHONES PER BOOKING (D7-3). A phone that answers the code keeps a
--       device secret (only its sha256 is here). A stay holds at most two
--       live phones; a third, after a right code, is refused and its unlock
--       deleted in the same statement. The desk's "Reset phones" ends both
--       (`reset_at`), and `app.guest_unlocked` stops answering for their
--       unlocks at once. The door can no longer make an unlock without a
--       phone: the raw answers (121/158/277, 167, 182) are taken from pms_app,
--       and it calls the `*_on` wrappers below, which answer and bind in one
--       statement.
--   3 · MESSAGES TO THE ROOM (D7-3). The desk's reply (173) may be shown at a
--       time the desk picks (`show_at`); the guest's thread shows it from then.
--       And one automatic line on the departure day, from 07:00 on the hotel's
--       clock while checked in: "Check-out today at <the hotel's time>".
--
-- MEMORY 317: no function earlier made changes its arguments or what it
-- returns. `guest_unlocked` and `guest_desk_thread` keep theirs; the rest is new.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · Consent
-- -----------------------------------------------------------------------------
create table if not exists guest_consents (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id) on delete cascade,
  reservation_id uuid not null references reservations(id) on delete cascade,
  guest_id       uuid not null references guests(id),
  link_id        uuid references guest_links(id) on delete set null,
  notice_version text not null,
  way            text not null,
  agreed_at      timestamptz not null default now(),

  constraint gc_version_sane check (length(notice_version) between 1 and 40),
  constraint gc_way_known    check (way in ('code', 'google', 'room', 'digilocker'))
);

comment on table guest_consents is
  'A guest''s yes to the notice before they give an ID (D7-2): when, which '
  'version of the words, and how they came in. Written only by the door''s '
  'definer functions; read by the desk under its own session.';

create index if not exists guest_consents_by_stay
  on guest_consents (reservation_id, notice_version, agreed_at desc);

alter table guest_consents enable row level security;
alter table guest_consents force  row level security;
drop policy if exists guest_consents_by_hotel on guest_consents;
create policy guest_consents_by_hotel on guest_consents
  for select
  using ( hotel_id in (select app.auth_hotel_ids()) );
grant select on guest_consents to pms_app;

-- -----------------------------------------------------------------------------
-- 2 · The phones
-- -----------------------------------------------------------------------------
create table if not exists guest_devices (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id) on delete cascade,
  reservation_id uuid not null references reservations(id) on delete cascade,
  -- sha256 of the phone's device secret, hex. The secret is on the phone only.
  device_hash    text not null,
  first_way      text not null,
  created_at     timestamptz not null default now(),
  reset_at       timestamptz,
  reset_by       uuid references staff(id),

  constraint gd_hash_shape check (device_hash ~ '^[0-9a-f]{64}$'),
  constraint gd_way_known  check (first_way in ('code', 'google', 'room', 'digilocker'))
);

comment on table guest_devices is
  'A phone the guest''s page is open on (D7-3): at most two live per stay. The '
  'desk''s Reset phones sets reset_at on both, which ends their unlocks.';

create unique index if not exists guest_devices_live
  on guest_devices (reservation_id, device_hash) where reset_at is null;

alter table guest_devices enable row level security;
alter table guest_devices force  row level security;
drop policy if exists guest_devices_by_hotel on guest_devices;
create policy guest_devices_by_hotel on guest_devices
  for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
-- The desk reads them and resets them; nothing else.
grant select on guest_devices to pms_app;
grant update (reset_at, reset_by) on guest_devices to pms_app;

alter table guest_unlocks add column if not exists device_id uuid references guest_devices(id) on delete cascade;
alter table guest_unlocks add column if not exists way text;

-- A test hotel's trade, as the guest's other rows are (212's classes).
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('guest_devices' in d) = 0 then
    execute replace(d, $q$('guest_desk_replies', 'trading')$q$,
      $q$('guest_desk_replies', 'trading'), ('guest_consents', 'trading'), ('guest_devices', 'trading')$q$);
  end if;
end $$;

-- Behind the code: 121's, and ALSO the phone not reset by the desk. An unlock
-- made before this migration has no phone; the door makes none any more
-- (below), and the ones still live are ended once, here.
create or replace function app.guest_unlocked(p_token_hash text, p_unlock_hash text)
returns table (link_id uuid, hotel_id uuid, reservation_id uuid, guest_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select s.link_id, s.hotel_id, s.reservation_id, r.guest_id
    from app.guest_link_stay(p_token_hash) s
    join reservations r   on r.id = s.reservation_id
    join guest_unlocks u  on u.link_id = s.link_id
                         and u.reservation_id = s.reservation_id
    left join guest_devices d on d.id = u.device_id
   where u.unlock_hash = p_unlock_hash
     and u.expires_at > now()
     and (u.device_id is null or d.reset_at is null)
   limit 1;
$fn$;

-- Once: the unlocks the door made before phones were counted. Their guests are
-- asked for a code again, and from then each counts. A replay finds none.
update guest_unlocks set expires_at = now()
 where device_id is null and expires_at > now();

-- The phone, bound to the unlock just made - or, a third phone, the unlock
-- deleted. Internal: only the wrappers below call it, in the same statement
-- as the answer. 'ok', 'full' (two live phones already), 'none'.
create or replace function app.guest_device_bind(p_unlock_hash text, p_device_hash text, p_way text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  u     record;
  v_dev uuid;
  v_way text;
begin
  select gu.id, gu.reservation_id, r.hotel_id, l.room_id, l.origin into u
    from guest_unlocks gu
    join reservations r on r.id = gu.reservation_id
    join guest_links l  on l.id = gu.link_id
   where gu.unlock_hash = p_unlock_hash and gu.device_id is null and gu.expires_at > now();
  if not found then
    return 'none';
  end if;

  -- A code on a room's card, or on the room and the phone, came in by the room.
  v_way := case when p_way = 'code' and (u.room_id is not null or u.origin = 'room-phone')
                then 'room' else p_way end;

  -- One phone at a time per stay, so two answering at once cannot both be second.
  perform pg_advisory_xact_lock(hashtext('guest-phones:' || u.reservation_id::text));

  select d.id into v_dev from guest_devices d
   where d.reservation_id = u.reservation_id and d.device_hash = p_device_hash and d.reset_at is null;
  if v_dev is null then
    if (select count(*) from guest_devices d
         where d.reservation_id = u.reservation_id and d.reset_at is null) >= 2 then
      delete from guest_unlocks where id = u.id;
      return 'full';
    end if;
    insert into guest_devices (hotel_id, reservation_id, device_hash, first_way)
    values (u.hotel_id, u.reservation_id, p_device_hash, v_way)
    returning id into v_dev;
  end if;

  update guest_unlocks set device_id = v_dev, way = v_way where id = u.id;
  return 'ok';
end
$fn$;

-- The three ways in, each answered and bound in one statement. 'ok', 'full',
-- or 'wrong' (whatever the raw answer refused, or a malformed phone).
create or replace function app.guest_code_answer_on(
  p_token_hash text, p_code text, p_unlock_hash text, p_device_hash text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if coalesce(p_device_hash, '') !~ '^[0-9a-f]{64}$'
     or not app.guest_code_answer(p_token_hash, p_code, p_unlock_hash) then
    return 'wrong';
  end if;
  return replace(app.guest_device_bind(p_unlock_hash, p_device_hash, 'code'), 'none', 'wrong');
end
$fn$;

create or replace function app.guest_google_answer_on(
  p_token_hash text, p_email text, p_unlock_hash text, p_device_hash text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if coalesce(p_device_hash, '') !~ '^[0-9a-f]{64}$'
     or not app.guest_google_answer(p_token_hash, p_email, p_unlock_hash) then
    return 'wrong';
  end if;
  return replace(app.guest_device_bind(p_unlock_hash, p_device_hash, 'google'), 'none', 'wrong');
end
$fn$;

-- DigiLocker (off until set up): the guest agreed to the notice before they
-- went (the door refuses to send them otherwise); recorded here, once they are
-- back and this phone is let in.
create or replace function app.guest_digilocker_answer_on(
  p_state_hash text, p_mobile text, p_masked_aadhaar text, p_name text,
  p_unlock_hash text, p_device_hash text, p_notice_version text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_ok text;
begin
  if coalesce(p_device_hash, '') !~ '^[0-9a-f]{64}$'
     or coalesce(length(p_notice_version), 0) not between 1 and 40
     or not app.guest_digilocker_answer(p_state_hash, p_mobile, p_masked_aadhaar, p_name, p_unlock_hash) then
    return 'wrong';
  end if;
  v_ok := replace(app.guest_device_bind(p_unlock_hash, p_device_hash, 'digilocker'), 'none', 'wrong');
  if v_ok = 'ok' then
    insert into guest_consents (hotel_id, reservation_id, guest_id, link_id, notice_version, way)
    select r.hotel_id, r.id, r.guest_id, u.link_id, p_notice_version, 'digilocker'
      from guest_unlocks u join reservations r on r.id = u.reservation_id
     where u.unlock_hash = p_unlock_hash;
  end if;
  return v_ok;
end
$fn$;

-- Not the door's: the default privileges hand every new app function to pms_app.
revoke all on function app.guest_device_bind(text, text, text) from public, pms_app;
revoke all on function app.guest_code_answer_on(text, text, text, text) from public;
revoke all on function app.guest_google_answer_on(text, text, text, text) from public;
revoke all on function app.guest_digilocker_answer_on(text, text, text, text, text, text, text) from public;
grant execute on function app.guest_code_answer_on(text, text, text, text) to pms_app;
grant execute on function app.guest_google_answer_on(text, text, text, text) to pms_app;
grant execute on function app.guest_digilocker_answer_on(text, text, text, text, text, text, text) to pms_app;
-- The door can no longer make an unlock without a phone. From public too, or
-- db/ownership.sql (it hands pms_app what public can run) gives it back on a
-- fresh build.
revoke execute on function app.guest_code_answer(text, text, text) from public, pms_app;
revoke execute on function app.guest_google_answer(text, text, text) from public, pms_app;
revoke execute on function app.guest_digilocker_answer(text, text, text, text, text) from public, pms_app;

-- -----------------------------------------------------------------------------
-- 1b · Consent, behind the code
-- -----------------------------------------------------------------------------
-- The yes, for the stay this link and this phone reach; how they came in is
-- the unlock's own. The time, or null (no unlock, or a version of no shape).
create or replace function app.guest_consent_give(p_token_hash text, p_unlock_hash text, p_version text)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v    record;
  v_at timestamptz;
begin
  if coalesce(length(p_version), 0) not between 1 and 40 then
    return null;
  end if;
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if not found then
    return null;
  end if;
  insert into guest_consents (hotel_id, reservation_id, guest_id, link_id, notice_version, way)
  values (v.hotel_id, v.reservation_id, v.guest_id, v.link_id, p_version,
          coalesce((select u.way from guest_unlocks u where u.unlock_hash = p_unlock_hash), 'code'))
  returning agreed_at into v_at;
  return v_at;
end
$fn$;

-- When this stay agreed to THIS version, or null.
create or replace function app.guest_consent_at(p_token_hash text, p_unlock_hash text, p_version text)
returns timestamptz
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select max(c.agreed_at)
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join guest_consents c on c.reservation_id = v.reservation_id and c.notice_version = p_version;
$fn$;

-- "We have your ID" (D7-2): the booking's reference and four letters of the
-- submission, its time on the hotel's clock, and what the email needs. The
-- latest submission of the stay this link and this phone reach.
create or replace function app.guest_details_receipt(p_token_hash text, p_unlock_hash text)
returns table (receipt text, submitted_at timestamptz, received text, reservation_id uuid,
               reference text, guest_name text, email text,
               hotel_id uuid, hotel_code text, hotel_name text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select r.reference || '-' || upper(left(replace(d.id::text, '-', ''), 4)),
         d.submitted_at,
         to_char(d.submitted_at at time zone h.timezone, 'FMDD Mon YYYY, HH24:MI'),
         r.id, r.reference, g.full_name, nullif(btrim(g.email::text), ''),
         h.id, h.code, h.name
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join guest_detail_submissions d on d.reservation_id = v.reservation_id
    join reservations r on r.id = v.reservation_id
    join guests g       on g.id = r.guest_id
    join hotels h       on h.id = v.hotel_id
   order by d.submitted_at desc
   limit 1;
$fn$;

revoke all on function app.guest_consent_give(text, text, text) from public;
revoke all on function app.guest_consent_at(text, text, text) from public;
revoke all on function app.guest_details_receipt(text, text) from public;
grant execute on function app.guest_consent_give(text, text, text) to pms_app;
grant execute on function app.guest_consent_at(text, text, text) to pms_app;
grant execute on function app.guest_details_receipt(text, text) to pms_app;

-- -----------------------------------------------------------------------------
-- 3 · Messages to the room
-- -----------------------------------------------------------------------------
-- Null: shown when sent (every reply before this).
alter table guest_desk_replies add column if not exists show_at timestamptz;

-- 173's thread, and: a message shows from its time; the departure-day line.
create or replace function app.guest_desk_thread(p_token_hash text, p_unlock_hash text)
returns table (from_desk boolean, what text, status text, at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select false, q.what, q.status, q.created_at
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join guest_requests q on q.reservation_id = v.reservation_id and q.kind = 'desk'
  union all
  select true, d.what, null, coalesce(d.show_at, d.sent_at)
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join guest_desk_replies d on d.reservation_id = v.reservation_id
   where coalesce(d.show_at, d.sent_at) <= now()
  union all
  -- The departure day, from 07:00 on the hotel's clock, while still checked in.
  select true, 'Check-out today at ' || to_char(h.check_out_time, 'HH24:MI'), null,
         (r.check_out + time '07:00') at time zone h.timezone
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join reservations r on r.id = v.reservation_id
    join hotels h       on h.id = v.hotel_id
   where r.status = 'checked_in'
     and (now() at time zone h.timezone)::date = r.check_out
     and (now() at time zone h.timezone)::time >= time '07:00'
   order by 4 desc;
$fn$;
