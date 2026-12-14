-- =============================================================================
-- 340 · Three small answers of 14 December (D14-30, as recommended)
-- =============================================================================
-- ST-2  EVERY VIEW OF A STAFF ID PHOTO IS WRITTEN DOWN, as a guest's is
--       (guest_id_photo_views, 167): who opened whose ID photo, and when.
--       Written and read; never changed, never deleted. Read by whoever
--       manages that person (app.manages_person, 133); a row is written only
--       by the person opening it, for a record they may read.
--
-- RM-1  A HOLIDAY MAY CARRY A % UPLIFT the GM sets: one figure per holiday,
--       blank = none (never a zero standing in for "none"). Only the suggested
--       rates read it (api/src/modules/revenue-management/suggestions.ts, the
--       guide's event lift); no price on Rates moves by it.
--
-- BC-1  A SUPPLIER'S BARCODE MAY CARRY "-", "/" AND "." (Code 128) as well as
--       digits and letters, still 1 to 64 characters, and at least one digit
--       or letter (a code of dots alone is a path, not a barcode).
--
-- Re-runnable.
-- =============================================================================

-- ── ST-2 ────────────────────────────────────────────────────────────────────
create table if not exists staff_id_photo_views (
  id         uuid primary key default gen_random_uuid(),
  person_id  uuid not null references staff(id) on delete cascade,
  viewed_by  uuid not null references staff(id),
  viewed_at  timestamptz not null default now()
);

comment on table staff_id_photo_views is
  'One row each time somebody opens a member of staff''s ID photo (D14-30 ST-2, 340), '
  'as guest_id_photo_views (167) does for a guest''s.';

create index if not exists staff_id_photo_views_by_person
  on staff_id_photo_views (person_id, viewed_at desc);

alter table staff_id_photo_views enable row level security;
alter table staff_id_photo_views force  row level security;
drop policy if exists staff_id_photo_views_read on staff_id_photo_views;
create policy staff_id_photo_views_read on staff_id_photo_views for select
  using ( app.manages_person(person_id) );
drop policy if exists staff_id_photo_views_write on staff_id_photo_views;
create policy staff_id_photo_views_write on staff_id_photo_views for insert
  with check ( viewed_by = app.current_user_id()
               and (person_id = app.current_user_id() or app.manages_person(person_id)) );
revoke all on staff_id_photo_views from pms_app;
grant select, insert on staff_id_photo_views to pms_app;

-- The person's, so the group's, as staff_records (304).
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('staff_id_photo_views' in d) = 0 then
    if position($q$('staff_records', 'group')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('staff_records', 'group')$q$,
                       $q$('staff_records', 'group'), ('staff_id_photo_views', 'group')$q$);
  end if;
end $$;

-- ── RM-1 ────────────────────────────────────────────────────────────────────
alter table hotel_holidays add column if not exists uplift_pct numeric(5,2);
alter table hotel_holidays drop constraint if exists hotel_holidays_uplift_sane;
alter table hotel_holidays add constraint hotel_holidays_uplift_sane
  check (uplift_pct is null or (uplift_pct > 0 and uplift_pct <= 100));
comment on column hotel_holidays.uplift_pct is
  'The GM''s % uplift for this day in the suggested rates (D14-30 RM-1, 340). Null: none.';

-- ── BC-1 ────────────────────────────────────────────────────────────────────
alter table stock_item_barcodes drop constraint if exists stock_item_barcodes_code_sane;
alter table stock_item_barcodes add constraint stock_item_barcodes_code_sane
  check (code ~ '^[A-Za-z0-9./-]{1,64}$' and code ~ '[A-Za-z0-9]');
