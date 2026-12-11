-- =============================================================================
-- 326 · Room amenities given on a stay, and preparations with a yield
--       (release 44, lane STORE2; the owner, 11 December 2026: "build all
--       based on your recommendations"; the master's decisions 1 and 2)
-- =============================================================================
-- Two more kinds of store document (319), so they are numbered, printed and
-- undone whole the way a note is:
--
--   * `amenity` (AM-2627-0001): soap, shampoo, water given free to a room,
--     issued from a store. It names the room and the stay checked in there,
--     so the stay's record and a report by room, item and date read it. Each
--     line is an ISSUE (department "Room amenities"). Never charged: a priced
--     minibar item is charged on the Minibar, which is unchanged.
--   * `prep` (PR-2627-0001): a preparation. Items go out of a store (each an
--     ISSUE, department "Preparation") and N units of the prepared item come
--     into a store as a RECEIPT priced at what went in divided by the yield
--     (made_quantity). That price feeds the running average like a delivery's,
--     so a recipe line naming the prepared item costs it. An input nobody
--     priced makes the receipt unpriced (a dash), never zero.
--
-- No new kind of movement: 180 rewrites that list on every replay (MEMORY 284).
-- Composite keys to the hotel (MEMORY 161). Re-runnable.
-- =============================================================================

alter table stock_documents drop constraint if exists stock_documents_kind_check;
alter table stock_documents add constraint stock_documents_kind_check
  check (kind in ('bill', 'issue', 'transfer', 'waste', 'return', 'ask', 'amenity', 'prep'));

alter table stock_documents add column if not exists room_id        uuid;
alter table stock_documents add column if not exists reservation_id uuid;
alter table stock_documents add column if not exists made_item_id   uuid;
alter table stock_documents add column if not exists made_quantity  numeric(12,3);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_room_fk') then
    alter table stock_documents add constraint stock_documents_room_fk
      foreign key (hotel_id, room_id) references rooms (hotel_id, id);
  end if;
  -- The owner's reset deletes the bookings before the store's documents
  -- (250's order): the stay is let go, the document goes a few steps later.
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_stay_fk') then
    alter table stock_documents add constraint stock_documents_stay_fk
      foreign key (hotel_id, reservation_id) references reservations (hotel_id, id)
      on delete set null (reservation_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_made_item_fk') then
    alter table stock_documents add constraint stock_documents_made_item_fk
      foreign key (hotel_id, made_item_id) references stock_items (hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_amenity_facts') then
    alter table stock_documents add constraint stock_documents_amenity_facts
      check ((kind = 'amenity') = (room_id is not null)
             and (reservation_id is null or kind = 'amenity')
             and (kind <> 'amenity' or store_id is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_prep_facts') then
    alter table stock_documents add constraint stock_documents_prep_facts
      check ((kind = 'prep') = (made_item_id is not null)
             and (kind = 'prep') = (made_quantity is not null)
             and (made_quantity is null or made_quantity > 0)
             and (kind <> 'prep' or (store_id is not null and to_store_id is not null)));
  end if;
end $$;

create index if not exists stock_documents_room on stock_documents (room_id, business_date) where room_id is not null;
create index if not exists stock_documents_stay on stock_documents (reservation_id) where reservation_id is not null;

comment on column stock_documents.room_id is 'An amenity issue''s room (326).';
comment on column stock_documents.reservation_id is
  'An amenity issue''s stay: the one checked in to the room when it was given (326).';
comment on column stock_documents.made_item_id is 'A preparation''s prepared item (326).';
comment on column stock_documents.made_quantity is
  'A preparation''s yield: how many units of the prepared item it made (326).';

-- ── The numbers: AM and PR beside 319's six ─────────────────────────────────
do $$
declare d text := pg_get_functiondef('app.next_stock_document_no(uuid, text, date)'::regprocedure);
begin
  if position($q$'amenity'$q$ in d) = 0 then
    if position($q$when 'ask' then 'RQ' end$q$ in d) = 0 then
      raise exception 'next_stock_document_no has changed: patch it by hand';
    end if;
    execute replace(d, $q$when 'ask' then 'RQ' end$q$,
      $q$when 'ask' then 'RQ' when 'amenity' then 'AM' when 'prep' then 'PR' end$q$);
  end if;
end $$;
