-- =============================================================================
-- Release 27 · undo release-27-hide-hotels.sql
-- =============================================================================
-- Opens the same six again - AMRT, HGLM, SHI, SHIT, TEWST, THGLM - exactly as
-- the Properties screen's Reopen does. Nothing else is touched. One
-- transaction, re-runnable, prints the hotels before and after. Run on the
-- server:
--   sudo -u postgres psql -d fidato -v ON_ERROR_STOP=1 -f /opt/fidato/deploy/release-27-unhide-hotels.sql
-- =============================================================================

begin;

select code, name, is_active as open, test_of is not null as test
  from hotels order by code;

update hotels set is_active = true
 where code in ('AMRT', 'HGLM', 'SHI', 'SHIT', 'TEWST', 'THGLM')
   and not is_active;

select code, name, is_active as open, test_of is not null as test
  from hotels order by code;

commit;
