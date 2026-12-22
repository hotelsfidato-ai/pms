-- =============================================================================
-- RESERVATIONS — the module's own assertions
-- =============================================================================
-- One file per service (docs/SERVICE-FOLDERS-PLAN.md); run after suite.sql, in
-- the same session. Everything here builds its own property and removes it,
-- so it depends on nothing the suite left behind and leaves nothing for what
-- runs next.
-- =============================================================================


-- =============================================================================
-- A BOOKING SENT TWICE IS ONE BOOKING (091, RES-3)
-- =============================================================================
-- The API answers a repeat politely before it writes anything. This is the part
-- that holds when two copies race past that check: the database refuses the
-- second line 1, whoever sent it.
--
--   1. the same sender's reference, from the same channel, cannot make line 1
--      twice;
--   2. but the same reference from ANOTHER channel is a different booking;
--   3. one request's several rooms share a reference and differ by line;
--   4. the desk's bookings carry no reference and never collide;
--   5. a line number is meaningless without its reference, channel and
--      fingerprint, and is refused alone.
-- =============================================================================
do $$
declare
  h uuid; dlx uuid; g uuid; src_a uuid; src_b uuid; n int;
  base text := $b$insert into reservations
      (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
       agreed_rate, booking_source_id, ota_reference, ota_line, ota_fingerprint)
    values (%L, %L, %L, %L, date '2028-02-01', date '2028-02-03', 3000,
            %s, %s, %s, %s)$b$;
begin
  h := app.provision_property_unchecked('RSX','Repeat Booking Test','Nowhere');
  select id into dlx from room_types where hotel_id = h and code = 'DLX';
  insert into guests (full_name) values ('RES-3 fixture guest') returning id into g;

  select id into src_a from booking_sources where is_active order by created_at, id limit 1;
  select id into src_b from booking_sources where is_active and id <> src_a
   order by created_at, id limit 1;

  perform test.ok('repeat-booking','the fixture has a room type, a guest and two channels',
    dlx is not null and g is not null and src_a is not null and src_b is not null);

  -- ---------- 1 · the first copy lands ----------
  perform test.allows('repeat-booking','a sender''s booking is stored with its reference and line',
    format(base, h, 'RSX-1', g, dlx,
           quote_literal(src_a), quote_literal('OTA-777'), '1', quote_literal('fp-one')));

  -- ---------- the second copy's line 1 does not ----------
  perform test.raises('repeat-booking','the same reference from the same channel cannot make line 1 twice',
    format(base, h, 'RSX-2', g, dlx,
           quote_literal(src_a), quote_literal('OTA-777'), '1', quote_literal('fp-one')),
    '23505');

  -- ---------- 3 · one request, several rooms ----------
  perform test.allows('repeat-booking','the second room of the same request is line 2, and is allowed',
    format(base, h, 'RSX-3', g, dlx,
           quote_literal(src_a), quote_literal('OTA-777'), '2', quote_literal('fp-one')));

  -- ---------- 2 · another channel's number is another booking ----------
  perform test.allows('repeat-booking','the same reference from another channel is a different booking',
    format(base, h, 'RSX-4', g, dlx,
           quote_literal(src_b), quote_literal('OTA-777'), '1', quote_literal('fp-two')));

  -- ---------- 4 · the desk ----------
  perform test.allows('repeat-booking','a desk booking with no reference is allowed',
    format(base, h, 'RSX-5', g, dlx, quote_literal(src_a), 'null', 'null', 'null'));
  perform test.allows('repeat-booking','and a second one does not collide with it',
    format(base, h, 'RSX-6', g, dlx, quote_literal(src_a), 'null', 'null', 'null'));

  -- ---------- 5 · a line number alone ----------
  perform test.raises('repeat-booking','a line number without a reference is refused',
    format(base, h, 'RSX-7', g, dlx,
           quote_literal(src_a), 'null', '1', quote_literal('fp-one')),
    '23514');
  perform test.raises('repeat-booking','a line number without a fingerprint is refused',
    format(base, h, 'RSX-8', g, dlx,
           quote_literal(src_a), quote_literal('OTA-778'), '1', 'null'),
    '23514');
  perform test.raises('repeat-booking','a line number without a channel is refused',
    format(base, h, 'RSX-9', g, dlx,
           'null', quote_literal('OTA-779'), '1', quote_literal('fp-one')),
    '23514');
  perform test.raises('repeat-booking','a blank reference is refused',
    format(base, h, 'RSX-10', g, dlx,
           quote_literal(src_a), quote_literal('   '), '1', quote_literal('fp-one')),
    '23514');
  perform test.raises('repeat-booking','line 0 is refused — lines count from 1',
    format(base, h, 'RSX-11', g, dlx,
           quote_literal(src_a), quote_literal('OTA-780'), '0', quote_literal('fp-one')),
    '23514');

  select count(*) into n from reservations where hotel_id = h;
  perform test.ok('repeat-booking','exactly the five allowed rows exist',
    n = 5, n || ' rows');

  -- ---------- and the fixture goes ----------
  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  alter table hotels enable trigger hotels_no_delete;
  alter table guests disable trigger guests_no_delete;
  delete from guests where id = g;
  alter table guests enable trigger guests_no_delete;

  select count(*) into n from hotels where code = 'RSX';
  perform test.ok('repeat-booking','the fixture does not outlive the test',
    n = 0 and not exists (select 1 from guests where id = g), n || ' left behind');
