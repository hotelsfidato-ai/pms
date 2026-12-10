-- =============================================================================
-- 312 · BTC: bills sent to a company, settled bill by bill (the owner, 8-10
--       December: BT-1 settle each bill separately, BT-2 TDS typed by accounts)
-- =============================================================================
-- A BILL is a transfer to the City ledger: a payment line settled "Bill to
-- company" (payments.method 'city_ledger'), standing (not a reversal, not
-- reversed). Nothing about how it is booked changes here.
--
-- A company's payment stays a row of `company_payments` (189): the money, its
-- date, way and reference. NEW: `company_payment_bills` says which bills it
-- paid, how much of each, and the TDS the company kept back on each (section
-- and amount, typed by accounts; the PMS works out nothing). Paid + TDS
-- settles a bill. A payment recorded before this (189) has no rows here: it
-- is "not matched to a bill" until accounts match it, and still counts on
-- the account as it always did.
--
-- A row counts while its payment stands: reversing the company's payment
-- (189's reversal) takes its bills and its TDS back with it. Written once,
-- read; never changed or deleted.
--
-- Guards, in the database under a lock on the bill and on the payment:
--   * the bill is a standing transfer of this hotel, sent to the payment's
--     own account (the company, else the booking site);
--   * never more than is left on the bill (paid + TDS), never more of the
--     payment than it has left to match;
--   * a payment reversed, or a reversal, matches nothing;
--   * a bill with a standing payment against it is not reversed (folio
--     guard below): the company's payment is reversed first.
--
-- CORRECT HOW IT WAS PAID (the owner, 10 December): a payment typed as cash
-- on a company's bill that was really billed to the company. finance's
-- route appends a line taking the payment back (+amount, source_type
-- 'to_company', source_id the payment's row, its own payments row) and a
-- transfer to the City ledger (-amount), dated the day it is corrected. The
-- wrong payment and its closed day are never touched. The folio guard below
-- refuses reversing the corrected payment or the line that took it back.
--
-- Re-runnable.
-- =============================================================================

create table if not exists company_payment_bills (
  id           uuid primary key default gen_random_uuid(),
  hotel_id     uuid not null references hotels(id) on delete cascade,
  payment_id   uuid not null references company_payments(id),
  -- The bill: the transfer to the City ledger.
  posting_id   bigint not null references folio_postings(id),
  -- Of the payment's money, what went to this bill. Never a default.
  amount       numeric(12,2) not null check (amount >= 0),
  -- Kept back by the company and paid to the tax department for the hotel.
  tds_section  text check (tds_section in ('194C', '194H', '194I', '194J')),
  tds_amount   numeric(12,2) check (tds_amount > 0),
  recorded_by  uuid not null references staff(id),
  recorded_at  timestamptz not null default now()
);
create index if not exists company_payment_bills_posting_idx on company_payment_bills (posting_id);
create index if not exists company_payment_bills_payment_idx on company_payment_bills (payment_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'company_payment_bills_tds_whole') then
    alter table company_payment_bills add constraint company_payment_bills_tds_whole
      check (num_nulls(tds_section, tds_amount) in (0, 2));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'company_payment_bills_something') then
    alter table company_payment_bills add constraint company_payment_bills_something
      check (amount > 0 or tds_amount is not null);
  end if;
end $$;

comment on table company_payment_bills is
  'Which bills a company''s payment paid (BT-1, 10 Dec): amount of the payment''s money, and the TDS the '
  'company deducted on the bill (BT-2, typed). Counts while its payment is not reversed. Written once.';

alter table company_payment_bills enable row level security;
alter table company_payment_bills force row level security;
drop policy if exists hotel_isolation on company_payment_bills;
create policy hotel_isolation on company_payment_bills
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
revoke all on company_payment_bills from pms_app;
grant select, insert on company_payment_bills to pms_app;

-- ── What is left on a bill now ───────────────────────────────────────────────
-- Its amount, less what standing payments put on it and their TDS. A transfer
-- that is not a standing city-ledger bill owes nothing here.
create or replace function app.btc_bill_left(p_posting bigint)
returns numeric
language sql
stable
as $$
  select -fp.amount
         - coalesce((select sum(a.amount + coalesce(a.tds_amount, 0))
                       from company_payment_bills a
                      where a.posting_id = fp.id
                        and not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)), 0)
    from folio_postings fp
    join payments p on p.posting_id = fp.id and p.method = 'city_ledger'
   where fp.id = p_posting and fp.category = 'payment'
     and fp.reverses_id is null
     and not exists (select 1 from folio_postings x where x.reverses_id = fp.id)
$$;
grant execute on function app.btc_bill_left(bigint) to pms_app;

