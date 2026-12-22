-- =============================================================================
-- 288 · The training hotel sends, marked DEMO; a booking may be record only
--       (the owner, 2 December 2026)
-- =============================================================================
-- 1 · THE TRAINING HOTEL MAY SEND. "The demo can also send the booking for
--     this, like on WhatsApp and mail - so the booking can go, but it needs to
--     be marked as demo." Only the training hotel (a test hotel of itself,
--     285's `test_of = id`); a test copy of a real hotel stays silent.
--     app.is_training_hotel is the one question; api/src/sending.ts asks it.
--
-- 2 · RECORD ONLY. "Add an option for not sending mail or WhatsApp - it's
--     just for recording the data." `reservations.messages_off`: nothing goes
--     to that booking's guest by itself, and a desk press asks first. Every
--     room of a group carries the same answer. The hotel's default is a
--     switch in Settings > Guest messages ('record-only', off = today).
--
-- 3 · A TEST HOTEL'S RESET CLEARS WHAT IT SENT. messages_sent was 'never'
--     (kept through a reset); the training hotel's Reset and --refresh now
--     clear its messages with the rest of its trade.
--
-- Re-runnable: if not exists, drop if exists, create or replace.
-- =============================================================================

alter table reservations add column if not exists messages_off boolean not null default false;

comment on column reservations.messages_off is
  '289: record only - nothing is sent to this booking''s guest by itself (voucher, '
  'check-in link, invoice); a desk press asks first. Every room of a group the same.';

alter table guest_message_settings drop constraint if exists gms_kind_known;
alter table guest_message_settings add constraint gms_kind_known
  -- 'invoice-whatsapp' is 291's, here too: a deploy replays this file over live rows (MEMORY 522).
  check (kind in ('booking-voucher', 'online-checkin', 'invoice', 'invoice-whatsapp', 'review', 'record-only'));

create or replace function app.is_training_hotel(p_hotel uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from hotels where id = p_hotel and test_of = id)
$$;

comment on function app.is_training_hotel(uuid) is
  '289: the training hotel - a test hotel of itself (285) - the one test hotel that sends, marked DEMO.';

create or replace function app.is_training_hotel_code(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from hotels where code = upper(p_code) and test_of = id)
$$;

create or replace function app.new_bookings_send_nothing(p_hotel uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select s.is_on from guest_message_settings s
                    where s.hotel_id = p_hotel and s.kind = 'record-only'), false)
$$;

comment on function app.new_bookings_send_nothing(uuid) is
  '289: the hotel''s default for a new booking''s record only (Settings > Guest messages); off = today.';

-- Is the thing a message is about a record-only booking? A booking, or an
-- invoice through its folio. Anything else (a report, a connection) is not.
-- `case` keeps the cast behind the shape check (messages.ts says why).
create or replace function app.messages_off(p_about_kind text, p_about_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(case
    when p_about_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then null
    when p_about_kind = 'reservation' then
      (select r.messages_off from reservations r where r.id = p_about_id::uuid)
    when p_about_kind = 'invoice' then
      (select r.messages_off from invoices i
         join folios f on f.id = i.folio_id
         join reservations r on r.id = f.reservation_id
        where i.id = p_about_id::uuid)
  end, false)
$$;

comment on function app.messages_off(text, text) is
  '289: is the booking (or the invoice''s booking) a message is about saved as record only?';

revoke all on function app.is_training_hotel(uuid) from public;
revoke all on function app.is_training_hotel_code(text) from public;
revoke all on function app.new_bookings_send_nothing(uuid) from public;
revoke all on function app.messages_off(text, text) from public;
grant execute on function app.is_training_hotel(uuid) to pms_app;
grant execute on function app.is_training_hotel_code(text) to pms_app;
grant execute on function app.new_bookings_send_nothing(uuid) to pms_app;
grant execute on function app.messages_off(text, text) to pms_app;

-- 3 · messages_sent from 'never' to 'trading' (274's way of patching the list).
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position($q$('messages_sent', 'trading')$q$ in d) = 0 then
    if position($q$('messages_sent', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('messages_sent', 'never')$q$, $q$('messages_sent', 'trading')$q$);
  end if;
end $$;
