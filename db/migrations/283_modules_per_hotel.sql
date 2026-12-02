-- =============================================================================
-- 287 · Modules on or off per hotel: the minibar first (the owner, 2 December:
--       "All hotels don't have minibar - that's a configuration setting")
-- =============================================================================
-- Six more per-hotel modules, switched in Setup -> Modules by the owner or an
-- Admin like the others (maySwitchModules): `minibar`, `wake_up_calls`,
-- `lost_property`, `work_orders`, `checklists`, `guest_requests`. OFF means
-- gone from every menu and refused by the API (api/src/moduleGate.ts).
--
-- THE DEFAULTS, BY USE, so no live hotel loses something it uses:
--   minibar         ON if the hotel has ever had a minibar item, a minibar
--                   record, or a bill line in the minibar category; else OFF.
--   wake_up_calls   ON if it has ever had a wake-up call; else OFF.
--   lost_property   ON if it has ever logged lost property; else OFF.
--   work_orders     ON if it has ever had a work order that is not a guest's
--                   request (housekeeping.ts's NOT_A_GUEST_REQUEST); else OFF.
--   checklists      ON if it has ever had a checklist, a ticked checklist, or
--                   its "rooms are marked through their checklist" switch on;
--                   else OFF.
--   guest_requests  ON if it has ever had a guest's in-stay request (a work
--                   order on a stay, in housekeeping or food); else OFF.
-- ON is an absent row (app.module_enabled reads it ON, as pos and bar_stock);
-- OFF is a row written here. A hotel added later starts with all six OFF:
-- the Add a property route writes the rows (admin.ts, D27-369's way).
--
-- Re-runnable: a row somebody has written since is never overwritten.
-- =============================================================================

-- ── The modules' names (178's way: added once, never narrowed on a replay) ──
do $$
declare def text; m text;
begin
  foreach m in array array['minibar', 'wake_up_calls', 'lost_property', 'work_orders',
                           'checklists', 'guest_requests'] loop
    select pg_get_constraintdef(oid) into def from pg_constraint
     where conrelid = 'hotel_modules'::regclass and conname = 'hotel_modules_known';
    if def not like '%''' || m || '''%' then
      alter table hotel_modules drop constraint hotel_modules_known;
      execute 'alter table hotel_modules add constraint hotel_modules_known '
           || replace(def, 'ARRAY[', 'ARRAY[''' || m || '''::text, ');
    end if;
  end loop;
end $$;

-- ── On unless switched off (239's, with the six in the list) ────────────────
create or replace function app.module_enabled(p_hotel uuid, p_module text)
returns boolean language sql stable as $$
  select coalesce(
    (select is_enabled from hotel_modules
      where hotel_id = p_hotel and module = p_module),
    p_module in ('pos', 'booking_company', 'booking_gst', 'booking_extras',
                 'booking_notes', 'bar_stock',
                 'minibar', 'wake_up_calls', 'lost_property', 'work_orders',
                 'checklists', 'guest_requests')
  );
$$;

comment on function app.module_enabled(uuid, text) is
  'True when the property has this module. Absent rows mean ON for pos, for New booking''s '
  'sections (159), for bar_stock (239) and for the six of 287 (minibar, wake-up calls, lost '
  'property, work orders, checklists, guest requests), OFF for everything else.';

-- ── The defaults: OFF where never used (the header's rules) ─────────────────
insert into hotel_modules (hotel_id, module, is_enabled)
select h.id, m.module, false
  from hotels h
 cross join (values ('minibar'), ('wake_up_calls'), ('lost_property'), ('work_orders'),
                    ('checklists'), ('guest_requests')) as m(module)
 where not case m.module
   when 'minibar' then
        exists (select 1 from minibar_items   x where x.hotel_id = h.id)
     or exists (select 1 from minibar_records x where x.hotel_id = h.id)
     or exists (select 1 from folio_postings  x where x.hotel_id = h.id and x.category = 'minibar')
   when 'wake_up_calls' then exists (select 1 from wake_up_calls x where x.hotel_id = h.id)
   when 'lost_property' then exists (select 1 from lost_items    x where x.hotel_id = h.id)
   when 'work_orders' then exists (
        select 1 from work_orders w where w.hotel_id = h.id
           and not (w.reservation_id is not null and w.category in ('housekeeping', 'fnb')))
   when 'checklists' then h.checklists_required
     or exists (select 1 from hk_checklists     x where x.hotel_id = h.id)
     or exists (select 1 from hk_checklist_runs x where x.hotel_id = h.id)
   when 'guest_requests' then exists (
        select 1 from work_orders w where w.hotel_id = h.id
           and w.reservation_id is not null and w.category in ('housekeeping', 'fnb'))
 end
on conflict (hotel_id, module) do nothing;

-- ── The guest's page offers a wake-up call only where they are on ───────────
-- Behind the code (online-checkin rule 8), as 183's two: the stay through
-- app.guest_unlocked; false for a link that is not unlocked.
create or replace function app.guest_wake_up_offered(p_token_hash text, p_unlock_hash text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select coalesce((select app.module_enabled(v.hotel_id, 'wake_up_calls')
                     from app.guest_unlocked(p_token_hash, p_unlock_hash) v), false);
$fn$;

revoke all on function app.guest_wake_up_offered(text, text) from public;
grant execute on function app.guest_wake_up_offered(text, text) to pms_app;
