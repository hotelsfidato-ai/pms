-- =============================================================================
-- 333 · Room service from the guest's page, straight to the kitchen (D14-7)
-- =============================================================================
-- 171 made a guest's order a SUBMISSION somebody accepted on the Terminal. The
-- owner (D14-7, 14 December): it goes straight to the kitchen, as a KOT exactly
-- like a waiter's room-service order, and onto the room's bill the way the POS
-- charges a room. Off until a hotel switches it on and picks the outlet.
--
--   (1) The setting: `pos_outlets.guest_room_service`, off everywhere; at most
--       one outlet a hotel. Restaurant setup switches it (TILL_SETUP, the
--       grant that changes the outlet's other settings).
--   (2) Who rings it. A guest has no staff id and is never given one; the
--       order is rung by the server's own code as THE HOTEL'S "guest's page"
--       account - a service account, as an outside till's (024) and the
--       channel manager's (107) are, never a person's login. Made when the
--       setting is first switched on. Its name, "The guest's page", is what
--       the Terminal and the bill read as who opened the order.
--   (3) When: no outlet has opening hours in the system, so whenever the
--       setting is on - except, as before, while the outlet is "closed for a
--       while" or its day is closed (171). No spending limit (D14-7).
--   (4) What the guest sees: sent, being prepared, delivered, or cancelled
--       with the reason - read from the POS order itself, never a copy.
--   (5) Cancelled by the guest only while every dish is still "sent" (the
--       kitchen has not pressed Start): each struck with the reason, as a
--       manager's strike is (151; 317 prints the kitchen's STOP slip), and
--       the empty bill closed unpaid with the same reason.
--
-- No new table. The order itself is the POS's own path (till.ts's batch
-- round, addOneLine, fireKot); nothing here writes an order line.
-- Re-runnable: columns and indexes guarded, functions replaced with the same
-- signatures (171's return types kept).
-- =============================================================================

-- (1) -------------------------------------------------------------------------
alter table pos_outlets add column if not exists guest_room_service boolean not null default false;
comment on column pos_outlets.guest_room_service is
  'Room service from the guest''s page (333, D14-7): this outlet takes a checked-in guest''s '
  'order straight to its kitchen. Off by default; at most one outlet a hotel.';
create unique index if not exists pos_outlets_one_guest_room_service
  on pos_outlets (hotel_id) where guest_room_service;


-- (2) -------------------------------------------------------------------------
-- The hotel's guest's-page account, active and rostered there, or null.
create or replace function app.guest_page_account(p_hotel uuid)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select s.id from staff s
    join staff_hotels sh on sh.staff_id = s.id and sh.hotel_id = p_hotel
   where s.email = ('guest-page.' || p_hotel::text || '@service.invalid')::citext
     and s.is_active;
$fn$;

-- Made (or switched back on) when somebody who runs the hotel switches room
-- service on. `.invalid` is reserved (RFC 2606): no mail, no Google account,
-- no password - nobody can sign in as it. The `pos` role: what a waiter rings,
-- it rings, and nothing more.
create or replace function app.guest_page_account_make(p_hotel uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare v uuid;
begin
  if p_hotel is null or p_hotel not in (select app.auth_hotel_ids()) then
    return null;
  end if;
  insert into staff (email, full_name, is_group_admin)
  values ('guest-page.' || p_hotel::text || '@service.invalid', 'The guest''s page', false)
  on conflict (email) do update set is_active = true
  returning id into v;
  insert into staff_hotels (staff_id, hotel_id, role)
  values (v, p_hotel, 'pos')
  on conflict (staff_id, hotel_id) do update set role = 'pos';
  return v;
end
$fn$;


-- (3) -------------------------------------------------------------------------
-- The outlet that takes this stay's order now, or null. 171's rule with the
-- hotel's switch in place of "REST": checked in, the POS on, the outlet
-- switched on and open, its day not closed, its account there - and a bill on
-- no table rung at the menu's own price (329), the price the guest is shown.
create or replace function app.guest_dining_outlet(p_reservation uuid)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select o.id
    from reservations r
    join pos_outlets o on o.hotel_id = r.hotel_id and o.guest_room_service and o.is_active
   where r.id = p_reservation
     and r.status = 'checked_in'
     and app.module_enabled(r.hotel_id, 'pos')
     and o.price_list = 'standard'
     and app.guest_page_account(r.hotel_id) is not null
     and (o.closed_until is null or o.closed_until <= now())
     and not exists (select 1 from pos_day_ends d
                      where d.outlet_id = o.id
                        and d.business_date = app.business_date(r.hotel_id)
                        and d.closed_at is not null);
$fn$;

-- The account the door rings THIS stay's order as, or null when the stay
-- cannot order now. Both hashes, the stay only through app.guest_unlocked.
create or replace function app.guest_room_service_as(p_token_hash text, p_unlock_hash text)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select app.guest_page_account(u.hotel_id)
    from app.guest_unlocked(p_token_hash, p_unlock_hash) u
   where app.guest_dining_outlet(u.reservation_id) is not null;
$fn$;


-- (4) -------------------------------------------------------------------------
-- The guest's own orders, newest first. An order of before 333 keeps its own
-- word (waiting, declined); one of the guest's taking back is cancelled with
-- no reason. Otherwise the POS order says it: cancelled (closed unpaid,
-- voided, or every dish struck - with the reason), delivered (every dish
-- Taken, or the bill closed with nothing still cooking), being prepared (the
-- kitchen started one), else sent.
create or replace function app.guest_food_orders_mine(p_token_hash text, p_unlock_hash text)
returns table (id uuid, basket jsonb, note text, status text, reason text, created_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select f.id, f.basket, f.note,
         case
           when f.status <> 'accepted' or o.id is null then f.status
           when o.status in ('abandoned', 'void') or l.live = 0 then 'cancelled'
           when l.live = l.served or (o.status <> 'open' and l.cooking = 0) then 'delivered'
           when l.started > 0 then 'preparing'
           else 'sent'
         end,
         case
           when f.status <> 'accepted' or o.id is null then f.reason
           when o.status = 'abandoned' then o.abandoned_reason
           when o.status = 'void' then o.void_reason
           when l.live = 0 then l.why
         end,
         f.created_at
    from app.guest_unlocked(p_token_hash, p_unlock_hash) u
    join guest_food_orders f on f.reservation_id = u.reservation_id
    left join pos_orders o on o.id = f.pos_order_id
    left join lateral (
      select count(*) filter (where not x.voided) as live,
             count(*) filter (where not x.voided and x.kot_status = 'served') as served,
             count(*) filter (where not x.voided and x.kot_status in ('pending', 'sent', 'preparing')) as cooking,
             count(*) filter (where not x.voided and x.kot_status <> 'sent') as started,
             min(x.void_reason) filter (where x.voided) as why
        from pos_order_lines x
       where x.order_id = f.pos_order_id and not x.packing) l on true
   order by f.created_at desc;
$fn$;


-- (5) -------------------------------------------------------------------------
-- Taken back by the guest. One of before 333 while it waits, as 171 did; one
-- sent to the kitchen only while the bill is open and every dish of it is
-- still "sent" - once the kitchen presses Start it is the restaurant's.
create or replace function app.guest_food_order_cancel(
  p_token_hash text, p_unlock_hash text, p_order uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v record;
  f record;
  v_as uuid;
  v_why constant text := 'Cancelled by the guest from their page';
begin
  select * into v from app.guest_unlocked(p_token_hash, p_unlock_hash);
  if v.reservation_id is null then return false; end if;
  select * into f from guest_food_orders g
   where g.id = p_order and g.reservation_id = v.reservation_id
   for update;
  if f.id is null then return false; end if;

  if f.status = 'waiting' then
    update guest_food_orders set status = 'cancelled' where id = f.id;
    return true;
  end if;
  if f.status <> 'accepted' or f.pos_order_id is null then return false; end if;

  perform 1 from pos_orders o where o.id = f.pos_order_id and o.status = 'open' for update;
  if not found then return false; end if;
  perform 1 from pos_order_lines l where l.order_id = f.pos_order_id for update;
  if exists (select 1 from pos_order_lines l
              where l.order_id = f.pos_order_id and not l.voided and l.kot_status <> 'sent') then
    return false;
  end if;
  v_as := app.guest_page_account(f.hotel_id);
  if v_as is null then return false; end if;

  update pos_order_lines
     set voided = true, voided_by = v_as, voided_at = now(), void_reason = v_why
   where order_id = f.pos_order_id and not voided;
  update pos_orders
     set status = 'abandoned', abandoned_reason = v_why, abandoned_by = v_as, abandoned_at = now()
   where id = f.pos_order_id;
  update guest_food_orders set status = 'cancelled' where id = f.id;
  return true;
end
$fn$;

do $$
declare f text;
begin
  foreach f in array array[
    'app.guest_page_account(uuid)',
    'app.guest_page_account_make(uuid)',
    'app.guest_dining_outlet(uuid)',
    'app.guest_room_service_as(text, text)',
    'app.guest_food_orders_mine(text, text)',
    'app.guest_food_order_cancel(text, text, uuid)']
  loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to pms_app', f);
  end loop;
end $$;
