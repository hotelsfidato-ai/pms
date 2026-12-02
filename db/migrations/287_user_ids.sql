-- =============================================================================
-- 287 · Signing in with a user ID (the owner, 2 December)
-- =============================================================================
-- "Where I create people, give them a user ID instead of an email login."
--
-- Firebase stays the sign-in system. A user ID `ravi.amr` is the Firebase
-- account `ravi.amr@users.fidatohotels.internal` - a domain nobody receives
-- mail at; the person never sees it (api/src/identity.ts). `staff.email` keeps
-- REAL addresses only, so it may now be empty for somebody with a user ID.
--
-- The rules the approved recommendations set: unique across the group;
-- lowercase letters, digits and dots, 3 to 32, starting with a letter. A dot
-- is never first, last or doubled, because Firebase must take the address.
--
-- Re-runnable.
-- =============================================================================

alter table staff add column if not exists user_id text;
alter table staff alter column email drop not null;
-- Set by somebody else for a person with a user ID: changed at their next
-- sign-in (the reset from People). Cleared when they set their own.
alter table staff add column if not exists password_temporary boolean not null default false;

do $$ begin
  alter table staff add constraint staff_user_id_shape check (
    user_id is null
    or (char_length(user_id) between 3 and 32
        and user_id ~ '^[a-z][a-z0-9]*(\.[a-z0-9]+)*$'));
exception when duplicate_object then null; end $$;

-- Somebody signs in with one or the other; a row with neither is nobody.
do $$ begin
  alter table staff add constraint staff_has_a_sign_in_name check (
    email is not null or user_id is not null);
exception when duplicate_object then null; end $$;

-- The shape is lowercase only, so a plain unique index is case-insensitive.
create unique index if not exists staff_user_id_key on staff (user_id);

comment on column staff.user_id is
  'What they sign in with instead of an email (2 December). Their Firebase '
  'account is <user_id>@users.fidatohotels.internal, which is never mailed.';
comment on column staff.password_temporary is
  'The password was set by somebody else for a person with a user ID: they '
  'set their own at their next sign-in (GET /me/password).';

-- -----------------------------------------------------------------------------
-- Is this user ID anybody's? SECURITY DEFINER for the reason 088 gives: under
-- a GM's own row policies, a person at another hotel is invisible, so the
-- answer would be "free" and the account behind it would be touched. It
-- returns only a yes or a no. Asked before Firebase is touched.
-- -----------------------------------------------------------------------------
create or replace function app.user_id_taken(p_user_id text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from staff where user_id = lower(btrim(p_user_id)));
$$;
revoke all on function app.user_id_taken(text) from public;
grant execute on function app.user_id_taken(text) to pms_app;

-- -----------------------------------------------------------------------------
-- 088, made to see user IDs too. The internal address of somebody's user ID,
-- typed as an "email", would adopt THEIR Firebase account and set its
-- password - the 15 September takeover by another door. So an internal
-- address is answered for the person whose user ID it is, as a real address
-- is for the person whose email it is. Never weaker than 088: every row 088
-- asked about is still asked (bool_and over the same row), plus this one.
-- -----------------------------------------------------------------------------
create or replace function app.may_claim_address(p_email text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(bool_and(app.may_set_password(s.id)), true)
    from staff s
   where s.email = p_email::citext
      or (lower(btrim(p_email)) like '%@users.fidatohotels.internal'
          and s.user_id = split_part(lower(btrim(p_email)), '@', 1));
$$;

-- -----------------------------------------------------------------------------
-- After a password is set: 188's note, and whether it is temporary. Set for
-- somebody else's user-ID login, it is; set by the person themselves, it is
-- not any more. Asks the same question as setting it (084).
-- -----------------------------------------------------------------------------
create or replace function app.note_password_set(p_staff uuid, p_long boolean, p_temporary boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not app.may_set_password(p_staff) then
    raise exception 'You may not set this person''s password.' using errcode = '42501';
  end if;
  update staff
     set long_password = p_long,
         must_change_password = must_change_password and not p_long,
         password_temporary = p_temporary
   where id = p_staff;
  -- A reset for somebody else, in the audit log: who, for whom. Never the password.
  if p_temporary then
    insert into audit_log (hotel_id, actor, table_name, row_id, action, before, after)
    values (null, app.current_user_id(), 'staff', p_staff::text, 'PASSWORD_RESET', null,
            jsonb_build_object('whose', (select full_name from staff where id = p_staff),
                               'by', (select full_name from staff where id = app.current_user_id())));
  end if;
end
$$;
revoke all on function app.note_password_set(uuid, boolean, boolean) from public;
grant execute on function app.note_password_set(uuid, boolean, boolean) to pms_app;

-- -----------------------------------------------------------------------------
-- When somebody last signed in, for the People list. Whoever may manage the
-- person, or see their sign-ins, or the person themselves; null otherwise.
-- Only the time: the devices stay the owner's and an Admin's (190).
-- -----------------------------------------------------------------------------
create or replace function app.last_sign_in(p_staff uuid)
returns timestamptz
language sql stable security definer
set search_path = public, pg_temp
as $$
  select max(si.at) from sign_ins si
   where si.staff_id = p_staff
     and (p_staff = app.current_user_id()
          or app.manages_person(p_staff) or app.may_see_sign_ins(p_staff));
$$;
revoke all on function app.last_sign_in(uuid) from public;
grant execute on function app.last_sign_in(uuid) to pms_app;

-- -----------------------------------------------------------------------------
-- Giving somebody a user ID, or another one: asked as setting their password
-- is (their sign-in changes), written, and in the audit log. The route says
-- the sentences first; this holds for any caller.
-- -----------------------------------------------------------------------------
create or replace function app.give_user_id(p_staff uuid, p_user_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_was text;
begin
  if not app.may_set_password(p_staff) then
    raise exception 'You may not change this person''s sign-in.' using errcode = '42501';
  end if;
  select user_id into v_was from staff where id = p_staff;
  update staff set user_id = p_user_id where id = p_staff;
  insert into audit_log (hotel_id, actor, table_name, row_id, action, before, after)
  values (null, app.current_user_id(), 'staff', p_staff::text, 'USER_ID',
          jsonb_build_object('userId', v_was),
          jsonb_build_object('userId', p_user_id,
                             'by', (select full_name from staff where id = app.current_user_id())));
end
$$;
revoke all on function app.give_user_id(uuid, text) from public;
grant execute on function app.give_user_id(uuid, text) to pms_app;
