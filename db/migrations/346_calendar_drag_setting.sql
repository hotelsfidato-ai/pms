-- =============================================================================
-- 346 · Drag on the Calendar, one switch per hotel, off
--       (the owner's D22D-2, 22 December 2026: "Add all the options, but don't
--       make it default right now. Don't break the current system.")
-- =============================================================================
-- With the switch on, the Calendar takes three drags, each of which only OPENS
-- a dialog the desk already has, filled in: across empty nights (New booking),
-- a bar to another room (Move room, the booking's own dates), a bar's end
-- (Change dates). Nothing is saved by a drop; the dialog's confirm goes
-- through the same endpoints and the same gates as from the menu, so no
-- permission and no rule changes here. Off (every hotel, new ones too): the
-- Calendar is as it was.
--
-- Set on Settings > Front desk rules (PATCH /:code/desk-settings, whoever may
-- change the hotel's setup, as day use, 301). A test hotel copies it, as every
-- front desk setting (271's way). Re-runnable.
-- =============================================================================

alter table hotels add column if not exists calendar_drag boolean not null default false;
comment on column hotels.calendar_drag is
  'D22D-2: drag on the Calendar opens New booking, Move room or Change dates, filled in; '
  'nothing is saved by a drop. Off (the default): the Calendar as it was.';
grant update (calendar_drag) on hotels to pms_app;

do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('calendar_drag' in d) = 0 then
    if position($q$('id', false)$q$ in d) = 0 then
      raise exception 'test_hotel_hotels_columns has changed: patch it by hand';
    end if;
    execute replace(d, $q$('id', false)$q$, $q$('calendar_drag', true), ('id', false)$q$);
  end if;
end $$;
