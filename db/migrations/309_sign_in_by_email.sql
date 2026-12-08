-- =============================================================================
-- 309 · Signing in with the email OR the user ID (the owner, 8 December, SI-1)
-- =============================================================================
-- "When they enter via mail or user ID, both work."
--
-- A person given a user ID (287) has ONE Firebase account, at
-- <user_id>@users.fidatohotels.internal. Their email stays on staff.email and
-- no Firebase account has it, so typing the email always failed. The sign-in
-- page now asks the API (POST /api/sign-in/email, routes/signInByEmail.ts),
-- which finds the person here, checks the password on their one account with
-- Firebase and hands back a token for that account. One account, one password.
--
-- Asked with NOBODY signed in, so SECURITY DEFINER: under row security the
-- caller sees no staff at all. It answers only the user ID and the Firebase
-- uid of an ACTIVE person with BOTH - never a name, never whether the email is
-- staff to anyone but the route, which says the same sentence either way.
-- A person without a user ID is not this function's: their email already IS
-- their Firebase address and the page signs them in directly.
--
-- Re-runnable.
-- =============================================================================

create or replace function app.sign_in_by_email(p_email text)
returns table (user_id text, firebase_uid text)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.user_id, s.firebase_uid
    from staff s
   where s.email = btrim(p_email)::citext
     and s.is_active
     and s.user_id is not null
     and s.firebase_uid is not null;
$$;
revoke all on function app.sign_in_by_email(text) from public;
grant execute on function app.sign_in_by_email(text) to pms_app;
