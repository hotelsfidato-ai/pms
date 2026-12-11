-- =============================================================================
-- Linen to an outside laundry and back, and the laundry's bill (release 44)
-- =============================================================================
-- The master's recommendations, 11 December (D27-396, decided under it):
--   * a list of outside laundries;
--   * "Sent to laundry": a numbered note with many lines (linen item, count);
--   * "Back from laundry" against a note: counts per item - a short item stays
--     pending, so what is still out is worked out and never typed;
--   * the laundry's bill: a rate per item per laundry, compared with what came
--     back, the differences kept for the screen to say in words.
--
-- BESIDE the guest's and the hotel's own dockets (118), never in them: those are
-- counted by the bag and carry a price in rupees; this is counted by linen item
-- and every amount is a whole number of PAISE, so two people adding the same
-- bill always get the same figure.
--
-- LINEN ITEMS ARE THE STORE'S (stock_items). Read, never written: nothing here
-- moves stock. A count of what is at the laundry is this file's, not the store's.
--
-- THE RULES THIS FILE MAKES THE DATABASE'S
--   A RATE IS NEVER BLANK AND NEVER ZERO: rate_paise is NOT NULL and > 0, in
--     the list and on a bill. There is no row for "not agreed" - no row is it.
--   NOTHING COMES BACK THAT WAS NOT SENT, and nothing twice: a back line is
--     refused past what is still out on its line of the note.
--   A NOTE WITH LINEN BACK CANNOT BE CANCELLED.
--   A BACK RECEIPT IS BILLED ONCE, by a bill of ITS laundry.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The laundries, and the rate each agreed for each linen item
-- -----------------------------------------------------------------------------
create table if not exists outside_laundries (
  id          uuid primary key default gen_random_uuid(),
  hotel_id    uuid not null references hotels(id) on delete cascade,
  name        text not null,
  phone       text,
  is_active   boolean not null default true,
  created_by  uuid references staff(id),
  created_at  timestamptz not null default now(),
  unique (hotel_id, id),
  constraint outside_laundries_name_present check (length(btrim(name)) > 0)
);
create unique index if not exists outside_laundries_one_name
  on outside_laundries (hotel_id, lower(btrim(name))) where is_active;

create table if not exists outside_laundry_rates (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id) on delete cascade,
  laundry_id     uuid not null,
  stock_item_id  uuid not null,
  -- Whole paise. NOT NULL and > 0: a blank rate is refused, never stored as 0.
  rate_paise     bigint not null,
  updated_by     uuid references staff(id),
  updated_at     timestamptz not null default now(),
  foreign key (hotel_id, laundry_id) references outside_laundries (hotel_id, id),
  foreign key (hotel_id, stock_item_id) references stock_items (hotel_id, id),
  unique (laundry_id, stock_item_id),
  constraint outside_laundry_rates_positive check (rate_paise > 0)
);

-- -----------------------------------------------------------------------------
-- Sent to laundry: a note and its lines
-- -----------------------------------------------------------------------------
create table if not exists laundry_sent_notes (
  id          uuid primary key default gen_random_uuid(),
  hotel_id    uuid not null references hotels(id) on delete cascade,
  laundry_id  uuid not null,
  number      text not null,                       -- LS-0001, per property
  sent_on     date not null,
  notes       text,
  status      text not null default 'open',        -- open | cancelled
  created_by  uuid references staff(id),
  created_at  timestamptz not null default now(),
  foreign key (hotel_id, laundry_id) references outside_laundries (hotel_id, id),
  unique (hotel_id, id),
  unique (hotel_id, number),
  constraint laundry_sent_notes_status_known check (status in ('open', 'cancelled'))
);
create index if not exists laundry_sent_notes_hotel_idx
  on laundry_sent_notes (hotel_id, sent_on desc);

