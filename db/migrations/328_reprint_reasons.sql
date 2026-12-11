-- =============================================================================
-- 328 · A paid bill printed again says why (release 44, lane POS2; the
--       pan-old-soft report's gap 4, HotelMate's "Print Selected Bills")
-- =============================================================================
-- A DUPLICATE IS ASKED WHY. Each print of a paid bill after its first is
-- BILL · DUPLICATE (211, D27-292) - and now it carries a reason picked from the
-- hotel's own list, so the Duplicate prints report can say who printed which
-- bill again, when, and why. Several ticked bills printed together are each
-- their own row with the one reason picked.
--
--   * pos_outlets.reprint_reasons - the list, the same on every outlet of the
--     hotel (Restaurant setup writes them all). Three are seeded, as the master
--     asked (release 44 queue): Guest asked, Printer jam, Lost copy. Words, not
--     prices, so a seed is no "default price"; the GM changes them. A list is
--     never emptied: a duplicate always needs a reason to pick.
--   * pos_bill_prints.reason - the reason a duplicate was printed. Null on
--     every other heading, and on duplicates printed before 328.
--
-- Re-runnable.
-- =============================================================================

alter table pos_outlets add column if not exists reprint_reasons text[] not null
  default '{"Guest asked","Printer jam","Lost copy"}';
alter table pos_outlets drop constraint if exists pos_outlets_reprint_reasons_sane;
alter table pos_outlets add constraint pos_outlets_reprint_reasons_sane
  check (cardinality(reprint_reasons) between 1 and 20);
comment on column pos_outlets.reprint_reasons is
  'Why a paid bill is printed again (328): picked at every BILL · DUPLICATE. The same on every '
  'outlet of the hotel; seeded Guest asked, Printer jam, Lost copy; never empty.';

alter table pos_bill_prints add column if not exists reason text;
alter table pos_bill_prints drop constraint if exists pos_bill_prints_reason_on_duplicate;
alter table pos_bill_prints add constraint pos_bill_prints_reason_on_duplicate
  check (reason is null or (heading = 'duplicate' and length(trim(reason)) > 0));
comment on column pos_bill_prints.reason is
  'Why a paid bill was printed again (328), from the hotel''s list. Only on a duplicate; '
  'null on duplicates printed before 328.';

-- The report reads duplicates by when they were asked for.
create index if not exists pos_bill_prints_duplicates_idx
  on pos_bill_prints (hotel_id, asked_at) where heading = 'duplicate';
