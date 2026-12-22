-- =============================================================================
-- 350 · Email templates each hotel can edit, and Send email on the booking
--       (the owner's D22D-11, 22 December 2026: "Add all the options, but don't
--       make it default right now. Don't break the current system.")
-- =============================================================================
--   1 · hotels.own_email_wording, OFF for every hotel, new ones too. Off: every
--       email goes in the words it goes in today, no template is read, and the
--       booking has no Send email.
--       (A column, not a new kind in guest_message_settings: the earlier files
--       that name that table's kinds are replayed on every deploy, and would
--       refuse a row of a kind they do not know.)
--   2 · email_templates: the subject and body one hotel wrote for one email. No
--       row: the standard wording. Deleting the row is "Back to the standard
--       wording". Every change is in the activity log (app.write_audit).
--   3 · app.own_email_wording(hotel, kind): the sweep's read of it, for the two
--       emails that go by themselves (the voucher email, the hold reminder).
--   4 · app.email_facts(booking): what the fill-in fields are filled from.
--
-- Nothing here sends anything, and nothing new goes by itself.
-- Re-runnable. MEMORY 317: no earlier function changes.
-- =============================================================================

alter table hotels add column if not exists own_email_wording boolean not null default false;
comment on column hotels.own_email_wording is
  'D22D-11: the hotel''s own wording for its guest emails, and Send email on the booking. '
  'Off (the default): the standard wording, and no Send email.';
grant update (own_email_wording) on hotels to pms_app;

create table if not exists email_templates (
  hotel_id    uuid not null references hotels(id) on delete cascade,
  kind        text not null,
  subject     text not null,
  body        text not null,
  changed_by  uuid references staff(id),
  changed_at  timestamptz not null default now(),

  primary key (hotel_id, kind),
  constraint email_templates_kind_known check (kind in
    ('booking-confirmation', 'booking-cancelled', 'booking-held', 'hold-reminder', 'thank-you')),
  constraint email_templates_subject_one_line check (
    char_length(btrim(subject)) between 1 and 200 and subject !~ '[[:cntrl:]]'),
  constraint email_templates_body_fits check (char_length(btrim(body)) between 1 and 5000)
);
comment on table email_templates is
  'One hotel''s own subject and body for one guest email (D22D-11): plain text with {fields}, '
  'used only while hotels.own_email_wording is on. No row: the standard wording.';
-- Read by a definer (app.own_email_wording): pms_migrate's at once, not on the next run (169).
alter table email_templates owner to pms_migrate;

alter table email_templates enable row level security;
alter table email_templates force  row level security;
drop policy if exists email_templates_read on email_templates;
create policy email_templates_read on email_templates
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists email_templates_write on email_templates;
create policy email_templates_write on email_templates
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
revoke all on email_templates from pms_app;
grant select, insert, update, delete on email_templates to pms_app;

drop trigger if exists email_templates_audit on email_templates;
create trigger email_templates_audit after insert or update or delete on email_templates
  for each row execute function app.write_audit();

-- -----------------------------------------------------------------------------
-- The sweep's read: no row while the switch is off, or nothing was written.
-- -----------------------------------------------------------------------------
create or replace function app.own_email_wording(p_hotel uuid, p_kind text)
returns table (subject text, body text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select t.subject, t.body
    from email_templates t join hotels h on h.id = t.hotel_id
   where t.hotel_id = p_hotel and t.kind = p_kind and h.own_email_wording
$fn$;
revoke all on function app.own_email_wording(uuid, text) from public;
grant execute on function app.own_email_wording(uuid, text) to pms_app;

-- -----------------------------------------------------------------------------
-- What the fields are filled from. As app.guest_voucher (158): a definer, for
-- the sweep; a route reads the booking under the clerk's own session first.
--
-- MONEY. A booking still to come (waiting, confirmed, in house): its rooms and
-- extras, for the voucher's own arithmetic (voucherFigures), the whole group's
-- as the voucher has it, and what its bills received. A stay that is over, or
-- cancelled: what its own bill says (app.stay_bill), null where it has no bill.
-- -----------------------------------------------------------------------------
create or replace function app.email_facts(p_reservation uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  with l as (select r.* from reservations r where r.id = p_reservation),
  party as (
    select r.* from reservations r, l
     where r.id = l.id
        or (r.group_id = l.group_id and l.status in ('tentative', 'confirmed', 'checked_in')
            and (r.status in ('confirmed', 'checked_in') or r.status = l.status))
  )
  select jsonb_build_object(
    'reference', l.reference, 'status', l.status,
    -- A group's first room not named yet is its organiser's (D14-34).
    'guestName', coalesce(o.name, g.full_name),
    'email', coalesce(o.email, nullif(btrim(g.email::text), '')),
    'phone', coalesce(o.phone, g.phone),
    'checkIn', l.check_in, 'checkOut', l.check_out,
    'heldUntil', to_char(l.hold_release_at at time zone h.timezone, 'DD/MM/YYYY HH24:MI'),
    'hotel', jsonb_build_object(
      'id', h.id, 'code', h.code, 'name', h.name, 'phone', h.phone,
      -- The voucher's rule: the address typed, or the city and state where none is.
      'address', coalesce(
        nullif(concat_ws(', ', nullif(btrim(h.address_line), ''), nullif(btrim(h.address_line_2), '')), ''),
        nullif(concat_ws(', ', nullif(btrim(h.city), ''), nullif(btrim(h.state), '')), ''))),
    'rooms', (select jsonb_agg(jsonb_build_object(
                       'roomType', rt.name, 'adults', r.adults, 'children', r.children,
                       'nights', r.check_out - r.check_in, 'mealPlan', r.meal_plan,
                       'rate', r.agreed_rate, 'complimentary', r.is_complimentary,
                       'gstRate', case when r.is_complimentary then null
                                       else app.gst_rate_or_null(r.hotel_id, 'room', r.agreed_rate) end)
                     order by r.created_at, r.reference)
                from party r join room_types rt on rt.id = r.room_type_id),
    'extras', app.voucher_more(l.id)->'extras',
    'received', (select coalesce(-sum(fp.amount), 0)
                   from folio_postings fp join folios f on f.id = fp.folio_id
                  where fp.category in ('payment', 'refund')
                    and fp.reverses_id is null
                    and not exists (select 1 from folio_postings rev where rev.reverses_id = fp.id)
                    and (f.reservation_id in (select id from party)
                         or (l.group_id is not null and f.group_id = l.group_id))),
    'bill', case when l.status in ('checked_out', 'cancelled')
                  and exists (select 1 from folios f where f.reservation_id = l.id)
                 then (select jsonb_build_object('total', b->'total', 'paid', b->'paid', 'balance', b->'balance')
                         from app.stay_bill(l.id) b) end)
    from l
    join hotels h on h.id = l.hotel_id
    join guests g on g.id = l.guest_id
    left join lateral app.voucher_organiser(l.id) o on true
$fn$;
revoke all on function app.email_facts(uuid) from public;
grant execute on function app.email_facts(uuid) to pms_app;
comment on function app.email_facts(uuid) is
  'D22D-11: the values of an email template''s fields for one booking. The caller has read the booking first.';

-- -----------------------------------------------------------------------------
-- A test hotel copies its real hotel's switch and wording (212's two lists)
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('own_email_wording' in d) = 0 then
    if position($q$('id', false)$q$ in d) = 0 then
      raise exception 'test_hotel_hotels_columns has changed: patch it by hand';
    end if;
    execute replace(d, $q$('id', false)$q$, $q$('own_email_wording', true), ('id', false)$q$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('email_templates' in d) = 0 then
    if position($q$('guest_message_settings', 'setup')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('guest_message_settings', 'setup')$q$,
      $q$('guest_message_settings', 'setup'), ('email_templates', 'setup')$q$);
  end if;
end $$;