create table if not exists laundry_sent_lines (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null,
  note_id        uuid not null,
  stock_item_id  uuid not null,
  item_name      text not null,                    -- copied when sent
  quantity       integer not null,
  foreign key (hotel_id, note_id) references laundry_sent_notes (hotel_id, id) on delete cascade,
  foreign key (hotel_id, stock_item_id) references stock_items (hotel_id, id),
  unique (hotel_id, id),
  unique (note_id, stock_item_id),
  constraint laundry_sent_lines_quantity_sane check (quantity > 0)
);

-- -----------------------------------------------------------------------------
-- A bill - made before the receipts that point at it
-- -----------------------------------------------------------------------------
create table if not exists laundry_bills (
  id           uuid primary key default gen_random_uuid(),
  hotel_id     uuid not null references hotels(id) on delete cascade,
  laundry_id   uuid not null,
  bill_number  text not null,                      -- the laundry's own number
  bill_date    date not null,
  notes        text,
  created_by   uuid references staff(id),
  created_at   timestamptz not null default now(),
  foreign key (hotel_id, laundry_id) references outside_laundries (hotel_id, id),
  unique (hotel_id, id),
  constraint laundry_bills_number_present check (length(btrim(bill_number)) > 0)
);
create unique index if not exists laundry_bills_one_number
  on laundry_bills (hotel_id, laundry_id, lower(btrim(bill_number)));

create table if not exists laundry_bill_lines (
  id                 uuid primary key default gen_random_uuid(),
  hotel_id           uuid not null,
  bill_id            uuid not null,
  stock_item_id      uuid not null,
  item_name          text not null,
  qty_billed         integer not null,
  rate_paise         bigint not null,              -- what the laundry billed
  -- Taken when the bill was entered, so changing the list later does not
  -- rewrite an old comparison. NULL: no rate was agreed for the item then.
  agreed_rate_paise  bigint,
  qty_came_back      integer not null,
  amount_paise       bigint generated always as (qty_billed::bigint * rate_paise) stored,
  foreign key (hotel_id, bill_id) references laundry_bills (hotel_id, id) on delete cascade,
  foreign key (hotel_id, stock_item_id) references stock_items (hotel_id, id),
  unique (bill_id, stock_item_id),
  constraint laundry_bill_lines_qty_sane check (qty_billed > 0 and qty_came_back >= 0),
  constraint laundry_bill_lines_rate_positive check (rate_paise > 0),
  constraint laundry_bill_lines_agreed_positive check (agreed_rate_paise is null or agreed_rate_paise > 0)
);

-- -----------------------------------------------------------------------------
-- Back from laundry: a receipt against a note, and its lines
-- -----------------------------------------------------------------------------
create table if not exists laundry_back_notes (
  id            uuid primary key default gen_random_uuid(),
  hotel_id      uuid not null references hotels(id) on delete cascade,
  sent_note_id  uuid not null,
  number        text not null,                     -- LB-0001, per property
  received_on   date not null,
  notes         text,
  bill_id       uuid,                              -- set once, when billed
  created_by    uuid references staff(id),
  created_at    timestamptz not null default now(),
  foreign key (hotel_id, sent_note_id) references laundry_sent_notes (hotel_id, id),
  foreign key (hotel_id, bill_id) references laundry_bills (hotel_id, id),
  unique (hotel_id, id),
  unique (hotel_id, number)
);

create table if not exists laundry_back_lines (
  id            uuid primary key default gen_random_uuid(),
  hotel_id      uuid not null,
  back_note_id  uuid not null,
  sent_line_id  uuid not null,
  quantity      integer not null,
  foreign key (hotel_id, back_note_id) references laundry_back_notes (hotel_id, id) on delete cascade,
  foreign key (hotel_id, sent_line_id) references laundry_sent_lines (hotel_id, id),
  unique (back_note_id, sent_line_id),
  constraint laundry_back_lines_quantity_sane check (quantity > 0)
);
create index if not exists laundry_back_lines_sent_idx on laundry_back_lines (sent_line_id);

