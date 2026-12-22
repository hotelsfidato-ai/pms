-- =============================================================================
-- 349 · Pricing rules, which make suggestions (the owner's D22D-4), OFF
-- =============================================================================
-- "Add all the options, but don't make it default right now. Don't break the
-- current system." A hotel's rules feed Suggested rates (303): a rule changes
-- the hotel's OWN rate for a night, and a person approves it as today. Nothing
-- here is a price, and nothing here sets one.
--
--   1  rate_rule_settings   each hotel's "Pricing rules" switch. NO ROW: OFF.
--                           This migration switches none on.
--   2  rate_rules           the rules, in the hotel's order. The FIRST that
--                           fits a night makes its suggestion; one rule a night.
--   3  rate_approvals       two more columns, null for every approval before
--                           this and for every one no rule made: which rule, and
--                           the hotel's own rate it worked from - so approving
--                           +10% is not followed by a suggestion of +10% more.
--
-- Who writes: app.manages_hotel (the owner, an Admin or the GM), as 303's floor
-- and ceiling. Re-runnable.
-- =============================================================================

create table if not exists rate_rule_settings (
  hotel_id   uuid primary key references hotels(id) on delete cascade,
  is_on      boolean not null default false,
  changed_by uuid references staff(id),
  changed_at timestamptz not null default now()
);
comment on table rate_rule_settings is
  'Pricing rules switched on or off for one hotel (D22D-4). No row: off, and Suggested rates are as before 349.';

alter table rate_rule_settings enable row level security;
alter table rate_rule_settings force  row level security;
drop policy if exists rate_rule_settings_read on rate_rule_settings;
create policy rate_rule_settings_read on rate_rule_settings
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists rate_rule_settings_write on rate_rule_settings;
create policy rate_rule_settings_write on rate_rule_settings
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
grant select, insert, update on rate_rule_settings to pms_app;

drop trigger if exists rate_rule_settings_audit on rate_rule_settings;
create trigger rate_rule_settings_audit
  after insert or update or delete on rate_rule_settings
  for each row execute function app.write_audit();


create table if not exists rate_rules (
  id            uuid primary key default gen_random_uuid(),
  hotel_id      uuid not null references hotels(id) on delete cascade,
  name          text not null,
  -- The rule's place in the list: the first that fits a night is the one used.
  position      integer not null,
  kind          text not null,
  months        smallint[],            -- month: 1 January .. 12 December
  weekdays      smallint[],            -- weekday: 0 Sunday .. 6 Saturday, the night's own
  date_from     date,                  -- season, both days included
  date_to       date,
  occ_from      smallint,              -- occupancy: whole % of the room type sold that night
  occ_to        smallint,              --   (last_minute: only at or under this; null, any)
  days_from     smallint,              -- lead_time: days before the night (0: tonight)
  days_to       smallint,              --   null: no end. last_minute: this many days out or fewer
  room_type_ids uuid[],                -- null: every room type with its own rate
  change        numeric(12,2) not null, -- up, or down with a minus
  unit          text not null,         -- 'percent' or 'rupees'
  floor_rate    numeric(12,2),         -- null: only the room type's own floor and ceiling (303)
  ceiling_rate  numeric(12,2),
  set_by        uuid references staff(id),
  set_at        timestamptz not null default now(),

  constraint rate_rules_named      check (char_length(btrim(name)) between 1 and 60),
  constraint rate_rules_unit       check (unit in ('percent', 'rupees')),
  constraint rate_rules_change     check (change <> 0 and (unit <> 'percent' or (change > -100 and change <= 500))),
  constraint rate_rules_floor      check (floor_rate is null or floor_rate > 0),
  constraint rate_rules_ceiling    check (ceiling_rate is null or ceiling_rate > 0),
  constraint rate_rules_order      check (floor_rate is null or ceiling_rate is null or ceiling_rate >= floor_rate),
  constraint rate_rules_types      check (room_type_ids is null or cardinality(room_type_ids) > 0),
  constraint rate_rules_kind       check (kind in ('month', 'weekday', 'season', 'occupancy', 'lead_time', 'last_minute')),
  -- Each kind says when it applies; a blank answer is refused, not read as "always".
  constraint rate_rules_when       check (coalesce(case kind
    when 'month'       then cardinality(months) > 0 and months <@ array[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]
    when 'weekday'     then cardinality(weekdays) > 0 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]
    when 'season'      then date_to >= date_from
    when 'occupancy'   then occ_from >= 0 and occ_to >= occ_from and occ_to <= 100
    when 'lead_time'   then days_from >= 0 and (days_to is null or days_to >= days_from)
    when 'last_minute' then days_to >= 0 and (occ_to is null or occ_to between 0 and 100)
  end, false))
);
create index if not exists rate_rules_in_order on rate_rules (hotel_id, position);
comment on table rate_rules is
  'A hotel''s pricing rules (D22D-4), in order: the first that fits a night suggests a change to the '
  'hotel''s own rate. A person approves it; a rule never sets a price.';

alter table rate_rules enable row level security;
alter table rate_rules force  row level security;
drop policy if exists rate_rules_read on rate_rules;
create policy rate_rules_read on rate_rules
  for select using ( hotel_id in (select app.auth_hotel_ids()) );
drop policy if exists rate_rules_write on rate_rules;
create policy rate_rules_write on rate_rules
  for all using ( app.manages_hotel(hotel_id) ) with check ( app.manages_hotel(hotel_id) );
grant select, insert, update, delete on rate_rules to pms_app;

drop trigger if exists rate_rules_audit on rate_rules;
create trigger rate_rules_audit
  after insert or update or delete on rate_rules
  for each row execute function app.write_audit();


alter table rate_approvals add column if not exists rule_name text;
alter table rate_approvals add column if not exists own_rate  numeric(12,2);
comment on column rate_approvals.rule_name is
  'The pricing rule that made the suggestion (349), by its name that day. Null: no rule did.';
comment on column rate_approvals.own_rate is
  'The hotel''s own rate the pricing rule worked from (349). While the night still sells at to_rate, '
  'the rules go on working from this one.';


-- A test hotel starts without them, as it does without a floor and ceiling (307).
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('rate_rules' in d) = 0 then
    if position($q$('rate_bounds', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('rate_bounds', 'never')$q$,
      $q$('rate_bounds', 'never'), ('rate_rules', 'never'), ('rate_rule_settings', 'never')$q$);
  end if;
end $$;
