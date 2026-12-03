-- =============================================================================
-- 292 · Bill to company, three ways (the owner, 3 December 2026)
-- =============================================================================
-- "When I give BTC I choose the company, then the type of BTC":
--
--   room         Room + taxes        the room and its tax go to the company's
--                                    bill; anything else (food, laundry...) to
--                                    the guest's own bill
--   room_travel  Room + taxes + travel   the same, and a pickup or a drop too
--   all          Entire bill         one bill, the company's, for everything
--
-- reservations.btc_type is null for every booking made before this, for a
-- booking site's booking (its company_id is the site) and for a guest paying
-- their own way: null is today's behaviour, exactly. A type needs a company.
--
-- CHARGES FIND THEIR BILL BY THEMSELVES: a trigger before every posting on a
-- stay with a type re-points it to the company's bill or the guest's, by what
-- it is - every door (the desk, the night audit, the restaurant and the till,
-- the early and late fees, the spa, laundry, minibar) without each knowing.
-- Never re-pointed: a payment or a refund (it stays where it was taken), a
-- reversal (it follows its line), a transfer (where the desk sent it) and a
-- closed-day correction (it follows the line it corrects).
--
-- What counts as the room's (app.btc_to_company):
--   the room nights, a 'tax' line and a 'discount' line (a points redemption
--   takes nights off, 178); the early check-in and late check-out fees
--   (D27-223, "part of the room"); a retention for a no-show or a
--   cancellation (it is the room's, at the room's rate). Travel: a charge
--   picked from the hotel's list where it is marked "A pickup or a drop"
--   (191's is_transport) - the line carries source 'inclusion' and the list
--   row's id, so nothing is guessed from its words.
--
-- Re-runnable: add column if not exists, drop/add the check, create or replace.
-- =============================================================================

alter table reservations add column if not exists btc_type text;

alter table reservations drop constraint if exists reservations_btc_type_known;
alter table reservations add constraint reservations_btc_type_known
  check (btc_type is null or (btc_type in ('room', 'room_travel', 'all') and company_id is not null));

comment on column reservations.btc_type is
  '292: Bill to company, which way - room (room + taxes), room_travel (room + taxes + travel), '
  'all (the entire bill). Null: not billed to a company this way (every booking before 292, a '
  'booking site''s, a guest paying) - charges post as they always did.';

create or replace function app.btc_to_company(
  p_type text, p_category text, p_source_type text, p_source_id uuid)
returns boolean
language sql stable
as $$
  select case
    when p_type is null then null
    when p_type = 'all' then true
    when p_category in ('room', 'tax', 'discount') then true
    when p_source_type in ('early_checkin', 'late_checkout', 'night_audit', 'front_desk') then true
    when p_type = 'room_travel' and p_source_type = 'inclusion'
         and exists (select 1 from inclusions i where i.id = p_source_id and i.is_transport) then true
    else false
  end
$$;

comment on function app.btc_to_company(text, text, text, uuid) is
  '292: does a line go to the company''s bill under this Bill-to-company type? Null: no type.';

create or replace function app.btc_route_posting()
returns trigger
language plpgsql
as $$
declare
  v_res uuid; v_type text; v_company uuid; v_company_side boolean; v_bill uuid;
begin
  if new.reverses_id is not null or new.category in ('payment', 'refund')
     or coalesce(new.source_type, '') in ('transfer', 'correction') then
    return new;
  end if;
  select r.id, r.btc_type, r.company_id into v_res, v_type, v_company
    from folios f join reservations r on r.id = f.reservation_id
   where f.id = new.folio_id;
  if v_type is null then return new; end if;

  v_company_side := app.btc_to_company(v_type, new.category, new.source_type, new.source_id);
  select f.id into v_bill
    from folios f
   where f.reservation_id = v_res
     and case when v_company_side then f.bill_to = 'company' and f.company_id = v_company
              else f.bill_to = 'guest' end
   order by f.status = 'open' desc, f.opened_at, f.id
   limit 1;
  /* A bill the booking did not open (its type changed, or a folio from
     before): opened here, once. */
  if v_bill is null then
    insert into folios (hotel_id, reservation_id, bill_to, company_id)
    values (new.hotel_id, v_res, case when v_company_side then 'company' else 'guest' end,
            case when v_company_side then v_company end)
    returning id into v_bill;
  end if;
  new.folio_id := v_bill;
  return new;
end $$;

drop trigger if exists folio_postings_btc_bill on folio_postings;
create trigger folio_postings_btc_bill
  before insert on folio_postings
  for each row execute function app.btc_route_posting();

comment on function app.btc_route_posting() is
  '292: puts a stay''s charge on the company''s bill or the guest''s by its Bill-to-company type. '
  'Never a payment, refund, reversal, transfer or closed-day correction.';

-- ── Changing it on a booking before check-in (Edit booking) ─────────────────
-- The booking's company and way, and its bills to match: empty bills go (no
-- line, no invoice, no VAT bill, no till ticket on them), then the bills this
-- way needs are opened - the guest's own unless it is the entire bill, the
-- company's unless the guest pays. A bill with lines is never moved or
-- dropped: a company's bill with lines refuses a change of company or "the
-- guest pays"; a guest's bill with an advance on it stays the guest's. The
-- route asks "before check-in" first. SECURITY DEFINER for the one delete
-- (pms_app has no DELETE on folios), so it asks the session's hotels itself.
create or replace function app.btc_set(p_hotel uuid, p_res uuid, p_company uuid, p_type text)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if p_hotel is null or p_hotel not in (select app.auth_hotel_ids()) then
    raise exception 'No such booking.' using errcode = '42501';
  end if;
  update reservations set company_id = p_company, btc_type = p_type
   where id = p_res and hotel_id = p_hotel;
  if not found then raise exception 'No such booking.' using errcode = 'P0001'; end if;

  if exists (select 1 from folios f
              where f.reservation_id = p_res and f.bill_to = 'company'
                and (p_type is null or f.company_id is distinct from p_company)
                and exists (select 1 from folio_postings fp where fp.folio_id = f.id)) then
    raise exception 'The company''s bill on this booking already has lines. Move them to the guest''s bill on the Bill tab first.'
      using errcode = 'P0001';
  end if;

  delete from folios f
   where f.reservation_id = p_res and f.hotel_id = p_hotel and f.group_id is null
     and not exists (select 1 from folio_postings fp where fp.folio_id = f.id)
     and not exists (select 1 from invoices i where i.folio_id = f.id)
     and not exists (select 1 from vat_bills v where v.folio_id = f.id)
     and not exists (select 1 from pos_tickets t where t.folio_id = f.id);

  if (p_type is null or p_type <> 'all')
     and not exists (select 1 from folios f where f.reservation_id = p_res and f.bill_to = 'guest') then
    insert into folios (hotel_id, reservation_id, bill_to) values (p_hotel, p_res, 'guest');
  end if;
  if p_type is not null
     and not exists (select 1 from folios f where f.reservation_id = p_res
                       and f.bill_to = 'company' and f.company_id = p_company) then
    insert into folios (hotel_id, reservation_id, bill_to, company_id)
    values (p_hotel, p_res, 'company', p_company);
  end if;
end $$;

comment on function app.btc_set(uuid, uuid, uuid, text) is
  '292: a booking''s Bill to company (company and way) changed before check-in, with its bills: '
  'empty ones dropped, the ones the way needs opened; a bill with lines is never moved.';

revoke all on function app.btc_set(uuid, uuid, uuid, text) from public;
grant execute on function app.btc_set(uuid, uuid, uuid, text) to pms_app;
