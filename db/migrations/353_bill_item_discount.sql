-- =============================================================================
-- 353 - a discount on one item of a restaurant bill; other charges on it
-- =============================================================================
-- THE OWNER, 28 DECEMBER: "Need to apply discount on specific item in the
-- bill." Percent or rupees on one line, always with a reason, by the Owner, an
-- Admin or the General Manager (D27-352, at the route); anybody else asks.
--
--   * pos_order_lines keeps what was ENTERED (type, figure, reason, who, when),
--     never the rupees. app.pos_line_discount turns it into rupees from the
--     line's own quantity and price, never above the line, so fewer of a dish
--     or a struck one follows by itself. A bill that is not open cannot change:
--     app.pos_order_lines_frozen.
--   * app.pos_order_by_tax: the items' discounts first, then the bill's
--     discount or coupon shared over what is left, then the voluntary service
--     charge, then GST or VAT. WITH NO ITEM DISCOUNT EVERY FIGURE IS 260's.
--   * app.pos_order_parts: each paper its own items' discounts, to the paisa.
--   * app.pos_discount_for and the coupon's least bill read what is left after
--     the items' discounts.
--
-- AND: "Need to some additional charges in the total billing like Service
-- Charges etc." pos_order_lines.charge marks a line that is a named charge
-- (Decoration, Cake cutting) with its amount. It is a packing line in all but
-- name (236): a bill line, never a dish, so no KOT, kitchen or stock; it stays
-- 'pending', so it is struck without a manager while the bill is open. It is
-- never the service charge, which is voluntary and has its own way (260).
--
-- Re-runnable, additive. The older files put their own bodies back on a replay
-- and this one, the last, restores these. Row security is the table's.
-- =============================================================================

alter table pos_order_lines
  add column if not exists discount_type   text,
  add column if not exists discount_value  numeric(10,2),
  add column if not exists discount_reason text,
  add column if not exists discount_by     uuid references staff(id),
  add column if not exists discount_at     timestamptz;

comment on column pos_order_lines.discount_value is
  'This item''s own discount as entered (353): percent or rupees by discount_type. '
  'Its rupees are app.pos_line_discount, never stored.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pos_order_lines_discount_whole') then
    alter table pos_order_lines add constraint pos_order_lines_discount_whole check (
      num_nonnulls(discount_type, discount_value, discount_reason, discount_by, discount_at) = 0
      or (num_nulls(discount_type, discount_value, discount_reason, discount_by, discount_at) = 0
          and discount_type in ('percent', 'fixed')
          and discount_value > 0
          and (discount_type = 'fixed' or discount_value <= 100)
          and length(btrim(discount_reason)) > 0));
  end if;

  -- A waiter's request for a discount may name one item (237 let only a
  -- strike name a line).
  if not exists (select 1 from pg_constraint where conname = 'pos_requests_line'
                    and pg_get_constraintdef(oid) like '%discount%') then
    alter table pos_requests drop constraint if exists pos_requests_line;
    alter table pos_requests add constraint pos_requests_line check (
      kind = 'discount' or (kind = 'strike_line') = (line_id is not null));
  end if;
end $$;


-- ── Other charges: a named charge on a bill ──────────────────────────────
alter table pos_order_lines add column if not exists charge boolean not null default false;
comment on column pos_order_lines.charge is
  'A named charge on a bill (353): Decoration, Cake cutting. Also packing = true, so '
  'everything that keeps a packing charge off a KOT keeps this off too.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pos_order_lines_charge') then
    alter table pos_order_lines add constraint pos_order_lines_charge check (
      not charge
      or (packing and item_id is null and kot_status = 'pending' and qty = 1 and unit_price > 0
          and discount_type is null
          and regexp_replace(lower(name), '[^a-z]', '', 'g') not like '%servicecharge%'));
  end if;

  -- One packing charge a bill (236); as many other charges as the guest agrees to.
  if (select indexdef from pg_indexes where indexname = 'pos_order_lines_one_packing') not like '%charge%' then
    drop index pos_order_lines_one_packing;
    create unique index pos_order_lines_one_packing
      on pos_order_lines (order_id) where packing and not voided and not charge;
  end if;
end $$;


-- ── The one place an item's discount becomes rupees ──────────────────────
create or replace function app.pos_line_discount(p_type text, p_value numeric, p_qty numeric, p_price numeric)
returns numeric
language sql immutable as $$
  select case p_type
           when 'percent' then round(round(p_qty * p_price, 2) * p_value / 100.0, 2)
           when 'fixed'   then least(p_value, round(p_qty * p_price, 2))
           else 0 end;
