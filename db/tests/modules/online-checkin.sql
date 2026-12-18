-- =============================================================================
-- ONLINE CHECK-IN - consent before the ID, two phones, messages to the room
-- (the owner's D7-2 and D7-3, 7 December)
-- =============================================================================
-- Refers to its migration by what it does - "consent, two phones, messages to
-- the room" - never by its number: the master renumbers at merge.
--
-- Every new function behind the code is called HERE, directly, with the link's
-- hash and a wrong unlock (OCI-5, root MEMORY 318: the door asks first and
-- would hide a function that forgot to). Builds a property of its own and
-- removes it.
-- =============================================================================
do $$
declare
  h uuid; guest uuid; stay uuid; other_stay uuid; clerk uuid; gm uuid;
  link uuid; other_link uuid;
  n int; v text; t timestamptz; had_group boolean;
begin
  h := app.provision_property_unchecked('OCX', 'Consent Test', 'Nowhere');
  perform app.bulk_create_rooms(h, 'STD', 1::smallint, 101, 101);
  insert into staff (email, full_name) values ('ocx-clerk@fidato.in', 'Consent Clerk')
  on conflict (email) do update set is_active = true returning id into clerk;

  insert into guests (full_name, email) values ('Consent Guest', 'consent.guest@example.com') returning id into guest;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
  values (h, app.next_reference(h), guest, (select id from room_types where hotel_id = h limit 1),
          current_date, current_date + 2, 2000, 'checked_in')
  returning id into stay;
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
  values (h, app.next_reference(h), guest, (select id from room_types where hotel_id = h limit 1),
          current_date, current_date + 2, 2000, 'checked_in')
  returning id into other_stay;

  insert into guest_links (hotel_id, reservation_id, token_hash, expires_at)
  values (h, stay, 'ocx-link', now() + interval '1 day') returning id into link;
  insert into guest_links (hotel_id, reservation_id, token_hash, expires_at)
  values (h, other_stay, 'ocx-other', now() + interval '1 day') returning id into other_link;

  -- ---------- two phones -----------------------------------------------------
  -- Three phones answer a right code in turn: the third is refused, and its
  -- unlock is not kept.
  for i in 1..3 loop
    insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
    values (link, stay, encode(digest('424242', 'sha256'), 'hex'), '…', now() + interval '10 minutes');
    v := app.guest_code_answer_on('ocx-link', '424242', repeat(i::text, 64), repeat(chr(96 + i), 64));
    perform test.ok('online-checkin', 'phone ' || i || ' of three: ' || case when i < 3 then 'let in' else 'refused' end,
      v = case when i < 3 then 'ok' else 'full' end, v);
  end loop;
  select count(*) into n from guest_unlocks where reservation_id = stay;
  perform test.ok('online-checkin', 'the third phone''s unlock is not kept', n = 2, n || ' unlocks');

  -- A malformed phone is refused before the code is spent.
  insert into guest_link_codes (link_id, reservation_id, code_hash, sent_to, expires_at)
  values (link, stay, encode(digest('515151', 'sha256'), 'hex'), '…', now() + interval '10 minutes');
  v := app.guest_code_answer_on('ocx-link', '515151', repeat('9', 64), 'not-a-phone');
  select count(*) into n from guest_link_codes where link_id = link and consumed_at is null and expires_at > now();
  perform test.ok('online-checkin', 'a malformed phone is refused and the code is left live', v = 'wrong' and n = 1, v || ', ' || n);

  -- The desk's reset ends both phones at once.
  update guest_devices set reset_at = now(), reset_by = clerk where reservation_id = stay;
  select count(*) into n from app.guest_unlocked('ocx-link', repeat('1', 64));
  perform test.ok('online-checkin', 'a reset phone''s unlock opens nothing', n = 0, n || ' rows');
  v := app.guest_code_answer_on('ocx-link', '515151', repeat('9', 64), repeat('c', 64));
  perform test.ok('online-checkin', 'after the reset the next phone is let in', v = 'ok', v);

  -- ---------- consent, behind the code ---------------------------------------
  t := app.guest_consent_give('ocx-link', 'nope', '2026-12-07');
  select count(*) into n from guest_consents where reservation_id = stay;
  perform test.ok('online-checkin', 'the link alone records no consent', t is null and n = 0, n || ' rows');
  t := app.guest_consent_give('ocx-link', repeat('9', 64), '2026-12-07');
  select way into v from guest_consents where reservation_id = stay;
  perform test.ok('online-checkin', 'consent is recorded with how the guest came in', t is not null and v = 'code', coalesce(v, 'none'));
  perform test.ok('online-checkin', 'consent is asked with the unlock',
    app.guest_consent_at('ocx-link', 'nope', '2026-12-07') is null
    and app.guest_consent_at('ocx-link', repeat('9', 64), '2026-12-07') is not null, null);
  perform test.ok('online-checkin', 'a yes to other words is not a yes to these',
    app.guest_consent_at('ocx-link', repeat('9', 64), '2030-01-01') is null, null);
  select count(*) into n from guest_consents where reservation_id = other_stay;
  perform test.ok('online-checkin', 'and it is the stay''s own', n = 0, n || ' on the other stay');

  -- ---------- the acknowledgement --------------------------------------------
  insert into guest_detail_submissions (hotel_id, reservation_id, guest_id, id_type, id_number)
  values (h, stay, guest, 'voter', 'ABC1234567');
  select count(*) into n from app.guest_details_receipt('ocx-link', 'nope');
  perform test.ok('online-checkin', 'the receipt is not read with the link alone', n = 0, n || ' rows');
  select receipt into v from app.guest_details_receipt('ocx-link', repeat('9', 64));
  perform test.ok('online-checkin', 'the receipt is the booking''s reference and four letters',
    v ~ ('^' || (select reference from reservations where id = stay) || '-[0-9A-F]{4}$'), coalesce(v, 'none'));

  -- ---------- where the ID came from (D15-5, 343) -----------------------------
  perform test.ok('online-checkin', 'the ID''s source is not read with the link alone',
    app.guest_details_source('ocx-link', 'nope') is null, null);
  v := app.guest_details_source('ocx-link', repeat('9', 64));
  perform test.ok('online-checkin', 'the ID''s source is the stay''s latest details', v = 'typed', coalesce(v, 'none'));

  -- ---------- messages to the room -------------------------------------------
  insert into guest_desk_replies (hotel_id, reservation_id, what, sent_by, show_at)
  values (h, stay, 'Pool closes at 9 pm', clerk, now() + interval '1 hour'),
         (h, other_stay, 'For the other room', clerk, null);
  select count(*) into n from app.guest_desk_thread('ocx-link', repeat('9', 64)) where what = 'Pool closes at 9 pm';
  perform test.ok('online-checkin', 'a message for later is not shown before its time', n = 0, n || ' shown');
  update guest_desk_replies set show_at = now() - interval '1 minute' where reservation_id = stay;
  select count(*) into n from app.guest_desk_thread('ocx-link', repeat('9', 64)) where what = 'Pool closes at 9 pm';
  perform test.ok('online-checkin', 'and is shown from its time', n = 1, n || ' shown');
  select count(*) into n from app.guest_desk_thread('ocx-link', repeat('9', 64)) where what = 'For the other room';
  perform test.ok('online-checkin', 'another stay''s message never reaches this page', n = 0, n || ' shown');
  select count(*) into n from app.guest_desk_thread('ocx-link', 'nope');
  perform test.ok('online-checkin', 'the thread is not read with the link alone', n = 0, n || ' rows');

  -- ---------- the new guest ID rules, one switch per hotel (D18-2) ----------
  -- Refers to its migration by what it does: "the new guest ID rules, one
  -- switch per hotel, off".
  perform test.ok('online-checkin', 'a hotel''s new guest ID rules are off until switched on',
    not app.new_guest_id_rules_on(h) and not app.new_guest_id_rules_on(null), null);
  insert into staff (email, full_name) values ('ocx-gm@fidato.in', 'Consent Manager')
  on conflict (email) do update set is_active = true returning id into gm;
  delete from staff_hotels where staff_id in (clerk, gm);
  insert into staff_hotels (staff_id, hotel_id, role) values (clerk, h, 'front_desk'), (gm, h, 'gm');
  -- The switch, then the reading: one statement would read its own snapshot.
  perform set_config('app.user_id', clerk::text, true);
  v := app.set_new_guest_id_rules(h, true)::text;
  perform test.ok('online-checkin', 'the front desk cannot switch them on',
    v = 'false' and not app.new_guest_id_rules_on(h), v);
  perform set_config('app.user_id', gm::text, true);
  v := app.set_new_guest_id_rules(h, true)::text;
  perform test.ok('online-checkin', 'the GM can, and who and when are kept',
    v = 'true' and app.new_guest_id_rules_on(h)
    and (select new_guest_id_rules_by = gm and new_guest_id_rules_at is not null from hotels where id = h), v);
  perform app.set_new_guest_id_rules(h, false);
  perform set_config('app.user_id', '', true);

  -- ---------- Aadhaar: the last four only (D14-1), where the rules are on ------
  -- Refers to its migration by what it does: "Aadhaar: the last four digits
  -- only, and the Secure QR".
  perform test.ok('online-checkin', 'an Aadhaar is cut to its last four, and a cut one is left alone',
    app.aadhaar_last_four('2345 6789 0123') = 'xxxxxxxx0123'
    and app.aadhaar_last_four('xxxxxxxx0123') = 'xxxxxxxx0123', app.aadhaar_last_four('2345 6789 0123'));
  insert into guest_detail_submissions (hotel_id, reservation_id, guest_id, id_type, id_number, status, handled_by, handled_at)
  values (h, other_stay, guest, 'aadhaar', '2345 6789 0123', 'set_aside', clerk, now());
  select id_number into v from guest_detail_submissions where reservation_id = other_stay and id_type = 'aadhaar';
  perform test.ok('online-checkin', 'rules off: a whole Aadhaar number is kept as typed, as at release 44 (D18-2)',
    v = '2345 6789 0123', v);
  update hotels set new_guest_id_rules = true where id = h;
  update guest_detail_submissions set status = 'set_aside' where reservation_id = other_stay;
  select id_number into v from guest_detail_submissions where reservation_id = other_stay and id_type = 'aadhaar';
  perform test.ok('online-checkin', 'switched on, nothing already kept is cut', v = '2345 6789 0123', v);
  insert into guest_detail_submissions (hotel_id, reservation_id, guest_id, id_type, id_number, status, handled_by, handled_at)
  values (h, other_stay, guest, 'aadhaar', '2345 6789 0456', 'set_aside', clerk, now());
  select id_number into v from guest_detail_submissions where reservation_id = other_stay and id_number like '%0456';
  perform test.ok('online-checkin', 'rules on: a new whole Aadhaar number is kept as its last four', v = 'xxxxxxxx0456', v);
  update hotels set new_guest_id_rules = false where id = h;
  delete from guest_detail_submissions where reservation_id = other_stay;

  -- ---------- the Secure QR, behind the code (D14-2, D14-6) -------------------
  -- The waiting voter ID above becomes the QR's Aadhaar.
  perform test.ok('online-checkin', 'the QR''s details are not taken with the link alone',
    app.guest_aadhaar_qr_submit('ocx-link', 'nope', '{"lastFour":"0123","name":"Consent Guest"}', true) is null
    and not exists (select 1 from guest_detail_submissions where reservation_id = stay and source = 'aadhaar_qr')
    and not exists (select 1 from guest_documents where guest_id = guest and id_type = 'aadhaar'), null);
  perform test.ok('online-checkin', 'nor without four digits',
    app.guest_aadhaar_qr_submit('ocx-link', repeat('9', 64), '{"lastFour":"12","name":"Consent Guest"}', true) is null, null);
  t := now();
  select app.guest_aadhaar_qr_submit('ocx-link', repeat('9', 64),
    '{"lastFour":"0123","name":"Consent Guest","gender":"female","dateOfBirth":"1990-04-01","addressLine":"12 MG Road","city":"Pune","country":"India"}',
    true)::text into v;
  perform test.ok('online-checkin', 'a QR with the booking''s name is verified, the waiting submission its own',
    (select count(*) from guest_detail_submissions where reservation_id = stay) = 1
    and exists (select 1 from guest_detail_submissions where id = v::uuid and status = 'verified'
                  and source = 'aadhaar_qr' and verified_at >= t and id_number = 'xxxxxxxx0123'
                  and handled_by is null), v);
  perform test.ok('online-checkin', 'and is on the guest''s record without the desk, the last four only',
    exists (select 1 from guest_documents where guest_id = guest and id_type = 'aadhaar'
              and id_number = 'xxxxxxxx0123' and captured_by is null and city = 'Pune'), null);
  select app.guest_aadhaar_qr_submit('ocx-link', repeat('9', 64), '{"lastFour":"4567","name":"Someone Else"}', false)::text into v;
  perform test.ok('online-checkin', 'a second scan, another name: the same card, waiting for the desk',
    exists (select 1 from guest_detail_submissions where id = v::uuid and status = 'waiting' and source = 'aadhaar_qr')
    and (select count(*) from guest_detail_submissions where reservation_id = stay) = 1
    and (select id_number from guest_documents where guest_id = guest) = 'xxxxxxxx0123', v);
  begin
    update guest_detail_submissions set status = 'verified' where reservation_id = stay and source = 'typed';
    insert into guest_detail_submissions (hotel_id, reservation_id, guest_id, id_type, id_number, status)
    values (h, other_stay, guest, 'voter', 'ABC1234567', 'verified');
    v := 'kept';
  exception when check_violation then v := 'refused';
  end;
  perform test.ok('online-checkin', 'only the QR makes a submission verified', v = 'refused', v);

  -- ---------- the kept signed record (D14-18) --------------------------------
  select id::text into v from guest_detail_submissions where reservation_id = stay and source = 'aadhaar_qr'
   order by submitted_at desc limit 1;
  perform test.ok('online-checkin', 'a copy is not kept with the link alone',
    app.guest_aadhaar_kept('ocx-link', 'nope', gen_random_uuid(), v::uuid, 'the words', 'disk', 'f-1', 'aa', 1) is null, null);
  perform test.ok('online-checkin', 'nor for another stay''s submission',
    app.guest_aadhaar_kept('ocx-other', repeat('9', 64), gen_random_uuid(), v::uuid, 'the words', 'disk', 'f-1', 'aa', 1) is null, null);
  perform test.ok('online-checkin', 'kept with the unlock, with nothing replaced',
    app.guest_aadhaar_kept('ocx-link', repeat('9', 64), gen_random_uuid(), v::uuid, 'the words', 'disk', 'f-1', 'aa', 1)
      = '{"replaced": []}'::jsonb, null);
  perform test.ok('online-checkin', 'a second copy replaces the first, handed back for deleting',
    app.guest_aadhaar_kept('ocx-link', repeat('9', 64), gen_random_uuid(), v::uuid, 'the words', 'disk', 'f-2', 'bb', 1)
      -> 'replaced' -> 0 ->> 'fileId' = 'f-1'
    and (select count(*) from guest_aadhaar_records where reservation_id = stay and withdrawn_at is null) = 1, null);
  select count(*) into n from app.guest_aadhaar_state('ocx-link', 'nope');
  perform test.ok('online-checkin', 'the kept copy is not read with the link alone', n = 0, n || ' rows');
  select count(*) into n from app.guest_aadhaar_withdraw('ocx-link', 'nope');
  perform test.ok('online-checkin', 'nor withdrawn with it',
    n = 0 and exists (select 1 from guest_aadhaar_records where reservation_id = stay and withdrawn_at is null), n || ' rows');
  select count(*) into n from app.guest_aadhaar_withdraw('ocx-link', repeat('9', 64));
  perform test.ok('online-checkin', 'withdrawn with the unlock: both files handed back for deleting',
    n = 2 and not exists (select 1 from guest_aadhaar_records where reservation_id = stay and withdrawn_at is null), n || ' files');
  perform test.ok('online-checkin', 'a delete is not recorded with the link alone',
    not app.guest_aadhaar_deleted('ocx-link', 'nope', (select id from guest_aadhaar_records where file_id = 'f-2'), true), null);
  perform app.guest_aadhaar_deleted('ocx-link', repeat('9', 64), (select id from guest_aadhaar_records where file_id = 'f-2'), true);
  perform test.ok('online-checkin', 'deleted: the row keeps when, and no longer where',
    exists (select 1 from app.guest_aadhaar_state('ocx-link', repeat('9', 64)) s
             where s.withdrawn_at is not null and s.deleted_at is not null)
    and not exists (select 1 from guest_aadhaar_records where file_id = 'f-2'), null);
  perform test.ok('online-checkin', 'each withdrawal says why: replaced, and the guest (335)',
    (select string_agg(withdrawn_why, ',' order by consented_at, withdrawn_why)
       from guest_aadhaar_records where reservation_id = stay) in ('replaced,the guest', 'the guest,replaced'), null);

  -- ---------- kept a year, then deleted (D14-22, 335) --------------------------
  insert into guest_aadhaar_records (id, hotel_id, reservation_id, consent_words, consented_at, store, file_id)
  values (gen_random_uuid(), h, stay, 'the words', now() - interval '1 year 1 day', 'disk', 'f-old'),
         (gen_random_uuid(), h, other_stay, 'the words', now() - interval '364 days', 'disk', 'f-young');
  select string_agg(s.file_id, ',' order by s.file_id) into v
    from app.guest_aadhaar_year_sweep() s where s.hotel_code = 'OCX';
  perform test.ok('online-checkin', 'the sweep hands back the year-old copy, and one whose delete is still owed',
    v = 'f-1,f-old', v);
  perform test.ok('online-checkin', 'withdrawn, kept a year; a copy under a year stays kept',
    exists (select 1 from guest_aadhaar_records where file_id = 'f-old' and withdrawn_why = 'kept a year'
              and withdrawn_at is not null and deleted_at is null)
    and exists (select 1 from guest_aadhaar_records where file_id = 'f-young' and withdrawn_at is null), null);
  v := app.guest_aadhaar_swept((select id from guest_aadhaar_records where file_id = 'f-old'), false)::text;
  perform test.ok('online-checkin', 'a delete that failed is written down',
    v = 'true' and exists (select 1 from guest_aadhaar_records where file_id = 'f-old' and delete_failed_at is not null), v);
  perform app.guest_aadhaar_swept((select id from guest_aadhaar_records where file_id = 'f-old'), true);
  perform test.ok('online-checkin', 'deleted: the row keeps when and why, and no longer where',
    exists (select 1 from guest_aadhaar_records where reservation_id = stay and withdrawn_why = 'kept a year'
              and deleted_at is not null and file_id is null and delete_failed_at is null), null);
  perform test.ok('online-checkin', 'a copy still kept is never marked deleted by the sweep',
    not app.guest_aadhaar_swept((select id from guest_aadhaar_records where file_id = 'f-young'), true), null);
  select count(*) into n from owner_reset.drive_files(h) f where f.drive_file_id in ('f-1', 'f-young');
  perform test.ok('online-checkin', 'the owner''s full reset lists the kept files still held (335)', n = 2, n || ' files');

  -- ---------- an ID photo goes a year after the stay (K-9, D14-30) -----------
  -- The departure a year and a day ago: a stay checked out, a no-show (its
  -- booked departure); the stay still checked in keeps its photo.
  insert into reservations (hotel_id, reference, guest_id, room_type_id, check_in, check_out, agreed_rate, status)
  values (h, app.next_reference(h), guest, (select id from room_types where hotel_id = h limit 1),
          current_date - 403, current_date - 401, 2000, 'checked_out'),
         (h, app.next_reference(h), guest, (select id from room_types where hotel_id = h limit 1),
          current_date - 403, current_date - 401, 2000, 'no_show'),
         (h, app.next_reference(h), guest, (select id from room_types where hotel_id = h limit 1),
          current_date - 300, current_date - 298, 2000, 'checked_out');
  insert into guest_id_photos (hotel_id, hotel_code, reservation_id, guest_id, uploaded_by, sides, notice_version,
                               status, stored_at, drive_file_id, cipher_sha256, cipher_bytes, store)
  select h, 'OCX', r.id, guest, clerk, array['front'], '2026-09-30', 'stored', now(),
         'p-' || case when r.id = stay then 'now' when r.status = 'no_show' then 'noshow'
                      when r.check_out < current_date - 365 then 'old' else 'young' end,
         repeat('a', 64), 10, 'disk'
    from reservations r where r.hotel_id = h and r.id <> other_stay;
  select count(*) into n from app.id_photo_year_sweep() s where s.hotel_code = 'OCX';
  perform test.ok('online-checkin', 'rules off: the photo sweep removes and hands back nothing (D18-2)',
    n = 0 and not exists (select 1 from guest_id_photos where hotel_id = h and status = 'removed'), n || ' handed back');
  update hotels set new_guest_id_rules = true where id = h;
  select string_agg(s.file_id, ',' order by s.file_id) into v
    from app.id_photo_year_sweep() s where s.hotel_code = 'OCX';
  perform test.ok('online-checkin', 'the photo sweep hands back the photos a year after the departure, a no-show''s too',
    v = 'p-noshow,p-old', v);
  perform test.ok('online-checkin', 'swept: removed by nobody, kept a year after the stay, not yet deleted',
    (select count(*) from guest_id_photos where hotel_id = h and status = 'removed' and removed_by is null
       and removed_reason = 'kept a year after the stay' and drive_delete_failed_at is not null) = 2, null);
  perform test.ok('online-checkin', 'a stay in house and one under a year keep their photos',
    (select count(*) from guest_id_photos where hotel_id = h and status = 'stored'
       and drive_file_id in ('p-now', 'p-young')) = 2, null);
  perform app.id_photo_swept((select id from guest_id_photos where drive_file_id = 'p-old'), false);
  perform app.id_photo_swept((select id from guest_id_photos where drive_file_id = 'p-noshow'), true);
  select string_agg(s.file_id, ',') into v from app.id_photo_year_sweep() s where s.hotel_code = 'OCX';
  perform test.ok('online-checkin', 'a deleted file is done; a failed delete is tried again next hour', v = 'p-old', v);
  perform test.ok('online-checkin', 'a photo still kept is never marked deleted by the sweep',
    app.id_photo_swept((select id from guest_id_photos where drive_file_id = 'p-young'), true) is null
    and (select drive_delete_failed_at is null and status = 'stored' from guest_id_photos where drive_file_id = 'p-young'), null);
  update hotels set new_guest_id_rules = false where id = h;
  select count(*) into n from app.id_photo_year_sweep() s where s.hotel_code = 'OCX';
  perform test.ok('online-checkin', 'switched off again, a failed delete is not tried either', n = 0, n || ' handed back');

  -- ---------- a child is a name and an age (K-10) ------------------------------
  insert into stay_children (hotel_id, reservation_id, full_name, age) values (h, stay, 'Little Guest', 7);
  begin
    insert into stay_children (hotel_id, reservation_id, full_name, age) values (h, stay, 'Grown Guest', 18);
    perform test.ok('online-checkin', 'a child is under 18', false, 'an 18-year-old was kept');
  exception when check_violation then
    perform test.ok('online-checkin', 'a child is under 18', true, null);
  end;
  perform test.ok('online-checkin', 'a child''s row has nowhere to keep an ID',
    not exists (select 1 from information_schema.columns where table_name = 'stay_children'
                 and column_name not in ('id', 'hotel_id', 'reservation_id', 'full_name', 'age', 'added_by', 'added_at')), null);

  -- ---------- the guests' data protection contact (K-12) -----------------------
  had_group := exists (select 1 from group_settings);
  insert into group_settings (id) values (1) on conflict (id) do nothing;
  update group_settings set data_contact_name = null, data_contact_email = null, data_contact_phone = null;
  select count(*) into n from app.guest_data_contact('ocx-link');
  perform test.ok('online-checkin', 'no contact set, nothing shown', n = 0, n || ' rows');
  update group_settings set data_contact_name = 'Privacy Person', data_contact_email = 'privacy@example.com';
  select name || ' ' || email || ' ' || coalesce(phone, '-') into v from app.guest_data_contact('ocx-link');
  perform test.ok('online-checkin', 'the contact on a link that opens', v = 'Privacy Person privacy@example.com -', v);
  select count(*) into n from app.guest_data_contact('no-such-link');
  perform test.ok('online-checkin', 'and nothing on a link that does not', n = 0, n || ' rows');
  update group_settings set data_contact_name = null, data_contact_email = null, data_contact_phone = null;
  if not had_group then delete from group_settings; end if;

  -- ---------- clean up -------------------------------------------------------
  delete from stay_children where hotel_id = h;
  delete from guest_id_photos where hotel_id = h;
  delete from guest_aadhaar_records where hotel_id = h;
  delete from guest_documents where guest_id = guest;
  delete from guest_desk_replies where hotel_id = h;
  delete from guest_detail_submissions where hotel_id = h;
  delete from guest_unlocks where link_id in (link, other_link);
  delete from guest_link_codes where link_id in (link, other_link);
  delete from guest_links where id in (link, other_link);
  delete from staff_hotels where staff_id in (clerk, gm);
  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  alter table hotels enable trigger hotels_no_delete;
  update staff set is_active = false where id in (clerk, gm);

  select count(*) into n from guest_devices d where d.hotel_id = h;
  perform test.ok('online-checkin', 'the fixtures do not outlive the test', n = 0, n || ' phones left');
end $$;
