-- =============================================================================
-- 299 · Each print of a tax invoice or credit note, recorded
--       (the owner, 6 December 2026, release 38)
-- =============================================================================
-- Release 38 printed no copy line on a tax invoice's first print and
-- "Duplicate" on every later one - but nothing recorded a print, so "first"
-- was assumed to be check-out's automatic print. A hotel that issues from
-- Invoices, and every credit note, printed its first copy "Duplicate".
--
-- invoice_prints: one row per print (one press of Print, however many copies),
-- of one invoice or credit note (both are `invoices` rows, so each is counted
-- on its own). `first` is true on exactly one row per invoice - the unique
-- index below - so two desks printing at the same moment cannot both get the
-- unmarked copy: the second insert of a first waits for the first and then
-- does nothing, and the API records it as a later print (finance/invoices.ts,
-- POST .../printed). The e-mailed PDF is not a print and is not recorded.
--
-- Append-only by privilege: the app may read and insert, never change or
-- delete. An invoice is never deleted (025); a test hotel's Reset and the
-- owner's full reset delete its invoices, and its prints go with them by
-- cascade. Re-runnable.
-- =============================================================================

create table if not exists invoice_prints (
  id         uuid primary key default gen_random_uuid(),
  hotel_id   uuid not null references hotels(id) on delete cascade,
  invoice_id uuid not null references invoices(id) on delete cascade,
  first      boolean not null,
  printed_at timestamptz not null default now(),
  printed_by uuid not null references staff(id)
);

comment on table invoice_prints is
  'Each print of a tax invoice or credit note (the owner, 6 December 2026, 299). '
  'The first print has no copy line; every later one says Duplicate. Never '
  'changed or deleted by the app.';

create unique index if not exists invoice_prints_one_first on invoice_prints (invoice_id) where first;
create index if not exists invoice_prints_hotel_idx on invoice_prints (hotel_id, printed_at);

alter table invoice_prints enable row level security;
alter table invoice_prints force  row level security;
drop policy if exists hotel_isolation on invoice_prints;
create policy hotel_isolation on invoice_prints for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
-- 010's default privileges grant update and delete on every new table: revoke
-- them all, then give back only these two (MEMORY.md defect 21).
revoke all on invoice_prints from pms_app;
grant select, insert on invoice_prints to pms_app;

drop trigger if exists invoice_prints_audit on invoice_prints;
create trigger invoice_prints_audit after insert or update or delete on invoice_prints
  for each row execute function app.write_audit();

-- A test hotel's prints are its trade: its Reset clears them (212's classes,
-- db/tests/modules/test-hotels.sql), as 295 adds shift_notes.
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('invoice_prints' in d) = 0 then
    if position($q$('waitlist', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('waitlist', 'trading')$q$, $q$('waitlist', 'trading'), ('invoice_prints', 'trading')$q$);
  end if;
end $$;