-- -----------------------------------------------------------------------------
-- Row security, grants (nothing here is ever deleted by the application)
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'outside_laundries', 'outside_laundry_rates', 'laundry_sent_notes',
    'laundry_sent_lines', 'laundry_bills', 'laundry_bill_lines',
    'laundry_back_notes', 'laundry_back_lines']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists hotel_isolation on %I', t);
    execute format($p$create policy hotel_isolation on %I for all
      using ( hotel_id in (select app.auth_hotel_ids()) )
      with check ( hotel_id in (select app.auth_hotel_ids()) )$p$, t);
    -- The schema's default grants hand the application everything: take it all back,
    -- then give only what the lines below name.
    execute format('revoke all on %I from pms_app', t);
  end loop;
end $$;

grant select, insert, update on outside_laundries, outside_laundry_rates, laundry_sent_notes to pms_app;
grant select, insert on laundry_sent_lines, laundry_bills, laundry_bill_lines, laundry_back_lines to pms_app;
grant select, insert on laundry_back_notes to pms_app;
grant update (bill_id) on laundry_back_notes to pms_app;

do $$
declare t text;
begin
  foreach t in array array['outside_laundries', 'laundry_sent_notes', 'laundry_bills', 'laundry_back_notes']
  loop
    execute format('drop trigger if exists %I on %I', t || '_staff_scope', t);
    execute format($p$create trigger %I before insert or update on %I
      for each row execute function app.assert_staff_has_hotel('created_by')$p$,
      t || '_staff_scope', t);
  end loop;
end $$;
drop trigger if exists outside_laundry_rates_staff_scope on outside_laundry_rates;
create trigger outside_laundry_rates_staff_scope
  before insert or update on outside_laundry_rates
  for each row execute function app.assert_staff_has_hotel('updated_by');

-- -----------------------------------------------------------------------------
-- The next number at a property (MEMORY 280: lpad cuts, so never lpad past 4)
-- -----------------------------------------------------------------------------
create or replace function app.next_laundry_sent_number(p_hotel uuid)
returns text language sql stable as $$
  select 'LS-' || case when length(n::text) < 4 then lpad(n::text, 4, '0') else n::text end
    from (select coalesce(max(substring(upper(btrim(number)) from '^LS-([0-9]{1,9})$')::bigint), 0) + 1 as n
            from laundry_sent_notes
           where hotel_id = p_hotel and upper(btrim(number)) ~ '^LS-[0-9]{1,9}$') s
$$;

create or replace function app.next_laundry_back_number(p_hotel uuid)
returns text language sql stable as $$
  select 'LB-' || case when length(n::text) < 4 then lpad(n::text, 4, '0') else n::text end
    from (select coalesce(max(substring(upper(btrim(number)) from '^LB-([0-9]{1,9})$')::bigint), 0) + 1 as n
            from laundry_back_notes
           where hotel_id = p_hotel and upper(btrim(number)) ~ '^LB-[0-9]{1,9}$') s
$$;

grant execute on function app.next_laundry_sent_number(uuid), app.next_laundry_back_number(uuid) to pms_app;

-- -----------------------------------------------------------------------------
-- Nothing comes back that was not sent, and nothing twice
-- -----------------------------------------------------------------------------
create or replace function app.laundry_back_line_fits()
returns trigger language plpgsql as $fn$
declare v_sent int; v_back int; v_note uuid; v_status text; v_line_note uuid;
begin
  -- Serialise two receipts of the same line (a lock, not FOR UPDATE: the
  -- application holds no update right on a sent line), then count.
  perform pg_advisory_xact_lock(hashtextextended(new.sent_line_id::text, 0));
  select quantity, note_id into v_sent, v_line_note from laundry_sent_lines where id = new.sent_line_id;
  select sent_note_id into v_note from laundry_back_notes where id = new.back_note_id;
  if v_note is distinct from v_line_note then
    raise exception 'That linen is not on the note this receipt is against.'
      using errcode = 'check_violation';
  end if;
  select status into v_status from laundry_sent_notes where id = v_note;
  if v_status = 'cancelled' then
    raise exception 'That note was cancelled, so nothing can come back against it.'
      using errcode = 'check_violation';
  end if;
  select coalesce(sum(quantity), 0) into v_back
    from laundry_back_lines where sent_line_id = new.sent_line_id;
  if v_back + new.quantity > v_sent then
    raise exception 'More has come back than was sent: % sent, % already back.', v_sent, v_back
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists laundry_back_lines_fit on laundry_back_lines;
create trigger laundry_back_lines_fit before insert on laundry_back_lines
  for each row execute function app.laundry_back_line_fits();

