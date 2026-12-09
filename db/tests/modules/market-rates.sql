-- =============================================================================
-- MARKET RATES — rival prices from TripAdvisor (migration 311, release 40)
-- =============================================================================
-- Builds its own property and leaves it, like shared.sql.
-- =============================================================================
do $$
declare
  h uuid; r uuid; n int;
begin
  h := app.provision_property_unchecked('MRT', 'Rivals TripAdvisor', 'Nowhere');
  insert into market_rivals (hotel_id, name, tripadvisor_key) values (h, 'City Park', 'g1010180-d1545156')
  returning id into r;

  perform test.raises('rivals tripadvisor', 'a key that is not g...-d... is refused',
    format($q$update market_rivals set tripadvisor_key = 'Hotel_Review-g1' where id = %L$q$, r), '23514');
  perform test.raises('rivals tripadvisor', 'the same TripAdvisor hotel is a rival once',
    format($q$insert into market_rivals (hotel_id, name, tripadvisor_key) values (%L, 'Again', 'g1010180-d1545156')$q$, h),
    '23505');
  perform test.raises('rivals tripadvisor', 'the area keeps only a g-number',
    format($q$insert into market_rival_settings (hotel_id, tripadvisor_area) values (%L, 'g1-d2')$q$, h), '23514');

  -- Switched off (no row): nothing kept, in either table.
  n := app.market_rival_prices_record(h, 'tripadvisor', jsonb_build_array(jsonb_build_object(
         'rivalId', r, 'stayDate', '2026-12-12', 'site', 'agoda', 'status', 'found', 'price', 2318)));
  perform test.ok('rivals tripadvisor', 'nothing is kept while its switch is off', n = 0);
  n := app.market_rates_record_tripadvisor(h, '2026-12-12', '[{"competitor": "City Park", "price": 2318}]');
  perform test.ok('rivals tripadvisor', 'nor in market_rates', n = 0);

  insert into market_rival_settings (hotel_id, tripadvisor_on) values (h, true);
  n := app.market_rival_prices_record(h, 'tripadvisor', jsonb_build_array(
         jsonb_build_object('rivalId', r, 'stayDate', '2026-12-12', 'site', 'agoda', 'status', 'found', 'price', 2318),
         jsonb_build_object('rivalId', r, 'stayDate', '2026-12-13', 'site', 'tripadvisor', 'status', 'no_price', 'price', null)));
  perform test.ok('rivals tripadvisor', 'switched on, a price and a no-price line are kept', n = 2);
  perform test.raises('rivals tripadvisor', 'a no-price line never carries a price',
    format($q$select app.market_rival_prices_record(%L, 'tripadvisor',
              '[{"rivalId": "%s", "stayDate": "2026-12-14", "site": "agoda", "status": "no_price", "price": 1}]')$q$, h, r),
    '23514');
  n := app.market_rates_record_tripadvisor(h, '2026-12-12', '[{"competitor": "City Park", "price": 2318}]');
  perform test.ok('rivals tripadvisor', 'the lowest goes into market_rates as TripAdvisor',
    n = 1 and exists (select 1 from market_rates where hotel_id = h and source = 'TripAdvisor' and lowest_price = 2318));
  perform test.ok('rivals tripadvisor', 'the third switch is audited',
    exists (select 1 from pg_trigger where tgname = 'market_rival_settings_audit'
             and pg_get_triggerdef(oid) like '%tripadvisor_on%'));
end $$;
