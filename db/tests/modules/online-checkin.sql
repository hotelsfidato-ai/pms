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
  h uuid; guest uuid; stay uuid; other_stay uuid; clerk uuid;
  link uuid; other_link uuid;
  n int; v text; t timestamptz;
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

  -- ---------- clean up -------------------------------------------------------
  delete from guest_desk_replies where hotel_id = h;
  delete from guest_detail_submissions where hotel_id = h;
  delete from guest_unlocks where link_id in (link, other_link);
  delete from guest_link_codes where link_id in (link, other_link);
  delete from guest_links where id in (link, other_link);
  alter table hotels disable trigger hotels_no_delete;
  delete from hotels where id = h;
  alter table hotels enable trigger hotels_no_delete;
  update staff set is_active = false where id = clerk;

  select count(*) into n from guest_devices d where d.hotel_id = h;
  perform test.ok('online-checkin', 'the fixtures do not outlive the test', n = 0, n || ' phones left');
end $$;
