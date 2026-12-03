-- =============================================================================
-- 290 · PETTY CASH: MONEY IN, AND THE PROOF (the owner, 3 December)
-- =============================================================================
-- "Petty cash: where its credit is added, and all expenses recorded with
-- proof, like an image."
--
-- MONEY IN SAYS WHO GAVE IT. A "Cash in" (kind 'top_up') at the desk's drawer
-- or a restaurant's tin is petty cash received: `source` is who gave it -
-- the owner, the office, a bank withdrawal, or other (the reason line says
-- more). Required of a NEW one by the two routes that record it; one from
-- before today has none and shows a dash, so the column stays nullable and
-- nothing here invents a source for an old one. Its slip's photo is an
-- `attachments` row, as an expense's bill is (245).
--
-- THE PROOF. `hotels.expense_photo_required`: on, an expense cannot be saved
-- without its bill's photo - the two routes refuse it (the photo travels in
-- the same request). Default off: what every hotel did before today.
--
-- Re-runnable: replayed on every deploy.
-- =============================================================================

alter table pos_cash_movements add column if not exists source text;
alter table cashier_movements  add column if not exists source text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pos_cash_movements_source_known') then
    alter table pos_cash_movements add constraint pos_cash_movements_source_known check (
      source is null or (kind = 'top_up' and source in ('owner', 'office', 'bank', 'other')));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cashier_movements_source_known') then
    alter table cashier_movements add constraint cashier_movements_source_known check (
      source is null or (kind = 'top_up' and source in ('owner', 'office', 'bank', 'other')));
  end if;
end $$;

comment on column pos_cash_movements.source is
  'Who gave a Cash in (3 December 2026): owner, office, bank (a withdrawal) or other. '
  'Null on money in recorded before then, and on every other kind.';
comment on column cashier_movements.source is
  'Who gave a Cash in (3 December 2026): owner, office, bank (a withdrawal) or other. '
  'Null on money in recorded before then, and on every other kind.';

alter table hotels add column if not exists expense_photo_required boolean not null default false;
comment on column hotels.expense_photo_required is
  'On: an expense from the desk''s drawer or a restaurant''s tin is refused without its bill''s photo '
  '(3 December 2026). Off by default.';
grant update (expense_photo_required) on hotels to pms_app;

-- A test hotel copies it, as every setting (271's way of adding one).
do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('expense_photo_required' in d) = 0 then
    execute replace(d, $q$('id', false)$q$, $q$('expense_photo_required', true), ('id', false)$q$);
  end if;
end $$;
