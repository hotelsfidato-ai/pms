-- =============================================================================
-- 342 · A group's organiser has an email, and the voucher names the organiser
--       (the owner's D14-34, 14 December 2026)
-- =============================================================================
-- 1. reservation_groups.organiser_email, optional, typed on New booking beside
--    the organiser's name and phone; left empty, the booker's email (as the
--    phone falls back to the booker's). Groups made before have none and
--    behave as before.
-- 2. app.guest_messages_owed: 341's function with one change, the lead room
--    awaiting its name takes the organiser's email too, so the group's voucher
--    also goes by email, not on WhatsApp only.
-- 3. app.voucher_organiser: the organiser's name while the voucher's booking
--    awaits its guest's name, so the voucher PDF (and its email) names the
--    organiser as its guest, not "Guest 1 · <group>". Named, the guest's own.
-- Re-runnable.
-- =============================================================================

-- ── 1. The organiser's email ────────────────────────────────────────────────
alter table reservation_groups add column if not exists organiser_email citext;

alter table reservation_groups drop constraint if exists reservation_groups_organiser_email_sane;
alter table reservation_groups add constraint reservation_groups_organiser_email_sane
  check (organiser_email is null or length(organiser_email) between 3 and 254);

comment on column reservation_groups.organiser_email is
  'The organiser''s email (D14-34), optional, else the booker''s: the group''s voucher goes to it while room 1 awaits its name.';

-- ── 2. The voucher by email too ─────────────────────────────────────────────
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
      join guests gu on gu.id = r.guest_id
      -- D14-33 (a), D14-34: the lead room still awaiting its name - its organiser.
      left join reservation_groups o on o.id = r.group_id and r.awaiting_name
      cross join lateral (select coalesce(o.organiser_name, gu.full_name) as full_name,
                                 coalesce(o.organiser_phone, gu.phone) as phone,
                                 coalesce(o.organiser_email, gu.email) as email) g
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
  'p_remind_from is not read. A group whose lead room awaits its name is '
  'addressed to its organiser, by phone and by email (D14-33, 341; D14-34, 342).';

-- ── 3. The voucher in the organiser's name ──────────────────────────────────
-- Its name, email and phone (D14-34 follow-up): the voucher's Email and Phone
-- rows are the organiser's too. Dropped first: it once returned text alone.
drop function if exists app.voucher_organiser(uuid);
create function app.voucher_organiser(p_reservation uuid)
returns table (name text, email text, phone text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select nullif(btrim(g.organiser_name), ''), nullif(btrim(g.organiser_email::text), ''),
         nullif(btrim(g.organiser_phone), '')
    from reservations r
    join reservation_groups g on g.id = r.group_id
   where r.id = p_reservation and r.awaiting_name
$$;

revoke all on function app.voucher_organiser(uuid) from public;
grant execute on function app.voucher_organiser(uuid) to pms_app;

comment on function app.voucher_organiser(uuid) is
  'The group organiser''s name, email and phone while this booking awaits its guest''s name (D14-34): the voucher''s guest. Else no row.';
