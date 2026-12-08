-- =============================================================================
-- 310 · Sign in with Google (the owner, 8 December: "yes do google sign in also";
-- decisions SI-2 / SI-3, lane GS)
--
-- A person may now have more than one Firebase login. `staff.firebase_uid`
-- stays the password one; every Google login joined to them is a row here.
--
-- THE JOIN (app.join_google_login, called by api/src/auth.ts): the first time
-- an unknown uid arrives with a Google sign-in whose email Google verified, it
-- is joined to the ONE active, non-test person whose email on People is that
-- email. Otherwise nothing is joined and the uid resolves to nobody (a 401).
-- The API checks the token (provider google.com, email_verified); this checks
-- the person.
--
-- A LINK FOLLOWS THE EMAIL IT WAS MADE FOR: changing or removing a person's
-- email on People drops their Google logins (the trigger below).
--
-- Everything that turns a uid into a person reads app.staff_of_uid: the
-- session (current_user_id), the sign-in history (note_sign_in) and the
-- devices signed out (signed_out_sign_ins, sign_out_device), so a Google
-- sign-in is listed, and signed out, like a password one.
-- Re-runnable.
-- =============================================================================

create table if not exists staff_logins (
  id           uuid primary key default gen_random_uuid(),
  firebase_uid text not null unique check (btrim(firebase_uid) <> ''),
  staff_id     uuid not null references staff(id) on delete cascade,
  provider     text not null check (provider = 'google.com'),
  joined_at    timestamptz not null default now()
);
create index if not exists staff_logins_staff_idx on staff_logins (staff_id);

-- Read and written only through the functions below.
alter table staff_logins enable row level security;
alter table staff_logins force  row level security;
revoke all on staff_logins from pms_app;

comment on table staff_logins is
  'A person''s Google logins (310), besides staff.firebase_uid (the password '
  'one). Joined by app.join_google_login; dropped when their email changes.';

drop trigger if exists staff_logins_audit on staff_logins;
create trigger staff_logins_audit after insert or update or delete on staff_logins
  for each row execute function app.write_audit();


-- -----------------------------------------------------------------------------
-- One answer to "whose uid is this": an ACTIVE person, by their password login
-- or a Google one. Null for anybody else.
-- -----------------------------------------------------------------------------
create or replace function app.staff_of_uid(p_uid text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select s.id from staff s where s.firebase_uid = p_uid and s.is_active),
    (select s.id from staff_logins l join staff s on s.id = l.staff_id
      where l.firebase_uid = p_uid and s.is_active));
$$;
revoke all on function app.staff_of_uid(text) from public;

create or replace function app.current_user_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_raw text;
begin
  -- app.user_id first: the API sets it deliberately after verifying the token
  -- and resolving the staff row, which is the path that should normally run.
  v_raw := coalesce(
    nullif(current_setting('app.user_id', true), ''),
    nullif(current_setting('request.jwt.claim.sub', true), '')
  );

  if v_raw is null then
    return null;                                    -- deny by default
  end if;

  begin
    return v_raw::uuid;                             -- already a staff id
  exception when invalid_text_representation then
    return app.staff_of_uid(v_raw);                 -- a Firebase uid (310: or a Google one)
  end;
end $$;


