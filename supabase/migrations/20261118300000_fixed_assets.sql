-- Fixed assets: dynamic categories, straight-line depreciation, ledger posting.
-- Posts through public.post_journal() (see docs/accounting-conventions.md).
-- Additive only.

-- 1. Categories -------------------------------------------------------------------
create table if not exists public.asset_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  default_useful_life_months integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint asset_categories_name_check check (char_length(btrim(name)) > 0),
  constraint asset_categories_life_check check (default_useful_life_months > 0 and default_useful_life_months <= 1200)
);
create unique index if not exists asset_categories_name_uidx on public.asset_categories (lower(btrim(name)));

insert into public.asset_categories (name, default_useful_life_months) values
  ('Gym Equipment', 120),
  ('Furniture & Fittings', 96),
  ('Electronics & IT', 48),
  ('Air Conditioning', 96),
  ('Leasehold Improvements', 120),
  ('Vehicles', 60)
on conflict do nothing;

-- 2. Assets -----------------------------------------------------------------------
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  asset_code text not null,
  name text not null,
  category_id uuid not null references public.asset_categories (id) on delete restrict,
  description text,
  supplier_id uuid references public.suppliers (id) on delete restrict,
  invoice_grn_no text,
  serial_no text,
  location text,
  purchase_date date not null,
  quantity integer not null default 1,
  cost numeric(14,2) not null,
  residual_value numeric(14,2) not null default 0,
  useful_life_months integer not null,
  depreciation_start date not null,
  payment_source text not null,
  status text not null default 'active',
  disposed_on date,
  disposal_proceeds numeric(14,2),
  disposal_method text,
  disposal_reason text,
  request_key text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assets_code_key unique (asset_code),
  constraint assets_request_key_key unique (request_key),
  constraint assets_name_check check (char_length(btrim(name)) > 0),
  constraint assets_qty_check check (quantity >= 1),
  constraint assets_cost_check check (cost > 0),
  constraint assets_residual_check check (residual_value >= 0 and residual_value < cost),
  constraint assets_life_check check (useful_life_months > 0 and useful_life_months <= 1200),
  constraint assets_dep_start_check check (depreciation_start = date_trunc('month', depreciation_start)::date),
  constraint assets_source_check check (payment_source in ('cash', 'bank', 'other', 'opening')),
  constraint assets_status_check check (status in ('active', 'disposed')),
  constraint assets_method_check check (disposal_method is null or disposal_method in ('cash', 'bank', 'other')),
  constraint assets_disposal_check check (
    (status = 'active' and disposed_on is null)
    or (status = 'disposed' and disposed_on is not null and disposal_reason is not null)
  )
);
create index if not exists assets_category_idx on public.assets (category_id);
create index if not exists assets_status_idx on public.assets (status);
create index if not exists assets_supplier_idx on public.assets (supplier_id) where supplier_id is not null;

create table if not exists public.asset_depreciation (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets (id) on delete restrict,
  period date not null,
  amount numeric(14,2) not null,
  journal_entry_id uuid references public.journal_entries (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint asset_depreciation_unique unique (asset_id, period),
  constraint asset_depreciation_period_check check (period = date_trunc('month', period)::date),
  constraint asset_depreciation_amount_check check (amount > 0)
);
create index if not exists asset_depreciation_entry_idx on public.asset_depreciation (journal_entry_id);

create or replace function public.asset_touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end; $$;

create or replace trigger asset_categories_touch before update on public.asset_categories
  for each row execute function public.asset_touch_updated_at();
create or replace trigger assets_touch before update on public.assets
  for each row execute function public.asset_touch_updated_at();

-- 3. RLS: admin read only; all writes go through the functions below ---------------
alter table public.asset_categories enable row level security;
alter table public.assets enable row level security;
alter table public.asset_depreciation enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'asset_categories'
                  and policyname = 'Admins read asset categories') then
    create policy "Admins read asset categories" on public.asset_categories
      for select to authenticated using (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'assets'
                  and policyname = 'Admins read assets') then
    create policy "Admins read assets" on public.assets
      for select to authenticated using (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'asset_depreciation'
                  and policyname = 'Admins read asset depreciation') then
    create policy "Admins read asset depreciation" on public.asset_depreciation
      for select to authenticated using (public.is_admin());
  end if;
end $$;

