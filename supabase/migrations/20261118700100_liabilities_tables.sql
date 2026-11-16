-- Liabilities: supplier bills (accounts payable) and loans. Tables, RLS, read views,
-- the Loan Interest account and the internal bill-creation helper.
-- All writes go through SECURITY DEFINER functions (later migrations); the tables only
-- expose an admin-only SELECT policy. Additive only.

-- 1. Supplier bills ------------------------------------------------------------------
create table if not exists public.supplier_bills (
  id uuid primary key default gen_random_uuid(),
  bill_no text not null unique check (bill_no ~ '^BL[0-9]{4,}$'),
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  bill_date date not null,
  due_date date,
  source_type text not null check (source_type in ('stock_purchase', 'expense', 'asset', 'manual')),
  source_id uuid,
  category_id uuid references public.expense_categories(id) on delete restrict,
  reference text,
  description text not null check (btrim(description) <> ''),
  amount numeric(14,2) not null check (amount > 0),
  request_key text unique,
  created_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supplier_bills_due_check check (due_date is null or due_date >= bill_date),
  constraint supplier_bills_void_consistent check ((voided_at is null) = (void_reason is null))
);
-- One live bill per source document (manual bills have no source row).
create unique index if not exists supplier_bills_source_live_uidx
  on public.supplier_bills (source_type, source_id)
  where source_id is not null and voided_at is null;
create index if not exists supplier_bills_supplier_idx on public.supplier_bills (supplier_id);
create index if not exists supplier_bills_date_idx on public.supplier_bills (bill_date desc);
create index if not exists supplier_bills_category_idx on public.supplier_bills (category_id) where category_id is not null;
create index if not exists supplier_bills_created_by_idx on public.supplier_bills (created_by);
create index if not exists supplier_bills_voided_by_idx on public.supplier_bills (voided_by);

create table if not exists public.supplier_bill_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.supplier_bills(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash', 'bank')),
  paid_on date not null,
  notes text,
  request_key text unique,
  recorded_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  constraint supplier_bill_payments_void_consistent check ((voided_at is null) = (void_reason is null))
);
create index if not exists supplier_bill_payments_bill_idx on public.supplier_bill_payments (bill_id);
create index if not exists supplier_bill_payments_recorded_by_idx on public.supplier_bill_payments (recorded_by);
create index if not exists supplier_bill_payments_voided_by_idx on public.supplier_bill_payments (voided_by);

-- 2. Loans -----------------------------------------------------------------------------
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  loan_no text not null unique check (loan_no ~ '^LN[0-9]{4,}$'),
  lender text not null check (btrim(lender) <> ''),
  description text,
  principal numeric(14,2) not null check (principal > 0),
  start_date date not null,
  interest_rate numeric(7,3) check (interest_rate is null or interest_rate >= 0),
  term_months integer check (term_months is null or term_months > 0),
  received_into text not null check (received_into in ('cash', 'bank', 'opening')),
  status text not null default 'active' check (status in ('active', 'settled')),
  request_key text unique,
  created_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint loans_void_consistent check ((voided_at is null) = (void_reason is null))
);
create index if not exists loans_created_by_idx on public.loans (created_by);
create index if not exists loans_voided_by_idx on public.loans (voided_by);

create table if not exists public.loan_repayments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete restrict,
  paid_on date not null,
  principal_amount numeric(14,2) not null default 0 check (principal_amount >= 0),
  interest_amount numeric(14,2) not null default 0 check (interest_amount >= 0),
  payment_method text not null check (payment_method in ('cash', 'bank')),
  notes text,
  request_key text unique,
  recorded_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  constraint loan_repayments_positive check (principal_amount + interest_amount > 0),
  constraint loan_repayments_void_consistent check ((voided_at is null) = (void_reason is null))
);
create index if not exists loan_repayments_loan_idx on public.loan_repayments (loan_id);
create index if not exists loan_repayments_recorded_by_idx on public.loan_repayments (recorded_by);
create index if not exists loan_repayments_voided_by_idx on public.loan_repayments (voided_by);

-- 3. RLS: admin read only -------------------------------------------------------------------
alter table public.supplier_bills enable row level security;
alter table public.supplier_bill_payments enable row level security;
alter table public.loans enable row level security;
alter table public.loan_repayments enable row level security;

