-- =============================================================================
-- 297 · A hotel's data from Excel, with a standard template per kind
--       (the owner, 5 December 2026)
-- =============================================================================
-- The owner fills a standard template (Settings, Import data) and uploads it.
-- What the templates carry that the tables could not hold yet:
--
--   stock_items     an item code (unique per hotel when given), a
--                   sub-category, the HSN, its GST %, a default cost and its
--                   usual supplier. A blank cost stays NULL: no default prices,
--                   a missing figure is a dash, never 0. The cost a delivery
--                   carries still lives on the receipt; this is what the item
--                   is usually bought at, as the owner's sheet says it.
--   stock_levels    a par level per store, beside the warning level (D25-12).
--   imported_stays  the old system's amount, nights and status for a past
--                   stay. HISTORY ONLY, as 274 says of the whole table: never
--                   a folio, an invoice, revenue, tax or a night-audit day.
-- =============================================================================

alter table stock_items
  add column if not exists code          text,
  add column if not exists sub_category  text,
  add column if not exists hsn           text,
  add column if not exists gst_rate      numeric(5,2),
  add column if not exists default_cost  numeric(12,2),
  add column if not exists supplier_id   uuid;

alter table stock_items drop constraint if exists stock_items_code_shape;
alter table stock_items add constraint stock_items_code_shape
  check (code is null or length(btrim(code)) between 1 and 30);
alter table stock_items drop constraint if exists stock_items_hsn_shape;
alter table stock_items add constraint stock_items_hsn_shape
  check (hsn is null or hsn ~ '^[0-9]{4,8}$');
alter table stock_items drop constraint if exists stock_items_gst_sane;
alter table stock_items add constraint stock_items_gst_sane
  check (gst_rate is null or gst_rate between 0 and 100);
-- 0 is not a cost (X-1, D27-120): blank is "not known".
alter table stock_items drop constraint if exists stock_items_default_cost_sane;
alter table stock_items add constraint stock_items_default_cost_sane
  check (default_cost is null or default_cost > 0);

create unique index if not exists stock_items_code_unique
  on stock_items (hotel_id, lower(btrim(code))) where code is not null;

-- The supplier is this hotel's: the same composite key 069 gives a movement
-- (MEMORY 161). Added only if absent - a replay must not drop what depends on it.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'suppliers_hotel_id_id_key' and conrelid = 'suppliers'::regclass) then
    alter table suppliers add constraint suppliers_hotel_id_id_key unique (hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'stock_items_supplier_fk' and conrelid = 'stock_items'::regclass) then
    alter table stock_items add constraint stock_items_supplier_fk
      foreign key (hotel_id, supplier_id) references suppliers (hotel_id, id);
  end if;
end $$;

comment on column stock_items.code is 'The hotel''s own item code. Unique per hotel when given (297).';
comment on column stock_items.default_cost is
  'What it is usually bought at, from the owner''s sheet (297). NULL is not known - a dash. '
  'The cost of what is on the shelf is still the receipts''.';

alter table stock_levels
  add column if not exists par_level numeric(12,3);
alter table stock_levels drop constraint if exists stock_levels_par_sane;
alter table stock_levels add constraint stock_levels_par_sane
  check (par_level is null or par_level >= 0);
comment on column stock_levels.par_level is
  'What the store should hold when full (297). NULL is none set - a dash.';

alter table imported_stays
  add column if not exists amount numeric(12,2),
  add column if not exists nights int,
  add column if not exists status text;
alter table imported_stays drop constraint if exists imported_stays_amount_sane;
alter table imported_stays add constraint imported_stays_amount_sane
  check (amount is null or amount > 0);
alter table imported_stays drop constraint if exists imported_stays_nights_sane;
alter table imported_stays add constraint imported_stays_nights_sane
  check (nights is null or nights between 0 and 365);
alter table imported_stays drop constraint if exists imported_stays_status_shape;
alter table imported_stays add constraint imported_stays_status_shape
  check (status is null or length(status) <= 40);
comment on column imported_stays.amount is
  'What the old system says the stay came to (297). A record only: never revenue, tax or a folio.';
