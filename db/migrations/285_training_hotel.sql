-- =============================================================================
-- 289 · The training hotel, and a hidden hotel's jobs (release 27, the owner,
--       2 December 2026)
-- =============================================================================
-- The owner: "there needs to be a test hotel with the demo data built in, for
-- testing and training", and "remove all other hotels except Amrapali; leave
-- only Amrapali and Fidato Xpress Viman Nagar".
--
-- 1 · A TRAINING HOTEL IS A TEST HOTEL OF ITSELF. Everything that keeps a test
--     hotel apart asks one question - `hotels.test_of is not null`
--     (app.is_test_hotel, the group figures, the reports, the sweeps, the
--     guests' two sides, nothing sent, TEST on its papers) - and the training
--     hotel must get every one of those answers. It copies no real hotel, and
--     `test_of` is a foreign key with one test hotel per real hotel, so it
--     cannot borrow Amrapali's or Viman Nagar's place. So it names itself:
--     `test_of = id`. "Test of itself" is the one shape that is a test hotel
--     everywhere and a copy of nothing. Only the not-itself check stands in
--     the way, and only for this; it goes. What a self test hotel cannot do
--     is RE-COPY (it would copy itself after emptying itself): refused here,
--     with a sentence. Its Reset works as any test hotel's.
--     `api/scripts/training-hotel.ts` makes it (code DEMO) and loads it.
--
-- 2 · A HIDDEN HOTEL DOES NOTHING ON ITS OWN. `hotels.is_active = false` (078)
--     takes a hotel out of every picker and the group figures; the timers
--     never asked it. app.hotel_is_open is the one question the API's sweeps
--     now ask of every row they are about to act on (SU, the CRS, guest
--     messages and invoices, the daily and scheduled report emails). Rivals'
--     prices and the health alerts already asked is_active themselves.
--
-- Re-runnable: drop if exists, create or replace.
-- =============================================================================

alter table hotels drop constraint if exists hotels_test_of_not_itself;

comment on column hotels.test_of is
  'The real hotel this test hotel copies (D27-296); null for a real hotel; its '
  'own id for a training hotel, a test hotel that copies nothing (285). Set '
  'once, when the hotel is made, and never changed.';

create or replace function app.recopy_test_hotel(p_hotel uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_real    uuid;
  v_removed bigint;
  v_copied  bigint;
begin
  -- (285) a training hotel copies nothing: emptied and copied from itself, it
  -- would end with no setup at all.
  if exists (select 1 from hotels where id = p_hotel and test_of = id) then
    raise exception 'This is the training hotel: it copies no hotel. Reset it, or load its demo again with training-hotel.ts --refresh.'
      using errcode = 'check_violation';
  end if;

  v_removed := app.reset_test_hotel_unlogged(p_hotel);
  select test_of into v_real from hotels where id = p_hotel;

  perform set_config('app.test_reset', p_hotel::text, true);
  v_removed := v_removed + app.test_hotel_clear(p_hotel, 'setup');
  v_copied := app.copy_hotel_setup(v_real, p_hotel);
  perform app.copy_hotel_row(v_real, p_hotel);
  perform set_config('app.test_reset', '', true);

  insert into audit_log (hotel_id, actor, table_name, row_id, action, before, after)
  values (p_hotel, app.current_user_id(), 'hotels', p_hotel::text, 'TEST_RECOPY', null,
          jsonb_build_object('removed', v_removed, 'copied', v_copied,
                             'by', (select full_name from staff where id = app.current_user_id())));
  return jsonb_build_object('removed', v_removed, 'copied', v_copied);
end $$;

create or replace function app.hotel_is_open(p_hotel uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select is_active from hotels where id = p_hotel), false)
$$;

comment on function app.hotel_is_open(uuid) is
  '289: is this hotel open (not hidden, 078)? Asked by every sweep before it acts for a hotel.';

revoke all on function app.hotel_is_open(uuid) from public;
grant execute on function app.hotel_is_open(uuid) to pms_app;
