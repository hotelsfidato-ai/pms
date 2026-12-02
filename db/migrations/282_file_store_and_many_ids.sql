-- =============================================================================
-- 285 · The file store: kept copies, an ID for each guest, and where a photo is
-- =============================================================================
-- The owner, 2 December: "storage for the invoices and vouchers ... the online
-- check-in ID section: they need to upload their ID ... and the guest can also
-- do many." Three things, all re-runnable:
--
--   1 · AN ID FOR EACH PERSON STAYING. `guest_id_photos` already takes several
--       rows per stay (167 said "a later 'one per adult' is more rows, not
--       another table"). Each row now names the person (`person_name`; null on
--       a row from before reads as the booker), and a stay holds IDs for at
--       most as many PEOPLE as it has adults. A second photo of the same person
--       is not another person: from the guest it replaces their earlier one of
--       the same submission (as 167's replace did for the booker), from the
--       desk it is a second kept photo (as before).
--   2 · WHERE THE ENCRYPTED BUNDLE IS (`store`): 'drive', Google Drive through
--       n8n as since 167 - the default, D27-209 unchanged - or 'disk', the file
--       store on this server (storage.ts, id-photos/<hotel code>/<row id>.zip),
--       chosen by the server setting ID_PHOTO_STORE. For a 'disk' row
--       `drive_file_id` holds the file store's key. Both kinds live side by
--       side; each is fetched and deleted where its row says.
--   3 · THE KEPT COPIES go with the owner's full reset. Kept in `attachments`
--       against an invoice or a booking (api/src/keptCopies.ts), they are
--       cleared with the invoices and bookings they were kept for, and their
--       files after the clear commits (ownerReset.ts, storage.removeKept).
--
-- Every function here is NEW (MEMORY 317): 167's keep their signatures, and the
-- door calls these.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · The columns
-- -----------------------------------------------------------------------------
alter table guest_id_photos add column if not exists person_name text;
alter table guest_id_photos add column if not exists store text not null default 'drive';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gip_store_valid') then
    alter table guest_id_photos add constraint gip_store_valid check (store in ('drive', 'disk'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gip_person_name_sane') then
    alter table guest_id_photos add constraint gip_person_name_sane
      check (person_name is null or length(btrim(person_name)) between 1 and 80);
  end if;
end $$;

comment on column guest_id_photos.person_name is
  'Whose ID this is, as the guest or the clerk typed it (282). Null on a row from '
  'before 285: the booker.';
comment on column guest_id_photos.store is
  'Where the encrypted bundle is (282): drive (Google Drive through n8n; '
  'drive_file_id is the Drive file) or disk (the file store; drive_file_id is its key).';

-- -----------------------------------------------------------------------------
-- 2 · Room for one more person's ID?
-- -----------------------------------------------------------------------------
-- True when the person already has an ID on the stay (another photo of them is
-- not another person) or the stay has IDs for fewer people than its adults.
-- Invoker's rights: the desk asks it under its own row security; the guest's
-- begin below is a definer and asks it for its own stay only.
create or replace function app.id_photo_room_for(p_reservation uuid, p_name text)
returns boolean
language sql
stable
set search_path = pg_catalog, public
as $fn$
  with live as (
    select distinct lower(btrim(coalesce(p.person_name, g.full_name))) as who
      from guest_id_photos p
      join guests g on g.id = p.guest_id
     where p.reservation_id = p_reservation and p.status in ('pending', 'stored'))
  select coalesce(lower(btrim(p_name)) in (select who from live), false)
      or (select count(*) from live)
         < coalesce((select greatest(coalesce(r.adults, 1), 1) from reservations r where r.id = p_reservation), 0);
$fn$;

revoke all on function app.id_photo_room_for(uuid, text) from public;
grant execute on function app.id_photo_room_for(uuid, text) to pms_app;

-- -----------------------------------------------------------------------------
-- 3 · The guest's own upload, one person at a time - behind the code
-- -----------------------------------------------------------------------------
-- 167's begin, with the person's name (blank: the booker) and the stay's cap,
-- under a lock per stay so two phones cannot both take the last place.
-- `no_room`: refused for the cap, and nothing written.
create or replace function app.guest_id_photo_begin_named(
  p_token_hash text, p_unlock_hash text, p_sides text[], p_notice text, p_person text)
returns table (id uuid, hotel_id uuid, hotel_code text, reference text, guest_name text,
               person_name text, no_room boolean)
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
#variable_conflict use_column
declare
  v    record;
  v_submission uuid;
  v_id uuid;
  v_name text;
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null or coalesce(btrim(p_notice), '') = '' then
    return;
  end if;
  select d.id into v_submission
    from guest_detail_submissions d
   where d.reservation_id = v.reservation_id and d.status = 'waiting';
  if v_submission is null then
    return;
  end if;

  v_name := coalesce(nullif(btrim(p_person), ''),
                     (select g.full_name from guests g where g.id = v.guest_id));
  if length(v_name) > 80 then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('guest-id-photo:' || v.reservation_id::text));
  delete from guest_id_photos p
   where p.reservation_id = v.reservation_id and p.status = 'pending'
     and p.created_at < now() - interval '10 minutes';

  if not app.id_photo_room_for(v.reservation_id, v_name) then
    return query select null::uuid, null::uuid, null::text, null::text, null::text, v_name, true;
    return;
  end if;

  insert into guest_id_photos
    (hotel_id, hotel_code, reservation_id, guest_id, submission_id, link_id, sides,
     notice_version, person_name)
  select v.hotel_id, h.code, v.reservation_id, v.guest_id, v_submission, v.link_id, p_sides,
         btrim(p_notice), v_name
    from hotels h where h.id = v.hotel_id
  returning guest_id_photos.id into v_id;

  return query
    select v_id, h.id, h.code, r.reference, g.full_name, v_name, false
      from reservations r
      join guests g on g.id = r.guest_id
      join hotels h on h.id = r.hotel_id
     where r.id = v.reservation_id;
end
$fn$;

comment on function app.guest_id_photo_begin_named(text, text, text[], text, text) is
  'The guest''s ID photo of one person, step one (282): a pending row, behind '
  'the code, while their details wait, and only with room under the stay''s adults.';

revoke all on function app.guest_id_photo_begin_named(text, text, text[], text, text) from public;
grant execute on function app.guest_id_photo_begin_named(text, text, text[], text, text) to pms_app;

-- STORED, in the store the door says: 167's, with the replace narrowed to the
-- SAME PERSON - the guest's own earlier photo of them, of this submission.
create or replace function app.guest_id_photo_stored_in(
  p_token_hash text, p_unlock_hash text, p_id uuid,
  p_file_id text, p_sha256 text, p_bytes integer, p_store text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v record;
  v_replaced jsonb;
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null or p_store not in ('drive', 'disk') then
    return null;
  end if;

  update guest_id_photos
     set status = 'stored', stored_at = now(), drive_file_id = p_file_id,
         cipher_sha256 = p_sha256, cipher_bytes = p_bytes, store = p_store
   where id = p_id and reservation_id = v.reservation_id and status = 'pending';
  if not found then
    return null;
  end if;

  with this as (
    select n.submission_id, lower(btrim(coalesce(n.person_name, g.full_name))) as who
      from guest_id_photos n join guests g on g.id = n.guest_id
     where n.id = p_id),
  gone as (
    update guest_id_photos o
       set status = 'removed', removed_at = now(), removed_reason = 'replaced'
      from this, guests og
     where og.id = o.guest_id
       and o.reservation_id = v.reservation_id and o.guest_id = v.guest_id
       and o.status = 'stored' and o.id <> p_id
       and o.link_id is not null
       and o.submission_id = this.submission_id
       and lower(btrim(coalesce(o.person_name, og.full_name))) = this.who
    returning o.id, o.drive_file_id, o.store)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'driveFileId', drive_file_id, 'store', store)), '[]'::jsonb)
    into v_replaced from gone;

  return jsonb_build_object('replaced', v_replaced);