do $$
declare t text;
begin
  foreach t in array array['supplier_bills', 'supplier_bill_payments', 'loans', 'loan_repayments'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t
                    and policyname = 'Admins read ' || t) then
      execute format('create policy %I on public.%I for select to authenticated using (public.is_admin())',
                     'Admins read ' || t, t);
    end if;
  end loop;
end $$;

-- 4. Loan interest account ---------------------------------------------------------------------
insert into public.accounts (code, name, type, system_key, description)
select '5400', 'Loan Interest', 'expense', 'loan_interest', 'Interest paid on loans'
 where not exists (select 1 from public.accounts where system_key = 'loan_interest')
   and not exists (select 1 from public.accounts where code = '5400');

-- 5. Read views (security_invoker: the admin-only RLS of the tables applies) ----------------
create or replace view public.v_supplier_bills with (security_invoker = on) as
select b.id, b.bill_no, b.supplier_id, s.name as supplier_name, b.bill_date, b.due_date,
       b.source_type, b.source_id, b.category_id, b.reference, b.description, b.amount,
       coalesce(p.paid, 0)::numeric(14,2) as paid,
       (case when b.voided_at is null then b.amount - coalesce(p.paid, 0) else 0 end)::numeric(14,2) as balance,
       case when b.voided_at is not null then 'void'
            when coalesce(p.paid, 0) = 0 then 'unpaid'
            when coalesce(p.paid, 0) < b.amount then 'part_paid'
            else 'paid' end as status,
       case when b.voided_at is null and b.due_date is not null
                 and b.amount - coalesce(p.paid, 0) > 0
                 and b.due_date < (now() at time zone 'Asia/Colombo')::date
            then (now() at time zone 'Asia/Colombo')::date - b.due_date end as days_overdue,
       b.voided_at, b.void_reason, b.created_at
  from public.supplier_bills b
  join public.suppliers s on s.id = b.supplier_id
  left join lateral (
    select sum(x.amount) as paid from public.supplier_bill_payments x
     where x.bill_id = b.id and x.voided_at is null
  ) p on true;

create or replace view public.v_loans with (security_invoker = on) as
select l.id, l.loan_no, l.lender, l.description, l.principal, l.start_date, l.interest_rate,
       l.term_months, l.received_into, l.status, l.voided_at, l.void_reason, l.created_at,
       coalesce(r.principal_paid, 0)::numeric(14,2) as principal_repaid,
       coalesce(r.interest_paid, 0)::numeric(14,2) as interest_paid,
       (case when l.voided_at is null then l.principal - coalesce(r.principal_paid, 0) else 0 end)::numeric(14,2) as outstanding
  from public.loans l
  left join lateral (
    select sum(x.principal_amount) as principal_paid, sum(x.interest_amount) as interest_paid
      from public.loan_repayments x where x.loan_id = l.id and x.voided_at is null
  ) r on true;

-- 6. Internal: create a bill (no auth check, not callable from the API) -------------------------
create or replace function public.bill_create_internal(
  p_supplier_id uuid,
  p_bill_date date,
  p_due_date date,
  p_source_type text,
  p_source_id uuid,
  p_category_id uuid,
  p_reference text,
  p_description text,
  p_amount numeric,
  p_request_key text,
  p_user uuid
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('bills:bill_no'));
  select coalesce(max(substring(bill_no from 3)::integer), 0) + 1 into v_next from public.supplier_bills;
  insert into public.supplier_bills (bill_no, supplier_id, bill_date, due_date, source_type, source_id,
                                     category_id, reference, description, amount, request_key, created_by)
  values ('BL' || lpad(v_next::text, 4, '0'), p_supplier_id, p_bill_date, p_due_date, p_source_type, p_source_id,
          p_category_id, nullif(btrim(coalesce(p_reference, '')), ''), btrim(p_description), p_amount,
          p_request_key, p_user)
  returning id into v_id;
  return v_id;
end;
$$;

-- Internal: void a bill that has no live payments. Returns false when it has payments.
create or replace function public.bill_void_internal(p_bill_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.supplier_bill_payments
              where bill_id = p_bill_id and voided_at is null) then
    return false;
  end if;
  update public.supplier_bills
     set voided_at = now(), voided_by = auth.uid(), void_reason = p_reason, updated_at = now()
   where id = p_bill_id and voided_at is null;
  return true;
end;
$$;

revoke all on function public.bill_create_internal(uuid, date, date, text, uuid, uuid, text, text, numeric, text, uuid) from public, anon, authenticated;
revoke all on function public.bill_void_internal(uuid, text) from public, anon, authenticated;
