-- =============================================================================
-- 279 · A menu section on the liquor bill (Amrapali, 29 November 2026)
-- =============================================================================
-- "In food & liquor separate bills, cigarette should be added in liquor bill."
-- Since 276 the two papers split by tax scheme: VAT lines on the Liquor bill,
-- everything else on the Food bill. Cigarettes are sold under GST (a Bar
-- section), so they printed with the food. The master's recommendation
-- (D27-396), recorded as such:
--
--   * pos_menu_categories.on_liquor_bill - a tick per menu section, "Prints on
--     the liquor bill". Off by default; the GM ticks Cigarettes. Alcohol (VAT)
--     is always on the liquor bill, ticked or not.
--   * app.pos_line_on_liquor_bill(line) - one line's paper: a VAT line, a line
--     in an alcohol or ticked section, or an add-on under such a dish. A line
--     with no dish (typed) goes with the food.
--   * app.pos_order_parts(order) - app.pos_order_by_tax's groups cut into the
--     food and liquor parts by each part's share of the group's net, to the
--     paisa: the liquor part is rounded, the food part is the rest, so the two
--     add up to each group exactly. A group wholly on one paper is that paper's
--     whole, so the VAT bill (all VAT lines) is still exactly the VAT part.
--
-- How the bill prints only: the sale, its tax, its VAT bill and its payment are
-- one, as before. Re-runnable.
-- =============================================================================

alter table pos_menu_categories add column if not exists on_liquor_bill boolean not null default false;

comment on column pos_menu_categories.on_liquor_bill is
  'Prints on the Liquor bill when food and liquor are billed apart (Amrapali, 29 Nov 2026): '
  'cigarettes, for example. Alcohol always does, whatever this says.';

create or replace function app.pos_line_on_liquor_bill(p_line bigint)
returns boolean
language sql stable as $$
  select l.tax_scheme = 'vat' or d.tax_scheme = 'vat'
         or coalesce(c.tax_kind = 'alcohol' or c.on_liquor_bill, false)
    from pos_order_lines l
    /* An add-on follows the dish it hangs under. */
    join pos_order_lines d on d.id = coalesce(l.parent_line_id, l.id)
    left join pos_menu_items i on i.id = d.item_id
    left join pos_menu_categories c on c.id = i.category_id
   where l.id = p_line;
$$;

comment on function app.pos_line_on_liquor_bill(bigint) is
  'Whether a bill line prints on the Liquor bill (279): VAT, an alcohol or ticked section, or under such a dish.';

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
  with g as (
    select t.*, t.taxable - t.rate_net + t.discount as service
      from app.pos_order_by_tax(p_order) t
  ),
  liq as (
    select l.tax_scheme, l.tax_rate, sum(round(l.qty * l.unit_price, 2)) as net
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
           case when g.rate_net = 0 then 0 else round(g.discount * liq.net / g.rate_net, 2) end as l_disc,
           case when g.rate_net = 0 then 0 else round(g.service  * liq.net / g.rate_net, 2) end as l_service,
           case when g.rate_net = 0 then 0 else round(g.tax      * liq.net / g.rate_net, 2) end as l_tax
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

comment on function app.pos_order_parts(uuid) is
  'app.pos_order_by_tax cut into the Food and Liquor bills (279): each part''s share of every group, '
  'liquor rounded and food the rest, so the parts add up to the bill to the paisa.';

grant execute on function app.pos_line_on_liquor_bill(bigint) to pms_app;
grant execute on function app.pos_order_parts(uuid) to pms_app;