$$;
comment on function app.pos_line_discount(text, numeric, numeric, numeric) is
  'The rupees of one bill line''s own discount (353), never more than the line.';
grant execute on function app.pos_line_discount(text, numeric, numeric, numeric) to pms_app;

create or replace function app.pos_order_item_discount(p_order uuid)
returns numeric
language sql stable as $$
  select coalesce(sum(app.pos_line_discount(l.discount_type, l.discount_value, l.qty, l.unit_price)), 0)
    from pos_order_lines l
   where l.order_id = p_order and not l.voided;
$$;
comment on function app.pos_order_item_discount(uuid) is
  'The bill''s item discounts added up (353). Inside app.pos_order_total''s discount.';
grant execute on function app.pos_order_item_discount(uuid) to pms_app;


-- ── The bill's split: 260's body, with the items' own discounts first ────
create or replace function app.pos_order_by_tax(p_order uuid)
returns table (
  tax_scheme text,
  tax_rate   numeric,
  rate_net   numeric,   -- lines at this rate, before any discount
  discount   numeric,   -- its items' own discounts, and its share of the bill's
  taxable    numeric,   -- rate_net - discount + this group's service charge
  tax        numeric    -- on that
)
language sql stable as $$
  with ord as (
    select coalesce(o.discount_amount, 0) as want_disc, o.service_charge_pct as sc_pct
      from pos_orders o where o.id = p_order
  ),
  rates as (
    select l.tax_scheme, l.tax_rate, sum(round(l.qty * l.unit_price, 2)) as rate_net,
           sum(app.pos_line_discount(l.discount_type, l.discount_value, l.qty, l.unit_price)) as item_disc
      from pos_order_lines l
     where l.order_id = p_order and not l.voided
     group by l.tax_scheme, l.tax_rate
  ),
  -- What the bill's own discount is on: the lines after their own discounts.
  tot as (select coalesce(sum(r.rate_net - r.item_disc), 0) as net from rates r),
  capped as (
    select least((select want_disc from ord), (select net from tot)) as disc
  ),
  shared as (
    select
      r.tax_scheme,
      r.tax_rate,
      r.rate_net,
      r.item_disc,
      case when (select net from tot) = 0 then 0
           else round((select disc from capped) * (r.rate_net - r.item_disc)
                      / (select net from tot), 2)
      end as rate_disc,
      row_number() over (order by r.rate_net - r.item_disc desc, r.tax_rate, r.tax_scheme)
        as biggest_first
    from rates r
  ),
  settled_shares as (
    select
      s.tax_scheme,
      s.tax_rate,
      s.rate_net,
      s.item_disc + s.rate_disc + case when s.biggest_first = 1
                         then (select disc from capped) - sum(s.rate_disc) over ()
                         else 0 end as rate_disc
    from shared s
  ),
  sc_base as (
    select coalesce(sum(s.rate_net - s.rate_disc) filter (where s.tax_scheme = 'gst'), 0) as base
      from settled_shares s
  ),
  sc_total as (
    select coalesce(round((select sc_pct from ord) * (select base from sc_base) / 100.0, 2), 0) as total
  ),
  sc_shares as (
    select
      s.*,
      case when s.tax_scheme <> 'gst' or (select base from sc_base) = 0 then 0
           else round((select total from sc_total) * (s.rate_net - s.rate_disc)
                      / (select base from sc_base), 2)
      end as share,
      row_number() over (order by (s.tax_scheme = 'gst') desc, s.rate_net - s.rate_disc desc,
                                  s.tax_rate) as gst_first
    from settled_shares s
  ),
  with_service as (
    select
      x.tax_scheme, x.tax_rate, x.rate_net, x.rate_disc,
      x.share + case when x.gst_first = 1 and x.tax_scheme = 'gst'
                     then (select total from sc_total) - sum(x.share) over ()
                     else 0 end as service
    from sc_shares x
  )
  select
    w.tax_scheme,
    w.tax_rate,
    w.rate_net,
    w.rate_disc,
    w.rate_net - w.rate_disc + w.service,
    round((w.rate_net - w.rate_disc + w.service) * w.tax_rate / 100.0, 2)
  from with_service w
  order by w.tax_rate, w.tax_scheme;
$$;


-- ── A bill's percentage: of what is left after the items' discounts ──────
create or replace function app.pos_discount_for(p_order uuid, p_percent numeric)
returns numeric language sql stable as $$
  select round((coalesce((select net from app.pos_order_total(p_order)), 0)
                - app.pos_order_item_discount(p_order)) * p_percent / 100.0, 2);
$$;


