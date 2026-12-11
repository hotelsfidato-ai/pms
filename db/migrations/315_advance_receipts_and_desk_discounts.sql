-- =============================================================================
-- 315 · Advance receipts, numbered; a discount at check-out by the desk
--       (release 42, lane FIN, items 1 and 2; Hill Top's cut-over, the owner,
--       11 December 2026: "go with your recommendations")
-- =============================================================================
-- 1 · ADVANCE RECEIPTS. Money taken on a booking or a guest in house (any way
--     but "Bill to company", which is no money) gets a receipt number from its
--     own series, per hotel per financial year: ADV/5EL/2026-27/0001. One
--     payment taken in several ways (280, payments.receipt_id) is ONE receipt.
--     The receipt is a plain receipt of money: no tax is worked out on it.
--     Whether a GST receipt voucher (CGST Rules, rule 50) is needed for an
--     advance on a room is the CA's question; nothing here pretends to be one.
--     app.issue_advance_receipt(posting) gives the number (or the one already
--     given: a repeat press, or a second line of the same payment) and is
--     called by finance's payment route after the payment is written.
--
-- 2 · A DISCOUNT AT CHECK-OUT, BY THE DESK. A reason list and a cap per hotel
--     (hotels.discount_reasons, hotels.desk_discount_cap: 10, the fixed cap the
--     desk had, app.pos_freehand_discount_cap). Up to the cap the desk gives it
--     with a reason; above it, a request to the GM through the approvals the
--     front desk already uses (kind 'stay_request', subject 'bill_discounts').
--     It posts as discount lines on the room charges, one per bill and rate,
--     before any tax invoice - never after one (finance's route refuses).
--     bill_discounts is the record of each: given, waiting, approved, refused.
--
-- Re-runnable.
-- =============================================================================


-- ── 1 · Advance receipts ────────────────────────────────────────────────────

create table if not exists advance_receipt_series (
  hotel_id    uuid not null references hotels(id) on delete cascade,
  fin_year    text not null,
  prefix      text not null,
  next_number bigint not null default 1 check (next_number >= 1),
  primary key (hotel_id, fin_year)
);
-- As vat_bill_series (135): the definer function below is the only writer.
alter table advance_receipt_series enable row level security;
drop policy if exists advance_receipt_series_read on advance_receipt_series;
create policy advance_receipt_series_read on advance_receipt_series
  for select using (hotel_id in (select app.auth_hotel_ids()));
revoke insert, update, delete on advance_receipt_series from pms_app;
grant select on advance_receipt_series to pms_app;
drop trigger if exists advance_receipt_series_audit on advance_receipt_series;
create trigger advance_receipt_series_audit after insert or update or delete on advance_receipt_series
  for each row execute function app.write_audit();

create table if not exists advance_receipts (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id) on delete cascade,
  fin_year       text not null,
  number         text not null,
  reservation_id uuid not null references reservations(id) on delete cascade,
  -- The payment's first line (of several ways, the lowest). The ledger is
  -- never deleted (append-only); the cascade is for a hotel's own removal.
  posting_id     bigint not null unique references folio_postings(id) on delete cascade,
  issued_at      timestamptz not null default now(),
  issued_by      uuid references staff(id),
  unique (hotel_id, number)
);
-- A database built before the cascades were written gets them (re-runnable).
alter table advance_receipts drop constraint if exists advance_receipts_posting_id_fkey;
alter table advance_receipts add constraint advance_receipts_posting_id_fkey
  foreign key (posting_id) references folio_postings(id) on delete cascade;
alter table advance_receipts drop constraint if exists advance_receipts_reservation_id_fkey;
alter table advance_receipts add constraint advance_receipts_reservation_id_fkey
  foreign key (reservation_id) references reservations(id) on delete cascade;
comment on table advance_receipts is
  'R42 FIN-1: a numbered receipt for money taken on a booking or a stay before check-out. Written once.';

