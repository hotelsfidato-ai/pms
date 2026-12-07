-- =============================================================================
-- 306 · Rivals' prices per OTA (the owner's D7-5, 7 December 2026, release 39)
-- =============================================================================
-- Refer to it by what it does - "rivals' prices per OTA" - never by its number.
--
-- Beside rivals' prices (196, Google's lowest per nearby hotel, unchanged):
--
--   1  market_rival_settings   the two new switches, each OFF until a person
--                              turns it on: "Google, per OTA" and "read the
--                              OTAs' own pages"; and the Google check's last
--                              day and this month's paid searches
--   2  market_rivals           the competitor hotels the GM or owner chose:
--                              a name, optionally Google's property token and
--                              each OTA's page for that hotel
--   3  market_rival_prices     what was seen for one rival, night and site:
--                              a price, or why there is none (blocked, not
--                              allowed by the site, could not be read)
--   4  app.market_rival_prices_record      the only way rows get in
--   5  app.market_rivals_google_begin      the Google check's due hotels
--   6  app.market_rivals_google_take       one paid search, counted, or no
--   7  app.market_rivals_site_work         what the OTA reader is to read
--
-- Nothing here is a price this system sells at, and nothing changes one.
-- Re-runnable.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1 · The two switches (D7-5: both off per hotel unless switched on)
-- -----------------------------------------------------------------------------
create table if not exists market_rival_settings (
  hotel_id           uuid primary key references hotels(id) on delete cascade,
  google_on          boolean not null default false,
  sites_on           boolean not null default false,
  -- The property's own date of the Google check's last run (marked before it
  -- searches, as 196 does).
  google_last_run_on date,
  -- Paid searches this month, counted before each one is made.
  google_month       date,
  google_searches    integer not null default 0 check (google_searches >= 0),
  changed_by         uuid references staff(id),
  changed_at         timestamptz not null default now()
);

comment on table market_rival_settings is
  'Rivals'' prices per OTA (D7-5): Google''s per-OTA prices and the OTA reader, '
  'each switched on separately. No row: both off.';

alter table market_rival_settings enable row level security;
alter table market_rival_settings force  row level security;
drop policy if exists market_rival_settings_read on market_rival_settings;
create policy market_rival_settings_read on market_rival_settings
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists market_rival_settings_write on market_rival_settings;
create policy market_rival_settings_write on market_rival_settings
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
grant select, insert, update on market_rival_settings to pms_app;

drop trigger if exists market_rival_settings_audit on market_rival_settings;
create trigger market_rival_settings_audit
  after insert or delete or update of google_on, sites_on on market_rival_settings
  for each row execute function app.write_audit();

-- A test hotel reaches nothing outside (212).
drop trigger if exists market_rival_settings_not_in_test_hotels on market_rival_settings;
create trigger market_rival_settings_not_in_test_hotels
  before insert or update on market_rival_settings
  for each row execute function app.refuse_in_test_hotel();


-- -----------------------------------------------------------------------------
-- 2 · The chosen rivals
-- -----------------------------------------------------------------------------
-- links: {"makemytrip"|"goibibo"|"booking"|"agoda"|"expedia": "https://..."}.
-- The API holds each link to its site's own address, and the reader asks the
-- same again before it reads anything.
create table if not exists market_rivals (
  id           uuid primary key default gen_random_uuid(),
  hotel_id     uuid not null references hotels(id) on delete cascade,
  name         text not null check (btrim(name) <> '' and length(name) <= 120),
  google_token text check (google_token is null or btrim(google_token) <> ''),
  links        jsonb not null default '{}'::jsonb check (jsonb_typeof(links) = 'object'),
  created_by   uuid references staff(id),
  created_at   timestamptz not null default now()
);

create index if not exists market_rivals_hotel_idx on market_rivals (hotel_id);

