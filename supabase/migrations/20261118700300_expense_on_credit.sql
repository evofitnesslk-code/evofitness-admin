-- Expenses on supplier credit: a fourth settlement column (payable_amount) that credits
-- accounts_payable and creates a supplier bill in the same transaction.
-- Backwards compatible: the old record_expense signature keeps working (delegates).

alter table public.expenses
  add column if not exists payable_amount numeric(12,2) not null default 0,
  add column if not exists due_date date;

do $$ begin
  alter table public.expenses add constraint expenses_payable_nonneg check (payable_amount >= 0);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_payable_supplier
    check (payable_amount = 0 or supplier_id is not null);
exception when duplicate_object then null; end $$;

alter table public.expenses alter column total
  set expression as (cash_amount + bank_amount + other_amount + payable_amount);

-- New overload: NO defaults so it can never be confused with the old signature.
create or replace function public.record_expense(
  p_expense_date date,
  p_category_id uuid,
  p_description text,
  p_payee text,
  p_supplier_id uuid,
  p_cash numeric,
  p_bank numeric,
  p_other numeric,
  p_payable numeric,
  p_due_date date,
  p_remarks text,
  p_request_key text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_cash numeric := coalesce(p_cash, 0);
  v_bank numeric := coalesce(p_bank, 0);
  v_other numeric := coalesce(p_other, 0);
  v_payable numeric := coalesce(p_payable, 0);
  v_total numeric;
  v_cat_id uuid;
  v_cat_name text;
  v_cat_account uuid;
  v_cat_active boolean;
  v_id uuid;
  v_next integer;
  v_voucher text;
  v_payee text := nullif(btrim(coalesce(p_payee, '')), '');
  v_lines jsonb;
  v_desc text;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('admin', 'staff') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_description is null or btrim(p_description) = '' then
    raise exception 'Description is required.';
  end if;
  if p_expense_date is null then
    raise exception 'Date is required.';
  end if;
  if p_expense_date > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Expense date cannot be in the future.';
  end if;
  if v_cash < 0 or v_bank < 0 or v_other < 0 or v_payable < 0
     or v_cash <> round(v_cash, 2) or v_bank <> round(v_bank, 2)
     or v_other <> round(v_other, 2) or v_payable <> round(v_payable, 2) then
    raise exception 'Amounts must be zero or positive with at most 2 decimals.';
  end if;
  v_total := v_cash + v_bank + v_other + v_payable;
  if v_total <= 0 then
    raise exception 'Enter an amount in at least one of Cash, Bank, Other or On credit.';
  end if;
  if v_payable > 0 then
    if v_role <> 'admin' then
      raise exception 'Only administrators can record an expense on supplier credit.';
    end if;
    if p_supplier_id is null then
      raise exception 'Choose the supplier you owe for the on-credit part.';
    end if;
    if p_due_date is not null and p_due_date < p_expense_date then
      raise exception 'Due date cannot be before the expense date.';
    end if;
  end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'Supplier not found.';
  end if;

  perform pg_advisory_xact_lock(hashtext('expenses:voucher'));

  if p_request_key is not null then
    select id into v_id from public.expenses where request_key = p_request_key;
    if v_id is not null then return v_id; end if;
  end if;

  select id, name, account_id, is_active into v_cat_id, v_cat_name, v_cat_account, v_cat_active
    from public.expense_categories where id = p_category_id;
  if v_cat_id is null then
    raise exception 'Category not found.';
  end if;
  if not v_cat_active then
    raise exception 'Category "%" is archived.', v_cat_name;
  end if;

  select coalesce(max(substring(voucher_no from 3)::integer), 0) + 1 into v_next from public.expenses;
  v_voucher := 'EV' || lpad(v_next::text, 4, '0');
  v_desc := btrim(p_description);

  insert into public.expenses (voucher_no, expense_date, category_id, description, payee, supplier_id,
                               cash_amount, bank_amount, other_amount, payable_amount, due_date,
                               remarks, request_key, recorded_by)
  values (v_voucher, p_expense_date, p_category_id, v_desc, v_payee, p_supplier_id,
          v_cash, v_bank, v_other, v_payable, case when v_payable > 0 then p_due_date end,
          nullif(btrim(coalesce(p_remarks, '')), ''), p_request_key, auth.uid())
  returning id into v_id;

  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_cat_account, 'debit', v_total));
  if v_cash > 0 then
    v_lines := v_lines || jsonb_build_object('account', 'cash', 'credit', v_cash);
  end if;
  if v_bank > 0 then
    v_lines := v_lines || jsonb_build_object('account', 'bank', 'credit', v_bank);
  end if;
  if v_other > 0 then
    v_lines := v_lines || jsonb_build_object('account', 'other_funds', 'credit', v_other);
  end if;
  if v_payable > 0 then
    v_lines := v_lines || jsonb_build_object('account', 'accounts_payable', 'credit', v_payable);
  end if;

  perform public.post_journal(
    p_expense_date,
    'Expense ' || v_voucher || ' - ' || v_cat_name || coalesce(' - ' || v_payee, ''),
    'expense', v_id, 'expense:' || v_id, v_lines);

  if v_payable > 0 then
    perform public.bill_create_internal(p_supplier_id, p_expense_date, p_due_date, 'expense', v_id,
                                        p_category_id, v_voucher, v_desc, v_payable, null, auth.uid());
  end if;

  return v_id;
