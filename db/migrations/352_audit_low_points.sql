-- =============================================================================
-- 352 · Three low points of the security audit of 18 December 2026
--       (docs/audits/2026-12-18-owasp-security-audit.md; the owner: "fix all
--       the findings as recommended")
-- =============================================================================
--   1 · A LIST TAKEN AS A FILE is written in the activity log: who, which list
--       or report, which kind of file, how many rows, when. Never a row of it.
--       app.note_file_taken, called by the server when it makes the file; for a
--       CSV the browser makes itself, as the browser says (made_by 'browser').
--   2 · A FAILED SIGN-IN is kept (sign_in_failures, 90 days, as sign_ins): the
--       door, whose account when it is an active person's, the address. Never
--       the email typed, never the password or the code. app.sign_in_alerts
--       answers the repeated ones: five for one account, or twenty from one
--       address, within a quarter of an hour, in the last day.
--       WHAT IT CANNOT SEE: a password refused by Google itself. The website
--       asks this server only when an EMAIL was refused there; a wrong password
--       for a user ID, a Google sign-in and anybody asking Google directly
--       never reach us.
--   3 · A TWO-STEP KEY may be kept encrypted (AES-256-GCM, by the API, with
--       TWO_STEP_KEY in the server's settings): 'v1:<which key>:<the rest>'.
--       A plain one still works, and is replaced at its next right code.
--
-- Re-runnable. MEMORY 317: no earlier function changes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · A list taken as a file
-- -----------------------------------------------------------------------------
create or replace function app.note_file_taken(
  p_hotel uuid, p_title text, p_format text, p_rows int, p_made_by text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_hotel is null or p_hotel not in (select app.auth_hotel_ids()) then
    raise exception 'No such property.' using errcode = '42501';
  end if;
  if nullif(btrim(p_title), '') is null or length(p_title) > 200
     or p_format not in ('pdf', 'xlsx', 'csv', 'xml', 'json')
     or p_made_by not in ('server', 'browser') or p_rows < 0 then
    raise exception 'Say which list, which file and how many rows.' using errcode = '23514';
  end if;
  insert into audit_log (hotel_id, actor, table_name, row_id, action, before, after)
  values (p_hotel, app.current_user_id(), 'files_taken', null, 'DOWNLOADED', null,
          jsonb_build_object('title', btrim(p_title), 'format', p_format,
                             'rows', p_rows, 'made_by', p_made_by));
end
$$;
revoke all on function app.note_file_taken(uuid, text, text, int, text) from public;
grant execute on function app.note_file_taken(uuid, text, text, int, text) to pms_app;


-- -----------------------------------------------------------------------------
-- 2 · Failed sign-ins
-- -----------------------------------------------------------------------------
create table if not exists sign_in_failures (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  -- email: the email sign-in's door. code: a wrong two-step code. token: a
  -- sign-in this server refused (not one of ours, or nobody here).
  door     text not null check (door in ('email', 'code', 'token')),
  -- Whose account, when it is an active person's; null for anybody else.
  staff_id uuid references staff(id) on delete cascade,
  -- As sign_ins: kept for the record, never shown.
  address  inet
);
create index if not exists sign_in_failures_at_idx on sign_in_failures (at);

-- Written and read only through the functions below; their owner's at once (169).
alter table sign_in_failures owner to pms_migrate;
alter table sign_in_failures enable row level security;
alter table sign_in_failures force  row level security;
revoke all on sign_in_failures from pms_app;

comment on table sign_in_failures is
  'Sign-ins this server refused, 90 days (audit 18 Dec): the door, whose account if an active '
  'person''s, the address. Never the email typed, a password or a code. A password refused by '
  'Google itself is not here unless the website then asked this server about the email.';

-- p_email: what was typed at the email door, looked up and forgotten. With none
-- typed, the person signed in (a wrong code), or nobody.
create or replace function app.note_sign_in_failure(p_door text, p_email text, p_address text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_address inet;
begin
  begin
    v_address := nullif(btrim(p_address), '')::inet;
  exception when others then
    v_address := null;                  -- not an address: kept as nothing
  end;
  insert into sign_in_failures (door, staff_id, address)
  values (p_door,
          case when p_email is null then app.current_user_id()
               else (select s.id from staff s where s.email = btrim(p_email)::citext and s.is_active) end,
          v_address);
  delete from sign_in_failures where at < now() - interval '90 days';
end
$$;
revoke all on function app.note_sign_in_failure(text, text, text) from public;
grant execute on function app.note_sign_in_failure(text, text, text) to pms_app;

-- The repeated ones of the last day. Whose: the owner anybody's, an Admin the
-- people at their hotel (app.may_see_sign_ins, as the sign-in history); from
-- one address, both. `account` false: many tries from one address. With nobody
-- signed in (the alert email's sweep): every one, and no name.
create or replace function app.sign_in_alerts()
returns table (account boolean, name text, tries int, last_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with f as (
    select x.staff_id, x.address, x.at,
           count(*) over (partition by x.staff_id order by x.at
                          range between interval '15 minutes' preceding and current row)::int as by_account,
           count(*) over (partition by x.address order by x.at
                          range between interval '15 minutes' preceding and current row)::int as by_address
      from sign_in_failures x
      left join staff s on s.id = x.staff_id
     where x.at > now() - interval '1 day 15 minutes'
       and s.test_only is not true                      -- D27-296: a test hotel raises no alert
  ), me as (
    select app.current_user_id() as id,
           exists (select 1 from staff s where s.id = app.current_user_id() and s.is_active
                    and (s.is_group_admin or exists (
                           select 1 from staff_hotels sh
                            where sh.staff_id = s.id and sh.role in ('owner', 'admin')))) as reads
  )
  select true, case when me.id is not null then (select s.full_name from staff s where s.id = f.staff_id) end,
         max(f.by_account), max(f.at) filter (where f.by_account >= 5)
    from f, me
   where f.staff_id is not null and f.at > now() - interval '1 day'
     and (me.id is null or app.may_see_sign_ins(f.staff_id))
   group by f.staff_id, me.id
  having max(f.by_account) >= 5
  union all
  select false, null, max(f.by_address), max(f.at) filter (where f.by_address >= 20)
    from f, me
   where f.address is not null and f.at > now() - interval '1 day'
     and (me.id is null or me.reads)
   group by f.address
  having max(f.by_address) >= 20
   order by 4 desc
$$;
revoke all on function app.sign_in_alerts() from public;
grant execute on function app.sign_in_alerts() to pms_app;

-- A group table (212): a person's, not a hotel's.
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('sign_in_failures' in d) = 0 then
    if position($q$('sign_ins', 'group')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('sign_ins', 'group')$q$,
      $q$('sign_ins', 'group'), ('sign_in_failures', 'group')$q$);
  end if;
end $$;


-- -----------------------------------------------------------------------------
-- 3 · A two-step key kept encrypted
-- -----------------------------------------------------------------------------
-- 257's check, or the sealed form: v1, the first 8 hex of the key's sha256
-- (which key it needs, and nothing about the key), then the nonce, the tag and
-- the encrypted text, base64.
alter table staff_two_step drop constraint if exists staff_two_step_secret_check;
alter table staff_two_step add constraint staff_two_step_secret_check
  check (secret ~ '^[A-Z2-7]{32}$' or secret ~ '^v1:[0-9a-f]{8}:[A-Za-z0-9+/]{80}$');

-- The signed-in person's plain key, replaced by the same key encrypted. A
-- sealed one is left alone.
create or replace function app.two_step_seal(p_sealed text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update staff_two_step set secret = p_sealed
   where staff_id = app.current_user_id() and secret !~ '^v1:' and p_sealed ~ '^v1:'
$$;
revoke all on function app.two_step_seal(text) from public;
grant execute on function app.two_step_seal(text) to pms_app;

-- For Connection health: how many are plain, how many are encrypted with the
-- key named, and how many with another. Counts only.
create or replace function app.two_step_key_facts(p_key text)
returns table (plain int, sealed int, unreadable int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (count(*) filter (where secret !~ '^v1:'))::int,
         (count(*) filter (where secret ~ '^v1:' and split_part(secret, ':', 2) = p_key))::int,
         (count(*) filter (where secret ~ '^v1:' and split_part(secret, ':', 2) is distinct from p_key))::int
    from staff_two_step
$$;
revoke all on function app.two_step_key_facts(text) from public;
grant execute on function app.two_step_key_facts(text) to pms_app;