alter table market_rivals enable row level security;
alter table market_rivals force  row level security;
drop policy if exists market_rivals_read on market_rivals;
create policy market_rivals_read on market_rivals
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists market_rivals_write on market_rivals;
create policy market_rivals_write on market_rivals
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
grant select, insert, update, delete on market_rivals to pms_app;

drop trigger if exists market_rivals_audit on market_rivals;
create trigger market_rivals_audit after insert or update or delete on market_rivals
  for each row execute function app.write_audit();


-- -----------------------------------------------------------------------------
-- 3 · What was seen, per rival, night and site
-- -----------------------------------------------------------------------------
-- way:    'google' (SerpApi's Google Hotels) or 'site' (the OTA reader)
-- site:   the OTA's key (makemytrip, goibibo, booking, agoda, expedia) or, from
--         Google, the seller's own name when it is none of those
-- status: 'found' (with a price), 'blocked', 'not_allowed', 'unreadable'.
-- A price only with 'found', and never a nought.
create table if not exists market_rival_prices (
  id         uuid primary key default gen_random_uuid(),
  hotel_id   uuid not null references hotels(id) on delete cascade,
  rival_id   uuid not null references market_rivals(id) on delete cascade,
  stay_date  date not null,
  way        text not null check (way in ('google', 'site')),
  site       text not null check (btrim(site) <> '' and length(site) <= 80),
  status     text not null check (status in ('found', 'blocked', 'not_allowed', 'unreadable')),
  price      numeric(12,2) check (price is null or price > 0),
  fetched_at timestamptz not null default now(),
  constraint market_rival_prices_found_has_price check ((status = 'found') = (price is not null))
);

create index if not exists market_rival_prices_night_idx
  on market_rival_prices (hotel_id, stay_date, fetched_at desc);

alter table market_rival_prices enable row level security;
alter table market_rival_prices force  row level security;
drop policy if exists market_rival_prices_read on market_rival_prices;
create policy market_rival_prices_read on market_rival_prices
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
grant select on market_rival_prices to pms_app;


-- -----------------------------------------------------------------------------
-- 4 · Keeping what was seen: only for the hotel's own rivals, only while that
--     way's switch is on
-- -----------------------------------------------------------------------------
-- p_rows: [{ "rivalId": uuid, "stayDate": date, "site": text, "status": text,
--            "price": number|null }]. A row for another hotel's rival, or one
-- the table's checks refuse, is not kept (the checks raise; the caller sends
-- only well-formed rows). Answers how many were kept.
create or replace function app.market_rival_prices_record(p_hotel uuid, p_way text, p_rows jsonb)
returns integer
language sql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
  with kept as (
    insert into market_rival_prices (hotel_id, rival_id, stay_date, way, site, status, price)
    select p_hotel, r.id, x."stayDate", p_way, btrim(x.site), x.status, x.price
      from jsonb_to_recordset(p_rows) as x("rivalId" uuid, "stayDate" date, site text, status text, price numeric)
      join market_rivals r on r.id = x."rivalId" and r.hotel_id = p_hotel
     where exists (select 1 from market_rival_settings s
                    where s.hotel_id = p_hotel
                      and case p_way when 'google' then s.google_on when 'site' then s.sites_on else false end)
    returning 1
  )
  select count(*)::integer from kept
$fn$;

revoke all on function app.market_rival_prices_record(uuid, text, jsonb) from public;
grant execute on function app.market_rival_prices_record(uuid, text, jsonb) to pms_app;