-- ── Food and liquor apart: 279's body, each paper its own items' ─────────
create or replace function app.pos_order_parts(p_order uuid)
returns table (
  part       text,      -- 'food' or 'liquor'
  tax_scheme text,
  tax_rate   numeric,
  net        numeric,
  discount   numeric,
  service    numeric,
  taxable    numeric,
  tax        numeric
)
language sql stable as $$
  with items as (
    select l.tax_scheme, l.tax_rate,
           sum(app.pos_line_discount(l.discount_type, l.discount_value, l.qty, l.unit_price)) as disc
      from pos_order_lines l
     where l.order_id = p_order and not l.voided
     group by l.tax_scheme, l.tax_rate
  ),
  g as (
    -- `bill` is its share of the bill's own discount; `lft` what that is on.
    select t.*, t.taxable - t.rate_net + t.discount as service,
           t.discount - i.disc as bill, t.rate_net - i.disc as lft
      from app.pos_order_by_tax(p_order) t
      join items i on i.tax_scheme = t.tax_scheme and i.tax_rate = t.tax_rate
  ),
  liq as (
    select l.tax_scheme, l.tax_rate, sum(round(l.qty * l.unit_price, 2)) as net,
           sum(app.pos_line_discount(l.discount_type, l.discount_value, l.qty, l.unit_price)) as disc
      from pos_order_lines l
     where l.order_id = p_order and not l.voided and app.pos_line_on_liquor_bill(l.id)
     group by l.tax_scheme, l.tax_rate
  ),
  food_lines as (
    select distinct l.tax_scheme, l.tax_rate
      from pos_order_lines l
     where l.order_id = p_order and not l.voided and not app.pos_line_on_liquor_bill(l.id)
  ),
  share as (
    select g.tax_scheme, g.tax_rate, g.rate_net, g.discount, g.service, g.tax,
           liq.net as l_net,
           liq.disc + case when g.lft = 0 then 0 else round(g.bill * (liq.net - liq.disc) / g.lft, 2) end as l_disc,
           case when g.lft = 0 then 0 else round(g.service * (liq.net - liq.disc) / g.lft, 2) end as l_service,
           case when g.lft = 0 then 0 else round(g.tax * (liq.net - liq.disc) / g.lft, 2) end as l_tax
      from g join liq on liq.tax_scheme = g.tax_scheme and liq.tax_rate = g.tax_rate
  )
  select 'liquor', s.tax_scheme, s.tax_rate, s.l_net, s.l_disc, s.l_service,
         s.l_net - s.l_disc + s.l_service, s.l_tax
    from share s
  union all
  select 'food', g.tax_scheme, g.tax_rate,
         g.rate_net - coalesce(s.l_net, 0),
         g.discount - coalesce(s.l_disc, 0),
         g.service  - coalesce(s.l_service, 0),
         g.taxable  - coalesce(s.l_net - s.l_disc + s.l_service, 0),
         g.tax      - coalesce(s.l_tax, 0)
    from g
    join food_lines f on f.tax_scheme = g.tax_scheme and f.tax_rate = g.tax_rate
    left join share s on s.tax_scheme = g.tax_scheme and s.tax_rate = g.tax_rate
  order by 1, 2, 3;
$$;


-- ── A coupon's least bill: 261's body, on what is left ───────────────────
create or replace function app.pos_order_coupon_guard()
returns trigger
language plpgsql
as $$
declare
  p record;
  v_net numeric;
begin
  if new.promotion_id is null or new.promotion_id is not distinct from old.promotion_id then
    return new;
  end if;
  -- Locked: the second till waits here and then counts the first one's use.
  select * into p from pos_promotions where id = new.promotion_id for update;
  if not p.is_coupon and p.valid_from is null and p.valid_to is null
     and p.max_uses is null and p.min_bill is null then
    return new;
  end if;
  if not p.is_active then
    raise exception 'Coupon % is switched off.', p.code using errcode = '23514';
  end if;
  if (p.valid_from is not null and new.business_date < p.valid_from)
     or (p.valid_to is not null and new.business_date > p.valid_to) then
    raise exception 'Coupon % is not valid on %.', p.code, new.business_date using errcode = '23514';
  end if;
  if p.max_uses is not null
     and (select count(*) from pos_orders o
           where o.promotion_id = p.id and o.status <> 'abandoned' and o.id <> new.id) >= p.max_uses then
    raise exception 'Coupon % has been used % times, its limit.', p.code, p.max_uses using errcode = '23514';
  end if;
  if p.min_bill is not null then
    select net - app.pos_order_item_discount(new.id) into v_net from app.pos_order_total(new.id);
    if coalesce(v_net, 0) < p.min_bill then
      raise exception 'Coupon % needs a bill of at least %.', p.code, p.min_bill using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
