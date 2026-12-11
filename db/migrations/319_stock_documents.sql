-- =============================================================================
-- 319 · The store's documents: a supplier bill, a note, a return, an ask
--       (release 43, lane STORE; the owner, 11 December 2026: "start the
--       inventory set"; FLOWS-20 items 14-20)
-- =============================================================================
-- HotelMate keeps a store's paperwork as documents: one supplier bill with many
-- lines, one numbered issue, move or waste note, a purchase return against the
-- bill, a requisition. Fidato kept single movements. This gives the movements a
-- document to belong to; the movements stay THE ledger.
--
--   * stock_documents: one row per document. `kind` bill, issue, transfer,
--     waste, return or ask. A NUMBER per hotel, per kind, per financial year
--     (April to March): IS-2627-0001 (app.next_stock_document_no). Never
--     edited: a bill or note is undone whole (cancelled_*, once), and an ask
--     is closed the same way.
--   * stock_document_lines: the lines a bill, a return and an ask carry beyond
--     a movement: a bill's free quantity, rate, discount, GST % and HSN, its
--     expense lines (not stock); a return line's bill line; an ask's quantity.
--     Written once.
--   * stock_movements.document_id: the document a movement is a line of. Filled
--     by a trigger from the transaction's `app.stock_document` setting, so
--     app.transfer_stock and app.reverse_stock_movement, which write their own
--     rows, need no change.
--   * supplier_bills.stock_document_id: a supplier bill on credit (D27-370), its
--     third source beside an order and a bar bill.
--   * supplier_credit_notes.stock_document_id: the return that made it.
--
-- Composite keys to the hotel from the start (MEMORY 161). Added only if absent.
-- Re-runnable.
-- =============================================================================

create table if not exists stock_documents (
  id                  uuid primary key default gen_random_uuid(),
  hotel_id            uuid not null references hotels(id) on delete cascade,
  kind                text not null check (kind in ('bill', 'issue', 'transfer', 'waste', 'return', 'ask')),
  number              text not null check (length(number) between 4 and 30),
  business_date       date not null,
  -- A note's store (issue and waste: from; move: from); an ask: the store asked.
  store_id            uuid references locations(id),
  -- A move: to. An ask from a store: the asking store.
  to_store_id         uuid references locations(id),
  outlet_id           uuid references pos_outlets(id),
  department          text check (department is null or length(btrim(department)) between 1 and 60),
  -- A bill and a return: the supplier, picked from the list, and its name then.
  supplier_id         uuid references suppliers(id),
  supplier            text check (supplier is null or length(btrim(supplier)) between 1 and 120),
  bill_no             text check (bill_no is null or length(btrim(bill_no)) between 1 and 60),
  bill_date           date,
  payment             text check (payment is null or payment in ('cash', 'credit')),
  due_on              date,
  purchase_request_id uuid references purchase_requests(id),
  -- A return: its bill. An issue or a move made for an ask: the ask.
  against_id          uuid,
  freight             numeric(12,2) check (freight is null or freight >= 0),
  packing             numeric(12,2) check (packing is null or packing >= 0),
  round_off           numeric(12,2) check (round_off is null or abs(round_off) < 100),
  tds                 numeric(12,2) check (tds is null or tds >= 0),
  -- A bill: as printed. A return: what it takes back, GST in.
  total               numeric(12,2) check (total is null or total >= 0),
  gst_claimable       boolean,
  credit_note_no      text check (credit_note_no is null or length(btrim(credit_note_no)) between 1 and 60),
  credit_note_date    date,
  note                text check (note is null or length(btrim(note)) between 1 and 300),
  created_by          uuid not null references staff(id),
  created_at          timestamptz not null default now(),
  cancelled_at        timestamptz,
  cancelled_by        uuid references staff(id),
  cancel_reason       text check (cancel_reason is null or length(btrim(cancel_reason)) between 1 and 300),
  constraint stock_documents_hotel_id_id_key unique (hotel_id, id),
  constraint stock_documents_number_unique unique (hotel_id, number),
  constraint stock_documents_cancelled_whole
    check (num_nulls(cancelled_at, cancelled_by, cancel_reason) in (0, 3)),
  constraint stock_documents_bill_facts
    check (kind not in ('bill', 'return')
           or (supplier_id is not null and supplier is not null and total is not null)),
  constraint stock_documents_bill_paid
    check (kind <> 'bill' or (bill_no is not null and bill_date is not null and payment is not null
                              and (payment = 'cash') = (due_on is null))),
  constraint stock_documents_return_against
    check (kind <> 'return' or (against_id is not null and credit_note_no is not null)),
  constraint stock_documents_move_two_stores
    check (kind <> 'transfer' or (store_id is not null and to_store_id is not null and store_id <> to_store_id)),
  constraint stock_documents_ask_from
    check (kind <> 'ask' or (store_id is not null and num_nonnulls(to_store_id, department) = 1))
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_against_fk') then
    alter table stock_documents add constraint stock_documents_against_fk
      foreign key (hotel_id, against_id) references stock_documents (hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stock_documents_supplier_fk') then
    alter table stock_documents add constraint stock_documents_supplier_fk
      foreign key (hotel_id, supplier_id) references suppliers (hotel_id, id);
  end if;
end $$;

create index if not exists stock_documents_day on stock_documents (hotel_id, business_date);
create index if not exists stock_documents_against on stock_documents (against_id) where against_id is not null;

comment on table stock_documents is
  'A store document (319): a supplier bill, an issue, move or waste note, a return to the supplier, an ask. '
  'Numbered per hotel, kind and financial year. Never edited; undone or closed whole (cancelled_*).';

create table if not exists stock_document_lines (
  id              uuid primary key default gen_random_uuid(),
  hotel_id        uuid not null references hotels(id) on delete cascade,
  document_id     uuid not null,
  line_no         int not null check (line_no between 1 and 500),
  -- A stock line names an item; an expense line (a bill's, not stock) a description.
  item_id         uuid,
  description     text check (description is null or length(btrim(description)) between 1 and 120),
  store_id        uuid references locations(id),
  quantity        numeric(12,3) check (quantity is null or quantity > 0),
  free_quantity   numeric(12,3) not null default 0 check (free_quantity >= 0),
  rate            numeric(12,2) check (rate is null or rate >= 0),
  discount        numeric(12,2) not null default 0 check (discount >= 0),
  gst_rate        numeric(5,2) check (gst_rate is null or gst_rate between 0 and 100),
  hsn             text check (hsn is null or hsn ~ '^[0-9]{4,8}$'),
  taxable         numeric(12,2) check (taxable is null or taxable >= 0),
  gst             numeric(12,2) check (gst is null or gst >= 0),
  movement_id     bigint references stock_movements(id),
  against_line_id uuid references stock_document_lines(id),
  constraint stock_document_lines_doc_fk foreign key (hotel_id, document_id)
    references stock_documents (hotel_id, id),
  constraint stock_document_lines_item_fk foreign key (hotel_id, item_id)
    references stock_items (hotel_id, id),
  constraint stock_document_lines_one_thing check (num_nonnulls(item_id, description) = 1),
  constraint stock_document_lines_item_counted check ((item_id is null) = (quantity is null)),
  unique (document_id, line_no)
);
create index if not exists stock_document_lines_doc on stock_document_lines (document_id);
create index if not exists stock_document_lines_against on stock_document_lines (against_line_id)
  where against_line_id is not null;

comment on table stock_document_lines is
  'A bill''s, a return''s or an ask''s lines (319): what a movement does not carry. Written once.';

-- ── The movements: the document each is a line of ───────────────────────────
alter table stock_movements add column if not exists document_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_movements_document_fk') then
    alter table stock_movements add constraint stock_movements_document_fk
      foreign key (hotel_id, document_id) references stock_documents (hotel_id, id);
  end if;
end $$;
create index if not exists stock_movements_document on stock_movements (document_id) where document_id is not null;
comment on column stock_movements.document_id is
  'The store document this movement is a line of (319); null for a single movement.';

-- Filled from the transaction's setting: whoever writes a document's lines sets
-- app.stock_document first (set_config(..., true)), and every row written until
-- it is cleared - a move's two halves, an undo's rows - belongs to it.
create or replace function app.stock_movement_document()
returns trigger
language plpgsql
as $$
begin
  if new.document_id is null then
    new.document_id := nullif(current_setting('app.stock_document', true), '')::uuid;
  end if;
  return new;
end $$;
drop trigger if exists stock_movements_document on stock_movements;
create trigger stock_movements_document before insert on stock_movements
  for each row execute function app.stock_movement_document();

-- ── A document's number ─────────────────────────────────────────────────────
-- <prefix>-<financial year>-<number>, e.g. IS-2627-0001: an issue note of
-- 2026-27. The year is April to March (the Income-tax Act's previous year, as
-- GST returns are filed). Serialised per hotel until the transaction ends, so
-- the caller inserts the document in the same transaction (116's rule).
create or replace function app.next_stock_document_no(p_hotel uuid, p_kind text, p_day date)
returns text
language plpgsql
as $fn$
declare
  v_prefix text := case p_kind when 'bill' then 'PB' when 'issue' then 'IS' when 'transfer' then 'MV'
                               when 'waste' then 'WS' when 'return' then 'DN' when 'ask' then 'RQ' end;
  v_from int := extract(year from p_day)::int - case when extract(month from p_day) < 4 then 1 else 0 end;
  v_year text := lpad((v_from % 100)::text, 2, '0') || lpad(((v_from + 1) % 100)::text, 2, '0');
  v_next bigint;
begin
  if v_prefix is null then
    raise exception 'Unknown store document kind %', p_kind;
  end if;
  perform pg_advisory_xact_lock(hashtext('stock_document_no:' || p_hotel::text));
  select coalesce(max(substring(number from '[0-9]+$')::bigint), 0) + 1 into v_next
    from stock_documents
   where hotel_id = p_hotel and number like v_prefix || '-' || v_year || '-%';
  return v_prefix || '-' || v_year || '-' || lpad(v_next::text, 4, '0');
end $fn$;
grant execute on function app.next_stock_document_no(uuid, text, date) to pms_app;

-- ── Undone or closed once, never edited ─────────────────────────────────────
create or replace function app.stock_document_cancelled_once()
returns trigger
language plpgsql
as $$
begin
  if old.cancelled_at is not null then
    raise exception 'This document was already undone or closed.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists stock_documents_cancelled_once on stock_documents;
create trigger stock_documents_cancelled_once before update on stock_documents
  for each row execute function app.stock_document_cancelled_once();

drop trigger if exists stock_documents_staff_scope on stock_documents;
create trigger stock_documents_staff_scope before insert on stock_documents
  for each row execute function app.assert_staff_has_hotel('created_by');

alter table stock_documents enable row level security;
alter table stock_documents force row level security;
drop policy if exists hotel_isolation on stock_documents;
create policy hotel_isolation on stock_documents
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
alter table stock_document_lines enable row level security;
alter table stock_document_lines force row level security;
drop policy if exists hotel_isolation on stock_document_lines;
create policy hotel_isolation on stock_document_lines
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));

revoke all on stock_documents from pms_app;
grant select, insert on stock_documents to pms_app;
grant update (cancelled_at, cancelled_by, cancel_reason) on stock_documents to pms_app;
revoke all on stock_document_lines from pms_app;
grant select, insert on stock_document_lines to pms_app;

-- ── A supplier bill on credit from a bill document (D27-370's third source) ──
alter table supplier_bills add column if not exists stock_document_id uuid references stock_documents(id);
do $$
begin
  if position('stock_document_id' in coalesce((select pg_get_constraintdef(oid) from pg_constraint
                                                where conname = 'supplier_bills_one_source'), '')) = 0 then
    alter table supplier_bills drop constraint if exists supplier_bills_one_source;
    alter table supplier_bills add constraint supplier_bills_one_source
      check (num_nonnulls(purchase_request_id, bar_purchase_id, stock_document_id) = 1);
  end if;
end $$;
create unique index if not exists supplier_bills_first_per_stock_document
  on supplier_bills (stock_document_id) where replaces_id is null;

alter table supplier_credit_notes add column if not exists stock_document_id uuid references stock_documents(id);
comment on column supplier_credit_notes.stock_document_id is
  'The return to the supplier that made this credit note (319).';

-- ── A test hotel's classes: trading, as the supplier bills ──────────────────
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('stock_documents' in d) = 0 then
    if position($q$('stock_movements', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('stock_movements', 'trading')$q$,
      $q$('stock_movements', 'trading'), ('stock_documents', 'trading'), ('stock_document_lines', 'trading')$q$);
  end if;
end $$;

-- ── The owner's reset: lines before the movements, documents after the bills ─
do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"stock_documents"' in d) = 0 then
    if position($q$["stock_count_lines",$q$ in d) = 0
       or position($q$["stock_movements",           "hotel_id = $1"],$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    d := replace(d, $q$["stock_count_lines",$q$,
      $q$["stock_document_lines",      "hotel_id = $1"],
        ["stock_count_lines",$q$);
    d := replace(d, $q$["stock_movements",           "hotel_id = $1"],$q$,
      $q$["stock_movements",           "hotel_id = $1"],
        ["stock_documents",           "hotel_id = $1"],$q$);
    execute d;
  end if;
end $$;