end;
$$;

-- Old 10-argument signature: delegates, no credit part.
create or replace function public.record_expense(
  p_expense_date date,
  p_category_id uuid,
  p_description text,
  p_payee text,
  p_supplier_id uuid,
  p_cash numeric,
  p_bank numeric,
  p_other numeric,
  p_remarks text,
  p_request_key text
)
returns uuid
language sql
security definer
set search_path = public
as $$
  select public.record_expense(p_expense_date, p_category_id, p_description, p_payee, p_supplier_id,
                               p_cash, p_bank, p_other, 0::numeric, null::date, p_remarks, p_request_key);
$$;

-- Void: also voids the bill of an on-credit expense (refused when the bill has payments).
create or replace function public.void_expense(p_expense_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_voucher text;
  v_total numeric;
  v_payable numeric;
  v_entry uuid;
  v_bill uuid;
  v_bill_no text;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void an expense.';
  end if;

  select id, voucher_no, total, payable_amount into v_id, v_voucher, v_total, v_payable
    from public.expenses where id = p_expense_id for update;
  if v_id is null then
    raise exception 'Expense not found.';
  end if;

  if v_payable > 0 then
    select id, bill_no into v_bill, v_bill_no from public.supplier_bills
     where source_type = 'expense' and source_id = p_expense_id and voided_at is null for update;
    if v_bill is not null and exists (select 1 from public.supplier_bill_payments
                                       where bill_id = v_bill and voided_at is null) then
      raise exception 'Cannot void % because its supplier bill % already has payments. Void those payments first (Liabilities).',
        v_voucher, v_bill_no;
    end if;
  end if;

  update public.expenses
     set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
   where id = p_expense_id and voided_at is null;
  if not found then
    raise exception 'Expense is already voided.';
  end if;

  if v_bill is not null then
    perform public.bill_void_internal(v_bill, 'Expense ' || v_voucher || ' voided - ' || btrim(p_reason));
  end if;

  select id into v_entry from public.journal_entries where source_key = 'expense:' || p_expense_id;
  if v_entry is not null then
    perform public.post_journal_reversal(
      v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of expense ' || v_voucher || ' - ' || btrim(p_reason));
  end if;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_expense', 'expense', p_expense_id::text, auth.uid(), 'admin',
          jsonb_build_object('voucher_no', v_voucher, 'total', v_total, 'reason', btrim(p_reason),
                             'bill_no', v_bill_no));
end;
$$;

revoke all on function public.record_expense(date, uuid, text, text, uuid, numeric, numeric, numeric, numeric, date, text, text) from public, anon;
grant execute on function public.record_expense(date, uuid, text, text, uuid, numeric, numeric, numeric, numeric, date, text, text) to authenticated;