alter table advance_receipts enable row level security;
alter table advance_receipts force row level security;
drop policy if exists hotel_isolation on advance_receipts;
create policy hotel_isolation on advance_receipts
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
revoke all on advance_receipts from pms_app;
grant select on advance_receipts to pms_app;
drop trigger if exists advance_receipts_audit on advance_receipts;
create trigger advance_receipts_audit after insert or update or delete on advance_receipts
  for each row execute function app.write_audit();

create or replace function app.next_advance_receipt_number(p_hotel_id uuid, p_fin_year text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_prefix text; v_num bigint;
begin
  insert into advance_receipt_series (hotel_id, fin_year, prefix)
  select id, p_fin_year, 'ADV/' || code from hotels where id = p_hotel_id
  on conflict (hotel_id, fin_year) do nothing;

  update advance_receipt_series
     set next_number = next_number + 1
   where hotel_id = p_hotel_id and fin_year = p_fin_year
  returning prefix, next_number - 1 into v_prefix, v_num;
  if v_num is null then raise exception 'No such hotel %', p_hotel_id; end if;

  return v_prefix || '/' || p_fin_year || '/'
      || lpad(v_num::text, greatest(4, length(v_num::text)), '0');
end
$$;
revoke all on function app.next_advance_receipt_number(uuid, text) from public;

-- The receipt for a payment line: its number, issued now if it has none.
-- Null when the line is not an advance: not a standing payment, only "Bill to
-- company", not on a booking's bill, or the stay is checked out, cancelled,
-- void or a no-show. Only for a hotel of the caller's.
create or replace function app.issue_advance_receipt(p_posting bigint)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v record; v_first bigint; v_num text; v_year text;
begin
  select fp.hotel_id, f.reservation_id, r.status, p.receipt_id
    into v
    from folio_postings fp
    join payments p on p.posting_id = fp.id
    join folios f on f.id = fp.folio_id
    join reservations r on r.id = f.reservation_id
   where fp.id = p_posting and fp.category = 'payment' and fp.amount < 0
     and fp.reverses_id is null
     and fp.hotel_id in (select app.auth_hotel_ids());
  if v.hotel_id is null or v.status not in ('tentative', 'confirmed', 'checked_in') then
    return null;
  end if;
  select min(p2.posting_id) into v_first
    from payments p2
   where p2.posting_id = p_posting or (v.receipt_id is not null and p2.receipt_id = v.receipt_id);
  if not exists (select 1 from payments p2
                  where (p2.posting_id = p_posting or (v.receipt_id is not null and p2.receipt_id = v.receipt_id))
                    and p2.method <> 'city_ledger') then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('advance-receipt:' || v_first::text, 0));
  select number into v_num from advance_receipts where posting_id = v_first;
  if v_num is not null then return v_num; end if;

  v_year := app.current_fin_year(v.hotel_id);
  v_num := app.next_advance_receipt_number(v.hotel_id, v_year);
  insert into advance_receipts (hotel_id, fin_year, number, reservation_id, posting_id, issued_by)
  values (v.hotel_id, v_year, v_num, v.reservation_id, v_first, app.current_user_id());
  return v_num;
end
$$;
revoke all on function app.issue_advance_receipt(bigint) from public;
grant execute on function app.issue_advance_receipt(bigint) to pms_app;


-- ── 2 · A discount at check-out, by the desk ────────────────────────────────

alter table hotels add column if not exists desk_discount_cap numeric(5,2) not null default 10;
alter table hotels add column if not exists discount_reasons text[] not null
  default array['Regular guest', 'Complaint', 'Management approved', 'Corporate'];
alter table hotels drop constraint if exists hotels_desk_discount_cap_range;
alter table hotels add constraint hotels_desk_discount_cap_range
  check (desk_discount_cap > 0 and desk_discount_cap <= 100);
comment on column hotels.desk_discount_cap is
  'R42 FIN-2: the % of the room charges the desk may take off at check-out with a reason; above it, the GM approves.';
comment on column hotels.discount_reasons is
  'R42 FIN-2: the reasons a discount at check-out is given for, kept per hotel.';

