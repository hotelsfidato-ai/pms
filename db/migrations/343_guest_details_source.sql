-- =============================================================================
-- 343 · Where the guest's ID came from, for their own page (the owner's D15-5,
--       15 December 2026)
-- =============================================================================
-- The guest's details said "Verified by your Aadhaar QR" after DigiLocker too:
-- app.guest_details_state (121) answers no source. guest_detail_submissions
-- .source already records it (182, 332: typed, digilocker, aadhaar_qr), so
-- nothing new is stored. A function of its own rather than a wider
-- guest_details_state: a replay of 121 could not change its return type back.
-- Re-runnable.
-- =============================================================================

create or replace function app.guest_details_source(p_token_hash text, p_unlock_hash text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select d.source
    from app.guest_unlocked(p_token_hash, p_unlock_hash) v
    join guest_detail_submissions d on d.reservation_id = v.reservation_id
   order by d.submitted_at desc
   limit 1;
$fn$;

comment on function app.guest_details_source(text, text) is
  'D15-5: the source (typed, digilocker, aadhaar_qr) of the stay''s latest details, the same row as guest_details_state, for this phone''s unlock only.';

revoke execute on function app.guest_details_source(text, text) from public;
grant execute on function app.guest_details_source(text, text) to pms_app;
