-- =============================================================================
-- LAUNDRY, LINEN TO AN OUTSIDE LAUNDRY AND BACK (release 44; refers to the
-- migration by what it does - "the outside laundry" - never by its number)
-- =============================================================================
-- The rules the database keeps, each tried by breaking it:
--   * a rate is never blank and never zero, in the list and on a bill
--   * nothing comes back that was not sent, nor twice
--   * a note with linen back cannot be cancelled
--   * closed short: a reason, never past what is still out, never on a cancelled
--     note; a note with linen closed short cannot be cancelled; nothing comes
--     back that was closed short; written once
--   * a receipt is billed once, and only by a bill of its own laundry
--   * a bill line's amount is exact paise
--   * one property cannot see another's notes
--   * the application cannot delete any of it
-- =============================================================================
do $$
declare
  h uuid; other uuid; clerk uuid; elsewhere uuid;
  la uuid; lb uuid; sheet uuid; towel uuid;
  note uuid; sl_sheet uuid; sl_towel uuid; back1 uuid; back2 uuid; bill uuid; bill_b uuid;
  n int; amt bigint; failed boolean; msg text;
begin
  h     := app.provision_property_unchecked('OLY','Outside Laundry Test','Nowhere');
  other := app.provision_property_unchecked('OLZ','Outside Laundry Other','Nowhere');

  insert into staff (email, full_name) values ('oly-clerk@fidato.in', 'Linen Clerk')
  on conflict (email) do update set is_active = true returning id into clerk;
  insert into staff (email, full_name) values ('oly-else@fidato.in', 'Linen Elsewhere')
  on conflict (email) do update set is_active = true returning id into elsewhere;
  delete from staff_hotels where staff_id in (clerk, elsewhere);
  insert into staff_hotels (staff_id, hotel_id, role) values (clerk, h, 'housekeeping'), (elsewhere, other, 'gm');
  perform set_config('app.user_id', clerk::text, true);

  insert into stock_items (hotel_id, name, unit, category) values (h, 'Bedsheet', 'pcs', 'Housekeeping') returning id into sheet;
  insert into stock_items (hotel_id, name, unit, category) values (h, 'Towel', 'pcs', 'Housekeeping') returning id into towel;

  insert into outside_laundries (hotel_id, name, created_by) values (h, 'Sparkle', clerk) returning id into la;
  insert into outside_laundries (hotel_id, name, created_by) values (h, 'Other Dhobi', clerk) returning id into lb;

  perform test.ok('outside laundry', 'a new property has no laundry and no note',
    (select count(*) from outside_laundries where hotel_id = other) = 0
    and (select count(*) from laundry_sent_notes where hotel_id = other) = 0, 'something shipped');

  -- ---------- a rate is never blank, never zero --------------------------------
  failed := false;
  begin insert into outside_laundry_rates (hotel_id, laundry_id, stock_item_id, rate_paise, updated_by)
        values (h, la, sheet, null, clerk);
  exception when not_null_violation then failed := true; end;
  perform test.ok('outside laundry', 'a blank rate is refused', failed, 'a null rate was kept');
  failed := false;
  begin insert into outside_laundry_rates (hotel_id, laundry_id, stock_item_id, rate_paise, updated_by)
        values (h, la, sheet, 0, clerk);
  exception when check_violation then failed := true; end;
  perform test.ok('outside laundry', 'a zero rate is refused', failed, 'a zero rate was kept');
  insert into outside_laundry_rates (hotel_id, laundry_id, stock_item_id, rate_paise, updated_by)
  values (h, la, sheet, 2050, clerk), (h, la, towel, 1000, clerk);
  failed := false;
  begin insert into outside_laundry_rates (hotel_id, laundry_id, stock_item_id, rate_paise, updated_by)
        values (h, la, sheet, 2100, clerk);
  exception when unique_violation then failed := true; end;
  perform test.ok('outside laundry', 'one rate per item per laundry', failed, 'a second rate was kept');

  -- ---------- numbering ------------------------------------------------------------
  perform test.ok('outside laundry', 'the first note is LS-0001 and the first receipt LB-0001',
    app.next_laundry_sent_number(h) = 'LS-0001' and app.next_laundry_back_number(h) = 'LB-0001', 'wrong numbers');

  -- ---------- a note and what comes back ------------------------------------------
  insert into laundry_sent_notes (hotel_id, laundry_id, number, sent_on, created_by)
  values (h, la, app.next_laundry_sent_number(h), current_date, clerk) returning id into note;
  insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
  values (h, note, sheet, 'Bedsheet', 10) returning id into sl_sheet;
  insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
  values (h, note, towel, 'Towel', 6) returning id into sl_towel;

  failed := false;
  begin insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
        values (h, note, sheet, 'Bedsheet', 3);
  exception when unique_violation then failed := true; end;
  perform test.ok('outside laundry', 'an item is on a note once', failed, 'twice was kept');
  failed := false;
  begin insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
        values (h, note, towel, 'Towel', 0);
  exception when check_violation or unique_violation then failed := true; end;
  perform test.ok('outside laundry', 'a count of nothing is refused', failed, 'a zero line was kept');

  insert into laundry_back_notes (hotel_id, sent_note_id, number, received_on, created_by)
  values (h, note, app.next_laundry_back_number(h), current_date, clerk) returning id into back1;
  insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity) values (h, back1, sl_sheet, 8);

  failed := false;
  begin insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity)
        values (h, back1, sl_towel, 7);
  exception when check_violation then failed := true; get stacked diagnostics msg = message_text; end;
  perform test.ok('outside laundry', 'more back than was sent is refused, in words',
    failed and msg like 'More has come back than was sent%', coalesce(msg, 'it was kept'));

  insert into laundry_back_notes (hotel_id, sent_note_id, number, received_on, created_by)
  values (h, note, app.next_laundry_back_number(h), current_date, clerk) returning id into back2;
  failed := false;
  begin insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity)
        values (h, back2, sl_sheet, 3);
  exception when check_violation then failed := true; end;
  perform test.ok('outside laundry', 'nothing comes back twice (8 back, 3 more of 10 is refused)',
    failed, 'it was kept');
  insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity) values (h, back2, sl_sheet, 2);
  perform test.ok('outside laundry', 'the last two are accepted, and nothing is pending on the sheets',
    (select quantity - (select sum(quantity) from laundry_back_lines where sent_line_id = sl_sheet)
       from laundry_sent_lines where id = sl_sheet) = 0, 'still pending');

  -- a back line must be against a line of ITS OWN note
  declare note2 uuid; sl2 uuid; failed2 boolean := false; begin
    insert into laundry_sent_notes (hotel_id, laundry_id, number, sent_on, created_by)
    values (h, la, app.next_laundry_sent_number(h), current_date, clerk) returning id into note2;
    insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
    values (h, note2, towel, 'Towel', 5) returning id into sl2;
    begin insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity)
          values (h, back1, sl2, 1);
    exception when check_violation then failed2 := true; end;
    perform test.ok('outside laundry', 'a receipt cannot take linen of another note', failed2, 'it was kept');
    -- cancelling: refused with linen back, allowed with none
    update laundry_sent_notes set status = 'cancelled' where id = note2;
    perform test.ok('outside laundry', 'a note with nothing back can be cancelled',
      (select status from laundry_sent_notes where id = note2) = 'cancelled', 'not cancelled');
    failed2 := false;
    begin update laundry_sent_notes set status = 'open' where id = note2;
    exception when check_violation then failed2 := true; end;
    perform test.ok('outside laundry', 'a cancelled note stays cancelled', failed2, 'it was reopened');
    failed2 := false;
    begin insert into laundry_short_lines (hotel_id, sent_line_id, quantity, reason, created_by)
          values (h, sl2, 1, 'Lost', clerk);
    exception when check_violation then failed2 := true; end;
    perform test.ok('outside laundry', 'nothing on a cancelled note is closed short', failed2, 'it was closed');
  end;

  -- ---------- closed short -------------------------------------------------------
  declare note3 uuid; sl3 uuid; back3 uuid; failed3 boolean; begin
    insert into laundry_sent_notes (hotel_id, laundry_id, number, sent_on, created_by)
    values (h, la, app.next_laundry_sent_number(h), current_date, clerk) returning id into note3;
    insert into laundry_sent_lines (hotel_id, note_id, stock_item_id, item_name, quantity)
    values (h, note3, towel, 'Towel', 5) returning id into sl3;
    failed3 := false;
    begin insert into laundry_short_lines (hotel_id, sent_line_id, quantity, reason, created_by)
          values (h, sl3, 1, '  ', clerk);
    exception when check_violation then failed3 := true; end;
    perform test.ok('outside laundry', 'closing short needs a reason', failed3, 'a blank reason was kept');
    failed3 := false;
    begin insert into laundry_short_lines (hotel_id, sent_line_id, quantity, reason, created_by)
          values (h, sl3, 6, 'Lost', clerk);
    exception when check_violation then failed3 := true; end;
    perform test.ok('outside laundry', 'no more is closed short than is still out (6 of 5)', failed3, 'it was kept');
    insert into laundry_short_lines (hotel_id, sent_line_id, quantity, reason, created_by)
    values (h, sl3, 2, 'Lost at the laundry', clerk);
    perform test.ok('outside laundry', 'still out is sent less back less closed short (5 - 2 = 3)',
      app.laundry_line_still_out(sl3) = 3, app.laundry_line_still_out(sl3)::text);
    insert into laundry_back_notes (hotel_id, sent_note_id, number, received_on, created_by)
    values (h, note3, app.next_laundry_back_number(h), current_date, clerk) returning id into back3;
    failed3 := false;
    begin insert into laundry_back_lines (hotel_id, back_note_id, sent_line_id, quantity) values (h, back3, sl3, 4);
    exception when check_violation then failed3 := true; end;
    perform test.ok('outside laundry', 'nothing comes back that was closed short (4 of 3 still out)', failed3, 'it was kept');
    delete from laundry_back_notes where id = back3;
    failed3 := false;
    begin update laundry_sent_notes set status = 'cancelled' where id = note3;
    exception when check_violation then failed3 := true; get stacked diagnostics msg = message_text; end;
    perform test.ok('outside laundry', 'a note with linen closed short cannot be cancelled',
      failed3 and msg like '%closed short%', coalesce(msg, 'it was cancelled'));
    failed3 := false;
    set local role pms_app;
    begin update laundry_short_lines set quantity = 1 where sent_line_id = sl3;
    exception when insufficient_privilege then failed3 := true; end;
    reset role;
    perform test.ok('outside laundry', 'the application cannot change a closing short', failed3, 'it was changed');
    failed3 := false;
    set local role pms_app;
    begin delete from laundry_short_lines where sent_line_id = sl3;
    exception when insufficient_privilege then failed3 := true; end;
    reset role;
    perform test.ok('outside laundry', 'the application cannot delete a closing short', failed3, 'it was deleted');
  end;

  failed := false;
  begin update laundry_sent_notes set status = 'cancelled' where id = note;
  exception when check_violation then failed := true; end;
  perform test.ok('outside laundry', 'a note with linen back cannot be cancelled', failed, 'it was cancelled');

  -- ---------- a bill ---------------------------------------------------------------
  insert into laundry_bills (hotel_id, laundry_id, bill_number, bill_date, created_by)
  values (h, la, 'B-1', current_date, clerk) returning id into bill;
  failed := false;
  begin insert into laundry_bills (hotel_id, laundry_id, bill_number, bill_date, created_by)
        values (h, la, ' b-1 ', current_date, clerk);
  exception when unique_violation then failed := true; end;
  perform test.ok('outside laundry', 'a laundry''s bill number is used once', failed, 'a repeat was kept');

  failed := false;
  begin insert into laundry_bill_lines (hotel_id, bill_id, stock_item_id, item_name, qty_billed, rate_paise, qty_came_back)
        values (h, bill, sheet, 'Bedsheet', 10, 0, 10);
  exception when check_violation then failed := true; end;
  perform test.ok('outside laundry', 'a zero billed rate is refused', failed, 'it was kept');

  insert into laundry_bill_lines (hotel_id, bill_id, stock_item_id, item_name, qty_billed, rate_paise, agreed_rate_paise, qty_came_back)
  values (h, bill, sheet, 'Bedsheet', 7, 2033, 2050, 10) returning amount_paise into amt;
  perform test.ok('outside laundry', 'a line''s amount is exact paise (7 x 2033 = 14231)', amt = 14231, amt::text);

  -- billed once, and only by its own laundry
  insert into laundry_bills (hotel_id, laundry_id, bill_number, bill_date, created_by)
  values (h, lb, 'X-1', current_date, clerk) returning id into bill_b;
  failed := false;
  begin update laundry_back_notes set bill_id = bill_b where id = back1;
  exception when check_violation then failed := true; end;
  perform test.ok('outside laundry', 'a bill of another laundry cannot take a receipt', failed, 'it was taken');
  update laundry_back_notes set bill_id = bill where id = back1;
  failed := false;
  begin update laundry_back_notes set bill_id = null where id = back1;
  exception when check_violation then failed := true; end;
  perform test.ok('outside laundry', 'a billed receipt cannot be taken off the bill', failed, 'it was released');

  -- ---------- isolation, grants, classes ------------------------------------------
  perform set_config('app.user_id', elsewhere::text, true);
  set local role pms_app;
  select count(*) into n from laundry_sent_notes where hotel_id = h;
  select count(*) into amt from outside_laundry_rates where hotel_id = h;
  reset role;
  perform test.ok('outside laundry', 'another property cannot read the notes', n = 0, n || ' visible');
  perform test.ok('outside laundry', 'another property cannot read the rates', amt = 0, amt || ' visible');

  perform set_config('app.user_id', clerk::text, true);
  failed := false;
  set local role pms_app;
  begin delete from laundry_sent_notes where id = note;
  exception when insufficient_privilege then failed := true; end;
  reset role;
  perform test.ok('outside laundry', 'the application cannot delete a note', failed, 'a note was deleted');
  failed := false;
  set local role pms_app;
  begin update laundry_sent_lines set quantity = 99 where id = sl_sheet;
  exception when insufficient_privilege then failed := true; end;
  reset role;
  perform test.ok('outside laundry', 'the application cannot change a sent line', failed, 'a line was changed');

  perform test.ok('outside laundry', 'a test hotel''s classes know every new table',
    (select count(*) from app.test_hotel_classes() c
      where c.table_name in ('outside_laundries','outside_laundry_rates','laundry_sent_notes','laundry_sent_lines',
                             'laundry_back_notes','laundry_back_lines','laundry_bills','laundry_bill_lines',
                             'laundry_short_lines')) = 9,
    'a table is unclassified');
  perform test.ok('outside laundry', 'the full reset clears the notes, receipts and bills',
    (select count(*) from owner_reset.steps(false) s where s.table_name in
      ('laundry_sent_notes','laundry_sent_lines','laundry_back_notes','laundry_back_lines','laundry_bills','laundry_bill_lines',
       'laundry_short_lines')) = 7,
    'a table is missing from the reset');

  -- ---------- every change to a laundry, a rate or a note is in the audit log ------
  update outside_laundries set name = name where id = la;
  update outside_laundry_rates set rate_paise = rate_paise where hotel_id = h;
  update laundry_sent_notes set sent_on = sent_on where id = note;
  perform test.ok('outside laundry', 'a change to a laundry, a rate or a note leaves an audit row',
    (select count(distinct table_name) from audit_log
      where hotel_id = h and action = 'UPDATE'
        and table_name in ('outside_laundries', 'outside_laundry_rates', 'laundry_sent_notes')) = 3,
    'a table is unaudited');

  -- ---------- clean up -------------------------------------------------------------
  delete from laundry_bill_lines where hotel_id in (h, other);
  delete from laundry_short_lines where hotel_id in (h, other);
  delete from laundry_back_lines where hotel_id in (h, other);
  delete from laundry_back_notes where hotel_id in (h, other);
  delete from laundry_bills where hotel_id in (h, other);
  delete from laundry_sent_lines where hotel_id in (h, other);
  delete from laundry_sent_notes where hotel_id in (h, other);
  delete from outside_laundry_rates where hotel_id in (h, other);
  delete from outside_laundries where hotel_id in (h, other);
  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id in (h, other);
  alter table hotels enable trigger hotels_no_delete;
  delete from staff_hotels where staff_id in (clerk, elsewhere);
  update staff set is_active = false where id in (clerk, elsewhere);
  select count(*) into n from hotels where code in ('OLY', 'OLZ');
  perform test.ok('outside laundry', 'the fixtures do not outlive the test', n = 0, n || ' left behind');
end $$;

select set_config('app.user_id',
       (select id::text from staff where email = 'owner@fidato.in'), false);
