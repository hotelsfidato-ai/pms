-- =============================================================================
-- 277 · One try at the guest's code at a time (SEC-06, the council's wave 1,
--       the owner's D27-400)
-- =============================================================================
-- 158's app.guest_code_answer read the live code with `attempts < 5` and no
-- lock, then added one to attempts. Guesses sent at the same moment all read
-- the same count, so each was checked: the five-try limit could be raced.
--
-- The same function, the same arguments and return type, with `for update`
-- on the code's row: a second guess waits for the first to be counted, and
-- then reads the new count (app.two_step_try does the same). The sixth finds
-- no live code and is refused without being compared.
-- Re-runnable.
-- =============================================================================

create or replace function app.guest_code_answer(
  p_token_hash text, p_code text, p_unlock_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_link uuid;
  v_stay uuid;
  v_id   uuid;
  v_ok   boolean := false;
begin
  if coalesce(length(p_unlock_hash), 0) <> 64 then
    return false;
  end if;

  select s.link_id, s.reservation_id into v_link, v_stay
    from app.guest_link_stay(p_token_hash) s;
  if v_link is null or v_stay is null then
    return false;
  end if;

  select c.id,
         c.code_hash = encode(digest(coalesce(p_code, ''), 'sha256'), 'hex')
    into v_id, v_ok
    from guest_link_codes c
   where c.link_id = v_link
     and c.reservation_id = v_stay
     and c.consumed_at is null
     and c.expires_at > now()
     and c.attempts < 5
   order by c.created_at desc
   limit 1
     for update of c;                           -- SEC-06: one try at a time

  if v_id is null then
    return false;                               -- none live, or five wrong
  end if;

  update guest_link_codes
     set attempts = attempts + 1,
         consumed_at = case when v_ok then now() else consumed_at end
   where id = v_id;

  if v_ok then
    update guest_links set verified_at = now() where id = v_link;
    -- A DAY - the owner, D27-169 (it was an hour, D21-92): a guest who comes
    -- back to the page the same day is not asked for another code. Still THIS
    -- phone and this stay only (D21-6).
    insert into guest_unlocks (link_id, reservation_id, unlock_hash, expires_at)
    values (v_link, v_stay, p_unlock_hash, now() + interval '24 hours');
  end if;

  return v_ok;
end
$fn$;
