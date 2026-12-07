-- =============================================================================
-- 304 · A person's own record: who they are, beyond how they sign in
--       (the owner, 6 December 2026)
-- =============================================================================
-- People said how somebody signs in and where they work. The owner asked for a
-- page per person with the rest: a photo, date of birth, address, designation,
-- joining date, an emergency contact (name, relation, phone), and their ID -
-- its type, its number and a photo of it.
--
-- WHO (the owner): the GM edits the people at their own property, the owner
-- (a group administrator) edits everybody, and each person sees their own
-- page, read-only. The same rule People already uses for a person's name and
-- phone: app.manages_person (133) - a group administrator anybody; a hotel's
-- owner, GM or Admin somebody rostered only at hotels they run, in roles they
-- could give, never a group administrator. A colleague who is neither sees
-- nothing: the row is simply not there for them.
--
-- ⚠ AADHAAR: THE LAST FOUR DIGITS ONLY. The server strips the rest before it
-- writes, and the check below refuses a row that holds more, whoever writes it.
--
-- THE PHOTOS ARE NOT HERE. Both are kept as a guest's ID photo is
-- (api/src/routes/idPhotos.ts): encrypted with the hotel's own password and
-- stored through the same workflow, never on this server. `photo` and
-- `id_photo` say only where: { hotel, file, store, sha256[, sides] }.
--
-- `id` is the person's own id (staff.id): one record each, and the audit log
-- names the person's row by it. Every change is written to the audit log; the
-- Activity screen shows its fields as "changed" only (activity.ts).
-- Re-runnable.
-- =============================================================================

create table if not exists staff_records (
  id                 uuid primary key references staff(id) on delete cascade,
  date_of_birth      date,
  address            text,
  designation        text,
  joining_date       date,
  emergency_name     text,
  emergency_relation text,
  emergency_phone    text,
  id_type            text,
  id_number          text,
  photo              jsonb,
  id_photo           jsonb,
  updated_by         uuid references staff(id),
  updated_at         timestamptz not null default now(),

  constraint staff_records_id_type check (
    id_type is null or id_type in ('aadhaar', 'pan', 'passport', 'driving_licence', 'voter', 'other')),
  -- ⚠ Never more of an Aadhaar number than its last four digits.
  constraint staff_records_aadhaar_last_four check (
    id_type is distinct from 'aadhaar' or id_number is null or id_number ~ '^[0-9]{4}$'),
  constraint staff_records_lengths check (
    length(coalesce(address, '')) <= 500
    and length(coalesce(designation, '')) <= 100
    and length(coalesce(emergency_name, '')) <= 100
    and length(coalesce(emergency_relation, '')) <= 50
    and length(coalesce(emergency_phone, '')) <= 20
    and length(coalesce(id_number, '')) <= 30)
);

comment on table staff_records is
  'A person''s own record (the owner, 6 December 2026; 304): photo, date of '
  'birth, address, designation, joining date, emergency contact, ID. Read by '
  'the person and by whoever manages them (app.manages_person); written by the '
  'latter only. An Aadhaar number is its last four digits, never more.';

alter table staff_records enable row level security;
alter table staff_records force  row level security;

drop policy if exists staff_records_read on staff_records;
create policy staff_records_read on staff_records for select
  using ( id = app.current_user_id() or app.manages_person(id) );

drop policy if exists staff_records_insert on staff_records;
create policy staff_records_insert on staff_records for insert
  with check ( app.manages_person(id) );

drop policy if exists staff_records_update on staff_records;
create policy staff_records_update on staff_records for update
  using      ( app.manages_person(id) )
  with check ( app.manages_person(id) );

revoke all on staff_records from pms_app;
grant select, insert, update on staff_records to pms_app;

drop trigger if exists staff_records_audit on staff_records;
create trigger staff_records_audit after insert or update or delete on staff_records
  for each row execute function app.write_audit();

-- A person's record is the group's, as the person is (212's classes,
-- db/tests/modules/test-hotels.sql), added beside staff itself.
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('staff_records' in d) = 0 then
    if position($q$('staff', 'group')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('staff', 'group')$q$, $q$('staff', 'group'), ('staff_records', 'group')$q$);
  end if;
end $$;
