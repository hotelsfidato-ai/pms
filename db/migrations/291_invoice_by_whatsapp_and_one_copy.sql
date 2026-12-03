-- =============================================================================
-- 291 · The tax invoice: on WhatsApp too, and one printed copy at check-out
--       (the owner, 3 December 2026)
-- =============================================================================
-- 1 · ON WHATSAPP TOO (reverses D27-284's "email only"). A hotel's own switch,
--     'invoice-whatsapp' in guest_message_settings, OFF until the owner says
--     Meta has approved the tax_invoice template. On, an invoice goes on
--     WhatsApp as well as by email - to a guest who agreed to WhatsApp and has
--     a number - through the same queue: one row per way, the same three
--     tries, never twice once delivered (messages_sent). By itself only an
--     invoice issued after that switch was last turned on (as the invoice's
--     own switch, Q3), so turning it on never sends the old ones. The desk's
--     Send invoice sends the WhatsApp way only while the switch is on.
--
-- 2 · ONE COPY AT CHECK-OUT. hotels.invoice_copies (229) now means the copies
--     check-out prints: 1, the guest's ORIGINAL (the owner's choice and the
--     new default), or 2 with the DUPLICATE. Every hotel moves to 1 ONCE: the
--     column's default still being 229's 2 is the mark that this has not run
--     yet; after it the default is 1, and a replay changes nothing - a hotel
--     set back to 2 stays at 2.
--
-- Re-runnable: drop if exists, create or replace (the same signature,
-- columns, language and security as 216 - MEMORY 317), and the guarded switch.
-- =============================================================================

alter table guest_message_settings drop constraint if exists gms_kind_known;
alter table guest_message_settings add constraint gms_kind_known
  check (kind in ('booking-voucher', 'online-checkin', 'invoice', 'invoice-whatsapp', 'review', 'record-only'));

do $$
begin
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'hotels' and column_name = 'invoice_copies') = '2' then
    update hotels set invoice_copies = 1 where invoice_copies = 2;
    alter table hotels alter column invoice_copies set default 1;
  end if;
end $$;

comment on column hotels.invoice_copies is
  '291: copies of the tax invoice printed at check-out - 1, the original for the recipient '
  '(the default), or 2 with the duplicate for the supplier (CGST Rule 48). A reprint from '
  'the invoice prints both.';

create or replace function app.guest_invoices_owed(
  p_most_attempts integer,
  p_hotel         uuid default null,
  p_invoice       uuid default null
)
returns table (
  invoice_id uuid, number text, channel text, issued_by uuid,
  hotel_id uuid, hotel_code text, hotel_name text, hotel_phone text,
  reservation_id uuid, reference text,
  guest_name text, guest_phone text, guest_email text, total numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  with inv as (
    select i.id, i.number, i.issued_by, i.total, i.hotel_id,
           h.code, h.name as hotel_name, h.phone as hotel_phone,
           r.id as reservation_id, r.reference,
           g.full_name, g.phone, g.email::text as email,
           -- 291: WhatsApp only while the hotel's 'invoice-whatsapp' is on;
           -- by itself, only an invoice issued after it was switched on.
           r.whatsapp_agreed and coalesce(btrim(g.phone), '') <> ''
             and exists (select 1 from guest_message_settings w
                          where w.hotel_id = i.hotel_id and w.kind = 'invoice-whatsapp' and w.is_on
                            and (p_invoice is not null or i.issued_at >= w.switched_on_at)) as by_whatsapp,
           coalesce(btrim(g.email::text), '') <> ''                   as by_email
      from invoices i
      join folios f       on f.id = i.folio_id
      join reservations r on r.id = f.reservation_id
      join guests g       on g.id = r.guest_id
      join hotels h       on h.id = i.hotel_id
     where i.credits_id is null
       and not exists (select 1 from invoices c where c.credits_id = i.id)
       and (p_hotel is null or i.hotel_id = p_hotel)
       and (
         (p_invoice is not null and i.id = p_invoice)
         or (p_invoice is null
             -- Made out to the guest: finance's RECIPIENT_COMPANY names no
             -- company (D27-313 (2), 216).
             and (case when f.bill_to = 'company' then f.company_id
                       when not exists (select 1 from folios o
                                         where o.reservation_id = f.reservation_id
                                           and o.bill_to = 'company') then r.company_id
                  end) is null
             and exists (select 1 from guest_message_settings s
                          where s.hotel_id = i.hotel_id and s.kind = 'invoice'
                            and s.is_on and i.issued_at >= s.switched_on_at))
       )
  ),
  way as (
    select v.*, w.channel
      from inv v
      cross join lateral (
        select 'whatsapp'::text as channel where v.by_whatsapp
        union all select 'email' where v.by_email
      ) w
  )
  select w.id, w.number, w.channel, w.issued_by,
         w.hotel_id, w.code, w.hotel_name, w.hotel_phone,
         w.reservation_id, w.reference,
         w.full_name, w.phone, w.email, w.total
    from way w
   where not exists (select 1 from messages_sent m
                      where m.about_kind = 'invoice' and m.about_id = w.id::text
                        and m.channel = w.channel and m.status = 'sent')
     and (select count(*) from messages_sent m
           where m.about_kind = 'invoice' and m.about_id = w.id::text
             and m.channel = w.channel and m.status = 'failed') < p_most_attempts
   order by w.number, w.channel
$fn$;

comment on function app.guest_invoices_owed(integer, uuid, uuid) is
  'The tax invoices owed to their guests, one row per way (D27-252, D27-261, 291): '
  'by itself only an invoice made out to the guest (D27-313), issued after the '
  'hotel''s switch was last turned on; on WhatsApp only while the hotel''s '
  'invoice-whatsapp switch is on (291). For the desk''s button, the one invoice. '
  'Never a credit note.';

revoke all on function app.guest_invoices_owed(integer, uuid, uuid) from public;
grant execute on function app.guest_invoices_owed(integer, uuid, uuid) to pms_app;
