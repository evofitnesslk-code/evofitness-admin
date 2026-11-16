-- Accounting foundation: settings, chart of accounts and a double-entry ledger.
--
-- Design
--   * Every money event writes one balanced journal entry (sum of debits =
--     sum of credits). Operational modules never insert ledger rows directly;
--     they call public.post_journal() from their own SECURITY DEFINER
--     functions or triggers.
--   * Entries are immutable. A mistake is corrected with a reversing entry.
--   * `source_key` makes posting idempotent: posting the same key twice returns
--     the original entry instead of creating a duplicate.
--   * The accounting area is admin-only (RLS), but staff operations still post
--     through the definer functions.

-- 1. Settings ------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.app_settings enable row level security;

create policy "Allow authenticated read app_settings" on public.app_settings
  for select to authenticated using (true);
create policy "Allow admin insert app_settings" on public.app_settings
  for insert to authenticated with check (public.is_admin());
create policy "Allow admin update app_settings" on public.app_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create index if not exists app_settings_updated_by_idx on public.app_settings (updated_by);

insert into public.app_settings (key, value) values
  ('vat', jsonb_build_object('enabled', false, 'rate', 18, 'registration_no', null)),
  ('books', jsonb_build_object('opening_date', null))
on conflict (key) do nothing;

-- 2. Chart of accounts -----------------------------------------------------------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9]{4}$'),
  name text not null check (btrim(name) <> ''),
  type text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')),
  -- Stable programmatic handle for accounts the system posts to. Null for
  -- accounts created by the accountant.
  system_key text unique,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.accounts enable row level security;

-- Names are needed by operational pickers (e.g. "paid from"), so reading is
-- open to signed-in users; changes are admin-only.
create policy "Allow authenticated read accounts" on public.accounts
  for select to authenticated using (true);
create policy "Allow admin insert accounts" on public.accounts
  for insert to authenticated with check (public.is_admin() and system_key is null);
create policy "Allow admin update accounts" on public.accounts
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- System accounts keep their type and key; only name/description/active may change.
create or replace function public.protect_system_account()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.system_key is not null then
    if new.system_key is distinct from old.system_key or new.type <> old.type then
      raise exception 'System accounts cannot change type or key.';
    end if;
    if not new.is_active then
      raise exception 'System accounts cannot be archived.';
    end if;
  elsif new.system_key is not null and coalesce(auth.role(), '') = 'authenticated' then
    raise exception 'System keys cannot be assigned manually.';
  end if;
  if new.type <> old.type and exists (select 1 from public.journal_lines where account_id = old.id) then
    raise exception 'An account with ledger entries cannot change type.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

insert into public.accounts (code, name, type, system_key, description) values
  ('1000', 'Cash in Hand',               'asset',     'cash',                     'Physical cash at the front desk'),
  ('1010', 'Bank Account',               'asset',     'bank',                     'Bank transfers and card settlements'),
  ('1020', 'Other Funds',                'asset',     'other_funds',              'Money held outside cash and bank'),
  ('1100', 'Members Receivable',         'asset',     'members_receivable',       'Unpaid balances owed by members'),
  ('1110', 'Vendor App Receivable',      'asset',     'vendor_receivable',        'Payouts owed by third-party vendor apps'),
  ('1200', 'Shop Inventory',             'asset',     'inventory',                'Stock held for sale'),
  ('1300', 'VAT Receivable',             'asset',     'vat_receivable',           'VAT paid on purchases'),
  ('1500', 'Fixed Assets',               'asset',     'fixed_assets',             'Equipment and other long-term assets at cost'),
  ('1590', 'Accumulated Depreciation',   'asset',     'accumulated_depreciation', 'Total depreciation charged (reduces fixed assets)'),
  ('2000', 'Accounts Payable',           'liability', 'accounts_payable',         'Unpaid supplier bills'),
  ('2100', 'VAT Payable',                'liability', 'vat_payable',              'VAT collected on sales'),
  ('2500', 'Loans Payable',              'liability', 'loans_payable',            'Outstanding loan balances'),
  ('3000', 'Owner''s Capital',           'equity',    'owner_capital',            'Money invested by the owners'),
  ('3100', 'Opening Balance Equity',     'equity',    'opening_equity',           'Balancing account for opening balances'),
  ('3200', 'Owner''s Drawings',          'equity',    'owner_drawings',           'Money taken out by the owners'),
  ('4000', 'Membership Income',          'income',    'membership_income',        'Membership plan sales'),
  ('4010', 'Personal Training Income',   'income',    'pt_income',                'Personal training fees'),
  ('4020', 'Shop Sales',                 'income',    'shop_income',              'Product sales'),
  ('4900', 'Other Income',               'income',    'other_income',             null),
  ('5000', 'Cost of Goods Sold',         'expense',   'cogs',                     'Cost of shop products sold'),
  ('5100', 'Vendor App Commission',      'expense',   'vendor_commission',        'Commission kept by vendor apps'),
  ('5200', 'Trainer Commissions',        'expense',   'trainer_commission',       'Commission paid to personal trainers'),
  ('5300', 'Depreciation Expense',       'expense',   'depreciation_expense',     null),
  ('5310', 'Loss on Asset Disposal',     'expense',   'asset_disposal',           'Gain or loss when an asset is sold or written off'),
  ('5900', 'General Expenses',           'expense',   'general_expenses',         null)
