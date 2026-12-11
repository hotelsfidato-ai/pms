-- =============================================================================
-- 320 · Who may ask the store (release 43, lane STORE; FLOWS-20 item 16)
-- =============================================================================
-- The kitchen and housekeeping ask the store for items (an `ask` in
-- stock_documents, 319). Who may ask is a SETTING per property, as who may ask
-- to buy is (116's purchase_requesters, D18-2): a role, not a person; switched,
-- never deleted; changed by the owner or an administrator without a deploy.
--
-- No row for a role is its default: the owner, an administrator, the GM, the
-- hotel manager, the Inventory Manager, the kitchen manager, the chef and
-- housekeeping may ask. A row switches a role on or off. The bar asks through
-- its own screen (238) and is not on by default.
-- Re-runnable.
-- =============================================================================

create table if not exists store_askers (
  hotel_id   uuid not null references hotels(id) on delete cascade,
  role       text not null,
  may_ask    boolean not null,
  changed_by uuid not null references staff(id),
  changed_at timestamptz not null default now(),
  primary key (hotel_id, role),
  constraint store_askers_role_valid check (role = any (app.assignable_roles()))
);
comment on table store_askers is
  'Who may ask the store for items, per property (320). No row: the default list in app.may_ask_store.';

alter table store_askers enable row level security;
alter table store_askers force row level security;
drop policy if exists hotel_isolation on store_askers;
create policy hotel_isolation on store_askers
  using (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
revoke all on store_askers from pms_app;
grant select, insert, update (may_ask, changed_by, changed_at) on store_askers to pms_app;

create or replace function app.store_asker_default(p_role text)
returns boolean
language sql
immutable
as $$
  select p_role = any (array['owner', 'admin', 'gm', 'hotel_manager', 'stores', 'kitchen_manager', 'chef',
                             'housekeeping'])
$$;
grant execute on function app.store_asker_default(text) to pms_app;

-- May the person signed in ask the store here? A group administrator counts as
-- the owner (116's may_raise_purchase).
create or replace function app.may_ask_store(p_hotel uuid)
returns boolean
language sql
stable
as $fn$
  select exists (
    select 1 from staff s
     where s.id = app.current_user_id() and s.is_active
       and (
         (s.is_group_admin and coalesce(
            (select a.may_ask from store_askers a where a.hotel_id = p_hotel and a.role = 'owner'),
            app.store_asker_default('owner')))
         or exists (
            select 1 from staff_hotels sh
             where sh.staff_id = s.id and sh.hotel_id = p_hotel
               and coalesce((select a.may_ask from store_askers a
                              where a.hotel_id = p_hotel and a.role = sh.role),
                            app.store_asker_default(sh.role))))
  )
$fn$;
grant execute on function app.may_ask_store(uuid) to pms_app;

-- A test hotel copies the setting (setup, as the purchase requesters).
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('store_askers' in d) = 0 then
    if position($q$('stock_levels', 'setup')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('stock_levels', 'setup')$q$, $q$('stock_levels', 'setup'), ('store_askers', 'setup')$q$);
  end if;
end $$;
