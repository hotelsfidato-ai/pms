-- =============================================================================
-- 307 · Two things the release 39 lanes left out, found by the full gates run of
-- 7 December (each lane's own database checks passed on its own copy).
--
-- 1. Suggested rates' three tables (303) are in no test-hotel class (212). A
--    test hotel never copies them, like the channel manager's and rivals'
--    prices: its floors, rivals and approvals are set on the test hotel itself.
-- 2. guest_consents.guest_id (302) points at a guest without the mixing guard:
--    a real hotel's consent never names a test hotel's guest, nor the reverse.
-- Re-runnable.
-- =============================================================================

do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('rate_approvals' in d) = 0 then
    if position($q$('market_rates', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('market_rates', 'never')$q$,
      $q$('market_rates', 'never'), ('rate_bounds', 'never'), ('rate_comp_set', 'never'), ('rate_approvals', 'never')$q$);
  end if;
end $$;

drop trigger if exists guest_consents_keeps_sides on guest_consents;
create trigger guest_consents_keeps_sides
  before insert or update of hotel_id, guest_id on guest_consents
  for each row execute function app.keep_sides('guest_id', 'guests');