create table if not exists bill_discounts (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id) on delete cascade,
  reservation_id uuid not null references reservations(id) on delete cascade,
  percent        numeric(5,2) not null check (percent > 0 and percent <= 100),
  reason         text not null check (length(btrim(reason)) between 1 and 100),
  note           text check (note is null or length(note) <= 300),
  status         text not null check (status in ('given', 'pending', 'approved', 'rejected')),
  requested_by   uuid not null references staff(id),
  requested_at   timestamptz not null default now(),
  approval_id    uuid references approvals(id) on delete cascade,
  decided_by     uuid references staff(id),
  decided_at     timestamptz,
  decision_note  text
);
alter table bill_discounts drop constraint if exists bill_discounts_reservation_id_fkey;
alter table bill_discounts add constraint bill_discounts_reservation_id_fkey
  foreign key (reservation_id) references reservations(id) on delete cascade;
alter table bill_discounts drop constraint if exists bill_discounts_approval_id_fkey;
alter table bill_discounts add constraint bill_discounts_approval_id_fkey
  foreign key (approval_id) references approvals(id) on delete cascade;
create index if not exists bill_discounts_stay_idx on bill_discounts (reservation_id);
-- One waiting with the GM per stay.
create unique index if not exists bill_discounts_one_pending
  on bill_discounts (reservation_id) where status = 'pending';
comment on table bill_discounts is
  'R42 FIN-2: each discount at check-out - given by the desk up to the hotel''s cap, or asked of the GM above it. '
  'Its lines are folio_postings of category discount, source_type bill_discount, source_id this row.';

alter table bill_discounts enable row level security;
alter table bill_discounts force row level security;
drop policy if exists hotel_isolation on bill_discounts;
create policy hotel_isolation on bill_discounts
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
revoke all on bill_discounts from pms_app;
grant select, insert, update on bill_discounts to pms_app;
drop trigger if exists bill_discounts_audit on bill_discounts;
create trigger bill_discounts_audit after insert or update or delete on bill_discounts
  for each row execute function app.write_audit();

-- A decision is made once: a waiting request's decision, or its approval's id
-- written once beside it; nothing else ever changes.
create or replace function app.bill_discount_decided_once()
returns trigger
language plpgsql
as $$
begin
  if (new.hotel_id, new.reservation_id, new.percent, new.reason, new.note, new.requested_by, new.requested_at)
     is distinct from (old.hotel_id, old.reservation_id, old.percent, old.reason, old.note, old.requested_by, old.requested_at)
     or (new.approval_id is distinct from old.approval_id
         and (old.approval_id is not null or new.status is distinct from old.status))
     or (new.status is distinct from old.status
         and (old.status <> 'pending' or new.status not in ('approved', 'rejected'))) then
    raise exception 'A discount, once given or decided, is not changed.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists bill_discounts_decided_once on bill_discounts;
create trigger bill_discounts_decided_once before update on bill_discounts
  for each row execute function app.bill_discount_decided_once();


-- ── A test hotel's classes, its hotel row, and the full reset ───────────────

do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('advance_receipts' in d) = 0 then
    if position($q$('company_payments', 'trading')$q$ in d) = 0
       or position($q$('vat_bill_series', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    d := replace(d, $q$('company_payments', 'trading')$q$,
      $q$('company_payments', 'trading'), ('advance_receipts', 'trading'), ('bill_discounts', 'trading')$q$);
    d := replace(d, $q$('vat_bill_series', 'never')$q$,
      $q$('vat_bill_series', 'never'), ('advance_receipt_series', 'never')$q$);
    execute d;
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('desk_discount_cap' in d) = 0 then
    if position($q$('id', false)$q$ in d) = 0 then
      raise exception 'test_hotel_hotels_columns has changed: patch it by hand';
    end if;
    execute replace(d, $q$('id', false)$q$,
      $q$('desk_discount_cap', true), ('discount_reasons', true), ('id', false)$q$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"advance_receipts"' in d) = 0 then
    if position($q$["invoices",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["invoices",$q$,
      $q$["advance_receipts",          "hotel_id = $1"],
        ["bill_discounts",            "hotel_id = $1"],
        ["invoices",$q$);
  end if;
end $$;