-- -----------------------------------------------------------------------------
-- A note with linen back cannot be cancelled; a cancelled one is never reopened
-- -----------------------------------------------------------------------------
create or replace function app.laundry_sent_note_may_change()
returns trigger language plpgsql as $fn$
begin
  if new.status is distinct from old.status then
    if old.status = 'cancelled' then
      raise exception 'A cancelled note stays cancelled.' using errcode = 'check_violation';
    end if;
    if exists (select 1 from laundry_back_notes where sent_note_id = new.id) then
      raise exception 'Some of this linen has come back, so the note cannot be cancelled.'
        using errcode = 'check_violation';
    end if;
  end if;
  if new.laundry_id is distinct from old.laundry_id or new.number is distinct from old.number then
    raise exception 'A note keeps its laundry and its number.' using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists laundry_sent_notes_may_change on laundry_sent_notes;
create trigger laundry_sent_notes_may_change before update on laundry_sent_notes
  for each row execute function app.laundry_sent_note_may_change();

-- -----------------------------------------------------------------------------
-- A receipt is billed once, and only by a bill of its own laundry
-- -----------------------------------------------------------------------------
create or replace function app.laundry_back_note_billing()
returns trigger language plpgsql as $fn$
declare v_laundry uuid; v_bill_laundry uuid;
begin
  if new.bill_id is not distinct from old.bill_id then
    if new.sent_note_id is distinct from old.sent_note_id or new.received_on is distinct from old.received_on then
      raise exception 'A receipt cannot be changed.' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if old.bill_id is not null then
    raise exception 'This receipt is already on a bill.' using errcode = 'check_violation';
  end if;
  select laundry_id into v_laundry from laundry_sent_notes where id = new.sent_note_id;
  select laundry_id into v_bill_laundry from laundry_bills where id = new.bill_id;
  if v_laundry is distinct from v_bill_laundry then
    raise exception 'That receipt is from another laundry than the bill.' using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists laundry_back_notes_billing on laundry_back_notes;
create trigger laundry_back_notes_billing before update on laundry_back_notes
  for each row execute function app.laundry_back_note_billing();

-- -----------------------------------------------------------------------------
-- A test hotel's classes and the full reset: the rates and laundries are setup,
-- the notes, receipts and bills are trading
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('laundry_sent_notes' in d) = 0 then
    if position($q$('laundry_dockets', 'trading')$q$ in d) = 0
       or position($q$('laundry_price_items', 'setup')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    d := replace(d, $q$('laundry_price_items', 'setup')$q$,
      $q$('laundry_price_items', 'setup'), ('outside_laundries', 'setup'), ('outside_laundry_rates', 'setup')$q$);
    d := replace(d, $q$('laundry_dockets', 'trading')$q$,
      $q$('laundry_dockets', 'trading'), ('laundry_sent_notes', 'trading'), ('laundry_sent_lines', 'trading'),
      ('laundry_back_notes', 'trading'), ('laundry_back_lines', 'trading'),
      ('laundry_bills', 'trading'), ('laundry_bill_lines', 'trading')$q$);
    execute d;
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"laundry_back_lines"' in d) = 0 then
    if position($q$["laundry_dockets",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["laundry_dockets",$q$,
      $q$["laundry_back_lines",        "hotel_id = $1"],
        ["laundry_bill_lines",        "hotel_id = $1"],
        ["laundry_back_notes",        "hotel_id = $1"],
        ["laundry_bills",             "hotel_id = $1"],
        ["laundry_sent_lines",        "hotel_id = $1"],
        ["laundry_sent_notes",        "hotel_id = $1"],
        ["laundry_dockets",$q$);
  end if;
end $$;
