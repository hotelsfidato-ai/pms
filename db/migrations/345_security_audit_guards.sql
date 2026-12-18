-- =============================================================================
-- 345 · Three findings of the security audit of 18 December 2026
--       (docs/audits/2026-12-18-owasp-security-audit.md; the owner, 18 December:
--       "fix all the findings as recommended")
-- =============================================================================
--   1 · ITEM 1: an Admin at one hotel could switch off the group owner's
--       two-step sign-in, read their devices and sign them out, because
--       app.may_see_sign_ins (190) let an owner or Admin role act on anybody
--       rostered at their hotel. It now also asks app.may_manage_person (133),
--       which refuses a group administrator and anybody holding a role the
--       caller could not give. A group administrator still passes for anyone;
--       yourself, exactly as before (may_manage_person is true for yourself).
--       app.sign_ins_of (188, not called by the API) asked the same question
--       in its own words and now asks this one.
--   2 · ITEM 6: an Aadhaar number in the audit log's copies of a guest's
--       record (guest_documents) or a backfilled stay (backfill_stays) is cut
--       to 'xxxxxxxx' and its last four (app.aadhaar_last_four, 332) before it
--       is written. From now on only: rows already in audit_log are not
--       touched (D18-2; the copies kept are a question for the lawyer).
--       guest_detail_submissions has no audit trigger; staff_records keeps
--       only four digits by its own check (304).
--   3 · SMALLER POINT: outside_laundries, outside_laundry_rates and
--       laundry_sent_notes (325, 337) get the audit trigger.
--
-- Re-runnable. MEMORY 317: no function changes its arguments or what it returns.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1 · Who may see, sign out and switch off another person's sign-ins
-- -----------------------------------------------------------------------------
create or replace function app.may_see_sign_ins(p_staff uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from staff me
     where me.id = app.current_user_id() and me.is_active
       and (me.is_group_admin or (exists (
              select 1 from staff_hotels mine
                join staff_hotels theirs on theirs.hotel_id = mine.hotel_id
               where mine.staff_id = me.id and mine.role in ('owner', 'admin')
                 and theirs.staff_id = p_staff)
            and app.may_manage_person(p_staff))))
$$;
revoke all on function app.may_see_sign_ins(uuid) from public;
grant execute on function app.may_see_sign_ins(uuid) to pms_app;

create or replace function app.sign_ins_of(p_staff uuid)
returns table (signed_in timestamptz, device text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not app.may_see_sign_ins(p_staff) then
    raise exception 'Sign-ins are for the owner, and an administrator for the people at their hotel.'
      using errcode = '42501';
  end if;
  return query
    select si.auth_time, si.device from sign_ins si
     where si.staff_id = p_staff and si.at >= now() - interval '90 days'
     order by si.auth_time desc;
end
$$;
revoke all on function app.sign_ins_of(uuid) from public;
grant execute on function app.sign_ins_of(uuid) to pms_app;

-- -----------------------------------------------------------------------------
-- 2 · The audit: 212's function, and an Aadhaar's last four only
-- -----------------------------------------------------------------------------
create or replace function app.write_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hotel  uuid;
  v_row    text;
  v_before jsonb;
  v_after  jsonb;
begin
  -- ⚠ NEW is unassigned on DELETE and OLD is unassigned on INSERT. Touching
  --   the wrong one raises "record ... is not assigned yet" at runtime, so
  --   branch on TG_OP rather than relying on coalesce() to skip it.
  if tg_op = 'INSERT' then
    v_after := to_jsonb(new);
  elsif tg_op = 'UPDATE' then
    v_before := to_jsonb(old);
    v_after  := to_jsonb(new);
  else                                            -- DELETE
    v_before := to_jsonb(old);
  end if;

  -- 345 (audit item 6): the audit copy of an Aadhaar keeps its last four only.
  if tg_table_name in ('guest_documents', 'backfill_stays') then
    if v_before ->> 'id_type' = 'aadhaar' then
      v_before := v_before || jsonb_build_object('id_number', app.aadhaar_last_four(v_before ->> 'id_number'));
    end if;
    if v_after ->> 'id_type' = 'aadhaar' then
      v_after := v_after || jsonb_build_object('id_number', app.aadhaar_last_four(v_after ->> 'id_number'));
    end if;
  end if;

  v_row   := coalesce(v_after ->> 'id', v_before ->> 'id');
  -- Group-level tables have no hotel_id; ->> simply yields null there, which
  -- is why this reads the jsonb rather than the record.
  v_hotel := nullif(coalesce(v_after ->> 'hotel_id', v_before ->> 'hotel_id'), '')::uuid;
  -- D27-296: a group row made in a test hotel belongs to it.
  if v_hotel is null then
    v_hotel := nullif(coalesce(v_after ->> 'test_hotel_id', v_before ->> 'test_hotel_id'), '')::uuid;
  end if;
  if v_hotel is null and tg_table_name = 'guest_documents' then
    select test_hotel_id into v_hotel from guests
     where id = nullif(coalesce(v_after ->> 'guest_id', v_before ->> 'guest_id'), '')::uuid;
  end if;
  if v_hotel is not null and app.test_reset_allows(v_hotel) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  insert into audit_log (hotel_id, actor, table_name, row_id, action, before, after)
  values (v_hotel, app.current_user_id(), tg_table_name, v_row, tg_op, v_before, v_after);

  -- AFTER trigger: the return value is ignored, but it must not reference an
  -- unassigned record.
  if tg_op = 'DELETE' then return old; else return new; end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 3 · The three laundry tables, audited
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['outside_laundries', 'outside_laundry_rates', 'laundry_sent_notes'] loop
    execute format('drop trigger if exists %I on %I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on %I
                      for each row execute function app.write_audit()', t || '_audit', t);
  end loop;
end $$;
