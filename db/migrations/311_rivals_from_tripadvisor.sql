-- =============================================================================
-- 311 · Rival prices from TripAdvisor, free (the owner, 9 December 2026, release 40)
-- =============================================================================
-- Refer to it by what it does - "rival prices from TripAdvisor" - never by its
-- number.
--
-- A third way beside the two of rivals' prices per OTA (306): Xotelo's free
-- answer, based on TripAdvisor, of what each OTA asks for a rival. No key, no
-- account. Off per hotel until a person switches it on, like the other two.
--
--   1  market_rival_settings   the third switch; the hotel's TripAdvisor area
--                              (the g-number only), this hotel's own key and
--                              position (for "Find my five"); the last run
--   2  market_rivals           a rival may carry its TripAdvisor key
--   3  market_rival_prices     a third way, 'tripadvisor', and a fifth status,
--                              'no_price' (TripAdvisor had none that night)
--   4  app.market_rival_prices_record      the third way, under its switch
--   5  app.market_rivals_tripadvisor_begin the due hotels' rivals with a key
--   6  app.market_rates_record_tripadvisor each rival's lowest into
--                              market_rates, so Suggested rates and the Revenue
--                              outlook read it with no change to them
--
-- Nothing here is a price this system sells at, and nothing changes one.
-- Re-runnable.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1 · The third switch, the area and this hotel
-- -----------------------------------------------------------------------------
alter table market_rival_settings
  add column if not exists tripadvisor_on boolean not null default false,
  add column if not exists tripadvisor_area text
    check (tripadvisor_area is null or tripadvisor_area ~ '^g[0-9]{1,12}$'),
  add column if not exists tripadvisor_self text
    check (tripadvisor_self is null or tripadvisor_self ~ '^g[0-9]{1,12}-d[0-9]{1,12}$'),
  add column if not exists tripadvisor_self_name text
    check (tripadvisor_self_name is null or (btrim(tripadvisor_self_name) <> '' and length(tripadvisor_self_name) <= 200)),
  add column if not exists tripadvisor_self_lat double precision
    check (tripadvisor_self_lat is null or tripadvisor_self_lat between -90 and 90),
  add column if not exists tripadvisor_self_lng double precision
    check (tripadvisor_self_lng is null or tripadvisor_self_lng between -180 and 180),
  add column if not exists tripadvisor_last_run_on date;

comment on column market_rival_settings.tripadvisor_area is
  'The hotel''s area on TripAdvisor, the g-number only (g1010180). Nothing else of the link is kept.';
comment on column market_rival_settings.tripadvisor_self is
  'This hotel on TripAdvisor (g...-d...), picked by a person from the area''s list, for "Find my five".';

-- The audit now hears the third switch and the area too.
drop trigger if exists market_rival_settings_audit on market_rival_settings;
create trigger market_rival_settings_audit
  after insert or delete or update of google_on, sites_on, tripadvisor_on, tripadvisor_area, tripadvisor_self
  on market_rival_settings
  for each row execute function app.write_audit();


-- -----------------------------------------------------------------------------
-- 2 · A rival's TripAdvisor key, once per hotel
-- -----------------------------------------------------------------------------
alter table market_rivals
  add column if not exists tripadvisor_key text
    check (tripadvisor_key is null or tripadvisor_key ~ '^g[0-9]{1,12}-d[0-9]{1,12}$');

create unique index if not exists market_rivals_tripadvisor_once
  on market_rivals (hotel_id, tripadvisor_key) where tripadvisor_key is not null;


-- -----------------------------------------------------------------------------
-- 3 · The third way, and "no price"
-- -----------------------------------------------------------------------------
-- 'no_price': TripAdvisor answered nothing for that rival and night, or did not
-- answer (site 'tripadvisor'). Never a price, never a nought.
alter table market_rival_prices drop constraint if exists market_rival_prices_way_check;
alter table market_rival_prices add constraint market_rival_prices_way_check
  check (way in ('google', 'site', 'tripadvisor'));
alter table market_rival_prices drop constraint if exists market_rival_prices_status_check;
alter table market_rival_prices add constraint market_rival_prices_status_check
  check (status in ('found', 'blocked', 'not_allowed', 'unreadable', 'no_price'));


