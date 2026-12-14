-- =============================================================================
-- Linen that is not coming back from an outside laundry: closed short
-- =============================================================================
-- 325 left a short item pending for ever. This lets a person say "these will
-- not come back": a row of its own, with how many, why, who and when. Nothing
-- is edited or deleted - the sent line, the receipts and the bill are as they
-- were, and what is still out is worked out as sent - back - closed short.
--
-- NOTHING MOVES STOCK, as in 325: linen at a laundry is not counted by the
-- store, so a loss there is not taken off any store's shelf.
--
-- THE RULES THIS FILE MAKES THE DATABASE'S
--   A REASON IS NEVER BLANK.
--   NOTHING IS CLOSED THAT IS NOT STILL OUT: back + closed short never passes
--     what was sent, from either side (325's receipt check now counts these).
--   A CANCELLED NOTE IS NOT CLOSED SHORT, and a note with linen closed short
--     cannot be cancelled.
--   WRITTEN ONCE: the application may read and add, never change or delete.
-- =============================================================================

create table if not exists laundry_short_lines (
  id            uuid primary key default gen_random_uuid(),
  hotel_id      uuid not null references hotels(id) on delete cascade,
  sent_line_id  uuid not null,
  quantity      integer not null,
  reason        text not null,
  created_by    uuid not null references staff(id),
  created_at    timestamptz not null default now(),
  foreign key (hotel_id, sent_line_id) references laundry_sent_lines (hotel_id, id),
  unique (hotel_id, id),
  constraint laundry_short_lines_quantity_sane check (quantity > 0),
  constraint laundry_short_lines_reason_present check (length(btrim(reason)) between 1 and 300)
);
create index if not exists laundry_short_lines_sent_idx on laundry_short_lines (sent_line_id);

alter table laundry_short_lines enable row level security;
alter table laundry_short_lines force row level security;
drop policy if exists hotel_isolation on laundry_short_lines;
create policy hotel_isolation on laundry_short_lines for all
  using ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
revoke all on laundry_short_lines from pms_app;
grant select, insert on laundry_short_lines to pms_app;

drop trigger if exists laundry_short_lines_staff_scope on laundry_short_lines;
create trigger laundry_short_lines_staff_scope before insert on laundry_short_lines
  for each row execute function app.assert_staff_has_hotel('created_by');

-- -----------------------------------------------------------------------------
-- What is still out on a sent line: sent - back - closed short
-- -----------------------------------------------------------------------------
create or replace function app.laundry_line_still_out(p_line uuid)
returns int language sql stable as $$
  select sl.quantity
         - coalesce((select sum(quantity) from laundry_back_lines  where sent_line_id = sl.id), 0)::int
         - coalesce((select sum(quantity) from laundry_short_lines where sent_line_id = sl.id), 0)::int
    from laundry_sent_lines sl where sl.id = p_line
$$;
grant execute on function app.laundry_line_still_out(uuid) to pms_app;

-- 325's receipt check, now counting what was closed short. Same lock, same words.
create or replace function app.laundry_back_line_fits()
returns trigger language plpgsql as $fn$
declare v_sent int; v_out int; v_note uuid; v_status text; v_line_note uuid;
begin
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
  v_out := app.laundry_line_still_out(new.sent_line_id);
  if new.quantity > v_out then
    raise exception 'More has come back than was sent: % sent, % still out.', v_sent, v_out
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

create or replace function app.laundry_short_line_fits()
returns trigger language plpgsql as $fn$
declare v_out int; v_status text;
begin
  -- The receipt check's own lock: a receipt and a closing of one line wait for each other.
  perform pg_advisory_xact_lock(hashtextextended(new.sent_line_id::text, 0));
  select n.status into v_status
    from laundry_sent_lines sl join laundry_sent_notes n on n.id = sl.note_id
   where sl.id = new.sent_line_id;
  if v_status = 'cancelled' then
    raise exception 'That note was cancelled, so nothing on it is closed short.'
      using errcode = 'check_violation';
  end if;
  v_out := app.laundry_line_still_out(new.sent_line_id);
  if new.quantity > v_out then
    raise exception 'Only % still out, so % cannot be closed short.', v_out, new.quantity
      using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

drop trigger if exists laundry_short_lines_fit on laundry_short_lines;
create trigger laundry_short_lines_fit before insert on laundry_short_lines
  for each row execute function app.laundry_short_line_fits();

-- 325's cancel check, now also refusing a note with linen closed short.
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
    if exists (select 1 from laundry_short_lines s join laundry_sent_lines sl on sl.id = s.sent_line_id
                where sl.note_id = new.id) then
      raise exception 'Some of this linen was closed short, so the note cannot be cancelled.'
        using errcode = 'check_violation';
    end if;
  end if;
  if new.laundry_id is distinct from old.laundry_id or new.number is distinct from old.number then
    raise exception 'A note keeps its laundry and its number.' using errcode = 'check_violation';
  end if;
  return new;
end $fn$;

-- -----------------------------------------------------------------------------
-- A test hotel's classes and the full reset: trading, cleared before its line
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('laundry_short_lines' in d) = 0 then
    if position($q$('laundry_back_lines', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('laundry_back_lines', 'trading')$q$,
      $q$('laundry_back_lines', 'trading'), ('laundry_short_lines', 'trading')$q$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"laundry_short_lines"' in d) = 0 then
    if position($q$["laundry_back_lines",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["laundry_back_lines",$q$,
      $q$["laundry_short_lines",       "hotel_id = $1"],
        ["laundry_back_lines",$q$);
  end if;
end $$;
