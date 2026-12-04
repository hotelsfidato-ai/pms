-- =============================================================================
-- 295 · My shift: the desk's handover notes, and My shift as a first screen
--       (the owner, 4 December 2026)
-- =============================================================================
-- After Viman Nagar's drawer left open overnight (docs/incidents/
-- 2026-12-04-viman-nagar-drawer-left-open.md) the owner asked for one page a
-- person starting a shift opens first: their drawer, what was handed to them,
-- the desk now, today, tonight's audit, and a notes board the staff write to
-- each other. Everything on it is read from where it already lives; the notes
-- are the only new data.
--
-- shift_notes: one hotel's board. A note is written (500 characters at most),
-- and stays until somebody marks it done - who and when are kept. Nothing is
-- ever deleted, and the text is never changed: the app may insert a note and
-- set only its two done columns.
--
-- staff.home_screen gains 'my-shift'. A person who has not chosen a first
-- screen starts on My shift if they are Reception or the Hotel Manager at a
-- hotel (app.home_screen_of); everybody else on the Dashboard, as before.
-- Re-runnable.
-- =============================================================================

create table if not exists shift_notes (
  id         uuid primary key default gen_random_uuid(),
  hotel_id   uuid not null references hotels(id) on delete cascade,
  body       text not null,
  created_by uuid not null references staff(id),
  created_at timestamptz not null default now(),
  done_by    uuid references staff(id),
  done_at    timestamptz,

  constraint shift_notes_body check (length(trim(body)) between 1 and 500),
  constraint shift_notes_done check ((done_by is null) = (done_at is null))
);

comment on table shift_notes is
  'The front desk''s handover notes, one board per hotel (the owner, 4 December '
  '2026, 295). Open until somebody marks one done; never deleted or edited.';

create index if not exists shift_notes_hotel_idx on shift_notes (hotel_id, created_at);

alter table shift_notes enable row level security;
alter table shift_notes force  row level security;
drop policy if exists hotel_isolation on shift_notes;
create policy hotel_isolation on shift_notes for all
  using      ( hotel_id in (select app.auth_hotel_ids()) )
  with check ( hotel_id in (select app.auth_hotel_ids()) );
revoke all on shift_notes from pms_app;
grant select, insert on shift_notes to pms_app;
grant update (done_by, done_at) on shift_notes to pms_app;

drop trigger if exists shift_notes_audit on shift_notes;
create trigger shift_notes_audit after insert or update or delete on shift_notes
  for each row execute function app.write_audit();

-- A test hotel's notes are its trade: its Reset clears them (212's classes,
-- db/tests/modules/test-hotels.sql). Added beside an entry every version
-- carries, as 269 and 274 do.
do $$
declare d text := pg_get_functiondef('app.test_hotel_classes()'::regprocedure);
begin
  if position('shift_notes' in d) = 0 then
    if position($q$('waitlist', 'trading')$q$ in d) = 0 then
      raise exception 'test_hotel_classes has changed: patch it by hand';
    end if;
    execute replace(d, $q$('waitlist', 'trading')$q$, $q$('waitlist', 'trading'), ('shift_notes', 'trading')$q$);
  end if;
end $$;

-- ── My shift as a first screen ──────────────────────────────────────────────
alter table staff drop constraint if exists staff_home_screen_known;
alter table staff add constraint staff_home_screen_known
  check (home_screen is null or home_screen in ('my-shift', 'dashboard', 'rooms', 'calendar'));

comment on column staff.home_screen is
  'The first screen after sign-in: my-shift, dashboard, rooms or calendar. NULL '
  'is not chosen: My shift for Reception and the Hotel Manager, the Dashboard '
  'for everybody else (app.home_screen_of, 295).';

-- A person's first screen, chosen or not. Reception or Hotel Manager at any
-- hotel is enough: such a person works the desk. SECURITY DEFINER for 087's
-- reason (staff_hotels shows a clerk only their own line); it answers a
-- screen's name and nothing else.
create or replace function app.home_screen_of(p_staff uuid)
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(s.home_screen,
           case when not s.is_group_admin and exists (
                  select 1 from staff_hotels sh
                   where sh.staff_id = s.id and sh.role in ('front_desk', 'hotel_manager'))
                then 'my-shift' else 'dashboard' end)
    from staff s
   where s.id = p_staff
$$;

create or replace function app.my_preferences()
returns table (home_screen text, room_grouping text)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select app.home_screen_of(s.id), s.room_grouping
    from staff s
   where s.id = app.current_user_id();
$$;

revoke all on function app.home_screen_of(uuid) from public;
grant execute on function app.home_screen_of(uuid) to pms_app;
grant execute on function app.my_preferences() to pms_app;
