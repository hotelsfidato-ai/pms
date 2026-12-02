-- =============================================================================
-- 286 · The booking voucher names the company and its GSTIN (the owner,
--       2 December: "in the invoices and the booking, if there is a GSTIN and a
--       company, it needs to be added")
-- =============================================================================
-- The tax invoice and the proforma already address a company booking to the
-- company, with its GSTIN (RECIPIENT_COMPANY and D27-371, invoices.ts). The
-- voucher printed only a `companies` row's name, never a GSTIN, and nothing for
-- a company the desk typed at booking (guest_company_*). This answers, for one
-- booking, the same party the invoice would name at the booking level: the
-- booking's company (`companies`), else the company typed with its GSTIN.
-- A definer, as voucher_more (231): the sweep sends vouchers with nobody
-- signed in. Reads one booking by id; returns nothing personal beyond what the
-- voucher already prints.
--
-- Re-runnable.
-- =============================================================================

create or replace function app.voucher_company(p_reservation uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
           when co.id is not null then
             jsonb_build_object('name', co.name, 'gstin', nullif(btrim(co.gstin), ''))
           when r.guest_company_gstin is not null then
             jsonb_build_object('name', nullif(btrim(r.guest_company_name), ''),
                                'gstin', r.guest_company_gstin)
         end
    from reservations r
    left join companies co on co.id = r.company_id
   where r.id = p_reservation
$$;

revoke all on function app.voucher_company(uuid) from public;
grant execute on function app.voucher_company(uuid) to pms_app;