end $$;


-- =============================================================================
-- NEW BOOKING: THE DISCOUNT, THE TITLE AND WAITING (146; D27-35, D27-36)
-- =============================================================================
-- The API refuses each of these first, in words. These are the database's own
-- guards, tested here on their own with the API not standing in front of them
-- (MEMORY 318):
--
--   1. a discount by hand is at most the restaurant's cap (10) and has a reason;
--   2. more is only through a named promotion, and a promotion names a percent;
--   3. a promotion is worth more than 0% and at most 100%;
--   4. a title is one of the owner's four, or none;
--   5. a booking waiting for the hotel is owed no message - the confirmation
--      sweep and the desk's Send voucher both read app.guest_messages_due.
-- =============================================================================
do $$
declare
  h uuid; dlx uuid; g uuid; src uuid; promo uuid; waiting uuid; firm uuid; n int;
  base text := $b$insert into reservations
      (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
       agreed_rate, booking_source_id, discount_percent, discount_reason,
       room_promotion_id)
    values (%L, %L, %L, %L, current_date + 30, current_date + 32, 3000, %L,
            %s, %s, %s)$b$;
begin
  h := app.provision_property_unchecked('NBX','New Booking Test','Nowhere');
  select id into dlx from room_types where hotel_id = h and code = 'DLX';
  insert into guests (full_name, email) values ('NBX fixture guest', 'nbx@example.test')
    returning id into g;
  select id into src from booking_sources where is_active order by created_at, id limit 1;
  insert into room_promotions (hotel_id, name, percent) values (h, 'Owner''s guests', 25)
    returning id into promo;

  -- ---------- 1 · by hand ----------
  perform test.allows('new-booking','10% by hand with a reason is kept',
    format(base, h, 'NBX-1', g, dlx, src, '10', quote_literal('Returning family'), 'null'));
  perform test.raises('new-booking','a discount by hand with no reason is refused',
    format(base, h, 'NBX-2', g, dlx, src, '5', 'null', 'null'), '23514');
  perform test.raises('new-booking','a blank reason is no reason',
    format(base, h, 'NBX-3', g, dlx, src, '5', quote_literal('   '), 'null'), '23514');
  perform test.raises('new-booking','11% by hand, with a reason, is refused',
    format(base, h, 'NBX-4', g, dlx, src, '11', quote_literal('Asked nicely'), 'null'), '23514');
  perform test.raises('new-booking','a discount of 0% is refused',
    format(base, h, 'NBX-5', g, dlx, src, '0', quote_literal('None'), 'null'), '23514');

  -- ---------- 2 · a promotion ----------
  perform test.allows('new-booking','25% through a named promotion is kept, no reason needed',
    format(base, h, 'NBX-6', g, dlx, src, '25', 'null', quote_literal(promo)));
  perform test.raises('new-booking','a promotion with no percent is refused',
    format(base, h, 'NBX-7', g, dlx, src, 'null', 'null', quote_literal(promo)), '23514');
  perform test.allows('new-booking','no discount at all is the ordinary booking',
    format(base, h, 'NBX-8', g, dlx, src, 'null', 'null', 'null'));

  -- ---------- 3 · what a promotion may be worth ----------
  perform test.raises('new-booking','a promotion worth 0% is refused',
    format('insert into room_promotions (hotel_id, name, percent) values (%L, %L, 0)', h, 'Zero'),
    '23514');
  perform test.raises('new-booking','a promotion worth 101% is refused',
    format('insert into room_promotions (hotel_id, name, percent) values (%L, %L, 101)', h, 'Refund'),
    '23514');

  -- ---------- 4 · the title ----------
  perform test.raises('new-booking','a title not on the owner''s list is refused',
    format('update guests set title = %L where id = %L', 'Sir', g), '23514');
  perform test.allows('new-booking','Dr is a title',
    format('update guests set title = %L where id = %L', 'Dr', g));

  -- ---------- 5 · waiting for the hotel sends nothing ----------
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status)
  values (h, 'NBX-W', g, dlx, current_date + 40, current_date + 41, 3000, src, 'tentative')
  returning id into waiting;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status)
  values (h, 'NBX-C', g, dlx, current_date + 50, current_date + 51, 3000, src, 'confirmed')
  returning id into firm;
  perform test.ok('new-booking','a booking waiting for the hotel is owed no confirmation',
    not exists (select 1 from app.guest_messages_due(null, 3, '10:00', '09:00', '21:00', h)
                 where reservation_id = waiting));
  perform test.ok('new-booking','the same booking confirmed is owed one - the check can see one',
    exists (select 1 from app.guest_messages_due(null, 3, '10:00', '09:00', '21:00', h)
             where reservation_id = firm and kind = 'booking-confirmation'));

  -- ---------- and the fixture goes ----------
  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  alter table hotels enable trigger hotels_no_delete;
  alter table guests disable trigger guests_no_delete;
  delete from guests where id = g;
  alter table guests enable trigger guests_no_delete;

  select count(*) into n from hotels where code = 'NBX';
  perform test.ok('new-booking','the fixture does not outlive the test',
    n = 0 and not exists (select 1 from guests where id = g), n || ' left behind');
