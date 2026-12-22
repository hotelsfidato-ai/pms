-- =============================================================================
-- 348 · The night audit's automatic steps (the owner's D22D-8), every one OFF
-- =============================================================================
-- "Add all the options, but don't make it default right now. Don't break the
-- current system." Four switches per hotel, and nothing here switches any on:
--
--   (1) night_audit_auto, _at      run the audit by itself at a set time on the
--                                   hotel's clock, as the hotel's "Automatic
--                                   night audit" account (a service account,
--                                   as the guest's page's is, 333)
--       night_audit_auto_since      when it was switched on: a day whose time
--                                   came before that is a person's to close
--   (2) night_audit_unarrived       'no_show' (what the audit has always done)
--                                   or 'cancel' with the hotel's reason
--   (3) night_audit_extend          a guest still in on the day they were due
--                                   out stays one more night at the stay's rate
--   (4) night_audit_check_out       a guest due out whose bill is paid is
--                                   checked out, the invoice issued as the
--                                   desk's check-out issues it
--
-- night_audit_automatic   what the audit did by itself, one row an act - the
--                         audit log carries each row (write_audit) and the
--                         printed Night audit report lists them
-- night_audit_auto_tries  the timer's one try per hotel and business date:
--                         the primary key is the lock against a second try
--
-- Both are written once: pms_app may read and add, never change or delete.
-- Re-runnable: columns and tables guarded, constraints dropped and made again,
-- functions replaced with the same signatures.
-- =============================================================================

-- (1)-(4) the switches -------------------------------------------------------
alter table hotels add column if not exists night_audit_auto boolean not null default false;
alter table hotels add column if not exists night_audit_auto_at time;
alter table hotels add column if not exists night_audit_auto_since timestamptz;
alter table hotels add column if not exists night_audit_unarrived text not null default 'no_show';
alter table hotels add column if not exists night_audit_cancel_reason text;
alter table hotels add column if not exists night_audit_extend boolean not null default false;
alter table hotels add column if not exists night_audit_check_out boolean not null default false;

alter table hotels drop constraint if exists hotels_night_audit_auto_has_time;
alter table hotels add constraint hotels_night_audit_auto_has_time
  check (not night_audit_auto or (night_audit_auto_at is not null and night_audit_auto_since is not null));
alter table hotels drop constraint if exists hotels_night_audit_unarrived_valid;
alter table hotels add constraint hotels_night_audit_unarrived_valid
  check (night_audit_unarrived in ('no_show', 'cancel'));
alter table hotels drop constraint if exists hotels_night_audit_cancel_reason_given;
alter table hotels add constraint hotels_night_audit_cancel_reason_given
  check (night_audit_unarrived <> 'cancel'
         or char_length(btrim(coalesce(night_audit_cancel_reason, ''))) between 1 and 200);

comment on column hotels.night_audit_auto is
  'D22D-8: the night audit runs by itself at night_audit_auto_at (the hotel''s clock). Off by default.';
comment on column hotels.night_audit_unarrived is
  'D22D-8: what the audit does with a confirmed arrival that never came: no_show (as always) or cancel.';
comment on column hotels.night_audit_extend is
  'D22D-8: a guest still in on their departure day stays one more night at the stay''s rate. Off by default.';
comment on column hotels.night_audit_check_out is
  'D22D-8: a guest due out whose bill is paid is checked out by the audit. Off by default.';


-- What the audit did by itself ------------------------------------------------
create table if not exists night_audit_automatic (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id),
  business_date  date not null,
  reservation_id uuid not null references reservations(id),
  act            text not null,
  detail         text not null,
  done_by        uuid references staff(id),
  done_at        timestamptz not null default now(),
  constraint night_audit_automatic_act_valid check (act in ('checked_out', 'extended', 'cancelled')),
  constraint night_audit_automatic_detail_sane check (char_length(btrim(detail)) between 1 and 300)
);
create index if not exists night_audit_automatic_day on night_audit_automatic (hotel_id, business_date);

alter table night_audit_automatic enable row level security;
alter table night_audit_automatic force  row level security;
drop policy if exists night_audit_automatic_read on night_audit_automatic;
create policy night_audit_automatic_read on night_audit_automatic
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists night_audit_automatic_add on night_audit_automatic;
create policy night_audit_automatic_add on night_audit_automatic
  for insert with check ( hotel_id in (select app.auth_hotel_ids()) );
grant select, insert on night_audit_automatic to pms_app;
revoke update, delete on night_audit_automatic from pms_app;

drop trigger if exists night_audit_automatic_audit on night_audit_automatic;
create trigger night_audit_automatic_audit
  after insert or update or delete on night_audit_automatic
  for each row execute function app.write_audit();


-- The timer's one try a day ---------------------------------------------------
create table if not exists night_audit_auto_tries (
  hotel_id      uuid not null references hotels(id),
  business_date date not null,
  outcome       text not null,
  reason        text,
  tried_at      timestamptz not null default now(),
  primary key (hotel_id, business_date),
  constraint night_audit_auto_tries_outcome_valid check (outcome in ('completed', 'stopped')),
  constraint night_audit_auto_tries_stop_says_why check (outcome = 'completed' or reason is not null)
);