end
$fn$;

revoke all on function app.guest_id_photo_stored_in(text, text, uuid, text, text, integer, text) from public;
grant execute on function app.guest_id_photo_stored_in(text, text, uuid, text, text, integer, text) to pms_app;

-- WHAT THE GUEST MAY KNOW of their stay's IDs: whose, and that each is there
-- and since when, or that the desk removed it and why - one row per ID, in the
-- order sent (none: one row of nulls), with the booker's name and the stay's
-- adults on every row. A removed one is left out once the same person has a
-- newer one. Never an image, never where it is kept.
create or replace function app.guest_id_photos_mine(p_token_hash text, p_unlock_hash text)
returns table (person_name text, status text, sides text[], stored_at timestamptz,
               removed_reason text, booker text, most integer)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select x.person, x.status, x.sides, x.stored_at, x.removed_reason,
         g.full_name, greatest(coalesce(r.adults, 1), 1)::int
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join reservations r on r.id = v.reservation_id
    join guests g       on g.id = r.guest_id
    left join lateral (
      select coalesce(p.person_name, pg.full_name) as person, p.status, p.sides,
             p.stored_at, p.removed_reason, p.created_at
        from guest_id_photos p
        join guests pg on pg.id = p.guest_id
       where p.reservation_id = v.reservation_id
         and p.status <> 'pending'
         and not (p.status = 'removed' and p.removed_reason = 'replaced')
         and not (p.status = 'removed' and exists (
               select 1 from guest_id_photos y join guests yg on yg.id = y.guest_id
                where y.reservation_id = p.reservation_id and y.created_at > p.created_at
                  and y.status = 'stored'
                  and lower(btrim(coalesce(y.person_name, yg.full_name)))
                    = lower(btrim(coalesce(p.person_name, pg.full_name)))))) x on true
   order by x.created_at nulls first;
$fn$;

comment on function app.guest_id_photos_mine(text, text) is
  'Behind the code (282): each ID on the guest''s stay - whose, there or removed '
  'and why - with the booker''s name and the stay''s adults. Nothing of an image.';

revoke all on function app.guest_id_photos_mine(text, text) from public;
grant execute on function app.guest_id_photos_mine(text, text) to pms_app;

-- -----------------------------------------------------------------------------
-- 4 · The owner's full reset takes the kept copies with what they were kept for
-- -----------------------------------------------------------------------------
-- Patched in place, never a full copy (as 271 does), so every later addition
-- stays. After work_order_costs, which points at an attachment (a repair's
-- bill), and so after the invoices and bookings too.
do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"attachments"' in d) = 0 then
    if position($q$["work_orders",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["work_orders",$q$,
      $q$["attachments", "hotel_id = $1 and subject_table in ('invoices', 'reservations')"], ["work_orders",$q$);
  end if;
end $$;