-- 4. Categories: create / update / archive ------------------------------------------
create or replace function public.create_asset_category(p_name text, p_life_months integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_name is null or btrim(p_name) = '' then raise exception 'Category name is required.'; end if;
  if p_life_months is null or p_life_months <= 0 or p_life_months > 1200 then
    raise exception 'Useful life must be between 1 and 1200 months.';
  end if;
  if exists (select 1 from public.asset_categories where lower(btrim(name)) = lower(btrim(p_name))) then
    raise exception 'A category named "%" already exists.', btrim(p_name);
  end if;
  insert into public.asset_categories (name, default_useful_life_months)
  values (btrim(p_name), p_life_months) returning id into v_id;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('create_asset_category', 'asset_category', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('name', btrim(p_name), 'life_months', p_life_months));
  return v_id;
end; $$;

create or replace function public.update_asset_category(p_id uuid, p_name text, p_life_months integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_name is null or btrim(p_name) = '' then raise exception 'Category name is required.'; end if;
  if p_life_months is null or p_life_months <= 0 or p_life_months > 1200 then
    raise exception 'Useful life must be between 1 and 1200 months.';
  end if;
  if exists (select 1 from public.asset_categories
              where lower(btrim(name)) = lower(btrim(p_name)) and id <> p_id) then
    raise exception 'A category named "%" already exists.', btrim(p_name);
  end if;
  update public.asset_categories
     set name = btrim(p_name), default_useful_life_months = p_life_months
   where id = p_id;
  if not found then raise exception 'Category not found.'; end if;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('update_asset_category', 'asset_category', p_id::text, auth.uid(), 'admin',
          jsonb_build_object('name', btrim(p_name), 'life_months', p_life_months));
end; $$;

create or replace function public.set_asset_category_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.asset_categories set is_active = coalesce(p_active, true) where id = p_id;
  if not found then raise exception 'Category not found.'; end if;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('set_asset_category_active', 'asset_category', p_id::text, auth.uid(), 'admin',
          jsonb_build_object('is_active', coalesce(p_active, true)));
end; $$;

-- 5. Register an asset ----------------------------------------------------------------
create or replace function public.register_asset(
  p_name text,
  p_category_id uuid,
  p_cost numeric,
  p_purchase_date date,
  p_payment_source text,
  p_useful_life_months integer default null,
  p_residual_value numeric default 0,
  p_quantity integer default 1,
  p_description text default null,
  p_supplier_id uuid default null,
  p_invoice_grn_no text default null,
  p_serial_no text default null,
  p_location text default null,
  p_depreciation_start date default null,
  p_request_key text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_cat public.asset_categories;
  v_life integer;
  v_start date;
  v_seq integer;
  v_code text;
  v_credit jsonb;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;

  if p_request_key is not null then
    select id into v_id from public.assets where request_key = p_request_key;
    if v_id is not null then return v_id; end if;
  end if;

  if p_name is null or btrim(p_name) = '' then raise exception 'Asset name is required.'; end if;
  select * into v_cat from public.asset_categories where id = p_category_id;
  if v_cat.id is null then raise exception 'Choose a valid category.'; end if;
  if not v_cat.is_active then raise exception 'That category is archived.'; end if;
  if p_cost is null or p_cost <= 0 then raise exception 'Cost must be greater than zero.'; end if;
  p_cost := round(p_cost, 2);
  p_residual_value := round(coalesce(p_residual_value, 0), 2);
  if p_residual_value < 0 or p_residual_value >= p_cost then
    raise exception 'Residual value must be zero or more and less than the cost.';
  end if;
  if p_purchase_date is null then raise exception 'Purchase date is required.'; end if;
  if p_purchase_date > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Purchase date cannot be in the future.';
  end if;
  if p_payment_source is null or p_payment_source not in ('cash', 'bank', 'other', 'opening') then
    raise exception 'Choose how the asset was paid for.';
  end if;
  if coalesce(p_quantity, 1) < 1 then raise exception 'Quantity must be at least 1.'; end if;
  v_life := coalesce(p_useful_life_months, v_cat.default_useful_life_months);
  if v_life <= 0 or v_life > 1200 then raise exception 'Useful life must be between 1 and 1200 months.'; end if;
  v_start := coalesce(p_depreciation_start, date_trunc('month', p_purchase_date)::date);
  if v_start <> date_trunc('month', v_start)::date then
    raise exception 'Depreciation must start on the first day of a month.';
  end if;
  if v_start < date_trunc('month', p_purchase_date)::date then
    raise exception 'Depreciation cannot start before the purchase month.';
  end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'Supplier not found.';
  end if;

  perform pg_advisory_xact_lock(hashtext('asset_code'));
  select coalesce(max(substring(asset_code from '^FA(\d+)$')::integer), 0) + 1 into v_seq from public.assets;
  v_code := 'FA' || lpad(v_seq::text, 4, '0');

  insert into public.assets (
    asset_code, name, category_id, description, supplier_id, invoice_grn_no, serial_no, location,
    purchase_date, quantity, cost, residual_value, useful_life_months, depreciation_start,
    payment_source, request_key, created_by)
  values (
    v_code, btrim(p_name), p_category_id, nullif(btrim(p_description), ''), p_supplier_id,
    nullif(btrim(p_invoice_grn_no), ''), nullif(btrim(p_serial_no), ''), nullif(btrim(p_location), ''),
    p_purchase_date, coalesce(p_quantity, 1), p_cost, p_residual_value, v_life, v_start,
    p_payment_source, p_request_key, auth.uid())
  returning id into v_id;

  if p_payment_source = 'opening' then
    v_credit := jsonb_build_object('account', 'opening_equity', 'credit', p_cost);
  else
    v_credit := jsonb_build_object('account_id', public.payment_account(p_payment_source), 'credit', p_cost);
  end if;

  perform public.post_journal(
    p_purchase_date,
    'Asset ' || v_code || ' - ' || btrim(p_name),
    'asset_purchase', v_id, 'asset_purchase:' || v_id,
    jsonb_build_array(jsonb_build_object('account', 'fixed_assets', 'debit', p_cost), v_credit));

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('register_asset', 'asset', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('asset_code', v_code, 'cost', p_cost, 'payment_source', p_payment_source,
                             'purchase_date', p_purchase_date, 'useful_life_months', v_life));
  return v_id;
end; $$;

-- 6. Depreciation ----------------------------------------------------------------------
-- INTERNAL. Posts every month of one asset that has fully ended before p_limit
-- (i.e. period + 1 month <= p_limit) and is not yet posted. Returns entries posted.
create or replace function public.asset_depreciate_internal(p_asset_id uuid, p_limit date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  a public.assets;
  v_total numeric(14,2);
  v_base numeric(14,2);
  v_posted numeric(14,2);
  v_remaining numeric(14,2);
  v_amount numeric(14,2);
  v_period date;
  v_k integer;
  v_entry uuid;
  v_count integer := 0;
begin
  select * into a from public.assets where id = p_asset_id for update;
  if a.id is null or a.status <> 'active' then return 0; end if;
  v_total := a.cost - a.residual_value;
  v_base := round(v_total / a.useful_life_months, 2);
  select coalesce(sum(amount), 0) into v_posted from public.asset_depreciation where asset_id = a.id;

  v_period := a.depreciation_start;
  v_k := 0;
  while (v_period + interval '1 month')::date <= p_limit loop
    v_k := v_k + 1;
    exit when v_k > a.useful_life_months;
    if not exists (select 1 from public.asset_depreciation where asset_id = a.id and period = v_period) then
      v_remaining := v_total - v_posted;
      exit when v_remaining <= 0;
      if v_k >= a.useful_life_months then
        v_amount := v_remaining;
      else
        v_amount := least(v_base, v_remaining);
      end if;
      if v_amount > 0 then
        v_entry := public.post_journal(
          ((v_period + interval '1 month')::date - 1),
          'Depreciation ' || a.asset_code || ' - ' || a.name || ' (' || to_char(v_period, 'YYYY-MM') || ')',
          'depreciation', a.id, 'depreciation:' || a.id || ':' || to_char(v_period, 'YYYY-MM'),
          jsonb_build_array(
            jsonb_build_object('account', 'depreciation_expense', 'debit', v_amount),
            jsonb_build_object('account', 'accumulated_depreciation', 'credit', v_amount)));
        insert into public.asset_depreciation (asset_id, period, amount, journal_entry_id)
        values (a.id, v_period, v_amount, v_entry);
        v_posted := v_posted + v_amount;
        v_count := v_count + 1;
      end if;
    end if;
    v_period := (v_period + interval '1 month')::date;
  end loop;
  return v_count;
end; $$;

create or replace function public.run_asset_depreciation(p_through date default current_date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_limit date := least(coalesce(p_through, current_date), (now() at time zone 'Asia/Colombo')::date);
  v_asset uuid;
  v_total integer := 0;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  for v_asset in select id from public.assets where status = 'active' order by asset_code loop
    v_total := v_total + public.asset_depreciate_internal(v_asset, v_limit);
  end loop;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('run_asset_depreciation', 'asset', null, auth.uid(), 'admin',
          jsonb_build_object('through', v_limit, 'entries_posted', v_total));
  return v_total;
end; $$;

-- Scheduler entry point: no admin check, not callable from the API.
create or replace function public.run_asset_depreciation_job()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_limit date := (now() at time zone 'Asia/Colombo')::date;
  v_asset uuid;
  v_total integer := 0;
begin
  for v_asset in select id from public.assets where status = 'active' order by asset_code loop
    v_total := v_total + public.asset_depreciate_internal(v_asset, v_limit);
  end loop;
  if v_total > 0 then
    insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
    values ('run_asset_depreciation', 'asset', null, null, 'system',
            jsonb_build_object('through', v_limit, 'entries_posted', v_total, 'source', 'cron'));
  end if;
  return v_total;
end; $$;

-- 7. Disposal ---------------------------------------------------------------------------
create or replace function public.dispose_asset(
  p_asset_id uuid,
  p_disposed_on date,
  p_proceeds numeric default 0,
  p_method text default null,
  p_reason text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  a public.assets;
  v_acc numeric(14,2);
  v_diff numeric(14,2);
  v_lines jsonb;
  v_entry uuid;
  v_last date;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into a from public.assets where id = p_asset_id for update;
  if a.id is null then raise exception 'Asset not found.'; end if;
  if a.status <> 'active' then raise exception 'This asset has already been disposed.'; end if;
  if p_disposed_on is null then raise exception 'Disposal date is required.'; end if;
  if p_disposed_on < a.purchase_date then raise exception 'Disposal date cannot be before the purchase date.'; end if;
  if p_disposed_on > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Disposal date cannot be in the future.';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'A reason is required.'; end if;
  p_proceeds := round(coalesce(p_proceeds, 0), 2);
  if p_proceeds < 0 then raise exception 'Proceeds cannot be negative.'; end if;
  if p_proceeds > 0 and (p_method is null or p_method not in ('cash', 'bank', 'other')) then
    raise exception 'Choose how the proceeds were received.';
  end if;
  select max(period) into v_last from public.asset_depreciation where asset_id = a.id;
  if v_last is not null and date_trunc('month', p_disposed_on)::date <= v_last then
    raise exception 'Depreciation is already posted through % - disposal must be in a later month.', to_char(v_last, 'Mon YYYY');
  end if;

  -- depreciate every month that ended before the disposal month
  perform public.asset_depreciate_internal(a.id, date_trunc('month', p_disposed_on)::date);
  select coalesce(sum(amount), 0) into v_acc from public.asset_depreciation where asset_id = a.id;
  v_diff := a.cost - v_acc - p_proceeds;   -- > 0 loss, < 0 gain

  v_lines := jsonb_build_array(
    jsonb_build_object('account', 'fixed_assets', 'credit', a.cost),
    jsonb_build_object('account', 'accumulated_depreciation', 'debit', v_acc));
  if p_proceeds > 0 then
    v_lines := v_lines || jsonb_build_object('account_id', public.payment_account(p_method), 'debit', p_proceeds);
  end if;
  if v_diff > 0 then
    v_lines := v_lines || jsonb_build_object('account', 'asset_disposal', 'debit', v_diff);
  elsif v_diff < 0 then
    v_lines := v_lines || jsonb_build_object('account', 'asset_disposal', 'credit', -v_diff);
  end if;

  v_entry := public.post_journal(
    p_disposed_on, 'Disposal of ' || a.asset_code || ' - ' || a.name,
    'asset_disposal', a.id, 'asset_disposal:' || a.id, v_lines);

  update public.assets
     set status = 'disposed', disposed_on = p_disposed_on, disposal_proceeds = p_proceeds,
         disposal_method = case when p_proceeds > 0 then p_method end,
         disposal_reason = btrim(p_reason)
   where id = a.id;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('dispose_asset', 'asset', a.id::text, auth.uid(), 'admin',
          jsonb_build_object('asset_code', a.asset_code, 'disposed_on', p_disposed_on, 'proceeds', p_proceeds,
                             'accumulated_depreciation', v_acc, 'gain_loss', -v_diff, 'reason', btrim(p_reason)));
  return v_entry;
end; $$;

-- 8. Reads --------------------------------------------------------------------------------
create or replace function public.asset_register()
returns table (
  id uuid, asset_code text, name text, category_id uuid, category_name text,
  description text, supplier_id uuid, supplier_name text, invoice_grn_no text, serial_no text,
  location text, purchase_date date, quantity integer, cost numeric, residual_value numeric,
  useful_life_months integer, depreciation_start date, payment_source text, status text,
  disposed_on date, disposal_proceeds numeric, disposal_method text, disposal_reason text,
  accumulated_depreciation numeric, net_book_value numeric, monthly_charge numeric,
  months_posted integer, months_remaining integer, pending_months integer
)
language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  select a.id, a.asset_code, a.name, a.category_id, c.name, a.description, a.supplier_id, s.name,
         a.invoice_grn_no, a.serial_no, a.location, a.purchase_date, a.quantity, a.cost, a.residual_value,
         a.useful_life_months, a.depreciation_start, a.payment_source, a.status,
         a.disposed_on, a.disposal_proceeds, a.disposal_method, a.disposal_reason,
         coalesce(d.total, 0)::numeric,
         case when a.status = 'disposed' then 0 else a.cost - coalesce(d.total, 0) end::numeric,
         round((a.cost - a.residual_value) / a.useful_life_months, 2),
         coalesce(d.n, 0)::int,
         case when a.status = 'disposed' then 0 else greatest(a.useful_life_months - coalesce(d.n, 0), 0) end::int,
         case when a.status = 'disposed' then 0 else greatest(
           least(a.useful_life_months,
                 (extract(year from age(date_trunc('month', v_today), a.depreciation_start)) * 12
                  + extract(month from age(date_trunc('month', v_today), a.depreciation_start)))::int)
           - coalesce(d.n, 0), 0) end::int
    from public.assets a
    join public.asset_categories c on c.id = a.category_id
    left join public.suppliers s on s.id = a.supplier_id
    left join lateral (
      select sum(x.amount) as total, count(*) as n from public.asset_depreciation x where x.asset_id = a.id
    ) d on true
   order by a.asset_code desc;
end; $$;

-- Every month of an asset: posted ones from the ledger, the rest projected.
create or replace function public.asset_schedule(p_asset_id uuid)
returns table (period date, amount numeric, is_posted boolean, accumulated numeric, book_value numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  a public.assets;
  v_total numeric(14,2);
  v_base numeric(14,2);
  v_acc numeric(14,2) := 0;
  v_amount numeric(14,2);
  v_posted boolean;
  v_period date;
  v_k integer;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into a from public.assets where id = p_asset_id;
  if a.id is null then return; end if;
  v_total := a.cost - a.residual_value;
  v_base := round(v_total / a.useful_life_months, 2);
  for v_k in 1..a.useful_life_months loop
    v_period := (a.depreciation_start + make_interval(months => v_k - 1))::date;
    select d.amount into v_amount from public.asset_depreciation d
      where d.asset_id = a.id and d.period = v_period;
    v_posted := found;
    if not v_posted then
      exit when a.status = 'disposed';
      if v_k >= a.useful_life_months then v_amount := v_total - v_acc;
      else v_amount := least(v_base, v_total - v_acc);
      end if;
    end if;
    exit when v_amount is null or v_amount <= 0;
    v_acc := v_acc + v_amount;
    period := v_period; amount := v_amount; is_posted := v_posted;
    accumulated := v_acc; book_value := a.cost - v_acc;
    return next;
  end loop;
end; $$;

-- 9. Grants ----------------------------------------------------------------------------------
revoke all on function public.asset_depreciate_internal(uuid, date) from public, anon, authenticated;
revoke all on function public.run_asset_depreciation_job() from public, anon, authenticated;
revoke all on function public.create_asset_category(text, integer) from public, anon;
revoke all on function public.update_asset_category(uuid, text, integer) from public, anon;
revoke all on function public.set_asset_category_active(uuid, boolean) from public, anon;
revoke all on function public.register_asset(text, uuid, numeric, date, text, integer, numeric, integer, text, uuid, text, text, text, date, text) from public, anon;
revoke all on function public.run_asset_depreciation(date) from public, anon;
revoke all on function public.dispose_asset(uuid, date, numeric, text, text) from public, anon;
revoke all on function public.asset_register() from public, anon;
revoke all on function public.asset_schedule(uuid) from public, anon;
grant execute on function public.create_asset_category(text, integer) to authenticated;
grant execute on function public.update_asset_category(uuid, text, integer) to authenticated;
grant execute on function public.set_asset_category_active(uuid, boolean) to authenticated;
grant execute on function public.register_asset(text, uuid, numeric, date, text, integer, numeric, integer, text, uuid, text, text, text, date, text) to authenticated;
grant execute on function public.run_asset_depreciation(date) to authenticated;
grant execute on function public.dispose_asset(uuid, date, numeric, text, text) to authenticated;
grant execute on function public.asset_register() to authenticated;
grant execute on function public.asset_schedule(uuid) to authenticated;

-- 10. Monthly schedule. 19:10 UTC on the 1st is 00:40 Sri Lanka time on the 2nd, by which
-- point the previous month has fully ended. Upserts by job name.
select cron.schedule('asset-depreciation-monthly', '10 19 1 * *', 'select public.run_asset_depreciation_job();');
