-- =============================================================================
-- Release 27 · DELETE the six unused hotels (the owner, 2 December 2026)
-- =============================================================================
-- "These were not used; only AMR and Fidato Xpress (new) are being used."
-- Confirmed by the owner after being told it is PERMANENT. Exactly these six,
-- by code, and nothing else:
--
--   AMRT  Amrapali's test hotel          SHI   Shimla (locked against reset, 258)
--   SHIT  Shimla's test hotel            HGLM  (a real hotel, never used)
--   THGLM HGLM's test hotel              TEWST (a real hotel, never used)
--
-- AMR, FXVM and the training hotel DEMO are never touched. The way back is
-- ONLY the backup taken first (the owner's steps, step 1).
--
-- What it does, in ONE transaction - an error anywhere and nothing changed:
--   1  refuses unless the six are here exactly as expected (each one present,
--      the three test copies copying AMR, SHI and HGLM, no other hotel a test
--      copy of one of them) and a group administrator exists
--   2  prints the six with their counts, the people whose only hotels these
--      are (their accounts STAY, with no hotel: add them elsewhere on People),
--      and the files the database cannot delete (see the end of the output)
--   3  empties the test copies through their own Reset (app.reset_test_hotel,
--      212, as the group's owner, as training-hotel.ts --refresh does)
--   4  empties the three real ones through the owner's full reset
--      (owner_reset.clear, 250), after their backfilled and imported records
--      (266, 274 - the reset keeps those, and they would hold the hotel);
--      Shimla's lock is lifted for it exactly as release 23's A5c did, and a
--      guest still marked checked in is marked checked out first, as A5c did
--   5  removes what the resets keep but a delete cannot pass: the equipment
--      register (098 counts it as trading) and the ID photo files the reset
--      listed for Google Drive (printed first)
--   6  deletes the six with app.delete_property (066), test copies first; its
--      own guard still refuses any hotel with trading left in it
--   7  puts the reset lock's guard back on, prints the hotels left, commits
--
-- Run it once. A second run refuses ("none of the six is here") and changes
-- nothing. Plain SQL - no psql commands - so the test runs this very file.
-- Run on the server, AFTER the backup (release27-hotels-steps.md):
--   sudo -u postgres psql -d fidato -v ON_ERROR_STOP=1 -f /opt/fidato/deploy/release-27-delete-hotels.sql
-- =============================================================================

begin;

-- The six, once. Everything below reads this list and nothing else.
create temp table r27_six (code text primary key, test_of text, ord int not null) on commit drop;
insert into r27_six (code, test_of, ord) values
  ('AMRT', 'AMR', 1), ('SHIT', 'SHI', 2), ('THGLM', 'HGLM', 3),
  ('HGLM', null, 4), ('SHI', null, 5), ('TEWST', null, 6);

-- 1 · Exactly these six, or nothing ---------------------------------------
do $$
declare v_bad text;
begin
  if (select count(*) from r27_six) <> 6
     or exists (select 1 from r27_six where code in ('AMR', 'FXVM', 'DEMO')) then
    raise exception 'The list of six is wrong: it must be AMRT, HGLM, SHI, SHIT, TEWST, THGLM. Nothing was changed.';
  end if;
  if not exists (select 1 from hotels h join r27_six s on s.code = h.code) then
    raise exception 'None of the six is here: they were deleted already. Nothing was changed.';
  end if;
  select string_agg(s.code, ', ' order by s.ord) into v_bad
    from r27_six s where not exists (select 1 from hotels h where h.code = s.code);
  if v_bad is not null then
    raise exception 'Not deleted: % is not here, so this is not the server it was written for. Nothing was changed.', v_bad;
  end if;
  select string_agg(s.code, ', ' order by s.ord) into v_bad
    from r27_six s join hotels h on h.code = s.code
    left join hotels r on r.id = h.test_of
   where r.code is distinct from s.test_of;
  if v_bad is not null then
    raise exception 'Not deleted: % is not the hotel expected (a test copy of AMR, SHI or HGLM, or a real hotel). Nothing was changed.', v_bad;
  end if;
  select string_agg(h.code, ', ' order by h.code) into v_bad
    from hotels h join hotels r on r.id = h.test_of
   where r.code in (select code from r27_six) and h.code not in (select code from r27_six);
  if v_bad is not null then
    raise exception 'Not deleted: % is a test copy of one of the six and is not on the list. Nothing was changed.', v_bad;
  end if;
  if not exists (select 1 from staff where is_group_admin and is_active) then
    raise exception 'There is no group administrator for the test hotels'' Reset to be by. Nothing was changed.';
  end if;
end $$;

-- 2 · What is here now ----------------------------------------------------
select h.code, h.name, r.code as test_of, h.reset_locked,
       (select count(*) from reservations x where x.hotel_id = h.id) as bookings,
       (select count(*) from pos_orders x where x.hotel_id = h.id) as pos_bills,
       (select count(*) from invoices x where x.hotel_id = h.id) as invoices,
       (select count(*) from folio_postings x where x.hotel_id = h.id) as postings,
       (select count(*) from staff_hotels x where x.hotel_id = h.id) as staff
  from r27_six s join hotels h on h.code = s.code left join hotels r on r.id = h.test_of
 order by s.ord;

-- The people whose only hotels are among the six. Their accounts STAY; after
-- this they have no hotel until somebody adds one on Admin › People. (A group
-- administrator sees every hotel and is not listed.)
select st.full_name as keeps_account_with_no_hotel, st.email, st.is_active as active,
       string_agg(h.code, ', ' order by h.code) as had
  from staff st
  join staff_hotels sh on sh.staff_id = st.id
  join hotels h on h.id = sh.hotel_id
 where h.code in (select code from r27_six) and not st.is_group_admin
   and not exists (select 1 from staff_hotels o join hotels oh on oh.id = o.hotel_id
                    where o.staff_id = st.id and oh.code not in (select code from r27_six))
 group by st.id, st.full_name, st.email, st.is_active
 order by st.full_name;

-- The files SQL cannot delete, read before anything goes:
--   * guests' ID photos in Google Drive (the API deletes those per hotel, and
--     the hotel is about to go): each file's link, for the owner to delete;
--   * files on the server's disk (storage.ts: <UPLOAD_DIR>/<hotel id>/, the
--     kept copies under it, ID photos at <UPLOAD_DIR>/id-photos/<code>/): the
--     command that removes them, when the database knows of any.
select h.code as id_photo_in_drive_of, 'https://drive.google.com/file/d/' || f.id || '/view' as delete_this_file
  from r27_six s join hotels h on h.code = s.code
  join lateral (select p.drive_file_id as id from guest_id_photos p
                 where p.hotel_id = h.id and p.store = 'drive' and p.drive_file_id is not null
                   and (p.status = 'stored' or p.drive_delete_failed_at is not null)
                union
                select l.drive_file_id from owner_reset.id_photos_in_drive l where l.hotel_id = h.id) f on true
 order by s.ord, f.id;
