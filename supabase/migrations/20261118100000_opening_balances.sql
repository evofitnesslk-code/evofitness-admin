-- Opening balances: replace the books' opening position in one step.
--
-- p_balances: jsonb array of { "account_id": "<uuid>", "amount": <number> }
-- `amount` is in the account's natural direction (assets: debit side;
-- liabilities and equity: credit side). A negative amount flips the side, which
-- is how a contra account such as Accumulated Depreciation is entered.
-- Any difference is posted to Opening Balance Equity so the entry balances.
-- An existing un-reversed opening entry is reversed first (history is kept).
create or replace function public.set_opening_balances(
  p_date date,
  p_balances jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_acc public.accounts;
  v_amount numeric(14,2);
  v_debit numeric(14,2);
  v_credit numeric(14,2);
  v_lines jsonb := '[]'::jsonb;
  v_total_debit numeric(14,2) := 0;
  v_total_credit numeric(14,2) := 0;
  v_equity uuid;
  v_old public.journal_entries;
  v_version integer;
  v_new uuid;
  v_seen uuid[] := '{}';
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_date is null or p_date > current_date then
    raise exception 'Opening date cannot be in the future.';
  end if;
  if p_balances is null or jsonb_typeof(p_balances) <> 'array' then
    raise exception 'Balances must be a list.';
  end if;

  perform pg_advisory_xact_lock(hashtext('opening_balance'));

  v_equity := public.account_id('opening_equity');

  for v_row in select * from jsonb_array_elements(p_balances) loop
    select * into v_acc from public.accounts where id = nullif(v_row->>'account_id', '')::uuid;
    if v_acc.id is null then
      raise exception 'Unknown account in opening balances.';
    end if;
    if v_acc.id = any (v_seen) then
      raise exception 'Account % appears more than once.', v_acc.code;
    end if;
    v_seen := v_seen || v_acc.id;
    if v_acc.id = v_equity then
      continue; -- calculated automatically
    end if;
    if v_acc.type not in ('asset', 'liability', 'equity') then
      raise exception 'Opening balances apply to asset, liability and equity accounts only (%).', v_acc.code;
    end if;
    v_amount := round(coalesce((v_row->>'amount')::numeric, 0), 2);
    continue when v_amount = 0;

    -- Natural side, flipped for negative amounts.
    if (v_acc.type = 'asset') = (v_amount > 0) then
      v_debit := abs(v_amount); v_credit := 0;
    else
      v_debit := 0; v_credit := abs(v_amount);
    end if;
    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
    v_lines := v_lines || jsonb_build_object(
      'account_id', v_acc.id, 'debit', v_debit, 'credit', v_credit, 'description', 'Opening balance');
  end loop;

  if v_total_debit > v_total_credit then
    v_lines := v_lines || jsonb_build_object(
      'account_id', v_equity, 'debit', 0, 'credit', v_total_debit - v_total_credit,
      'description', 'Opening balance (balancing)');
  elsif v_total_credit > v_total_debit then
    v_lines := v_lines || jsonb_build_object(
      'account_id', v_equity, 'debit', v_total_credit - v_total_debit, 'credit', 0,
      'description', 'Opening balance (balancing)');
  end if;

  -- Reverse the current opening entry, if any.
  select e.* into v_old
    from public.journal_entries e
   where e.source_type = 'opening_balance'
     and not exists (select 1 from public.journal_entries r where r.reverses_entry_id = e.id)
   order by e.created_at desc
   limit 1;
  if v_old.id is not null then
    perform public.post_journal_reversal(v_old.id, v_old.entry_date,
      'Reversal of ' || v_old.entry_number || ': opening balances replaced');
  end if;

  select count(*) + 1 into v_version from public.journal_entries where source_type = 'opening_balance';

  v_new := public.post_journal(p_date, 'Opening balances', 'opening_balance', null,
    'opening_balance:v' || v_version, v_lines);

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('books', jsonb_build_object('opening_date', p_date), now(), auth.uid())
  on conflict (key) do update
    set value = coalesce(public.app_settings.value, '{}'::jsonb) || jsonb_build_object('opening_date', p_date),
        updated_at = now(), updated_by = auth.uid();

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('set_opening_balances', 'journal_entry', coalesce(v_new::text, 'none'), auth.uid(), 'admin',
          jsonb_build_object('date', p_date, 'version', v_version,
                             'replaced_entry', v_old.id, 'lines', jsonb_array_length(v_lines)));
  return v_new;
end;
$$;

revoke all on function public.set_opening_balances(date, jsonb) from public, anon;
grant execute on function public.set_opening_balances(date, jsonb) to authenticated;
