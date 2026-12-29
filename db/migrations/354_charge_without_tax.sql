-- =============================================================================
-- 354 - a charge on a restaurant bill with no tax on it
-- =============================================================================
-- THE OWNER, 30 DECEMBER: "Need to add additional Charges in bill but tax should
-- not be apply on that ... Service Charges, One Day Liquor Permit by Excise", and
-- "this needs to be like an option ... it's their discretion".
--
--   * tax_scheme 'none' beside 'gst' and 'vat': only a named charge (353) may
--     carry it on a restaurant bill, always at 0. On a guest's bill it is the
--     posting of such a charge. Every GST and VAT document, register and return
--     reads its own scheme by name, so it is on none of them.
--   * It is the exact amount typed: the bill's discount or coupon is not on it
--     (app.pos_order_discountable), nor the percentage service charge, which is
--     on GST lines only. A discount given to one line was never allowed on a charge.
--   * A charge may now be named a service charge. The till asks first that the
--     guest agreed, and the bill says "(voluntary)" (CCPA, 4 July 2022).
--
-- WITH NO SUCH CHARGE EVERY FIGURE IS 353's. Re-runnable, additive: the older
-- files put their own bodies back on a replay and this one, the last, restores
-- these.
-- =============================================================================

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pos_order_lines_tax_scheme_known'
                    and pg_get_constraintdef(oid) like '%none%') then
    alter table pos_order_lines drop constraint if exists pos_order_lines_tax_scheme_known;
    alter table pos_order_lines add constraint pos_order_lines_tax_scheme_known
      check (tax_scheme in ('gst', 'vat') or (tax_scheme = 'none' and charge and tax_rate = 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'folio_postings_tax_scheme_known'
                    and pg_get_constraintdef(oid) like '%none%') then
    alter table folio_postings drop constraint if exists folio_postings_tax_scheme_known;
    alter table folio_postings add constraint folio_postings_tax_scheme_known
      check (tax_scheme in ('gst', 'vat') or (tax_scheme = 'none' and tax_rate = 0 and tax_amount = 0));
  end if;
  if exists (select 1 from pg_constraint where conname = 'pos_order_lines_charge'
                and pg_get_constraintdef(oid) like '%servicecharge%') then
    alter table pos_order_lines drop constraint pos_order_lines_charge;
    alter table pos_order_lines add constraint pos_order_lines_charge check (
      not charge
      or (packing and item_id is null and kot_status = 'pending' and qty = 1 and unit_price > 0
          and discount_type is null));
  end if;
end $$;

comment on column pos_order_lines.tax_scheme is
  'Which tax tax_rate is: ''gst'' (halved into CGST and SGST), ''vat'' (alcohol, D21-91 - one '
  'line, never halved) or ''none'' (a named charge with no tax, 354). Copied onto the line when '
  'it is rung, like the rate.';
comment on column folio_postings.tax_scheme is
  'Which tax tax_rate and tax_amount are: ''gst'', ''vat'' (alcohol, D21-91) or ''none'' (a '
  'restaurant bill''s charge with no tax, 354). A reversal always carries the scheme of the '
  'posting it reverses.';


-- ── What a bill's discount or coupon is on ───────────────────────────────
create or replace function app.pos_order_discountable(p_order uuid)
returns numeric
language sql stable as $$
  select coalesce(sum(round(l.qty * l.unit_price, 2)
                      - app.pos_line_discount(l.discount_type, l.discount_value, l.qty, l.unit_price)), 0)
    from pos_order_lines l
   where l.order_id = p_order and not l.voided and l.tax_scheme <> 'none';
$$;
comment on function app.pos_order_discountable(uuid) is
  'What a bill''s own discount or coupon is on (354): its lines after their own discounts, '
  'without the charges that carry no tax.';
grant execute on function app.pos_order_discountable(uuid) to pms_app;

create or replace function app.pos_discount_for(p_order uuid, p_percent numeric)
returns numeric language sql stable as $$
  select round(app.pos_order_discountable(p_order) * p_percent / 100.0, 2);
$$;


-- ── The bill's split: 353's body, a charge with no tax kept whole ────────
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
  -- What the bill's own discount is on: the lines after their own discounts,
  -- and never a charge with no tax (354).
  tot as (select coalesce(sum(r.rate_net - r.item_disc) filter (where r.tax_scheme <> 'none'), 0) as net from rates r),
  capped as (
    select least((select want_disc from ord), (select net from tot)) as disc
  ),
  shared as (
    select
      r.tax_scheme,
      r.tax_rate,
      r.rate_net,
      r.item_disc,
      case when r.tax_scheme = 'none' or (select net from tot) = 0 then 0
           else round((select disc from capped) * (r.rate_net - r.item_disc)
                      / (select net from tot), 2)
      end as rate_disc,
      row_number() over (order by r.tax_scheme = 'none', r.rate_net - r.item_disc desc, r.tax_rate, r.tax_scheme)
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


-- ── A coupon's least bill: 353's body, on what it is on ──────────────────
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
    v_net := app.pos_order_discountable(new.id);
    if coalesce(v_net, 0) < p.min_bill then
      raise exception 'Coupon % needs a bill of at least %.', p.code, p.min_bill using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
