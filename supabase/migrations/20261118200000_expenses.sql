-- Expense management: dynamic categories (each with its own ledger expense
-- account) and a daily expense register that posts to the ledger.
-- Writes go through SECURITY DEFINER functions only; voids reverse the entry.

-- 1. Categories ------------------------------------------------------------------
create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  account_id uuid not null references public.accounts(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists expense_categories_name_uidx
  on public.expense_categories (lower(btrim(name)));
create unique index if not exists expense_categories_account_uidx
  on public.expense_categories (account_id);

alter table public.expense_categories enable row level security;
create policy "Allow authenticated read expense_categories" on public.expense_categories
  for select to authenticated using (true);

-- 2. Expenses --------------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  voucher_no text not null unique check (voucher_no ~ '^EV[0-9]{4,}$'),
  expense_date date not null,
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  description text not null check (btrim(description) <> ''),
  payee text,
  supplier_id uuid references public.suppliers(id) on delete set null,
  cash_amount numeric(12,2) not null default 0 check (cash_amount >= 0),
  bank_amount numeric(12,2) not null default 0 check (bank_amount >= 0),
  other_amount numeric(12,2) not null default 0 check (other_amount >= 0),
  total numeric(12,2) generated always as (cash_amount + bank_amount + other_amount) stored,
  remarks text,
  request_key text unique,
  recorded_by uuid references auth.users(id),
  voided_at timestamptz,
  voided_by uuid references auth.users(id),
  void_reason text,
  created_at timestamptz not null default now(),
  constraint expenses_total_positive check (cash_amount + bank_amount + other_amount > 0),
  constraint expenses_void_consistent
    check ((voided_at is null) = (void_reason is null))
);

create index if not exists expenses_date_idx on public.expenses (expense_date desc);
create index if not exists expenses_category_idx on public.expenses (category_id);
create index if not exists expenses_supplier_idx on public.expenses (supplier_id);
create index if not exists expenses_recorded_by_idx on public.expenses (recorded_by);
create index if not exists expenses_voided_by_idx on public.expenses (voided_by);

alter table public.expenses enable row level security;
create policy "Allow authenticated read expenses" on public.expenses
  for select to authenticated using (true);

-- 3. Seed categories (direct inserts: no logged-in user at migration time) -------
do $$
declare
  v_name text;
  v_code integer := 6000;
  v_acc uuid;
begin
  foreach v_name in array array['Rent','Electricity','Water','Salaries & Wages',
    'Equipment Maintenance','Cleaning & Supplies','Marketing','Internet & Phone',
    'Bank Charges','Miscellaneous']
  loop
    if exists (select 1 from public.expense_categories where lower(name) = lower(v_name)) then
      continue;
    end if;
    while exists (select 1 from public.accounts where code = v_code::text) loop
      v_code := v_code + 10;
    end loop;
    insert into public.accounts (code, name, type)
    values (v_code::text, v_name, 'expense') returning id into v_acc;
    insert into public.expense_categories (name, account_id) values (v_name, v_acc);
    v_code := v_code + 10;
  end loop;
end $$;

