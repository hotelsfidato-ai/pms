-- =============================================================================
-- 316 · A company's opening bills: what it owed before Fidato (release 42,
--       lane FIN, item 3; Hill Top's party ledger, the owner, 11 December 2026)
-- =============================================================================
-- An OPENING BILL is a company's unpaid bill from the old system, brought in
-- at cut-over: its old reference, its date and its amount. It is owed to one
-- hotel. It is NOT revenue, NOT tax and NOT a sale: it is kept here, never in
-- folios or folio_postings, so no revenue report, no GST register, no night
-- audit and no Tally sales voucher can count it. It is an opening balance of
-- the company's account (the City ledger's debit on its old date).
--
-- It is paid like any BTC bill: a company_payments row (189) and a
-- company_payment_bills line (312) naming the opening bill in place of a
-- transfer. Tally sees that payment as an ordinary receipt from the company;
-- the opening balance itself is entered in Tally once by the accountant (the
-- company ledger's opening balance, bill by bill), never posted from here.
--
-- Written once. A mistake is taken back by a line of its own (reverses_id),
-- with a reason, once, and only while nothing is paid on it. Dated before the
-- hotel's first live day (app.backfill_first_day, 266: "before Fidato").
--
-- Re-runnable.
-- =============================================================================

create table if not exists company_opening_bills (
  id           uuid primary key default gen_random_uuid(),
  hotel_id     uuid not null references hotels(id) on delete cascade,
  company_id   uuid not null references companies(id),
  reference    text not null check (length(btrim(reference)) between 1 and 60),
  bill_date    date not null,
  amount       numeric(12,2) not null check (amount > 0),
  -- A take-back: the bill it takes back, and why.
  reverses_id  uuid unique references company_opening_bills(id),
  reason       text check (reason is null or length(btrim(reason)) between 1 and 300),
  recorded_by  uuid not null references staff(id),
  recorded_at  timestamptz not null default now(),
  constraint company_opening_bills_reason_with_take_back check ((reverses_id is null) = (reason is null))
);
create index if not exists company_opening_bills_company_idx on company_opening_bills (hotel_id, company_id);
comment on table company_opening_bills is
  'R42 FIN-3: a company''s unpaid bill from before Fidato - an opening balance, never revenue, tax or a sale. '
  'Paid through company_payment_bills.opening_bill_id. Written once; a take-back is its own row.';

alter table company_opening_bills enable row level security;
alter table company_opening_bills force row level security;
drop policy if exists hotel_isolation on company_opening_bills;
create policy hotel_isolation on company_opening_bills
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
revoke all on company_opening_bills from pms_app;
grant select, insert on company_opening_bills to pms_app;
-- A test hotel's bill names a test company, a real hotel's a real one (212).
drop trigger if exists company_opening_bills_keeps_sides on company_opening_bills;
create trigger company_opening_bills_keeps_sides
  before insert or update of hotel_id, company_id on company_opening_bills
  for each row execute function app.keep_sides('company_id', 'companies');
drop trigger if exists company_opening_bills_audit on company_opening_bills;
create trigger company_opening_bills_audit after insert or update or delete on company_opening_bills
  for each row execute function app.write_audit();

-- A STANDING opening bill: not a take-back, not taken back.
create or replace function app.opening_bill_stands(p_id uuid)
returns boolean
language sql stable
as $$
  select exists (select 1 from company_opening_bills o
                  where o.id = p_id and o.reverses_id is null
                    and not exists (select 1 from company_opening_bills x where x.reverses_id = o.id))
$$;
grant execute on function app.opening_bill_stands(uuid) to pms_app;

-- ── Its guard: the date, one bill per old reference, a take-back's rules ────
create or replace function app.company_opening_bill_guard()
returns trigger
language plpgsql
as $$
declare v_first date; v_orig record;
begin
  perform pg_advisory_xact_lock(hashtextextended('opening-bills:' || new.hotel_id::text || ':' || new.company_id::text, 0));
  if new.reverses_id is null then
    v_first := app.backfill_first_day(new.hotel_id);
    if new.bill_date >= v_first then
      raise exception 'An opening bill is from before the hotel''s first day on Fidato, %. A later bill is billed here.',
        to_char(v_first, 'FMDD Mon YYYY') using errcode = 'check_violation';
    end if;
    if exists (select 1 from company_opening_bills o
                where o.hotel_id = new.hotel_id and o.company_id = new.company_id
                  and lower(btrim(o.reference)) = lower(btrim(new.reference))
                  and app.opening_bill_stands(o.id)) then
      raise exception 'This company already has an opening bill %.', btrim(new.reference) using errcode = 'check_violation';
    end if;
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('opening-bill:' || new.reverses_id::text, 0));
  select * into v_orig from company_opening_bills where id = new.reverses_id;
  if v_orig.id is null or v_orig.hotel_id <> new.hotel_id or v_orig.reverses_id is not null then
    raise exception 'No such opening bill here.' using errcode = 'check_violation';
  end if;
  if (new.company_id, new.reference, new.bill_date, new.amount)
     is distinct from (v_orig.company_id, v_orig.reference, v_orig.bill_date, v_orig.amount) then
    raise exception 'A take-back repeats the bill it takes back.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from company_payment_bills a
              where a.opening_bill_id = new.reverses_id
                and not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)) then
    raise exception 'The company has paid on this opening bill. Reverse that payment on Company accounts first.'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists company_opening_bills_guard on company_opening_bills;
