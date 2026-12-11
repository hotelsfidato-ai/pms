-- =============================================================================
-- 329 · A second price for Home delivery, picked by the area or the outlet
--       (release 44, lane POS2; pan-old-soft's rate cards, 01 item 4)
-- =============================================================================
-- The owner chose the Peshwa price as the dish's one price (6 December). A
-- second list is for Home delivery only, and existing dishes keep their one
-- price: nothing here changes a price already typed.
--
--   * pos_menu_items.delivery_price, pos_item_variations.delivery_price - the
--     dish's Home delivery price, typed on the Menu. Null is NONE: a dish rung
--     on the Home delivery list with no delivery price is REFUSED in words,
--     never rung at zero and never at its other price. A variation carries it
--     on the first type only, as its price and MRP (D27-192, D27-373); a later
--     type adds its own price on either list.
--   * pos_sections.price_list - which list an area's tables ring: 'standard'
--     (the default, so every area stays as it is) or 'home_delivery'.
--   * pos_outlets.price_list - the list of a bill on no table (a parcel, a
--     delivery taken on the phone): 'standard' by default.
--
-- The price is COPIED onto the line when it is rung (028), so changing a list
-- never re-prices a bill already open or paid.
--
-- Re-runnable.
-- =============================================================================

alter table pos_menu_items add column if not exists delivery_price numeric(12,2);
alter table pos_menu_items drop constraint if exists pos_menu_items_delivery_price_sane;
alter table pos_menu_items add constraint pos_menu_items_delivery_price_sane
  check (delivery_price is null or delivery_price > 0);
comment on column pos_menu_items.delivery_price is
  'The dish''s Home delivery price (329). Null: none - refused on the Home delivery list, never zero.';

alter table pos_item_variations add column if not exists delivery_price numeric(12,2);
alter table pos_item_variations drop constraint if exists pos_item_variations_delivery_price_sane;
alter table pos_item_variations add constraint pos_item_variations_delivery_price_sane
  check (delivery_price is null or (delivery_price > 0 and type_no = 1));
comment on column pos_item_variations.delivery_price is
  'A first-type choice''s Home delivery price (329). Null: none - refused on that list.';

alter table pos_sections add column if not exists price_list text not null default 'standard';
alter table pos_sections drop constraint if exists pos_sections_price_list_known;
alter table pos_sections add constraint pos_sections_price_list_known
  check (price_list in ('standard', 'home_delivery'));
comment on column pos_sections.price_list is
  'Which price its tables ring (329): standard, or home_delivery.';

alter table pos_outlets add column if not exists price_list text not null default 'standard';
alter table pos_outlets drop constraint if exists pos_outlets_price_list_known;
alter table pos_outlets add constraint pos_outlets_price_list_known
  check (price_list in ('standard', 'home_delivery'));
comment on column pos_outlets.price_list is
  'Which price a bill on no table rings - a parcel, a delivery (329): standard, or home_delivery.';
