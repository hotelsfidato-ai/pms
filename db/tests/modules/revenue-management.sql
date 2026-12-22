-- =============================================================================
-- REVENUE MANAGEMENT — pricing rules, which make suggestions (349, D22D-4)
-- =============================================================================
-- Builds its own property and leaves it, like shared.sql. Who may write is
-- asked through the API and the policies in pricingRules.test.ts.
-- =============================================================================
do $$
declare
  h uuid; r uuid;
  rule text := $q$insert into rate_rules (hotel_id, name, position, kind, change, unit, %s) values (%L, 'T', 1, %L, %s, %L, %s)$q$;
begin
  h := app.provision_property_unchecked('PRR', 'Pricing Rules', 'Nowhere');

  perform test.ok('pricing rules', 'no hotel is switched on by the migration, a new one neither',
    not exists (select 1 from rate_rule_settings where is_on));
  insert into rate_rule_settings (hotel_id) values (h);
  perform test.ok('pricing rules', 'the switch is off until somebody says on',
    (select not is_on from rate_rule_settings where hotel_id = h));

  -- Each kind says when it applies: a blank answer is refused, never "always".
  perform test.raises('pricing rules', 'a month rule with no month is refused',
    format(rule, 'months', h, 'month', 10, 'percent', 'null'), '23514');
  perform test.raises('pricing rules', 'month 13 is refused',
    format(rule, 'months', h, 'month', 10, 'percent', '''{13}'''), '23514');
  perform test.raises('pricing rules', 'a weekday rule with no day is refused',
    format(rule, 'weekdays', h, 'weekday', 10, 'percent', '''{}'''), '23514');
  perform test.raises('pricing rules', 'a season with no last night is refused',
    format(rule, 'date_from', h, 'season', 10, 'percent', '''2027-01-01'''), '23514');
  perform test.raises('pricing rules', 'an occupancy past 100% is refused',
    format(rule, 'occ_from, occ_to', h, 'occupancy', 10, 'percent', '50, 101'), '23514');
  perform test.raises('pricing rules', 'days before arrival with no start is refused',
    format(rule, 'days_to', h, 'lead_time', 10, 'percent', '5'), '23514');
  perform test.raises('pricing rules', 'last minute with no number of days is refused',
    format(rule, 'occ_to', h, 'last_minute', 10, 'percent', '40'), '23514');
  perform test.raises('pricing rules', 'a kind nobody made is refused',
    format(rule, 'days_to', h, 'moon', 10, 'percent', '5'), '23514');
  perform test.raises('pricing rules', 'a change of nothing is refused',
    format(rule, 'weekdays', h, 'weekday', 0, 'percent', '''{5}'''), '23514');
  perform test.raises('pricing rules', 'a rate taken down by all of it is refused',
    format(rule, 'weekdays', h, 'weekday', -100, 'percent', '''{5}'''), '23514');
  perform test.raises('pricing rules', 'a ceiling under the floor is refused',
    format(rule, 'weekdays, floor_rate, ceiling_rate', h, 'weekday', 10, 'percent', '''{5}'', 4000, 3000'), '23514');

  insert into rate_rules (hotel_id, name, position, kind, change, unit, weekdays)
  values (h, 'Weekend', 1, 'weekday', 10, 'percent', '{5,6}') returning id into r;
  perform test.ok('pricing rules', 'a good one is kept, and audited',
    exists (select 1 from audit_log where table_name = 'rate_rules' and row_id = r::text and action = 'INSERT'));
  perform test.ok('pricing rules', 'both tables are kept to their hotel, for their owner too',
    (select bool_and(relrowsecurity and relforcerowsecurity) from pg_class where relname in ('rate_rules', 'rate_rule_settings')));
end $$;
