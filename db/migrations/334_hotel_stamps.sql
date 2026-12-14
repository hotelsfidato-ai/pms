-- =============================================================================
-- 334 - the hotel's stamp on its bills (the owner's D14-14 to D14-17, 14 December 2026)
-- =============================================================================
-- A hotel may upload its stamp in Settings, beside its own logo (D14-14): a PNG
-- or an SVG, 200 KB at most, the server checking the file by its content as it
-- does the logo (api/src/modules/admin/groupSettings.ts). It prints bottom right
-- over the authorised-signatory line of the tax invoice, the proforma bill and
-- the VAT bill (D14-15).
--
-- AN ISSUED INVOICE NEVER CHANGES (D14-16). So a stamp is never rewritten:
-- every stamp a hotel has had is kept, with when it took effect and when it
-- stopped, and an issued document prints the one in force at its issue time,
-- or none. An invoice issued before the hotel had any stamp prints exactly as
-- it did. Replacing a stamp ends the old one and starts the new one at the
-- same moment; removing it ends it.
--
--   1  hotel_stamps            the history, append-only for the application
--   2  app.hotel_stamp_at      the one question: which stamp, at this moment
--   3  test hotels             never copied: a test hotel's paper carries none
--                              unless it was given its own
-- No signature image (D14-17). Nothing already stored is changed.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1 · the history
-- -----------------------------------------------------------------------------
-- Append-only by the database's own means, not by a rule people remember:
--   * the application may insert, and may update ONLY until_at and ended_by
--     (column privileges), never delete;
--   * the update policy reaches only a stamp still in force and must leave it
--     ended, so an ended stamp is never touched again;
--   * at most one stamp in force per hotel (the partial unique index).
-- The same limits as the logo (168): PNG or SVG, 1 byte to 200 KB.
-- -----------------------------------------------------------------------------
create table if not exists hotel_stamps (
  id          uuid primary key default gen_random_uuid(),
  hotel_id    uuid not null references hotels(id) on delete cascade,
  stamp_type  text  not null,
  stamp       bytea not null,
  from_at     timestamptz not null default now(),
  until_at    timestamptz,
  set_by      uuid references staff(id),
  ended_by    uuid references staff(id),

  constraint hotel_stamps_type check (stamp_type in ('image/png', 'image/svg+xml')),
  constraint hotel_stamps_size check (octet_length(stamp) between 1 and 204800),
  constraint hotel_stamps_order check (until_at is null or until_at >= from_at)
);

comment on table hotel_stamps is
  'Every stamp a hotel has had (D14-14, D14-16), with when it took effect and '
  'when it stopped. Never rewritten: an issued invoice prints the stamp in force '
  'at its issue time (app.hotel_stamp_at), none if none.';

create unique index if not exists hotel_stamps_one_in_force
  on hotel_stamps (hotel_id) where until_at is null;
create index if not exists hotel_stamps_hotel_idx on hotel_stamps (hotel_id, from_at);

alter table hotel_stamps enable row level security;
alter table hotel_stamps force  row level security;

/* Read by everybody who works there: they print the bills. */
drop policy if exists hotel_stamps_read on hotel_stamps;
create policy hotel_stamps_read on hotel_stamps
  for select using ( hotel_id in (select app.auth_hotel_ids()) );

/* Set by whoever manages that hotel, as its logo is (168). */
drop policy if exists hotel_stamps_set on hotel_stamps;
create policy hotel_stamps_set on hotel_stamps
  for insert with check ( app.manages_hotel(hotel_id) and until_at is null );

/* Ended once, by the same people: only a stamp in force, and it stays ended. */
drop policy if exists hotel_stamps_end on hotel_stamps;
create policy hotel_stamps_end on hotel_stamps
  for update
  using      ( app.manages_hotel(hotel_id) and until_at is null )
  with check ( app.manages_hotel(hotel_id) and until_at is not null );

revoke all on hotel_stamps from pms_app;
grant select, insert on hotel_stamps to pms_app;
grant update (until_at, ended_by) on hotel_stamps to pms_app;

drop trigger if exists hotel_stamps_audit on hotel_stamps;
create trigger hotel_stamps_audit after insert or update or delete on hotel_stamps
  for each row execute function app.write_audit();


-- -----------------------------------------------------------------------------
-- 2 · which stamp, at this moment
-- -----------------------------------------------------------------------------
-- { type, data (base64, unwrapped) } or null. The issued tax invoice and VAT
-- bill ask it with their issued_at; Settings and the proforma bill with now().
-- Security invoker: the table's read policy decides who sees it, as the logo's.
-- -----------------------------------------------------------------------------
create or replace function app.hotel_stamp_at(p_hotel uuid, p_at timestamptz)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select jsonb_build_object('type', s.stamp_type,
                            'data', translate(encode(s.stamp, 'base64'), E'\n', ''))
    from hotel_stamps s
   where s.hotel_id = p_hotel
     and s.from_at <= p_at
     and (s.until_at is null or s.until_at > p_at)
   order by s.from_at desc
   limit 1
$$;

grant execute on function app.hotel_stamp_at(uuid, timestamptz) to pms_app;


-- -----------------------------------------------------------------------------
-- 3 · test hotels: never copied, as the hotel's bank details (212)
-- -----------------------------------------------------------------------------
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('hotel_stamps' in d) = 0 then
    if position($q$('hotel_bank_details', 'never')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('hotel_bank_details', 'never')$q$,
                       $q$('hotel_bank_details', 'never'), ('hotel_stamps', 'never')$q$);
  end if;
end $$;
