-- =============================================================================
-- Release 27 · hide every hotel but Amrapali and Fidato Xpress Viman Nagar
-- (the owner, 2 December 2026)
-- =============================================================================
-- "Remove all other hotels except Amrapali; leave only Amrapali and Fidato
-- Xpress Viman Nagar." HIDDEN, NOT DELETED: `is_active = false` (078) is the
-- Properties screen's own Close. A hidden hotel keeps every booking, bill and
-- invoice it ever had; it leaves every picker, menu and group figure, nobody
-- lands in it, and no job works for it (no SU, CRS, guest message, invoice or
-- report email - migration 289). Undo: release-27-unhide-hotels.sql.
--
-- Exactly these six, by code: AMRT (Amrapali's test hotel), HGLM, SHI, SHIT,
-- TEWST, THGLM. AMR, FXVM and the training hotel DEMO are not touched.
--
-- Like the screen's Close, it refuses a REAL hotel with a guest still checked
-- in (its folio would be out of reach), saying which; nothing is changed then.
-- A test hotel's practice guests do not stop it.
--
-- One transaction. Re-runnable: a hotel already hidden stays hidden. Prints
-- the hotels before and after. Plain SQL - no psql commands - so the tests run
-- the very file. Run on the server (deploy/README.md, "release 27"):
--   sudo -u postgres psql -d fidato -v ON_ERROR_STOP=1 -f /opt/fidato/deploy/release-27-hide-hotels.sql
-- =============================================================================

begin;

select code, name, is_active as open, test_of is not null as test
  from hotels order by code;

do $$
declare v_who text;
begin
  select string_agg(format('%s (%s checked in)', h.code, n.n), ', ' order by h.code) into v_who
    from hotels h
    cross join lateral (select count(*) as n from reservations r
                         where r.hotel_id = h.id and r.status = 'checked_in') n
   where h.code in ('AMRT', 'HGLM', 'SHI', 'SHIT', 'TEWST', 'THGLM')
     and h.test_of is null and h.is_active and n.n > 0;
  if v_who is not null then
    raise exception 'Not hidden: guests are still checked in at %. Check them out first. Nothing was changed.', v_who;
  end if;
end $$;

update hotels set is_active = false
 where code in ('AMRT', 'HGLM', 'SHI', 'SHIT', 'TEWST', 'THGLM')
   and is_active;

select code, name, is_active as open, test_of is not null as test
  from hotels order by code;

commit;