alter table night_audit_auto_tries enable row level security;
alter table night_audit_auto_tries force  row level security;
drop policy if exists night_audit_auto_tries_read on night_audit_auto_tries;
create policy night_audit_auto_tries_read on night_audit_auto_tries
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists night_audit_auto_tries_add on night_audit_auto_tries;
create policy night_audit_auto_tries_add on night_audit_auto_tries
  for insert with check ( hotel_id in (select app.auth_hotel_ids()) );
grant select, insert on night_audit_auto_tries to pms_app;
revoke update, delete on night_audit_auto_tries from pms_app;

drop trigger if exists night_audit_auto_tries_audit on night_audit_auto_tries;
create trigger night_audit_auto_tries_audit
  after insert or update or delete on night_audit_auto_tries
  for each row execute function app.write_audit();


-- The hotel's "Automatic night audit" account ---------------------------------
-- `.invalid` is reserved (RFC 2606): no mail, no Google account, no password -
-- nobody can sign in as it. Reception's role: what a person who may run the
-- audit does, it does, and nothing more. Its name is what Closed days, the
-- audit log and the report read as who did it.
create or replace function app.night_audit_account(p_hotel uuid)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select s.id from staff s
    join staff_hotels sh on sh.staff_id = s.id and sh.hotel_id = p_hotel
   where s.email = ('night-audit.' || p_hotel::text || '@service.invalid')::citext
     and s.is_active;
$fn$;
revoke all on function app.night_audit_account(uuid) from public;
grant execute on function app.night_audit_account(uuid) to pms_app;

-- Made (or switched back on) when somebody who runs the hotel switches the
-- timer on.
create or replace function app.night_audit_account_make(p_hotel uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare v uuid;
begin
  if p_hotel is null or not app.manages_hotel(p_hotel) then
    return null;
  end if;
  insert into staff (email, full_name, is_group_admin)
  values ('night-audit.' || p_hotel::text || '@service.invalid', 'Automatic night audit', false)
  on conflict (email) do update set is_active = true
  returning id into v;
  insert into staff_hotels (staff_id, hotel_id, role)
  values (v, p_hotel, 'front_desk')
  on conflict (staff_id, hotel_id) do update set role = 'front_desk';
  return v;
end
$fn$;
revoke all on function app.night_audit_account_make(uuid) from public;
grant execute on function app.night_audit_account_make(uuid) to pms_app;

-- The hotels the timer looks at, before anybody's session: switched on, open,
-- with the account. Hotel id and account id only - whether the time has come
-- is asked as the account (the job).
create or replace function app.night_audit_auto_hotels()
returns table (hotel_id uuid, run_as uuid)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select h.id, app.night_audit_account(h.id)
    from hotels h
   where h.night_audit_auto and h.is_active
     and app.night_audit_account(h.id) is not null;
$fn$;
revoke all on function app.night_audit_auto_hotels() from public;
grant execute on function app.night_audit_auto_hotels() to pms_app;


-- A test hotel's classes and the full reset: trading, cleared before its stays -
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('night_audit_automatic' in d) = 0 then
    if position($q$('night_audit_undos', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('night_audit_undos', 'trading')$q$,
      $q$('night_audit_undos', 'trading'), ('night_audit_automatic', 'trading'), ('night_audit_auto_tries', 'trading')$q$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"night_audit_automatic"' in d) = 0 then
    if position($q$["reservations",              "hotel_id = $1"],$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["reservations",              "hotel_id = $1"],$q$,
      $q$["night_audit_automatic",     "hotel_id = $1"],
        ["night_audit_auto_tries",    "hotel_id = $1"],
        ["reservations",              "hotel_id = $1"],$q$);
  end if;
end $$;

-- A test hotel does not copy them (212's columns): its switches stay its own,
-- off, so a training hotel never closes its day by itself.
do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('night_audit_auto' in d) = 0 then
    if position($q$('id', false)$q$ in d) = 0 then
      raise exception 'test_hotel_hotels_columns has changed: patch it by hand';
    end if;
    execute replace(d, $q$('id', false)$q$,
      $q$('night_audit_auto', false), ('night_audit_auto_at', false), ('night_audit_auto_since', false), ('night_audit_unarrived', false), ('night_audit_cancel_reason', false), ('night_audit_extend', false), ('night_audit_check_out', false), ('id', false)$q$);
  end if;
end $$;

-- A guest's money held on a booking, on another room of its group or on the
-- group's bill (RES-20's rule, the coordinator, 22 December): the automatic
-- steps never cancel or mark no-show such a booking by themselves.
-- ponytail: 347's hold release asks the same thing inline; point it here when
-- the two are next touched.
create or replace function app.money_held(p_reservation uuid)
returns boolean
language sql
stable
as $fn$
  select exists (
    select 1 from reservations r
     where r.id = p_reservation
       and exists (
         select 1 from folio_postings fp
           join folios f on f.id = fp.folio_id
           left join reservations o on o.id = f.reservation_id
          where fp.category in ('payment', 'refund')
            and (f.reservation_id = r.id
                 or (r.group_id is not null and (f.group_id = r.group_id or o.group_id = r.group_id)))
         having sum(fp.amount) < 0));
$fn$;
grant execute on function app.money_held(uuid) to pms_app;
