-- =============================================================================
-- 293 · A manager closes another person's drawer (the owner, 4 December 2026)
-- =============================================================================
-- Viman Nagar, 3-4 December: a drawer opened by a cash payment at 18:03 was
-- left open overnight, and only its holder could close it, so the night audit
-- stood still. The owner's decision: the GM or the owner counts and closes it
-- for them, with a written reason. `closed_by` already records who closed it;
-- this is the reason, kept with the drawer.
--
-- Null on every close by the drawer's own holder, and on every close before
-- this. The route asks for it when the closer is not the holder. Re-runnable.
-- =============================================================================

alter table cashier_shifts add column if not exists closed_for_reason text;

comment on column cashier_shifts.closed_for_reason is
  'Why somebody else (the GM or the owner) counted and closed this drawer for '
  'its holder (the owner, 4 December 2026). Null when the holder closed it.';