create trigger company_opening_bills_guard before insert on company_opening_bills
  for each row execute function app.company_opening_bill_guard();


-- ── Paid like a BTC bill: a payment's line names a transfer OR an opening bill
alter table company_payment_bills add column if not exists opening_bill_id uuid references company_opening_bills(id);
alter table company_payment_bills alter column posting_id drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'company_payment_bills_one_bill') then
    alter table company_payment_bills add constraint company_payment_bills_one_bill
      check (num_nonnulls(posting_id, opening_bill_id) = 1);
  end if;
end $$;
create index if not exists company_payment_bills_opening_idx on company_payment_bills (opening_bill_id);

-- What is left on an opening bill now (312's app.btc_bill_left, for these).
create or replace function app.opening_bill_left(p_id uuid)
returns numeric
language sql
stable
as $$
  select o.amount
         - coalesce((select sum(a.amount + coalesce(a.tds_amount, 0))
                       from company_payment_bills a
                      where a.opening_bill_id = o.id
                        and not exists (select 1 from company_payments r where r.reverses_id = a.payment_id)), 0)
    from company_opening_bills o
   where o.id = p_id and app.opening_bill_stands(o.id)
$$;
grant execute on function app.opening_bill_left(uuid) to pms_app;

-- 312's guard, whole, with the opening bill's branch.
create or replace function app.company_payment_bill_guard()
returns trigger
language plpgsql
as $$
declare v_pay record; v_bill record; v_left numeric; v_matched numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('btc-bill:' || coalesce(new.posting_id::text, new.opening_bill_id::text), 0));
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

  if new.opening_bill_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('opening-bill:' || new.opening_bill_id::text, 0));
    select o.hotel_id, o.company_id, null::uuid as source_id into v_bill
      from company_opening_bills o
     where o.id = new.opening_bill_id and app.opening_bill_stands(o.id);
    if v_bill is null or v_bill.hotel_id <> new.hotel_id then
      raise exception 'That opening bill is not on record: it was taken back.' using errcode = 'check_violation';
    end if;
    v_left := app.opening_bill_left(new.opening_bill_id);
  else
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
    v_left := app.btc_bill_left(new.posting_id);
  end if;

  if v_bill.company_id is distinct from v_pay.company_id
     or v_bill.source_id is distinct from v_pay.booking_source_id then
    raise exception 'That bill was sent to another account.' using errcode = 'check_violation';
  end if;
  if new.amount + coalesce(new.tds_amount, 0) > v_left then
    raise exception 'More than is left on the bill.' using errcode = 'check_violation';
  end if;
  select coalesce(sum(amount), 0) into v_matched from company_payment_bills where payment_id = new.payment_id;
  if v_matched + new.amount > v_pay.amount then
    raise exception 'More than the payment has left to match.' using errcode = 'check_violation';
  end if;
  return new;
end $$;


-- ── 312's app.company_owes: the standing opening bills are owed too ─────────
-- ⚠ The City ledger (reports' cityLedgerMoves) counts the same bills as debits.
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
  + coalesce((
    select sum(o.amount)
      from company_opening_bills o
     where o.company_id = p_company and app.opening_bill_stands(o.id)), 0)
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


-- ── A test hotel's classes and the full reset: trading ──────────────────────
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('company_opening_bills' in d) = 0 then
    if position($q$('company_payments', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('company_payments', 'trading')$q$,
      $q$('company_payments', 'trading'), ('company_opening_bills', 'trading')$q$);
  end if;
end $$;

-- After company_payment_bills (which names them), before company_payments goes.
do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"company_opening_bills"' in d) = 0 then
    if position($q$["company_payments",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["company_payments",$q$,
      $q$["company_opening_bills",     "hotel_id = $1"],
        ["company_payments",$q$);
  end if;
end $$;
