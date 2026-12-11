-- 331: an undone store document may still let its stay go (release 44, the master's fix).
--
-- 326 links an amenity issue to the stay (stock_documents.reservation_id, on delete set null),
-- and the owner's reset deletes bookings before the store's documents (250's order). The set
-- null is an UPDATE on stock_documents, and 319's trigger refuses every update to a document
-- already undone, so a reset of a hotel with an undone amenity issue on a stay stopped
-- part-way, with the append-only guards lifted. Now an undone document refuses any change
-- except its stay link going to null. Nothing else about it can change.

create or replace function app.stock_document_cancelled_once()
returns trigger
language plpgsql
as $$
begin
  if old.cancelled_at is not null
     and (to_jsonb(new) - 'reservation_id') is distinct from (to_jsonb(old) - 'reservation_id') then
    raise exception 'This document was already undone or closed.' using errcode = 'check_violation';
  end if;
  if old.cancelled_at is not null and new.reservation_id is not null
     and new.reservation_id is distinct from old.reservation_id then
    raise exception 'This document was already undone or closed.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
