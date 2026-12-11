-- =============================================================================
-- 330 · Card machines, and a check of each day's card money against the bank
--       (release 44 lane FIN2; HotelMate's card machines, pan-old-soft gap 9;
--       the master's recommendation under D27-396, 11 December 2026)
-- =============================================================================
-- (1) card_machines: the hotel's card machines (the bank's terminals), each with
--     a name, its bank and the commission % the bank keeps. The % may be left
--     blank: "not agreed", never a zero. Set up in Accounts › Setup by the
--     owner, an administrator and the GM. A machine that took money is switched
--     off, never deleted (the payments point at it).
-- (2) A card payment may name its machine: payments.card_machine_id (the front
--     office's door, finance/postings.ts) and pos_order_tenders.card_machine_id
--     (the restaurant's settle). On a card payment only. Optional unless the
--     hotel turns on hotels.card_machine_required (off by default).
-- (3) card_bank_credits: what accounts typed from the bank statement for one
--     machine and one day - the credit, and the commission when the statement
--     shows it (blank: worked out from the machine's %). Nothing here posts to
--     the ledger: it is a check, like the cash count.
-- Re-runnable.
-- =============================================================================

-- (1) ------------------------------------------------------------------------
create table if not exists card_machines (
  id             uuid primary key default gen_random_uuid(),
  hotel_id       uuid not null references hotels(id) on delete cascade,
  name           text not null,
  bank           text,
  commission_pct numeric(5,2),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  constraint card_machines_name_given check (length(trim(name)) between 1 and 60),
  constraint card_machines_bank_short check (bank is null or length(bank) <= 60),
  constraint card_machines_pct_sane check (commission_pct is null or (commission_pct >= 0 and commission_pct < 100))
);
create unique index if not exists card_machines_one_name on card_machines (hotel_id, lower(name));

comment on table card_machines is
  'The hotel''s card machines (330, release 44): name, bank, the commission % the bank keeps '
  '(null: not agreed, never 0). Switched off, never deleted, once a payment names one.';

alter table card_machines enable row level security;
alter table card_machines force  row level security;
drop policy if exists hotel_isolation on card_machines;
create policy hotel_isolation on card_machines for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
revoke all on card_machines from pms_app;
grant select, insert, update, delete on card_machines to pms_app;
grant select on card_machines to pms_readonly;

drop trigger if exists card_machines_audit on card_machines;
create trigger card_machines_audit after insert or update or delete on card_machines
  for each row execute function app.write_audit();

-- (2) ------------------------------------------------------------------------
alter table payments add column if not exists card_machine_id uuid references card_machines(id);
alter table payments drop constraint if exists payments_card_machine_on_card;
alter table payments add constraint payments_card_machine_on_card
  check (card_machine_id is null or method = 'card');
create index if not exists payments_card_machine_idx on payments (card_machine_id) where card_machine_id is not null;

alter table pos_order_tenders add column if not exists card_machine_id uuid references card_machines(id);
alter table pos_order_tenders drop constraint if exists pos_order_tenders_card_machine_on_card;
alter table pos_order_tenders add constraint pos_order_tenders_card_machine_on_card
  check (card_machine_id is null or method = 'card');

alter table hotels add column if not exists card_machine_required boolean not null default false;
comment on column hotels.card_machine_required is
  'On: a card payment is refused unless it names its card machine (330). Off, the default: optional.';
grant update (card_machine_required) on hotels to pms_app;

-- (3) ------------------------------------------------------------------------
create table if not exists card_bank_credits (
  id          uuid primary key default gen_random_uuid(),
  hotel_id    uuid not null references hotels(id) on delete cascade,
  machine_id  uuid not null references card_machines(id),
  day         date not null,
  credit      numeric(12,2) not null,
  commission  numeric(12,2),
  noted_by    uuid not null references staff(id),
  noted_at    timestamptz not null default now(),
  constraint card_bank_credits_credit_sane check (credit >= 0),
  constraint card_bank_credits_commission_sane check (commission is null or commission >= 0),
  unique (machine_id, day)
);
create index if not exists card_bank_credits_hotel_idx on card_bank_credits (hotel_id, day);

comment on table card_bank_credits is
  'The bank''s credit for one card machine and one day, typed by accounts (330). A check against '
  'the card money taken; nothing posts to the ledger. Commission null: worked out from the machine''s %.';

alter table card_bank_credits enable row level security;
alter table card_bank_credits force  row level security;
drop policy if exists hotel_isolation on card_bank_credits;
create policy hotel_isolation on card_bank_credits for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
revoke all on card_bank_credits from pms_app;
grant select, insert, update, delete on card_bank_credits to pms_app;
grant select on card_bank_credits to pms_readonly;

drop trigger if exists card_bank_credits_audit on card_bank_credits;
create trigger card_bank_credits_audit after insert or update or delete on card_bank_credits
  for each row execute function app.write_audit();

-- A test hotel copies the machines (setup) and clears the bank's credits with its trade.
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('card_machines' in d) = 0 then
    if position($q$('payment_methods', 'setup')$q$ in d) = 0 or position($q$('refunds', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    d := replace(d, $q$('payment_methods', 'setup')$q$, $q$('payment_methods', 'setup'), ('card_machines', 'setup')$q$);
    execute replace(d, $q$('refunds', 'trading')$q$, $q$('refunds', 'trading'), ('card_bank_credits', 'trading')$q$);
  end if;
end $$;

-- The hotel's switch is its own setting: copied to its test hotel.
do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('card_machine_required' in d) = 0 then
    execute replace(d, $q$('id', false)$q$, $q$('card_machine_required', true), ('id', false)$q$);
  end if;
end $$;

-- The owner's full reset clears the bank's credits with the payments; the machines stay (setup).
do $$
declare d text := pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure);
begin
  if position('"card_bank_credits"' in d) = 0 then
    if position($q$["payments",$q$ in d) = 0 then
      raise exception 'owner_reset.steps has changed: patch it by hand';
    end if;
    execute replace(d, $q$["payments",$q$,
      $q$["card_bank_credits",         "hotel_id = $1"],
        ["payments",$q$);
  end if;
end $$;