-- -----------------------------------------------------------------------------
-- The join. Called with no session (the uid is not anybody's yet); the API has
-- verified the token and checked it is a Google sign-in with a verified email.
-- Returns the person joined, or null. A uid already somebody's is left alone.
-- -----------------------------------------------------------------------------
create or replace function app.join_google_login(p_uid text, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff uuid;
  v_count int;
begin
  if nullif(btrim(p_uid), '') is null or nullif(btrim(p_email), '') is null then
    return null;
  end if;
  if exists (select 1 from staff where firebase_uid = p_uid)
     or exists (select 1 from staff_logins where firebase_uid = p_uid) then
    return null;
  end if;

  -- Exactly one active, non-test person with this email (citext: any case).
  select min(s.id::text)::uuid, count(*) into v_staff, v_count
    from staff s
   where s.email = btrim(p_email)::citext and s.is_active and not s.test_only;
  if v_count <> 1 then
    return null;
  end if;

  insert into staff_logins (firebase_uid, staff_id, provider)
  values (p_uid, v_staff, 'google.com')
  on conflict (firebase_uid) do nothing;
  return v_staff;
end $$;
revoke all on function app.join_google_login(text, text) from public;
grant execute on function app.join_google_login(text, text) to pms_app;


-- For People: "Signs in with Google too".
create or replace function app.signs_in_with_google(p_staff uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from staff_logins where staff_id = p_staff);
$$;
revoke all on function app.signs_in_with_google(uuid) from public;
grant execute on function app.signs_in_with_google(uuid) to pms_app;


-- -----------------------------------------------------------------------------
-- A link follows the email it was made for.
-- -----------------------------------------------------------------------------
create or replace function app.staff_email_drops_google()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from staff_logins where staff_id = new.id;
  return new;
end $$;

drop trigger if exists staff_email_drops_google on staff;
create trigger staff_email_drops_google
  after update of email on staff
  for each row when (old.email is distinct from new.email)
  execute function app.staff_email_drops_google();


-- -----------------------------------------------------------------------------
-- The sign-in history and the devices signed out (188, 190), through the same
-- answer. The bodies are 190's, with the uid read through app.staff_of_uid and
-- every login of the person returned where a uid is handed back.
-- -----------------------------------------------------------------------------
create or replace function app.note_sign_in(
  p_uid text, p_auth_time timestamptz, p_device text, p_address text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_address inet;
  v_staff   uuid := app.staff_of_uid(p_uid);
begin
  begin
    v_address := nullif(btrim(p_address), '')::inet;
  exception when others then
    v_address := null;
  end;
  if v_staff is not null then
    insert into sign_ins (staff_id, auth_time, device, address)
    values (v_staff, p_auth_time, left(nullif(btrim(p_device), ''), 300), v_address)
    on conflict (staff_id, auth_time) do nothing;
  end if;
  delete from sign_ins where at < now() - interval '90 days' and signed_out_at is null;
  update sign_ins set address = null
   where at < now() - interval '90 days' and address is not null;
end
$$;

-- Every login a person has: the password one and each Google one.
create or replace function app.logins_of(p_staff uuid)
returns setof text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select firebase_uid from staff where id = p_staff and firebase_uid is not null
  union all
  select firebase_uid from staff_logins where staff_id = p_staff;
$$;
revoke all on function app.logins_of(uuid) from public;

create or replace function app.sign_out_device(p_sign_in bigint)
returns table (firebase_uid text, auth_time timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff uuid;
begin
  select si.staff_id into v_staff from sign_ins si where si.id = p_sign_in;
  if v_staff is null or not app.may_see_sign_ins(v_staff) then
    raise exception 'Signing a device out is for the owner, and an administrator for the people at their hotel.'
      using errcode = '42501';
  end if;
  update sign_ins set signed_out_at = now(), signed_out_by = app.current_user_id()
   where id = p_sign_in and signed_out_at is null;
  -- A sign-in is one auth_time; which of the person's logins made it is not
  -- kept, so each of them is refused at that time.
  return query
    select u.uid, si.auth_time
      from sign_ins si cross join lateral app.logins_of(si.staff_id) as u(uid)
     where si.id = p_sign_in;
end
$$;

create or replace function app.signed_out_sign_ins()
returns table (firebase_uid text, auth_time timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.uid, si.auth_time
    from sign_ins si cross join lateral app.logins_of(si.staff_id) as u(uid)
   where si.signed_out_at is not null
$$;


-- -----------------------------------------------------------------------------
-- A group table (212): a person's, not a hotel's.
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('staff_logins' in d) = 0 then
    if position($q$('sign_ins', 'group')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('sign_ins', 'group')$q$,
      $q$('sign_ins', 'group'), ('staff_logins', 'group')$q$);
  end if;
end $$;
