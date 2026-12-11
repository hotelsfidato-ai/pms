-- =============================================================================
-- 327 · A recipe line taken only when the dish goes as a parcel
--       (release 44, lane STORE2; the master's decision 3; HotelMate's
--       "Only for parcel" on a dish's ingredients)
-- =============================================================================
-- A box, a lid, a carry bag: on the dish's recipe (251), marked parcel_only.
-- When a line is sent (the KOT), 251's trigger takes such a line only if the
-- bill is a parcel or a delivery (pos_orders.order_type 'takeaway' or
-- 'delivery'); dine-in and room service do not take it.
--
-- 251's trigger is patched in place (pg_get_functiondef + replace, as 262-264
-- do), never redefined from an older copy. Its struck-after-the-KOT half reads
-- the movements already written, so it needs no change.
-- Re-runnable.
-- =============================================================================

alter table recipe_lines add column if not exists parcel_only boolean not null default false;
comment on column recipe_lines.parcel_only is
  'Taken only when the bill is a parcel or a delivery (327): a box, a lid, a bag. Dine-in and room service do not.';

do $$
declare
  d text := pg_get_functiondef('app.pos_line_takes_from_kitchen()'::regprocedure);
  -- The bill is a parcel or a delivery.
  parcel text := $q$(not r.parcel_only or exists (select 1 from pos_orders po where po.id = new.order_id and po.order_type in ('takeaway', 'delivery')))$q$;
  own text := $q$select r.stock_item_id, r.quantity from recipe_lines r
         where r.hotel_id = new.hotel_id$q$;
  folded text := $q$join recipe_lines r on r.hotel_id = new.hotel_id and r.numbered_addon_id::text = a ->> 'id'$q$;
begin
  if position('parcel_only' in d) = 0 then
    if position(own in d) = 0 or position(folded in d) = 0 then
      raise exception 'pos_line_takes_from_kitchen has changed: patch it by hand';
    end if;
    d := replace(d, own, own || ' and ' || parcel);
    d := replace(d, folded, folded || ' and ' || parcel);
    execute d;
  end if;
end $$;