end $$;

-- =============================================================================
-- THE WAITLIST (D27-383 item 8, "the waitlist")
-- =============================================================================
-- What the table promises underneath the routes
-- (api/test/modules/reservations/waitlist.test.ts):
--   * an entry is for nights: the departure after the arrival
--   * waiting has no close; booked names its booking; removed does not
--   * nothing is deleted by the app
-- =============================================================================
do $$
declare
  h uuid; t uuid; w uuid; failed boolean; n int;
begin
  h := app.provision_property_unchecked('WLT', 'Waitlist Test', 'Nowhere');
  select id into t from room_types where hotel_id = h order by sort_order limit 1;
  insert into waitlist (hotel_id, guest_name, room_type_id, arrival, departure)
  values (h, 'WLT guest', t, date '2030-03-01', date '2030-03-03') returning id into w;

  failed := false;
  begin
    insert into waitlist (hotel_id, guest_name, room_type_id, arrival, departure)
    values (h, 'WLT same day', t, date '2030-03-01', date '2030-03-01');
  exception when check_violation then failed := true;
  end;
  perform test.ok('waitlist', 'an entry is for nights: a departure on the arrival is refused', failed);

  failed := false;
  begin
    update waitlist set status = 'booked', closed_at = now() where id = w;
  exception when check_violation then failed := true;
  end;
  perform test.ok('waitlist', 'booked names its booking', failed);

  failed := false;
  begin
    update waitlist set status = 'removed' where id = w;
  exception when check_violation then failed := true;
  end;
  perform test.ok('waitlist', 'removed has a close', failed);

  update waitlist set status = 'removed', closed_at = now(), close_reason = 'Went elsewhere' where id = w;
  perform test.ok('waitlist', 'removed with its close is kept',
    (select status from waitlist where id = w) = 'removed');

  set local role pms_app;
  failed := false;
  begin
    delete from waitlist where id = w;
  exception when insufficient_privilege then failed := true;
  end;
  reset role;
  perform test.ok('waitlist', 'the app deletes no entry', failed);

  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  alter table hotels enable trigger hotels_no_delete;
  select count(*) into n from waitlist where hotel_id = h;
  perform test.ok('waitlist', 'the fixture does not outlive the test', n = 0, n || ' left behind');