on conflict (code) do nothing;

-- 3. Journal ---------------------------------------------------------------------
create sequence if not exists public.journal_entry_number_seq;

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  entry_number text not null unique
    default ('JV' || lpad(nextval('public.journal_entry_number_seq')::text, 6, '0')),
  entry_date date not null,
  memo text not null check (btrim(memo) <> ''),
  -- What produced the entry: 'manual', 'opening_balance', 'reversal', or a
  -- module name such as 'payment', 'expense', 'membership_sale'.
  source_type text not null default 'manual',
  source_id uuid,
  source_key text unique,
  reverses_entry_id uuid unique references public.journal_entries(id) on delete restrict,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists journal_entries_date_idx on public.journal_entries (entry_date desc, entry_number desc);
create index if not exists journal_entries_source_idx on public.journal_entries (source_type, source_id);
create index if not exists journal_entries_created_by_idx on public.journal_entries (created_by);

create table if not exists public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.journal_entries(id) on delete cascade,
  line_no integer not null,
  account_id uuid not null references public.accounts(id) on delete restrict,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  description text,
  constraint journal_lines_one_side check ((debit > 0) <> (credit > 0)),
  unique (entry_id, line_no)
);

create index if not exists journal_lines_account_idx on public.journal_lines (account_id);

alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;

-- Admin read only. No write policies: all writes go through post_journal().
create policy "Allow admin read journal_entries" on public.journal_entries
  for select to authenticated using (public.is_admin());
create policy "Allow admin read journal_lines" on public.journal_lines
  for select to authenticated using (public.is_admin());

create trigger trg_protect_system_account
  before update on public.accounts
  for each row execute function public.protect_system_account();

-- Accounts with ledger history are archived, never deleted (FK is RESTRICT and
-- there is no delete policy).