-- 4. Category management (admin only) --------------------------------------------
create or replace function public.create_expense_category(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_acc uuid;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'Category name is required.';
  end if;
  if exists (select 1 from public.expense_categories where lower(btrim(name)) = lower(v_name)) then
    raise exception 'A category named "%" already exists.', v_name;
  end if;
  v_acc := public.create_account('expense', v_name);
  insert into public.expense_categories (name, account_id) values (v_name, v_acc)
  returning id into v_id;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('create_expense_category', 'expense_category', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('name', v_name));
  return v_id;
end;
$$;

create or replace function public.rename_expense_category(p_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_acc uuid;
  v_old text;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'Category name is required.';
  end if;
  select account_id, name into v_acc, v_old from public.expense_categories where id = p_id for update;
  if v_acc is null then
    raise exception 'Category not found.';
  end if;
  if exists (select 1 from public.expense_categories
              where lower(btrim(name)) = lower(v_name) and id <> p_id) then
    raise exception 'A category named "%" already exists.', v_name;
  end if;
  update public.expense_categories set name = v_name, updated_at = now() where id = p_id;
  update public.accounts set name = v_name, updated_at = now() where id = v_acc;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('rename_expense_category', 'expense_category', p_id::text, auth.uid(), 'admin',
          jsonb_build_object('from', v_old, 'to', v_name));
end;
$$;

create or replace function public.set_expense_category_active(p_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acc uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select account_id into v_acc from public.expense_categories where id = p_id for update;
  if v_acc is null then
    raise exception 'Category not found.';
  end if;
  update public.expense_categories set is_active = coalesce(p_active, true), updated_at = now()
   where id = p_id;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('set_expense_category_active', 'expense_category', p_id::text, auth.uid(), 'admin',
          jsonb_build_object('active', coalesce(p_active, true)));
end;
$$;

-- 5. Record an expense (admin or staff) ------------------------------------------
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
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_cash numeric := coalesce(p_cash, 0);
  v_bank numeric := coalesce(p_bank, 0);
  v_other numeric := coalesce(p_other, 0);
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
  if v_cash < 0 or v_bank < 0 or v_other < 0
     or v_cash <> round(v_cash, 2) or v_bank <> round(v_bank, 2) or v_other <> round(v_other, 2) then
    raise exception 'Amounts must be zero or positive with at most 2 decimals.';
  end if;
  v_total := v_cash + v_bank + v_other;
  if v_total <= 0 then
    raise exception 'Enter an amount in at least one of Cash, Bank or Other.';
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

  insert into public.expenses (voucher_no, expense_date, category_id, description, payee, supplier_id,
                               cash_amount, bank_amount, other_amount, remarks, request_key, recorded_by)
  values (v_voucher, p_expense_date, p_category_id, btrim(p_description), v_payee, p_supplier_id,
          v_cash, v_bank, v_other, nullif(btrim(coalesce(p_remarks, '')), ''), p_request_key, auth.uid())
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

  perform public.post_journal(
    p_expense_date,
    'Expense ' || v_voucher || ' - ' || v_cat_name || coalesce(' - ' || v_payee, ''),
    'expense', v_id, 'expense:' || v_id, v_lines);

  return v_id;
end;
$$;

-- 6. Void an expense (admin only) ------------------------------------------------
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
  v_entry uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void an expense.';
  end if;

  select id, voucher_no, total into v_id, v_voucher, v_total
    from public.expenses where id = p_expense_id for update;
  if v_id is null then
    raise exception 'Expense not found.';
  end if;

  update public.expenses
     set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
   where id = p_expense_id and voided_at is null;
  if not found then
    raise exception 'Expense is already voided.';
  end if;

  select id into v_entry from public.journal_entries where source_key = 'expense:' || p_expense_id;
  if v_entry is not null then
    perform public.post_journal_reversal(
      v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of expense ' || v_voucher || ' - ' || btrim(p_reason));
  end if;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_expense', 'expense', p_expense_id::text, auth.uid(), 'admin',
          jsonb_build_object('voucher_no', v_voucher, 'total', v_total, 'reason', btrim(p_reason)));
end;
$$;

revoke all on function public.create_expense_category(text) from public, anon;
revoke all on function public.rename_expense_category(uuid, text) from public, anon;
revoke all on function public.set_expense_category_active(uuid, boolean) from public, anon;
revoke all on function public.record_expense(date, uuid, text, text, uuid, numeric, numeric, numeric, text, text) from public, anon;
revoke all on function public.void_expense(uuid, text) from public, anon;
grant execute on function public.create_expense_category(text) to authenticated;
grant execute on function public.rename_expense_category(uuid, text) to authenticated;
grant execute on function public.set_expense_category_active(uuid, boolean) to authenticated;
grant execute on function public.record_expense(date, uuid, text, text, uuid, numeric, numeric, numeric, text, text) to authenticated;
grant execute on function public.void_expense(uuid, text) to authenticated;