end $$;

-- =============================================================================
-- EACH NIGHT AT ITS OWN PRICE (313, the owner's D17-82; release 42, lane STAY)
-- =============================================================================
--   * a night with a kept price is charged it; a night with none, agreed_rate
--   * a kept price is never null and never below zero
--   * one rate set by hand (Change rate, a move with a rate) replaces them all
--   * the table is a test hotel's trading data and in the full reset
-- =============================================================================
do $$
declare
  h uuid; t uuid; g uuid; r uuid; failed boolean; n int;
begin
  h := app.provision_property_unchecked('ENT', 'Each Night Test', 'Nowhere');
  select id into t from room_types where hotel_id = h order by sort_order limit 1;
  insert into guests (full_name) values ('ENT guest') returning id into g;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, status, meal_plan)
  values (h, 'ENT-1', g, t, date '2030-04-03', date '2030-04-06', 2000, 'confirmed', 'EP')
  returning id into r;
  insert into reservation_nights (hotel_id, reservation_id, for_date, price_before_tax)
  values (h, r, date '2030-04-03', 2000), (h, r, date '2030-04-04', 3000);

  perform test.ok('reservations', 'a night is charged its kept price',
    app.night_rate(r, date '2030-04-04') = 3000);
  perform test.ok('reservations', 'a night with none is charged the agreed rate',
    app.night_rate(r, date '2030-04-05') = 2000);

  failed := false;
  begin
    insert into reservation_nights (hotel_id, reservation_id, for_date, price_before_tax)
    values (h, r, date '2030-04-05', null);
  exception when not_null_violation then failed := true;
  end;
  perform test.ok('reservations', 'a kept price is never a default (null refused)', failed);

  failed := false;
  begin
    insert into reservation_nights (hotel_id, reservation_id, for_date, price_before_tax)
    values (h, r, date '2030-04-05', -1);
  exception when check_violation then failed := true;
  end;
  perform test.ok('reservations', 'a kept price is never below zero', failed);

  update reservations set agreed_rate = 2500 where id = r;
  select count(*) into n from reservation_nights where reservation_id = r;
  perform test.ok('reservations', 'one rate set by hand replaces the kept nights',
    n = 0 and app.night_rate(r, date '2030-04-04') = 2500, n || ' kept');

  perform test.ok('reservations', 'reservation_nights is a test hotel''s trading data',
    exists (select 1 from app.test_hotel_classes() c where c.table_name = 'reservation_nights' and c.class = 'trading'));
  perform test.ok('reservations', 'reservation_nights is in the full reset',
    position('"reservation_nights"' in pg_get_functiondef('owner_reset.steps(boolean)'::regprocedure)) > 0);

  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  alter table hotels enable trigger hotels_no_delete;
  select count(*) into n from reservation_nights where hotel_id = h;
  perform test.ok('reservations', 'the fixture does not outlive the test', n = 0, n || ' left behind');
end $$;

