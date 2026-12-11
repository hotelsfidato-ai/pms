-- =============================================================================
-- 313 · Each night of a stay at its own price (the owner's D17-82, "keep each
--       night's price"; release 42, lane STAY, for Hill Top Panhala)
-- =============================================================================
-- A booking priced from the Rates calendar (or a company's contract) keeps
-- the price of EACH night as it was when the booking was made: a row here
-- per night. The night audit, and check-in's first night, charge a night
-- its kept price (app.night_rate).
--
-- A NIGHT WITH NO ROW is charged reservations.agreed_rate, as every night was
-- before this: bookings that already exist keep their single rate, and so do
-- a typed rate, a day use, a complimentary room and a booking brought in
-- with no rate. agreed_rate stays the ARRIVAL night's price, which is what
-- every reader of "a night" (a no-show's retention, a cancellation's first
-- night, the lists' Rate column) has always meant by it.
--
-- ONE RATE SET BY HAND REPLACES THEM. The GM's Change rate, and a room move
-- with a new rate, set agreed_rate for every night of the stay (finance's
-- changeStayRate, front-desk's move): the trigger below then drops the kept
-- nights, so every night is that one rate - what both have always meant.
--
-- No default price: a row's price is never null. The booking refuses a
-- night the calendar has no price for, naming it (book.ts).
--
-- Re-runnable.
-- =============================================================================

create table if not exists reservation_nights (
  id               uuid primary key default gen_random_uuid(),
  hotel_id         uuid not null references hotels(id) on delete cascade,
  reservation_id   uuid not null references reservations(id) on delete cascade,
  for_date         date not null,
  -- Before GST, as the night audit posts it. Never a default.
  price_before_tax numeric(12,2) not null check (price_before_tax >= 0),
  constraint reservation_nights_once unique (reservation_id, for_date)
);

comment on table reservation_nights is
  'Each night''s kept price of a stay priced night by night (D17-82, 313). A night with no row is '
  'charged reservations.agreed_rate. Before GST.';

alter table reservation_nights enable row level security;
alter table reservation_nights force  row level security;
drop policy if exists hotel_isolation on reservation_nights;
create policy hotel_isolation on reservation_nights
  for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
grant select, insert, update, delete on reservation_nights to pms_app;

drop trigger if exists reservation_nights_audit on reservation_nights;
create trigger reservation_nights_audit
  after insert or update or delete on reservation_nights
  for each row execute function app.write_audit();

-- ── What one night of a stay is charged ─────────────────────────────────────
create or replace function app.night_rate(p_reservation uuid, p_night date)
returns numeric
language sql
stable
as $$
  select coalesce(
    (select n.price_before_tax from reservation_nights n
      where n.reservation_id = p_reservation and n.for_date = p_night),
    (select r.agreed_rate from reservations r where r.id = p_reservation))
$$;
comment on function app.night_rate(uuid, date) is
  'The price before GST a night of a stay is charged: its kept price (313), else the stay''s agreed_rate.';
grant execute on function app.night_rate(uuid, date) to pms_app;

-- ── One rate set by hand replaces the kept nights ───────────────────────────
create or replace function app.agreed_rate_replaces_nights()
returns trigger
language plpgsql
as $$
begin
  delete from reservation_nights where reservation_id = new.id;
  return new;
end $$;

drop trigger if exists reservations_rate_replaces_nights on reservations;
create trigger reservations_rate_replaces_nights
  after update of agreed_rate on reservations
  for each row when (old.agreed_rate is distinct from new.agreed_rate)
  execute function app.agreed_rate_replaces_nights();

-- ── A test hotel's classes and the full reset: the new table is trading ─────
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('reservation_nights' in d) = 0 then
    if position($q$('reservation_inclusions', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('reservation_inclusions', 'trading')$q$,
      $q$('reservation_inclusions', 'trading'), ('reservation_nights', 'trading')$q$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"reservation_nights"' in d) = 0 then
    if position($q$["room_assignments",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["room_assignments",$q$,
      $q$["reservation_nights",        "hotel_id = $1"],
        ["room_assignments",$q$);
  end if;
end $$;
