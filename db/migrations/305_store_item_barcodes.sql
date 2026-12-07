-- =============================================================================
-- 305 · Barcodes on store items (the owner, 6 December 2026, release 39)
-- =============================================================================
-- A USB scanner types a code and Enter. Each store item may hold one or more
-- codes; Receive, Issue and the count pick the item by its code.
--
--   * UNIQUE WITHIN A HOTEL: one code names one item at a property. Another
--     property may use the same code for its own item.
--   * AS THE SCANNER GIVES IT: digits and letters, kept exactly (no case
--     folding, no padding). 1 to 64 characters.
--   * WHO ADDED IT AND WHEN, kept. A wrong code is taken off (delete); a code
--     is never edited into another one - take it off and add the right one.
--
-- The item's composite key (069) keeps a code at one property from pointing
-- at another's item (MEMORY 161). A test hotel copies the codes with its items
-- (212's classes: setup, as stock_levels). Re-runnable.
-- =============================================================================

create table if not exists stock_item_barcodes (
  id        uuid primary key default gen_random_uuid(),
  hotel_id  uuid not null references hotels(id) on delete cascade,
  item_id   uuid not null,
  code      text not null,
  added_by  uuid references staff(id),
  added_at  timestamptz not null default now(),

  constraint stock_item_barcodes_item_fk foreign key (hotel_id, item_id)
    references stock_items (hotel_id, id) on delete cascade,
  constraint stock_item_barcodes_code_sane check (code ~ '^[A-Za-z0-9]{1,64}$'),
  constraint stock_item_barcodes_unique unique (hotel_id, code)
);

comment on table stock_item_barcodes is
  'The codes a barcode scanner reads off a store item (305). One code, one item, '
  'per property.';

create index if not exists stock_item_barcodes_item on stock_item_barcodes (item_id);

drop trigger if exists stock_item_barcodes_staff_scope on stock_item_barcodes;
create trigger stock_item_barcodes_staff_scope
  before insert on stock_item_barcodes
  for each row execute function app.assert_staff_has_hotel('added_by');

alter table stock_item_barcodes enable row level security;
alter table stock_item_barcodes force  row level security;
drop policy if exists stock_item_barcodes_isolation on stock_item_barcodes;
create policy stock_item_barcodes_isolation on stock_item_barcodes
  for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );

grant select, insert, delete on stock_item_barcodes to pms_app;
revoke update on stock_item_barcodes from pms_app;

-- A test hotel copies them with the items (212's classes,
-- db/tests/modules/test-hotels.sql), as 299 adds invoice_prints.
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('stock_item_barcodes' in d) = 0 then
    if position($q$('stock_levels', 'setup')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('stock_levels', 'setup')$q$, $q$('stock_levels', 'setup'), ('stock_item_barcodes', 'setup')$q$);
  end if;
end $$;