-- -----------------------------------------------------------------------------
-- 5 · The Google check: due hotels' rivals with a Google property, each hotel
--     marked as checked today (once a day at most, as 196)
-- -----------------------------------------------------------------------------
create or replace function app.market_rivals_google_begin(
  p_days integer[],
  p_from time,
  p_now  timestamptz default now()
)
returns table (hotel_id uuid, code text, today date, rival_id uuid, rival_name text, google_token text)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
  with due as (
    update market_rival_settings s
       set google_last_run_on = (p_now at time zone h.timezone)::date
      from hotels h
     where h.id = s.hotel_id
       and h.is_active
       and s.google_on
       and extract(isodow from p_now at time zone h.timezone)::integer = any (p_days)
       and (p_now at time zone h.timezone)::time >= p_from
       and s.google_last_run_on is distinct from (p_now at time zone h.timezone)::date
       and exists (select 1 from market_rivals r where r.hotel_id = s.hotel_id and r.google_token is not null)
    returning s.hotel_id, h.code, s.google_last_run_on
  )
  select d.hotel_id, d.code, d.google_last_run_on, r.id, r.name, r.google_token
    from due d join market_rivals r on r.hotel_id = d.hotel_id and r.google_token is not null
   order by d.code, r.name
$fn$;

revoke all on function app.market_rivals_google_begin(integer[], time, timestamptz) from public;
grant execute on function app.market_rivals_google_begin(integer[], time, timestamptz) to pms_app;


-- -----------------------------------------------------------------------------
-- 6 · One paid search, counted before it is made: true while this month's
--     count (the property's month) is under p_cap
-- -----------------------------------------------------------------------------
create or replace function app.market_rivals_google_take(p_hotel uuid, p_cap integer, p_now timestamptz default now())
returns boolean
language sql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
  with month as (
    select date_trunc('month', p_now at time zone h.timezone)::date as m
      from hotels h where h.id = p_hotel
  ), took as (
    update market_rival_settings s
       set google_searches = case when s.google_month = month.m then s.google_searches + 1 else 1 end,
           google_month = month.m
      from month
     where s.hotel_id = p_hotel and s.google_on
       and (s.google_month is distinct from month.m or s.google_searches < p_cap)
    returning 1
  )
  select exists (select 1 from took)
$fn$;

revoke all on function app.market_rivals_google_take(uuid, integer, timestamptz) from public;
grant execute on function app.market_rivals_google_take(uuid, integer, timestamptz) to pms_app;


-- -----------------------------------------------------------------------------
-- 7 · What the OTA reader is to read, for one hotel whose switch is on: its
--     rivals' links, the property's today, and each site's lines today (pages
--     read, and whether it was blocked) so a restart keeps the daily cap.
--     NULL: no such hotel, or its reader switch is off.
-- -----------------------------------------------------------------------------
create or replace function app.market_rivals_site_work(p_code text, p_now timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select jsonb_build_object(
    'hotelId', h.id,
    'today', (p_now at time zone h.timezone)::date,
    'rivals', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'links', r.links) order by r.name)
        from market_rivals r where r.hotel_id = h.id and r.links <> '{}'::jsonb), '[]'::jsonb),
    'sites', coalesce((
      select jsonb_object_agg(t.site, t.day) from (
        select p.site, jsonb_build_object(
                 'readToday', count(*) filter (where p.status in ('found', 'unreadable', 'blocked')),
                 'blockedToday', bool_or(p.status = 'blocked')) as day
          from market_rival_prices p
         where p.hotel_id = h.id and p.way = 'site'
           and (p.fetched_at at time zone h.timezone)::date = (p_now at time zone h.timezone)::date
         group by p.site) t), '{}'::jsonb))
    from hotels h join market_rival_settings s on s.hotel_id = h.id
   where h.code = upper(p_code) and h.is_active and s.sites_on
$fn$;

revoke all on function app.market_rivals_site_work(text, timestamptz) from public;
grant execute on function app.market_rivals_site_work(text, timestamptz) to pms_app;


-- -----------------------------------------------------------------------------
-- A test hotel's copy (212's classes): like rivals' prices, never copied.
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('market_rival_prices' in d) = 0 then
    if position($q$('market_rates', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('market_rates', 'never')$q$,
      $q$('market_rates', 'never'), ('market_rival_settings', 'never'), ('market_rivals', 'never'), ('market_rival_prices', 'never')$q$);
  end if;
end $$;