-- =============================================================================
-- HOLDS WITH A RELEASE DATE (347, D22D-6) AND THE WALK-IN LIST (D22D-7)
-- =============================================================================
--   1. every switch starts off, and a reminder needs a release and 1-90 days;
--   2. with the switches off a hold past its release is left as it is, and no
--      reminder is owed (the owner: "don't break the current system");
--   3. auto-release on: a Waiting booking past its release is cancelled,
--      "Hold released", by nobody; a confirmed or checked-in one never is;
--   4. reminder on: owed in its window, by email, once; never to a confirmed
--      booking, one before its window, or one saved as record only;
--   5. the walk-in list takes only the fields New booking knows.
-- =============================================================================
do $$
declare
  h uuid; dlx uuid; g uuid; quiet_g uuid; src uuid; past uuid; firm uuid; soon uuid; early uuid; quiet uuid;
  n int; failed boolean; paid uuid; bill uuid; grp uuid; sib uuid; sib_paid uuid;
begin
  h := app.provision_property_unchecked('HLX','Hold Release Test','Nowhere');
  select id into dlx from room_types where hotel_id = h and code = 'DLX';
  insert into guests (full_name, email) values ('HLX fixture guest', 'hlx@example.test') returning id into g;
  insert into guests (full_name, email) values ('HLX quiet guest', 'hlxq@example.test') returning id into quiet_g;
  select id into src from booking_sources where is_active order by created_at, id limit 1;

  perform test.ok('holds','a new hotel has every hold switch off and no walk-in field required',
    exists (select 1 from hotels where id = h and not holds_release_on and not holds_auto_release
                                     and not holds_guest_reminder and required_walk_in_fields = '{}'));

  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at, hold_remind_days)
  values (h, 'HLX-P', g, dlx, current_date + 10, current_date + 11, 3000, src, 'tentative', now() - interval '1 hour', 2)
  returning id into past;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at)
  values (h, 'HLX-C', g, dlx, current_date + 12, current_date + 13, 3000, src, 'confirmed', now() - interval '1 hour')
  returning id into firm;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at, hold_remind_days)
  values (h, 'HLX-S', g, dlx, current_date + 14, current_date + 15, 3000, src, 'tentative', now() + interval '1 day', 2)
  returning id into soon;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at, hold_remind_days)
  values (h, 'HLX-E', g, dlx, current_date + 20, current_date + 21, 3000, src, 'tentative', now() + interval '10 days', 2)
  returning id into early;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at, hold_remind_days, messages_off)
  values (h, 'HLX-Q', quiet_g, dlx, current_date + 16, current_date + 17, 3000, src, 'tentative', now() + interval '1 day', 2, true)
  returning id into quiet;

  -- ---------- 1 · what a reminder may be ----------
  perform test.raises('holds','a reminder without a release date is refused',
    format('update reservations set hold_release_at = null where id = %L', soon), '23514');
  perform test.raises('holds','a reminder 0 days before is refused',
    format('update reservations set hold_remind_days = 0 where id = %L', soon), '23514');

  -- ---------- 2 · switches off: nothing happens on its own ----------
  select count(*) into n from app.release_due_holds() r where r.hotel_id = h;
  perform test.ok('holds','switches off: nothing is released', n = 0, n || ' released');
  perform test.ok('holds','switches off: the hold past its release is still waiting',
    exists (select 1 from reservations where id = past and status = 'tentative'));
  perform test.ok('holds','switches off: no reminder is owed',
    not exists (select 1 from app.hold_reminders_owed() o where o.hotel_id = h));

  update hotels set holds_release_on = true where id = h;
  select count(*) into n from app.release_due_holds() r where r.hotel_id = h;
  perform test.ok('holds','release dates on, auto-release off: still nothing released', n = 0, n || ' released');

  -- ---------- 4 · the reminder ----------
  update hotels set holds_guest_reminder = true where id = h;
  perform test.ok('holds','reminder on: owed for the hold inside its window',
    exists (select 1 from app.hold_reminders_owed() o where o.reservation_id = soon));
  perform test.ok('holds','not for a hold whose window has not opened',
    not exists (select 1 from app.hold_reminders_owed() o where o.reservation_id = early));
  perform test.ok('holds','not for a hold past its release',
    not exists (select 1 from app.hold_reminders_owed() o where o.reservation_id = past));
  perform test.ok('holds','not for a booking saved as record only',
    not exists (select 1 from app.hold_reminders_owed() o where o.reservation_id = quiet));
  update reservations set status = 'confirmed' where id = soon;
  perform test.ok('holds','not for a confirmed booking',
    not exists (select 1 from app.hold_reminders_owed() o where o.reservation_id = soon));
  update reservations set status = 'tentative' where id = soon;
  insert into messages_sent (hotel_id, channel, kind, to_email, about_kind, about_id, status)
  values (h, 'email', 'hold-reminder', 'hlx@example.test', 'reservation', soon::text, 'sent');
  perform test.ok('holds','sent once, it is owed no more',
    not exists (select 1 from app.hold_reminders_owed() o where o.reservation_id = soon));

  -- ---------- 3 · automatic release ----------
  -- Two more past their release with money held: one on its own bill, one
  -- whose group's other room holds it.
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at)
  values (h, 'HLX-A', g, dlx, current_date + 22, current_date + 23, 3000, src, 'tentative', now() - interval '1 hour')
  returning id into paid;
  insert into folios (hotel_id, reservation_id) values (h, paid) returning id into bill;
  insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount)
  values (h, bill, current_date, 'payment', 'HLX advance', -1000);
  insert into reservation_groups (name) values ('HLX group') returning id into grp;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at, group_id)
  values (h, 'HLX-G1', g, dlx, current_date + 24, current_date + 25, 3000, src, 'tentative', now() - interval '1 hour', grp)
  returning id into sib;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out,
                            agreed_rate, booking_source_id, status, hold_release_at, group_id)
  values (h, 'HLX-G2', g, dlx, current_date + 24, current_date + 25, 3000, src, 'tentative', now() - interval '1 hour', grp)
  returning id into sib_paid;
  insert into folios (hotel_id, reservation_id) values (h, sib_paid) returning id into bill;
  insert into folio_postings (hotel_id, folio_id, business_date, category, description, amount)
  values (h, bill, current_date, 'payment', 'HLX group advance', -500);

  update hotels set holds_auto_release = true where id = h;
  select count(*) into n from app.release_due_holds() r where r.hotel_id = h;
  perform test.ok('holds','auto-release on: exactly the one Waiting booking past its release goes', n = 1, n || ' released');
  perform test.ok('holds','it is cancelled, "Hold released", by nobody',
    exists (select 1 from reservations where id = past and status = 'cancelled'
                                         and cancel_reason = 'Hold released' and cancelled_by is null));
  perform test.ok('holds','a hold with an advance on its bill is never released by itself',
    exists (select 1 from reservations where id = paid and status = 'tentative'));
  perform test.ok('holds','nor any room of a group whose money is held',
    (select count(*) from reservations where id in (sib, sib_paid) and status = 'tentative') = 2);
  perform test.ok('holds','a confirmed booking past the same time is never released',
    exists (select 1 from reservations where id = firm and status = 'confirmed'));
  perform test.ok('holds','a hold not yet due stays waiting',
    exists (select 1 from reservations where id = early and status = 'tentative'));

  -- ---------- 5 · the walk-in list ----------
  failed := false;
  begin
    update hotels set required_walk_in_fields = '{shoeSize}' where id = h;
  exception when check_violation then failed := true;
  end;
  perform test.ok('holds','the walk-in list refuses a field New booking does not have', failed);
  perform test.allows('holds','the walk-in list takes the phone and the company''s GSTIN',
    format('update hotels set required_walk_in_fields = %L where id = %L', '{phone,companyGstin}', h));

  -- ---------- and the fixture goes ----------
  delete from messages_sent where hotel_id = h;
  update reservations set group_id = null where group_id = grp;
  alter table folio_postings disable trigger folio_postings_append_only;
  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  delete from reservation_groups where id = grp;
  alter table hotels enable trigger hotels_no_delete;
  alter table folio_postings enable trigger folio_postings_append_only;
  alter table guests disable trigger guests_no_delete;
  delete from guests where id in (g, quiet_g);
  alter table guests enable trigger guests_no_delete;
  select count(*) into n from hotels where code = 'HLX';
  perform test.ok('holds','the fixture does not outlive the test', n = 0, n || ' left behind');
end $$;
