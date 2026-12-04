-- =============================================================================
-- 296 · Each hotel's registered legal name, and the supplier frozen on the
--       invoice (the owner, 4 December 2026: "Different invoices, as each
--       hotel is its own entity in itself")
-- =============================================================================
-- A hotel already has its own GSTIN, PAN, series and bank. What its tax
-- invoice did not carry is the name it is REGISTERED under: it printed the
-- display name ("Hotel Amrapali Resort By Fidato Hotels"), and a separate
-- business must show the legal name on its GST certificate (CGST Rule 46(a):
-- the supplier's name). Optional: a hotel that has not set one prints exactly
-- as before.
--
-- AN ISSUED INVOICE KEEPS ITS SUPPLIER. The invoice froze its GSTIN (025) and
-- FSSAI number (145) but read the supplier's name live from `hotels`. From
-- this migration the issue and the credit note copy both names onto the row
-- (api finance/invoices.ts):
--   supplier_name        the hotel's display name as it stood (the heading)
--   supplier_legal_name  its legal name as it stood; null when it had none
-- INVOICES ISSUED BEFORE THIS ARE NOT TOUCHED (the owner, 4 December: an
-- issued tax invoice is never changed in any way; invoices_immutable is never
-- lifted). Their two columns stay null, and they print exactly what they
-- printed before: the hotel's display name read live, and NO legal name, even
-- after the hotel sets one - a null supplier_legal_name is "none".
--
-- app.voucher_legal_name: the booking voucher prints the hotel's GSTIN, so it
-- prints the legal name beside it. A definer, as voucher_company (286): the
-- sweep sends vouchers with nobody signed in.
--
-- A test hotel does not copy it (added to app.test_hotel_hotels_columns as
-- 262 and 290 add theirs): its documents carry no tax identity (D27-296 (8)),
-- as its GSTIN and PAN are not copied.
--
-- Re-runnable.
-- =============================================================================

alter table hotels add column if not exists legal_name text;

alter table hotels drop constraint if exists hotels_legal_name_length;
alter table hotels add constraint hotels_legal_name_length
  check (legal_name is null or char_length(legal_name) between 1 and 200);

comment on column hotels.legal_name is
  'The name this hotel is registered under, as on its GST certificate (the '
  'owner, 4 December 2026). Printed as the supplier on its tax invoice and '
  'credit note beside the GSTIN. Null: not set; the display name stands.';

alter table invoices add column if not exists supplier_name text;
alter table invoices add column if not exists supplier_legal_name text;

comment on column invoices.supplier_name is
  'The hotel''s display name as it stood when this invoice was issued (296). '
  'Null on an invoice issued before 296 (never backfilled): it prints the '
  'hotel''s name as it is now, as it always did.';
comment on column invoices.supplier_legal_name is
  'The hotel''s legal name as it stood when this invoice was issued (296). '
  'Null: none - it had none, or the invoice was issued before 296. Never '
  'read from hotels.legal_name instead.';

create or replace function app.voucher_legal_name(p_reservation uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select nullif(btrim(h.legal_name), '')
    from reservations r
    join hotels h on h.id = r.hotel_id
   where r.id = p_reservation
$$;

revoke all on function app.voucher_legal_name(uuid) from public;
grant execute on function app.voucher_legal_name(uuid) to pms_app;

do $$
declare d text := pg_get_functiondef('app.test_hotel_hotels_columns()'::regprocedure);
begin
  if position('legal_name' in d) = 0 then
    execute replace(d, $q$('id', false)$q$, $q$('legal_name', false), ('id', false)$q$);
  end if;
end $$;
