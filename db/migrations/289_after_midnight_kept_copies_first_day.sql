-- =============================================================================
-- Release 29 · three repairs (3 December 2026)
-- =============================================================================
-- 1 · A BOOKING MADE AFTER MIDNIGHT IS STILL OWED ITS VOUCHER (found on live).
--     app.guest_messages_owed owed a booking only if it arrived on or after the
--     CALENDAR date in the hotel's zone. After midnight, before the night
--     audit, the hotel is still on yesterday: Viman Nagar's FH-FXVM-2612-5004
--     to 5007, arriving 2 December and made at 1:27-2:20 am on the 3rd, were
--     silently skipped. Now: arriving on or after the EARLIER of the calendar
--     date and the business date. The business date is app.business_date (the
--     day after the last closed day) - the column hotels.business_date never
--     moves once an audit has run (FD-16). No catch-up of older arrivals.
--     AND A STAY ALREADY OVER IS OWED NOTHING: a booking whose check-out is
--     before the calendar date (a past stay entered afterwards, a hotel started
--     on a past day) is not sent a voucher by itself.
--
-- 2 · THE KEPT COPY OF A VOUCHER THE SWEEP SENDS (found on live). The sweep
--     has nobody signed in, so its insert into `attachments` was refused by row
--     security and the copy was never kept. app.keep_copy writes the one row,
--     for an invoice or a booking of THAT hotel only; a signed-in caller only
--     at a hotel of theirs, as the table's own policy says. The policy itself
--     is not widened.
--
-- 3 · THE OWNER'S RESET TO A CHOSEN FIRST DAY (the owner's choice "B", 3 Dec).
--     owner_reset.clear(code, fresh, actor, backup, first_day): the same
--     clear, and the business date becomes that day instead of today. Refused:
--     a day in the future, a day more than 400 days back, and everything the
--     clear itself refuses (a test hotel, a guest checked in). The four-
--     argument clear (release 27's deploy/release-27-reset-fxvm.sql, the
--     button, reset-property.ts) is untouched.
--
-- Refer to this file by what it does. Re-runnable: create or replace, the
-- same signatures; replayed after 193 and 250 it puts back the same functions.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1 · What the guest is owed: after midnight, and never a stay already over
-- -----------------------------------------------------------------------------
-- 193's function with the two arrival lines changed and the check-out line
-- added, in both places; nothing else.
create or replace function app.guest_messages_owed(
  p_within_hours    integer,
  p_most_attempts   integer,
  p_remind_from     time,
  p_catch_up_from   time,
  p_catch_up_until  time,
  p_hotel           uuid default null
)
returns table (
  kind text, channel text, reservation_id uuid, reference text,
  hotel_id uuid, hotel_code text, hotel_name text, hotel_phone text,
  guest_name text, guest_phone text, guest_email text, whatsapp_agreed boolean,
  check_in text, check_out text, nights integer, held boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  with future as (
    select r.group_id, coalesce(r.group_id, r.id) as party
      from reservations r
      join hotels h on h.id = r.hotel_id
     where r.status = 'confirmed'
       and (p_hotel is null or r.hotel_id = p_hotel)
       and r.check_in >= least((now() at time zone h.timezone)::date,
                               greatest(app.business_date(h.id), (now() at time zone h.timezone)::date - 1))
       and r.check_out >= (now() at time zone h.timezone)::date
  ),
  lead as (
    select f.party, coalesce(app.group_lead(f.group_id), f.party) as id
      from (select distinct group_id, party from future) f
  ),
  booking as (
    select l.party, r.id, r.reference, r.hotel_id, r.created_at, r.check_in, r.check_out,
           r.whatsapp_agreed, h.code, h.name as hotel_name, h.phone as hotel_phone,
           g.full_name, g.phone, g.email::text as email,
           now() at time zone h.timezone as here,
           r.whatsapp_agreed and coalesce(btrim(g.phone), '') <> '' as by_whatsapp,
           coalesce(btrim(g.email::text), '') <> ''                   as by_email,
           coalesce(r.created_at < (select began_at from guest_messaging_began), true)
             as catch_up,
           p_within_hours is null
             or r.created_at > now() - make_interval(hours => p_within_hours) as recent,
           -- The voucher's switch at this hotel; no row is on (D27-261).
           coalesce((select s.is_on from guest_message_settings s
                      where s.hotel_id = r.hotel_id and s.kind = 'booking-voucher'), true) as voucher_on
      from lead l
      join reservations r on r.id = l.id
      join hotels h on h.id = r.hotel_id
      join guests g on g.id = r.guest_id
     where r.status = 'confirmed'
       and (p_hotel is null or r.hotel_id = p_hotel)
       and r.check_in >= least((now() at time zone h.timezone)::date,
                               greatest(app.business_date(h.id), (now() at time zone h.timezone)::date - 1))
       and r.check_out >= (now() at time zone h.timezone)::date
  ),
  tried as (
    select coalesce(x.group_id, x.id) as party, m.kind, m.channel,
           max(m.sent_at) filter (where m.status = 'sent') as sent_at,
           count(*) filter (where m.status = 'failed')     as failed
      from messages_sent m
      join reservations x on x.hotel_id = m.hotel_id and x.id::text = m.about_id
     where m.about_kind = 'reservation'
       and m.kind in ('booking-confirmation', 'booking-voucher')
       and coalesce(x.group_id, x.id) in (select party from booking)
     group by 1, 2, 3
  ),
  -- Every way the voucher goes, and its kind on that way.
  way as (
    select b.party, w.channel,
           case when w.channel = 'whatsapp' then 'booking-voucher' else 'booking-confirmation' end as kind
      from booking b
      cross join lateral (
        select 'whatsapp'::text as channel where b.by_whatsapp
        union all select 'email' where b.by_email
        union all select null where not b.by_whatsapp and not b.by_email
      ) w
  ),
  due as (
    select w.kind, w.channel, b.*
      from way w
      join booking b on b.party = w.party
      left join tried t on t.party = w.party and t.kind = w.kind
                       and t.channel is not distinct from w.channel
     where t.sent_at is null
       and coalesce(t.failed, 0) < p_most_attempts
       and b.recent
       and b.voucher_on
  )
  select d.kind, d.channel, d.id, d.reference,
         d.hotel_id, d.code, d.hotel_name, d.hotel_phone,
         d.full_name, d.phone, d.email, d.whatsapp_agreed,
         d.check_in::text, d.check_out::text, (d.check_out - d.check_in)::int,
         d.catch_up
           and not (d.here::time >= p_catch_up_from and d.here::time < p_catch_up_until)
    from due d
   order by d.check_in, d.created_at, d.kind, d.channel nulls last
$fn$;

comment on function app.guest_messages_owed(integer, integer, time, time, time, uuid) is
  'The voucher owed to each confirmed booking (D27-264): by email (kind '
  'booking-confirmation) and on WhatsApp (booking-voucher), each way once, while '
  'the hotel''s voucher switch is on. Arriving on or after the earlier of the '
  'calendar date and the business date (a booking made after midnight, release 29); '
  'never a stay whose check-out is before the calendar date. No reminder. '
  'p_remind_from is not read.';


-- -----------------------------------------------------------------------------
-- 2 · The kept copy's row, written for the sweep too
-- -----------------------------------------------------------------------------
-- api/src/keptCopies.ts calls this instead of inserting. Answers true when the
-- row was written, false when the same bytes were kept already
-- (attachments_no_duplicate). Refuses a subject that is not that hotel's.
create or replace function app.keep_copy(
  p_hotel        uuid,
  p_table        text,
  p_subject      uuid,
  p_filename     text,
  p_content_type text,
  p_byte_size    bigint,
  p_sha256       text,
  p_backend      text,
  p_key          text,
  p_by           uuid
)
returns boolean
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
begin
  -- Somebody signed in: only at a hotel of theirs (attachments_isolation's rule).
  if app.current_user_id() is not null
     and not (p_hotel in (select app.auth_hotel_ids())) then
    raise exception 'Not a hotel of this person''s.' using errcode = 'insufficient_privilege';
  end if;
  if not coalesce(
       (p_table = 'invoices'
        and exists (select 1 from invoices i where i.id = p_subject and i.hotel_id = p_hotel))
    or (p_table = 'reservations'
        and exists (select 1 from reservations r where r.id = p_subject and r.hotel_id = p_hotel)),
       false) then
    raise exception 'No % % at this hotel.', p_table, p_subject using errcode = 'foreign_key_violation';
  end if;

  insert into attachments
    (hotel_id, subject_table, subject_id, filename, content_type,
     byte_size, sha256, storage_backend, storage_key, uploaded_by)
  values (p_hotel, p_table, p_subject, p_filename, p_content_type,
          p_byte_size, p_sha256, p_backend, p_key, p_by)
  on conflict do nothing;
  return found;
end
$fn$;

comment on function app.keep_copy(uuid, text, uuid, text, text, bigint, text, text, text, uuid) is
  'The copy we kept (keptCopies.ts): one attachments row for an invoice or a booking '
  'of that hotel - for the sweep, which has nobody signed in (release 29). A signed-in '
  'caller only at a hotel of theirs.';

revoke all on function app.keep_copy(uuid, text, uuid, text, text, bigint, text, text, text, uuid) from public;
grant execute on function app.keep_copy(uuid, text, uuid, text, text, bigint, text, text, text, uuid) to pms_app;


-- -----------------------------------------------------------------------------
-- 3 · The owner's reset, to a chosen first day
-- -----------------------------------------------------------------------------
-- No default on p_first_day: a default would make every four-argument call
-- ambiguous between the two. A null first day is today, as the four.
-- Every refusal before the clear; the clear's own come before its first delete.
create or replace function owner_reset.clear(
  p_code text, p_fresh boolean, p_actor uuid, p_backup text, p_first_day date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  h       hotels;
  v_today date;
  v_out   jsonb;
begin
  if p_first_day is not null then
    select * into h from hotels where code = upper(btrim(p_code));
    if h.id is null then
      raise exception 'No property with code %.', upper(btrim(p_code)) using errcode = 'no_data_found';
    end if;
    v_today := (now() at time zone h.timezone)::date;
    if p_first_day > v_today then
      raise exception 'The first day, %, is after today (%). It is today or a day before it.',
        p_first_day, v_today using errcode = 'check_violation';
    end if;
    if p_first_day < v_today - 400 then
      raise exception 'The first day, %, is more than 400 days before today (%).',
        p_first_day, v_today using errcode = 'check_violation';
    end if;
  end if;

  v_out := owner_reset.clear(p_code, p_fresh, p_actor, p_backup);

  if p_first_day is not null then
    update hotels set business_date = p_first_day where id = h.id;
    v_out := v_out || jsonb_build_object('businessDate', p_first_day);
  end if;
  return v_out;
end $fn$;

comment on function owner_reset.clear(text, boolean, uuid, text, date) is
  'Release 29: the owner''s full reset with a chosen first day - the business date '
  'becomes that day (today or up to 400 days before), not today. Everything else is '
  'the four-argument clear''s.';

alter function owner_reset.clear(text, boolean, uuid, text, date) owner to pms_migrate;
revoke all on function owner_reset.clear(text, boolean, uuid, text, date) from public;
grant execute on function owner_reset.clear(text, boolean, uuid, text, date) to pms_owner_reset;
