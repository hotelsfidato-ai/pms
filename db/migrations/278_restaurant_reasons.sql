-- =============================================================================
-- 278 · Ready-made reasons for a void, an NC and Close unpaid (D27-400, UXO-09)
-- =============================================================================
-- Every dish taken off after the kitchen has it, every NC, every bill closed
-- unpaid and every void asks why, typed on a touch keyboard by somebody holding
-- plates - and typed differently each time, so the day's report cannot be read
-- across. The council (D27-400): the restaurant keeps its own list of reasons,
-- offered as one tap in those boxes; free text always stays for the case nobody
-- listed. The words are the hotel's: the GM types them on Restaurant setup.
--
--   * pos_outlets.reasons - the restaurant's list, in the order typed. EMPTY by
--     default: no reason ships with the system (the master's building note,
--     the owner away), and with none the boxes ask exactly as before.
--
-- A tap only fills the box; the reason saved is the text, as before, so nothing
-- that reads a reason changes. Re-runnable.
-- =============================================================================

alter table pos_outlets add column if not exists reasons text[] not null default '{}';
alter table pos_outlets drop constraint if exists pos_outlets_reasons_sane;
alter table pos_outlets add constraint pos_outlets_reasons_sane
  check (cardinality(reasons) <= 20);
comment on column pos_outlets.reasons is
  'The restaurant''s ready-made reasons for taking off a sent dish, an NC, Close unpaid and a void '
  '(D27-400, UXO-09): offered as one tap, free text always kept. Empty by default - the GM types them.';