-- 4. Helpers ---------------------------------------------------------------------
create or replace function public.account_id(p_system_key text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.accounts where system_key = p_system_key;
$$;

-- Which money account a payment method lands in. Card settlements arrive in the
-- bank account, so card and bank share one account.
create or replace function public.payment_account(p_method text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select public.account_id(case lower(coalesce(p_method, ''))
    when 'cash' then 'cash'
    when 'bank' then 'bank'
    when 'card' then 'bank'
    when 'other' then 'other_funds'
  end);
$$;

-- Core posting routine. INTERNAL: not executable by API roles; call it from
-- your own SECURITY DEFINER function or trigger.
--
--   p_lines: jsonb array of
--     { "account": "<system_key>" | "account_id": "<uuid>",
--       "debit": 0, "credit": 0, "description": "..." }
--   Lines whose debit and credit are both zero are skipped.
--   Returns the entry id, or null when every line was zero.
create or replace function public.post_journal(
  p_date date,
  p_memo text,
  p_source_type text,
  p_source_id uuid,
  p_source_key text,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry uuid;
  v_line jsonb;
  v_account uuid;
  v_debit numeric(14,2);
  v_credit numeric(14,2);
  v_total_debit numeric(14,2) := 0;
  v_total_credit numeric(14,2) := 0;
  v_no integer := 0;
begin
  if p_date is null then
    raise exception 'Journal entry date is required.';
  end if;
  if p_memo is null or btrim(p_memo) = '' then
    raise exception 'Journal entry memo is required.';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Journal lines must be an array.';
  end if;

  if p_source_key is not null then
    perform pg_advisory_xact_lock(hashtext('journal:' || p_source_key));
    select id into v_entry from public.journal_entries where source_key = p_source_key;
    if v_entry is not null then
      return v_entry;
    end if;
  end if;

  -- Validate and total first so nothing is written for an invalid entry.
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_debit := round(coalesce((v_line->>'debit')::numeric, 0), 2);
    v_credit := round(coalesce((v_line->>'credit')::numeric, 0), 2);
    if v_debit < 0 or v_credit < 0 then
      raise exception 'Journal amounts cannot be negative.';
    end if;
    if v_debit > 0 and v_credit > 0 then
      raise exception 'A journal line cannot have both a debit and a credit.';
    end if;
    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  end loop;

  if v_total_debit <> v_total_credit then
    raise exception 'Journal entry is not balanced: debits % vs credits %.', v_total_debit, v_total_credit;
  end if;
  if v_total_debit = 0 then
    return null;
  end if;

  insert into public.journal_entries (entry_date, memo, source_type, source_id, source_key, created_by)
  values (p_date, btrim(p_memo), coalesce(nullif(btrim(p_source_type), ''), 'manual'), p_source_id, p_source_key, auth.uid())
  returning id into v_entry;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_debit := round(coalesce((v_line->>'debit')::numeric, 0), 2);
    v_credit := round(coalesce((v_line->>'credit')::numeric, 0), 2);
    continue when v_debit = 0 and v_credit = 0;

    if v_line ? 'account_id' and nullif(v_line->>'account_id', '') is not null then
      select id into v_account from public.accounts where id = (v_line->>'account_id')::uuid;
    else
      v_account := public.account_id(v_line->>'account');
    end if;
    if v_account is null then
      raise exception 'Unknown account in journal line: %', coalesce(v_line->>'account', v_line->>'account_id');
    end if;

    v_no := v_no + 1;
    insert into public.journal_lines (entry_id, line_no, account_id, debit, credit, description)
    values (v_entry, v_no, v_account, v_debit, v_credit, nullif(btrim(v_line->>'description'), ''));
  end loop;

  return v_entry;
end;
$$;

-- Internal: reverse an entry by posting its mirror image. Idempotent per entry.
create or replace function public.post_journal_reversal(
  p_entry_id uuid,
  p_date date,
  p_memo text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_src public.journal_entries;
  v_new uuid;
  v_lines jsonb;
begin
  select * into v_src from public.journal_entries where id = p_entry_id for update;
  if v_src.id is null then
    raise exception 'Journal entry not found.';
  end if;
  if v_src.reverses_entry_id is not null then
    raise exception 'A reversal entry cannot itself be reversed.';
  end if;
  select id into v_new from public.journal_entries where reverses_entry_id = p_entry_id;
  if v_new is not null then
    return v_new;
  end if;

  select jsonb_agg(jsonb_build_object(
           'account_id', l.account_id, 'debit', l.credit, 'credit', l.debit, 'description', l.description)
           order by l.line_no)
    into v_lines
    from public.journal_lines l where l.entry_id = p_entry_id;

  v_new := public.post_journal(
    coalesce(p_date, current_date),
    coalesce(nullif(btrim(p_memo), ''), 'Reversal of ' || v_src.entry_number),
    'reversal', v_src.source_id, null, v_lines);

  update public.journal_entries set reverses_entry_id = p_entry_id where id = v_new;
  return v_new;
end;
$$;

-- Safety net: an entry can never be left unbalanced, however it was written.
create or replace function public.assert_journal_balanced()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_entry uuid := coalesce(new.entry_id, old.entry_id);
  v_diff numeric;
begin
  select coalesce(sum(debit), 0) - coalesce(sum(credit), 0) into v_diff
    from public.journal_lines where entry_id = v_entry;
  if v_diff <> 0 then
    raise exception 'Journal entry % is not balanced (difference %).', v_entry, v_diff;
  end if;
  return null;
end;
$$;

create constraint trigger trg_journal_balanced
  after insert or update or delete on public.journal_lines
  deferrable initially deferred
  for each row execute function public.assert_journal_balanced();

-- 5. Admin-facing operations --------------------------------------------------------
-- Manual journal entry by the accountant.
create or replace function public.create_manual_journal(
  p_date date,
  p_memo text,
  p_lines jsonb,
  p_request_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_date is null or p_date > current_date then
    raise exception 'Entry date cannot be in the future.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where l ? 'account' or nullif(l->>'account_id', '') is null
  ) then
    raise exception 'Every line needs an account.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    join public.accounts a on a.id = (l->>'account_id')::uuid
    where not a.is_active
  ) then
    raise exception 'Archived accounts cannot be used in new entries.';
  end if;

  v_id := public.post_journal(p_date, p_memo, 'manual', null,
    case when p_request_key is null then null else 'manual:' || p_request_key end, p_lines);
  if v_id is null then
    raise exception 'A journal entry needs at least one debit and one credit.';
  end if;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('create_manual_journal', 'journal_entry', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('date', p_date, 'memo', p_memo));
  return v_id;
end;
$$;

-- Reverse a manual or opening-balance entry. Entries produced by a module
-- (payments, expenses, ...) must be corrected in that module instead.
create or replace function public.reverse_journal_entry(
  p_entry_id uuid,
  p_reason text,
  p_date date default current_date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_src public.journal_entries;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to reverse an entry.';
  end if;
  select * into v_src from public.journal_entries where id = p_entry_id;
  if v_src.id is null then
    raise exception 'Journal entry not found.';
  end if;
  if v_src.source_type not in ('manual', 'opening_balance') then
    raise exception 'This entry was created automatically. Correct it from the original record instead.';
  end if;
  if exists (select 1 from public.journal_entries where reverses_entry_id = p_entry_id) then
    raise exception 'This entry has already been reversed.';
  end if;

  v_id := public.post_journal_reversal(p_entry_id, p_date,
    'Reversal of ' || v_src.entry_number || ': ' || btrim(p_reason));

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('reverse_journal_entry', 'journal_entry', p_entry_id::text, auth.uid(), 'admin',
          jsonb_build_object('reversal_id', v_id, 'reason', btrim(p_reason)));
  return v_id;
end;
$$;

-- Create a custom account with the next free code in its type's range
-- (assets 1xxx, liabilities 2xxx, equity 3xxx, income 4xxx, expenses 5xxx-9xxx).
create or replace function public.create_account(
  p_type text,
  p_name text,
  p_code text default null,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lo integer;
  v_hi integer;
  v_code text := nullif(btrim(p_code), '');
  v_next integer;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_name is null or btrim(p_name) = '' then
    raise exception 'Account name is required.';
  end if;
  select lo, hi into v_lo, v_hi from (values
    ('asset', 1000, 1999), ('liability', 2000, 2999), ('equity', 3000, 3999),
    ('income', 4000, 4999), ('expense', 5000, 9999)) as r(t, lo, hi)
   where r.t = p_type;
  if v_lo is null then
    raise exception 'Invalid account type.';
  end if;

  perform pg_advisory_xact_lock(hashtext('accounts:code'));

  if v_code is null then
    -- Custom accounts start at x600 (expenses at 6000) to stay clear of system codes.
    select greatest(coalesce(max(code::integer), 0) + 10,
                    case when p_type = 'expense' then 6000 else v_lo + 600 end)
      into v_next
      from public.accounts
     where code::integer between v_lo and v_hi and system_key is null;
    while exists (select 1 from public.accounts where code = v_next::text) loop
      v_next := v_next + 10;
    end loop;
    if v_next > v_hi then
      raise exception 'No free account codes left for this type.';
    end if;
    v_code := v_next::text;
  elsif v_code !~ '^[0-9]{4}$' or v_code::integer not between v_lo and v_hi then
    raise exception 'Code must be a 4-digit number between % and % for this account type.', v_lo, v_hi;
  elsif exists (select 1 from public.accounts where code = v_code) then
    raise exception 'Account code % is already in use.', v_code;
  end if;

  insert into public.accounts (code, name, type, description)
  values (v_code, btrim(p_name), p_type, nullif(btrim(p_description), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- 6. Reporting views ---------------------------------------------------------------
-- One row per ledger line with its entry and account. RLS of the underlying
-- tables applies (admin only).
create or replace view public.v_ledger_lines
with (security_invoker = on) as
select
  l.id as line_id,
  e.id as entry_id,
  e.entry_number,
  e.entry_date,
  e.memo,
  e.source_type,
  e.source_id,
  e.reverses_entry_id,
  e.created_at,
  l.line_no,
  a.id as account_id,
  a.code as account_code,
  a.name as account_name,
  a.type as account_type,
  a.system_key,
  l.debit,
  l.credit,
  l.description
from public.journal_lines l
join public.journal_entries e on e.id = l.entry_id
join public.accounts a on a.id = l.account_id;

-- Balance per account between two dates (either may be null for open-ended).
-- `balance` is signed in the account's natural direction: positive means a
-- normal balance (debit for assets/expenses, credit for the rest).
create or replace function public.account_balances(
  p_from date default null,
  p_to date default null
)
returns table (
  account_id uuid, code text, name text, type text, system_key text, is_active boolean,
  total_debit numeric, total_credit numeric, balance numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  select a.id, a.code, a.name, a.type, a.system_key, a.is_active,
         coalesce(s.d, 0), coalesce(s.c, 0),
         case when a.type in ('asset', 'expense') then coalesce(s.d, 0) - coalesce(s.c, 0)
              else coalesce(s.c, 0) - coalesce(s.d, 0) end
    from public.accounts a
    left join (
      select l.account_id, sum(l.debit) d, sum(l.credit) c
        from public.journal_lines l
        join public.journal_entries e on e.id = l.entry_id
       where (p_from is null or e.entry_date >= p_from)
         and (p_to is null or e.entry_date <= p_to)
       group by l.account_id
    ) s on s.account_id = a.id
   order by a.code;
end;
$$;

-- 7. Least-privilege execute ---------------------------------------------------------
revoke all on function public.post_journal(date, text, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.post_journal_reversal(uuid, date, text) from public, anon, authenticated;
revoke all on function public.protect_system_account() from public, anon, authenticated;
revoke all on function public.assert_journal_balanced() from public, anon, authenticated;

revoke all on function public.account_id(text) from public, anon;
grant execute on function public.account_id(text) to authenticated;
revoke all on function public.payment_account(text) from public, anon;
grant execute on function public.payment_account(text) to authenticated;
revoke all on function public.create_manual_journal(date, text, jsonb, text) from public, anon;
grant execute on function public.create_manual_journal(date, text, jsonb, text) to authenticated;
revoke all on function public.reverse_journal_entry(uuid, text, date) from public, anon;
grant execute on function public.reverse_journal_entry(uuid, text, date) to authenticated;
revoke all on function public.create_account(text, text, text, text) from public, anon;
grant execute on function public.create_account(text, text, text, text) to authenticated;
revoke all on function public.account_balances(date, date) from public, anon;
grant execute on function public.account_balances(date, date) to authenticated;

revoke all on public.v_ledger_lines from public, anon;
grant select on public.v_ledger_lines to authenticated;
