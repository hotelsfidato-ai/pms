-- =============================================================================
-- 303 · Suggested rates, approved by a person (the owner's D7-4, 7 December)
-- =============================================================================
-- Revenue management suggests a rate per room type per night; the owner, an
-- Admin or the GM presses Approve and the PMS rate for that night and room type
-- changes, through the inventory service's own writer (app.set_base_price).
-- Never automatic, never sent to a channel manager. This migration holds only
-- what the suggestion needs and the record of who approved what:
--
--   1  rate_bounds      a floor and a ceiling per room type per hotel. No row:
--                       no suggestion for that room type, never a made-up one.
--   2  rate_comp_set    which nearby hotels count in the suggestion. No row:
--                       every hotel rivals' prices found counts.
--   3  rate_approvals   every approval: who, when, night, room type, from, to,
--                       and the suggested value. Kept: no update, no delete.
--
-- Who writes: app.manages_hotel (the owner, an Admin or the GM at this hotel).
-- Who reads: everybody rostered here (the screen decides who sees it).
-- Re-runnable.
-- =============================================================================

create table if not exists rate_bounds (
  hotel_id     uuid not null references hotels(id) on delete cascade,
  room_type_id uuid not null,
  floor_rate   numeric(12,2) not null,
  ceiling_rate numeric(12,2) not null,
  set_by       uuid references staff(id),
  set_at       timestamptz not null default now(),

  primary key (hotel_id, room_type_id),
  foreign key (hotel_id, room_type_id) references room_types (hotel_id, id) on delete cascade,
  constraint rate_bounds_positive check (floor_rate > 0),
  constraint rate_bounds_order    check (ceiling_rate >= floor_rate)
);

comment on table rate_bounds is
  'The lowest and highest rate a suggestion may name for one room type (D7-4). '
  'No row: no suggestion for that room type.';

alter table rate_bounds enable row level security;
alter table rate_bounds force  row level security;
drop policy if exists rate_bounds_read on rate_bounds;
create policy rate_bounds_read on rate_bounds
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists rate_bounds_write on rate_bounds;
create policy rate_bounds_write on rate_bounds
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
grant select, insert, update, delete on rate_bounds to pms_app;


create table if not exists rate_comp_set (
  hotel_id   uuid not null references hotels(id) on delete cascade,
  competitor text not null,
  added_by   uuid references staff(id),
  added_at   timestamptz not null default now(),

  primary key (hotel_id, competitor),
  constraint rate_comp_set_named check (length(btrim(competitor)) between 1 and 200)
);

comment on table rate_comp_set is
  'The nearby hotels whose prices count in a suggested rate, by the name '
  'rivals'' prices records (market_rates.competitor). No row: all count.';

alter table rate_comp_set enable row level security;
alter table rate_comp_set force  row level security;
drop policy if exists rate_comp_set_read on rate_comp_set;
create policy rate_comp_set_read on rate_comp_set
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists rate_comp_set_write on rate_comp_set;
create policy rate_comp_set_write on rate_comp_set
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
grant select, insert, delete on rate_comp_set to pms_app;


create table if not exists rate_approvals (
  id           uuid primary key default gen_random_uuid(),
  hotel_id     uuid not null references hotels(id) on delete cascade,
  room_type_id uuid not null,
  night        date not null,
  from_rate    numeric(12,2) not null,
  to_rate      numeric(12,2) not null,
  -- What the engine suggested at that moment, worked out again on the server.
  -- Null when it had nothing to suggest; the person's figure still had to be
  -- inside the floor and ceiling.
  suggested    numeric(12,2),
  approved_by  uuid not null references staff(id),
  approved_at  timestamptz not null default now(),

  foreign key (hotel_id, room_type_id) references room_types (hotel_id, id) on delete cascade,
  constraint rate_approvals_positive check (from_rate > 0 and to_rate > 0)
);

create index if not exists rate_approvals_recent_idx
  on rate_approvals (hotel_id, approved_at desc);

comment on table rate_approvals is
  'Every suggested rate a person approved (D7-4): who, when, the night and '
  'room type, the rate before and after, and what was suggested. Never '
  'changed or removed.';

alter table rate_approvals enable row level security;
alter table rate_approvals force  row level security;
drop policy if exists rate_approvals_read on rate_approvals;
create policy rate_approvals_read on rate_approvals
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists rate_approvals_write on rate_approvals;
create policy rate_approvals_write on rate_approvals
  for insert with check ( app.manages_hotel(hotel_id) and approved_by = app.current_user_id() );
-- Insert and read only: the record is never changed or taken back.
grant select, insert on rate_approvals to pms_app;
