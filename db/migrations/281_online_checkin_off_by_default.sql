-- =============================================================================
-- 282 · Online check-in is OFF unless a hotel switches it on (the owner,
--       2 December: "make this a toggle option ... only to selective hotels")
-- =============================================================================
-- Reverses 205 (D27-281): with no saved switch, online check-in is OFF - the
-- voucher prints no check-in link or QR, the email has no link line, the desk
-- shows no Send check-in link and no guest's page link, and the guest's page
-- says online check-in is not offered. A hotel the owner or the GM switches on
-- (Settings > Property > Online check-in, or Messages > Guest messages on/off)
-- has it. 205's function, the same signature, with one word changed back.
--
-- Re-runnable.
-- =============================================================================

create or replace function app.online_checkin_on(p_hotel uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select coalesce((select s.is_on from guest_message_settings s
                    where s.hotel_id = p_hotel and s.kind = 'online-checkin'), false)
$fn$;

revoke all on function app.online_checkin_on(uuid) from public;
grant execute on function app.online_checkin_on(uuid) to pms_app;

comment on table guest_message_settings is
  'Each guest message switched On or Off for one hotel (D27-261, D27-264, D27-281, '
  'the owner 2 December): the voucher, online check-in, the invoice, the review '
  'request. No row: the voucher on; online check-in, the invoice and the review '
  'request off until switched on.';
