-- =============================================================================
-- 351 · Google reviews, one switch per hotel, off (the owner's D22D-5, D22D-9,
--       22 December 2026: "Add all the options, but don't make it default right
--       now. Don't break the current system.")
-- =============================================================================
-- 1. `google_reviews`, a module of the hotel (Settings -> Modules): an absent
--    row reads off, so no hotel has it until somebody turns it on. Off, the
--    Reviews screen is as it was and the server refuses these routes.
-- 2. Which Google profile is which hotel: Google's own identifiers and nothing
--    else. The profile's name is read from Google each time, never kept.
-- 3. Who sent, changed or deleted a reply, when, and Google's review id.
--
-- NO REVIEW IS EVER KEPT HERE: no text, no reviewer, no rating, no reply. Google
-- allows its content to be stored for 30 days at most and never worked on
-- (developers.google.com/my-business/content/policies, "Content storage"), so
-- Fidato stores none. db/tests/modules/reputation.sql holds the columns to that.
-- Re-runnable.
-- =============================================================================

-- ── 1. The switch's name (273's way: added once, never narrowed on a replay) ──
do $$
declare def text;
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conrelid = 'hotel_modules'::regclass and conname = 'hotel_modules_known';
  if def not like '%''google_reviews''%' then
    alter table hotel_modules drop constraint hotel_modules_known;
    execute 'alter table hotel_modules add constraint hotel_modules_known '
         || replace(def, 'ARRAY[', 'ARRAY[''google_reviews''::text, ');
  end if;
end $$;

-- ── 2. The hotel's Google profile ────────────────────────────────────────────
create table if not exists google_review_profiles (
  hotel_id   uuid primary key references hotels(id) on delete cascade,
  profile    text not null,
  matched_at timestamptz not null default now(),
  matched_by uuid references staff(id),
  constraint google_review_profiles_is_a_profile
    check (profile ~ '^accounts/[A-Za-z0-9_-]+/locations/[A-Za-z0-9_-]+$')
);
-- One Google profile is one hotel's, whichever Google account lists it.
create unique index if not exists google_review_profiles_one_hotel
  on google_review_profiles (split_part(profile, '/', 4));

comment on table google_review_profiles is
  'Which Google Business Profile is this hotel''s (D22D-9), chosen by the owner or an Admin from '
  'the list Google returns. Google''s identifiers only; no row means not matched yet.';

alter table google_review_profiles enable row level security;
alter table google_review_profiles force  row level security;
drop policy if exists hotel_isolation on google_review_profiles;
create policy hotel_isolation on google_review_profiles
  using      (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()));
grant select, insert, update, delete on google_review_profiles to pms_app;

-- Nothing leaves a test hotel (D27-296 (4)), as SU, the CRS and rivals' prices.
drop trigger if exists google_review_profiles_not_in_test_hotels on google_review_profiles;
create trigger google_review_profiles_not_in_test_hotels
  before insert or update on google_review_profiles
  for each row execute function app.refuse_in_test_hotel();

-- ── 3. Who replied ───────────────────────────────────────────────────────────
create table if not exists google_review_replies (
  id         bigint generated always as identity primary key,
  hotel_id   uuid not null references hotels(id) on delete cascade,
  review_id  text not null,
  act        text not null check (act in ('sent', 'deleted')),
  replied_by uuid not null references staff(id),
  replied_at timestamptz not null default now(),
  -- The length apart: a Postgres pattern counts to 255 at most.
  constraint google_review_replies_id
    check (review_id ~ '^[A-Za-z0-9_=+-]+$' and length(review_id) <= 300)
);
create index if not exists google_review_replies_by_review
  on google_review_replies (hotel_id, review_id, replied_at desc);

comment on table google_review_replies is
  'Who sent, changed or deleted a reply on Google from Fidato, when, and Google''s review id '
  '(D22D-9). Never the words, the reviewer or the rating. Added to, never changed.';

alter table google_review_replies enable row level security;
alter table google_review_replies force  row level security;
drop policy if exists hotel_isolation on google_review_replies;
create policy hotel_isolation on google_review_replies
  using      (hotel_id in (select app.auth_hotel_ids()))
  with check (hotel_id in (select app.auth_hotel_ids()) and replied_by = app.current_user_id());
grant select, insert on google_review_replies to pms_app;
revoke update, delete on google_review_replies from pms_app;

-- ── A test hotel copies neither (212's classes, 273's way) ───────────────────
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('google_review_profiles' in d) = 0 then
    if position($q$('crs_hotels', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('crs_hotels', 'never')$q$,
      $q$('crs_hotels', 'never'), ('google_review_profiles', 'never'), ('google_review_replies', 'never')$q$);
  end if;
end $$;