-- -----------------------------------------------------------------------------
-- 4 · Keeping what was seen (306's, with the third way under its own switch)
-- -----------------------------------------------------------------------------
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
                      and case p_way when 'google' then s.google_on when 'site' then s.sites_on
                                     when 'tripadvisor' then s.tripadvisor_on else false end)
    returning 1
  )
  select count(*)::integer from kept
$fn$;

revoke all on function app.market_rival_prices_record(uuid, text, jsonb) from public;
grant execute on function app.market_rival_prices_record(uuid, text, jsonb) to pms_app;


-- -----------------------------------------------------------------------------
-- 5 · The TripAdvisor run: due hotels' rivals with a key, each hotel marked
--     as run today (once a day at most, as 196 and 306)
-- -----------------------------------------------------------------------------
create or replace function app.market_rivals_tripadvisor_begin(
  p_days integer[],
  p_from time,
  p_now  timestamptz default now()
)
returns table (hotel_id uuid, code text, today date, rival_id uuid, rival_name text, tripadvisor_key text)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
  with due as (
    update market_rival_settings s
       set tripadvisor_last_run_on = (p_now at time zone h.timezone)::date
      from hotels h
     where h.id = s.hotel_id
       and h.is_active
       and s.tripadvisor_on
       and extract(isodow from p_now at time zone h.timezone)::integer = any (p_days)
       and (p_now at time zone h.timezone)::time >= p_from
       and s.tripadvisor_last_run_on is distinct from (p_now at time zone h.timezone)::date
       and exists (select 1 from market_rivals r where r.hotel_id = s.hotel_id and r.tripadvisor_key is not null)
    returning s.hotel_id, h.code, s.tripadvisor_last_run_on
  )
  select d.hotel_id, d.code, d.tripadvisor_last_run_on, r.id, r.name, r.tripadvisor_key
    from due d join market_rivals r on r.hotel_id = d.hotel_id and r.tripadvisor_key is not null
   order by d.code, r.name
$fn$;

revoke all on function app.market_rivals_tripadvisor_begin(integer[], time, timestamptz) from public;
grant execute on function app.market_rivals_tripadvisor_begin(integer[], time, timestamptz) to pms_app;


-- -----------------------------------------------------------------------------
-- 6 · Each rival's lowest of the night into market_rates (source 'TripAdvisor')
-- -----------------------------------------------------------------------------
-- Suggested rates and the Revenue outlook read each night's LATEST batch of
-- market_rates only. So a TripAdvisor batch carries forward the other rows of
-- the night's latest batch when that batch was kept the same day (the Google
-- check runs just before it, on the same timer): one does not hide the other.
-- p_prices: [{ "competitor": text, "price": number }], each above nought.
create or replace function app.market_rates_record_tripadvisor(p_hotel uuid, p_stay_date date, p_prices jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  n    integer;
  last timestamptz;
  tz   text;
begin
  if not exists (select 1 from market_rival_settings s where s.hotel_id = p_hotel and s.tripadvisor_on) then
    return 0;
  end if;
  select h.timezone into tz from hotels h where h.id = p_hotel;
  select max(m.fetched_at) into last from market_rates m where m.hotel_id = p_hotel and m.stay_date = p_stay_date;

  insert into market_rates (hotel_id, stay_date, competitor, lowest_price, source)
  select p_hotel, p_stay_date, btrim(x.competitor), x.price, 'TripAdvisor'
    from jsonb_to_recordset(p_prices) as x(competitor text, price numeric);
  get diagnostics n = row_count;

  if n > 0 and last is not null and (last at time zone tz)::date = (now() at time zone tz)::date then
    insert into market_rates (hotel_id, stay_date, competitor, lowest_price, source)
    select m.hotel_id, m.stay_date, m.competitor, m.lowest_price, m.source
      from market_rates m
     where m.hotel_id = p_hotel and m.stay_date = p_stay_date and m.fetched_at = last
       and m.source is distinct from 'TripAdvisor';
  end if;
  return n;
end
$fn$;

revoke all on function app.market_rates_record_tripadvisor(uuid, date, jsonb) from public;
grant execute on function app.market_rates_record_tripadvisor(uuid, date, jsonb) to pms_app;