-- ── The guard ────────────────────────────────────────────────────────────────
create or replace function app.company_payment_bill_guard()
returns trigger
language plpgsql
as $$
declare v_pay record; v_bill record; v_left numeric; v_matched numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('btc-bill:' || new.posting_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('company-payment:' || new.payment_id::text, 0));

  select cp.hotel_id, cp.company_id, cp.booking_source_id, cp.amount, cp.reverses_id,
         exists (select 1 from company_payments r where r.reverses_id = cp.id) as reversed
    into v_pay from company_payments cp where cp.id = new.payment_id;
  if v_pay is null or v_pay.hotel_id <> new.hotel_id then
    raise exception 'No such payment here.' using errcode = 'check_violation';
  end if;
  if v_pay.reverses_id is not null or v_pay.reversed then
    raise exception 'This payment was reversed; nothing is matched to it.' using errcode = 'check_violation';
  end if;

  select fp.hotel_id, coalesce(f.company_id, r.company_id) as company_id,
         case when coalesce(f.company_id, r.company_id) is null then r.booking_source_id end as source_id
    into v_bill
    from folio_postings fp
    join payments p on p.posting_id = fp.id and p.method = 'city_ledger'
    join folios f on f.id = fp.folio_id
    left join reservations r on r.id = coalesce(fp.reservation_id, f.reservation_id)
   where fp.id = new.posting_id and fp.category = 'payment' and fp.reverses_id is null
     and not exists (select 1 from folio_postings x where x.reverses_id = fp.id);
  if v_bill is null or v_bill.hotel_id <> new.hotel_id then
    raise exception 'That is not a bill sent to a company.' using errcode = 'check_violation';
  end if;
  if v_bill.company_id is distinct from v_pay.company_id
     or v_bill.source_id is distinct from v_pay.booking_source_id then
    raise exception 'That bill was sent to another account.' using errcode = 'check_violation';
  end if;

  v_left := app.btc_bill_left(new.posting_id);
  if new.amount + coalesce(new.tds_amount, 0) > v_left then
    raise exception 'More than is left on the bill.' using errcode = 'check_violation';
  end if;
  select coalesce(sum(amount), 0) into v_matched from company_payment_bills where payment_id = new.payment_id;
  if v_matched + new.amount > v_pay.amount then
    raise exception 'More than the payment has left to match.' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists company_payment_bills_guard on company_payment_bills;
create trigger company_payment_bills_guard before insert on company_payment_bills
  for each row execute function app.company_payment_bill_guard();

-- ── What the folio may not reverse ───────────────────────────────────────────
-- A bill a company has paid on (its payment reversed first); a payment moved
-- to the company's bill; the line that took it back. Under the bill's lock,
-- so a reversal and a payment at once cannot both pass.
create or replace function app.btc_reversal_guard()
returns trigger
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('btc-bill:' || new.reverses_id::text, 0));
  if exists (select 1 from company_payment_bills a
              where a.posting_id = new.reverses_id
                and not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)) then
    raise exception 'The company has paid on this bill. Reverse that payment on Company accounts first.'
      using errcode = 'check_violation';
  end if;
  if exists (select 1 from folio_postings x where x.id = new.reverses_id and x.source_type = 'to_company')
     or exists (select 1 from folio_postings x join payments p on p.id = x.source_id
                 where x.source_type = 'to_company' and p.posting_id = new.reverses_id) then
    raise exception 'This payment was moved to the company''s bill. It is not reversed again.'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists folio_postings_btc_reversal on folio_postings;
create trigger folio_postings_btc_reversal before insert on folio_postings
  for each row when (new.reverses_id is not null)
  execute function app.btc_reversal_guard();

-- One correction per payment: the line that takes it back, once.
create unique index if not exists folio_postings_to_company_once
  on folio_postings (source_id) where source_type = 'to_company';

-- ── 203's twin: what a company owes, its TDS counted as settled ──────────────
-- ⚠ The City ledger (reports' cityLedgerMoves) counts the same TDS as a credit.
create or replace function app.company_owes(p_company uuid)
returns numeric
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select sum(-fp.amount)
      from folio_postings fp
      join payments p on p.posting_id = fp.id and p.method = 'city_ledger'
      join folios f on f.id = fp.folio_id
      left join reservations r on r.id = coalesce(fp.reservation_id, f.reservation_id)
     where coalesce(f.company_id, r.company_id) = p_company
       and fp.category = 'payment'
       and fp.reverses_id is null
       and not exists (select 1 from folio_postings rev where rev.reverses_id = fp.id)
       and fp.business_date <= app.business_date(fp.hotel_id)), 0)
  - coalesce((
    select sum(cp.amount)
      from company_payments cp
     where cp.company_id = p_company
       and cp.received_on <= app.business_date(cp.hotel_id)), 0)
  - coalesce((
    select sum(a.tds_amount)
      from company_payment_bills a
      join company_payments cp on cp.id = a.payment_id
     where cp.company_id = p_company and a.tds_amount is not null
       and not exists (select 1 from company_payments r where r.reverses_id = cp.id)
       and cp.received_on <= app.business_date(cp.hotel_id)), 0)
$$;

-- ── A test hotel's classes and the full reset: the new table is trading ─────
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('company_payment_bills' in d) = 0 then
    if position($q$('company_payments', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('company_payments', 'trading')$q$,
      $q$('company_payments', 'trading'), ('company_payment_bills', 'trading')$q$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"company_payment_bills"' in d) = 0 then
    if position($q$["company_payments",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["company_payments",$q$,
      $q$["company_payment_bills",     "hotel_id = $1"],
        ["company_payments",$q$);
  end if;
end $$;
