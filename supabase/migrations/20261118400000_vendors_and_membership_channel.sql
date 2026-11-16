-- Vendor apps: vendors, membership sales channel columns, payout tables.
-- Additive only. Posting/payout functions come in the next migrations.

-- 1. Vendors --------------------------------------------------------------------
create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  contact_name text,
  phone text,
  email text,
  commission_rate numeric(5,2) not null check (commission_rate >= 0 and commission_rate <= 100),
  -- Informational only; payouts are recorded manually.
  payout_cycle text not null default 'weekly',
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists vendors_name_key on public.vendors (lower(btrim(name)));

create or replace function public.vendor_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.name := btrim(new.name);
  return new;
end;
$$;

create trigger trg_vendor_touch_updated_at
  before insert or update on public.vendors
  for each row execute function public.vendor_touch_updated_at();

alter table public.vendors enable row level security;

create policy "Allow authenticated read vendors" on public.vendors
  for select to authenticated using (true);
create policy "Allow admin insert vendors" on public.vendors
  for insert to authenticated with check (public.is_admin());
create policy "Allow admin update vendors" on public.vendors
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- No delete policy: vendors are archived (is_active = false).

-- 2. Membership columns -----------------------------------------------------------
alter table public.memberships
  add column if not exists vendor_id uuid references public.vendors(id) on delete restrict,
  add column if not exists vendor_commission_rate numeric(5,2),
  add column if not exists vendor_commission_amount numeric(12,2),
  add column if not exists vendor_net_amount numeric(12,2),
  add column if not exists refund_method text check (refund_method is null or refund_method in ('cash', 'bank'));

create index if not exists memberships_vendor_id_idx on public.memberships (vendor_id);

-- Snapshot the vendor's rate on insert; the client never supplies these values.
create or replace function public.membership_vendor_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vendor public.vendors%rowtype;
begin
  if new.vendor_id is null then
    new.vendor_commission_rate := null;
    new.vendor_commission_amount := null;
    new.vendor_net_amount := null;
    return new;
  end if;

  select * into v_vendor from public.vendors where id = new.vendor_id;
  if not found then
    raise exception 'Vendor not found.';
  end if;
  if not v_vendor.is_active then
    raise exception 'Vendor % is archived and cannot be used for new orders.', v_vendor.name;
  end if;

  new.vendor_commission_rate := v_vendor.commission_rate;
  new.vendor_commission_amount := round(new.total_due * v_vendor.commission_rate / 100, 2);
  new.vendor_net_amount := new.total_due - new.vendor_commission_amount;
  return new;
end;
$$;

create trigger trg_membership_vendor_snapshot
  before insert on public.memberships
  for each row execute function public.membership_vendor_snapshot();

-- Deliberate: financial fields of a recorded membership are immutable for
-- signed-in users. The ledger is posted once at sale time, and the app has no
-- edit flow for these fields. (SQL console / service role are not blocked.)
create or replace function public.membership_financial_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and (
       new.total_due is distinct from old.total_due
    or new.subtotal is distinct from old.subtotal
    or new.plan_price is distinct from old.plan_price
    or new.trainer_fee is distinct from old.trainer_fee
    or new.discount_type is distinct from old.discount_type
    or new.discount_value is distinct from old.discount_value
    or new.discount_amount is distinct from old.discount_amount
    or new.vendor_id is distinct from old.vendor_id
    or new.vendor_commission_rate is distinct from old.vendor_commission_rate
    or new.vendor_commission_amount is distinct from old.vendor_commission_amount
    or new.vendor_net_amount is distinct from old.vendor_net_amount
  ) then
    raise exception 'Financial details of a recorded membership cannot be changed. Cancel it and create a new order instead.';
  end if;
  if old.status = 'cancelled' and auth.uid() is not null and (
       new.status is distinct from old.status
    or new.refund_amount is distinct from old.refund_amount
    or new.refund_method is distinct from old.refund_method
  ) then
    raise exception 'This membership is already cancelled.';
  end if;
  return new;
end;
$$;

create trigger trg_membership_financial_guard
  before update on public.memberships
  for each row execute function public.membership_financial_guard();

-- 3. Payouts ------------------------------------------------------------------------
create sequence if not exists public.vendor_payout_no_seq;

create table if not exists public.vendor_payouts (
  id uuid primary key default gen_random_uuid(),
  payout_no text not null unique
    default ('VP' || lpad(nextval('public.vendor_payout_no_seq')::text, 4, '0')),
  vendor_id uuid not null references public.vendors(id) on delete restrict,
  payout_date date not null,
  period_from date,
  period_to date,
  amount_received numeric(14,2) not null check (amount_received >= 0),
  payment_method text not null check (payment_method in ('cash', 'bank')),
  -- Positive: vendor deducted extra fees (extra commission expense).
  -- Negative: vendor paid extra (reduces commission expense).
  adjustment numeric(14,2) not null default 0,
  notes text,
  request_key text unique,
  recorded_by uuid references auth.users(id),
  voided_at timestamptz,
  voided_by uuid references auth.users(id),
  void_reason text,
  created_at timestamptz not null default now(),
  check (period_from is null or period_to is null or period_to >= period_from)
);

create index if not exists vendor_payouts_vendor_idx on public.vendor_payouts (vendor_id, payout_date desc);
create index if not exists vendor_payouts_recorded_by_idx on public.vendor_payouts (recorded_by);
create index if not exists vendor_payouts_voided_by_idx on public.vendor_payouts (voided_by);

create table if not exists public.vendor_payout_items (
  payout_id uuid not null references public.vendor_payouts(id) on delete restrict,
  membership_id uuid not null references public.memberships(id) on delete restrict,
  amount numeric(14,2) not null check (amount >= 0),
  -- Set when the payout is voided; frees the order for another payout.
  voided boolean not null default false,
  primary key (payout_id, membership_id)
);

-- An order can be in at most one non-voided payout.
create unique index if not exists vendor_payout_items_active_order_key
  on public.vendor_payout_items (membership_id) where not voided;

alter table public.vendor_payouts enable row level security;
alter table public.vendor_payout_items enable row level security;

create policy "Allow admin read vendor_payouts" on public.vendor_payouts
  for select to authenticated using (public.is_admin());
create policy "Allow admin read vendor_payout_items" on public.vendor_payout_items
  for select to authenticated using (public.is_admin());
-- No write policies: all writes go through record_vendor_payout / void_vendor_payout.