select coalesce(
  'sudo rm -rf -- ' || string_agg('/var/lib/fidato/uploads/' || h.id::text || ' /var/lib/fidato/uploads/id-photos/' || h.code, ' ' order by s.ord),
  'none: no file of these hotels is on the server''s disk') as files_on_disk
  from r27_six s join hotels h on h.code = s.code
 where exists (select 1 from attachments a where a.hotel_id = h.id and a.storage_backend = 'disk')
    or exists (select 1 from guest_id_photos p where p.hotel_id = h.id and p.store = 'disk');

-- 3 · The test copies, through their own Reset ---------------------------
select set_config('app.user_id',
  (select id::text from staff where is_group_admin and is_active order by created_at, id limit 1), true);
select h.code, app.reset_test_hotel(h.id) as test_reset_removed
  from r27_six s join hotels h on h.code = s.code
 where s.test_of is not null
 order by s.ord;
select set_config('app.user_id', '', true);

-- 4 · The real ones, through the owner's full reset ----------------------
-- Their backfilled and imported records first (a data import's items go with
-- it), so the guests they named are cleared with the hotel's own.
delete from backfill_restaurant_bills where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code where s.test_of is null);
delete from backfill_cash             where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code where s.test_of is null);
delete from backfill_stays            where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code where s.test_of is null);
delete from imported_stays            where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code where s.test_of is null);
delete from data_imports              where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code where s.test_of is null);

-- Shimla's lock lifted for this, as release 23's A5c did (its guard is back
-- on below, before the commit; the hotel itself is gone by then).
alter table hotels disable trigger hotels_reset_lock_stays;
update hotels set reset_locked = false
 where code in (select code from r27_six where test_of is null) and reset_locked;
update reservations set status = 'checked_out'
 where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code where s.test_of is null)
   and status = 'checked_in';
select s.code, owner_reset.clear(s.code, true, null, 'release 27: deleting the six, after the step 1 backup') ->> 'removed' as reset_removed
  from r27_six s
 where s.test_of is null
 order by s.ord;

-- 5 · What the resets keep and a delete cannot pass ----------------------
-- The reset listed the ID photo files it had Google Drive delete; those were
-- printed above, before anything went, and their list goes with the hotel.
delete from owner_reset.id_photos_in_drive
 where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code);
-- The equipment register stays through a reset; a delete counts it as trading.
delete from equipment_items
 where hotel_id in (select h.id from hotels h join r27_six s on s.code = h.code);

-- 6 · The delete, test copies first --------------------------------------
select * from app.delete_property('AMRT');
select * from app.delete_property('SHIT');
select * from app.delete_property('THGLM');
select * from app.delete_property('HGLM');
select * from app.delete_property('SHI');
select * from app.delete_property('TEWST');

-- 7 · The guard back on, and what is left ---------------------------------
alter table hotels enable trigger hotels_reset_lock_stays;

select code, name, is_active as open, test_of is not null as test, reset_locked
  from hotels order by code;

commit;
