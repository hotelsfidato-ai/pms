-- =============================================================================
-- 317 · A KOT counts as printed only when the printer says so; a STOP slip
--       when a sent dish is struck; a payment's reference may be compulsory
--       (release 42, pan-old-soft P1 items 2, 7 and the UPI reference; the
--       owner's "go with your recommendations", 11 December 2026)
-- =============================================================================
-- (1) A PRINTED KOT IS A CONFIRMED KOT. Fidato Printer took "Windows accepted
-- the bytes" as printed: paper out, the cover open or a loose cable still
-- counted, and the KOT was never tried again. A claim (157's pos_kot_prints
-- row, written before the paper) now carries what became of it:
--   claimed  the station has it and is printing it now;
--   printed  the printer answered and said it is well (ESC/POS DLE EOT);
--   sent     it went to a printer that cannot say (the Windows driver, the
--            browser's own print, an app before 1.4.0): sent, not confirmed;
--   failed   paper out, cover open, offline, or no answer: NOT printed, with
--            the reason in words.
-- A failed slip, and a claim left unanswered for two minutes (the computer
-- went off mid-print), is due again: the station tries it again. Rows from
-- before this migration were printed as far as anyone knew: 'printed'.
--
-- (2) A STOP SLIP. A dish the kitchen already has, struck - the cross, or one
-- fewer - prints "STOP - TAKEN OFF" at its kind's station by itself, through
-- the same waiting list as a reprint (225's pos_kot_reprints, which a station
-- already reads, claims and prints), with the same confirmation: the row names
-- the struck line (`stop_line_id`). Only when a computer prints that kind: with
-- none, nothing waits for a station that may never come. Its sides do not
-- each make a slip: only a dish, or an add-on line of its own, as the docket's
-- STOP list counts them (034, 210).
--
-- (3) A PAYMENT'S REFERENCE, COMPULSORY BY CHOICE. `hotels.payment_reference_required`,
-- OFF unless the hotel switches it on (Restaurant setup), so 5 Elements does
-- not change. On, the Till refuses a UPI payment with no reference, in words.
-- The restaurant takes no bank transfer; the switch's name covers bank for the
-- desk's payments, should they ever read it.
--
-- Re-runnable.
-- =============================================================================

-- (1) ------------------------------------------------------------------------
alter table pos_kot_prints add column if not exists outcome text not null default 'printed';
alter table pos_kot_prints alter column outcome set default 'claimed';
alter table pos_kot_prints add column if not exists reason text;
alter table pos_kot_prints drop constraint if exists pos_kot_prints_outcome_known;
alter table pos_kot_prints add constraint pos_kot_prints_outcome_known check (
  outcome in ('claimed', 'printed', 'sent', 'failed')
  and (outcome = 'failed') = (reason is not null and length(trim(reason)) > 0));
comment on column pos_kot_prints.outcome is
  'What became of the slip (317): claimed (printing now), printed (the printer said so), '
  'sent (a printer that cannot say), failed (not printed - tried again).';
comment on column pos_kot_prints.reason is 'Why a failed slip did not print, in words (317).';
comment on column pos_kot_prints.printed_at is
  'When the station last claimed it (since 317 a failed slip is claimed again).';
-- The claim is updated with its outcome, and a failed one claimed again. Still
-- never deleted.
grant update (outcome, reason, printed_at) on pos_kot_prints to pms_app;

alter table pos_kot_reprints add column if not exists outcome text;
alter table pos_kot_reprints add column if not exists reason text;
alter table pos_kot_reprints add column if not exists stop_line_id bigint references pos_order_lines(id) on delete cascade;
update pos_kot_reprints set outcome = 'printed' where printed_at is not null and outcome is null;
alter table pos_kot_reprints drop constraint if exists pos_kot_reprints_outcome_known;
alter table pos_kot_reprints add constraint pos_kot_reprints_outcome_known check (
  (outcome is null or outcome in ('claimed', 'printed', 'sent', 'failed'))
  and coalesce(outcome = 'failed', false) = (reason is not null and length(trim(reason)) > 0)
  and (outcome is null or outcome = 'failed' or printed_at is not null));
comment on column pos_kot_reprints.outcome is
  'As pos_kot_prints.outcome (317); null while it waits. A failed one has printed_at null again: it waits.';
comment on column pos_kot_reprints.stop_line_id is
  'A STOP slip (317): the struck line it tells the kitchen to stop. Null: a reprint.';
grant update (outcome, reason) on pos_kot_reprints to pms_app;
-- 225 granted update (printed_at) already: a failed slip sets it back to null.

-- (2) ------------------------------------------------------------------------
create or replace function app.pos_line_struck_stops_kitchen()
returns trigger language plpgsql as $$
declare v_kind uuid;
begin
  if not (new.voided and new.was_sent_when_voided and new.kot_no is not null and not new.packing
          and (new.parent_line_id is null or new.extra_kind is not null)) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.voided then
    return new;
  end if;
  v_kind := coalesce(new.kot_kind_id, app.pos_line_kot_kind(new.id));
  if v_kind is not null and exists (
       select 1 from pos_kot_kinds k join pos_kot_stations s on s.id = k.station_id and s.is_active
        where k.id = v_kind and k.is_active) then
    insert into pos_kot_reprints (hotel_id, order_id, kot_no, kind_id, asked_by, stop_line_id)
    values (new.hotel_id, new.order_id, new.kot_no, v_kind, new.voided_by, new.id);
  end if;
  return new;
end $$;

drop trigger if exists pos_order_lines_stop_slip on pos_order_lines;
create trigger pos_order_lines_stop_slip
  after insert or update of voided on pos_order_lines
  for each row execute function app.pos_line_struck_stops_kitchen();

comment on function app.pos_line_struck_stops_kitchen() is
  'A dish the kitchen had, struck: a STOP slip waits at its kind''s station (317).';

-- (3) ------------------------------------------------------------------------
alter table hotels add column if not exists payment_reference_required boolean not null default false;
comment on column hotels.payment_reference_required is
  'On: a UPI (or bank) payment is refused without its reference (317, release 42). '
  'Off, the default: the reference is asked and may be left blank.';
grant update (payment_reference_required) on hotels to pms_app;

do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('payment_reference_required' in d) = 0 then
    execute replace(d, $q$('id', false)$q$, $q$('payment_reference_required', true), ('id', false)$q$);
  end if;
end $$;
