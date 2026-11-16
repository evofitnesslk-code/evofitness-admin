-- Stage 2b: financial reporting functions (read-only, admin only).
-- Everything is computed from the ledger (journal_lines + journal_entries + accounts) so every
-- report agrees with the trial balance. No tables are created and nothing existing is changed.

-- ---------------------------------------------------------------------------
-- 1. Finance overview: headline figures for a period.
--    Income / expenses / profit cover the period; balances are as of p_to.
-- ---------------------------------------------------------------------------
create or replace function public.report_overview(p_from date, p_to date)
returns table (metric text, amount numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  with period as (
    select a.type, sum(l.debit) d, sum(l.credit) c
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
      join public.accounts a on a.id = l.account_id
     where a.type in ('income', 'expense')
       and (p_from is null or e.entry_date >= p_from)
       and (p_to is null or e.entry_date <= p_to)
     group by a.type
  ), bal as (
    select a.system_key, sum(l.debit) d, sum(l.credit) c
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
      join public.accounts a on a.id = l.account_id
     where (p_to is null or e.entry_date <= p_to)
       and a.system_key in ('cash', 'bank', 'other_funds', 'members_receivable', 'vendor_receivable',
                            'accounts_payable', 'loans_payable')
     group by a.system_key
  ), inc as (select coalesce(sum(c - d), 0) v from period where type = 'income'),
     exp as (select coalesce(sum(d - c), 0) v from period where type = 'expense')
  select 'income'::text, (select v from inc)
  union all select 'expenses', (select v from exp)
  union all select 'net_profit', (select v from inc) - (select v from exp)
  union all select 'cash_bank', coalesce((select sum(d - c) from bal where system_key in ('cash', 'bank', 'other_funds')), 0)
  union all select 'members_receivable', coalesce((select sum(d - c) from bal where system_key = 'members_receivable'), 0)
  union all select 'vendor_receivable', coalesce((select sum(d - c) from bal where system_key = 'vendor_receivable'), 0)
  union all select 'accounts_payable', coalesce((select sum(c - d) from bal where system_key = 'accounts_payable'), 0)
  union all select 'loans_payable', coalesce((select sum(c - d) from bal where system_key = 'loans_payable'), 0);
end; $$;

-- ---------------------------------------------------------------------------
-- 2. Month-by-month income and expenses (every month between the two dates).
-- ---------------------------------------------------------------------------
create or replace function public.report_monthly(p_from date, p_to date)
returns table (month date, income numeric, expenses numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to then return; end if;
  return query
  with months as (
    select generate_series(date_trunc('month', p_from)::date, date_trunc('month', p_to)::date, interval '1 month')::date m
  ), act as (
    select date_trunc('month', e.entry_date)::date m,
           sum(case when a.type = 'income' then l.credit - l.debit else 0 end) inc,
           sum(case when a.type = 'expense' then l.debit - l.credit else 0 end) exp
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
      join public.accounts a on a.id = l.account_id
     where a.type in ('income', 'expense') and e.entry_date between p_from and p_to
     group by 1
  )
  select months.m, coalesce(act.inc, 0)::numeric, coalesce(act.exp, 0)::numeric
    from months left join act on act.m = months.m
   order by months.m;
end; $$;

-- ---------------------------------------------------------------------------
-- 3. Profit and loss: income and expense accounts with activity in the period.
--    amount is in the natural direction (income credit - debit, expense debit - credit).
-- ---------------------------------------------------------------------------
create or replace function public.report_profit_loss(p_from date, p_to date)
returns table (account_id uuid, code text, name text, type text, system_key text, amount numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  select a.id, a.code, a.name, a.type, a.system_key,
         case when a.type = 'income' then sum(l.credit - l.debit) else sum(l.debit - l.credit) end
    from public.accounts a
    join public.journal_lines l on l.account_id = a.id
    join public.journal_entries e on e.id = l.entry_id
   where a.type in ('income', 'expense')
     and (p_from is null or e.entry_date >= p_from)
     and (p_to is null or e.entry_date <= p_to)
   group by a.id, a.code, a.name, a.type, a.system_key
   order by a.code;
end; $$;

-- ---------------------------------------------------------------------------
-- 4. Balance sheet as of a date. Every asset / liability / equity account with a balance, plus
--    a "profit to date" equity line (all income minus all expenses up to the date), plus the
--    totals and the difference. Row kinds: 'account', 'summary'.
-- ---------------------------------------------------------------------------
create or replace function public.report_balance_sheet(p_as_of date)
returns table (kind text, section text, grp text, account_id uuid, code text, name text,
               system_key text, amount numeric, grp_total numeric, section_total numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  with bal as (
    select a.id, a.code, a.name, a.type, a.system_key, sum(l.debit) d, sum(l.credit) c
      from public.accounts a
      join public.journal_lines l on l.account_id = a.id
      join public.journal_entries e on e.id = l.entry_id
     where p_as_of is null or e.entry_date <= p_as_of
     group by a.id, a.code, a.name, a.type, a.system_key
  ), lines as (
    select case a.type when 'asset' then 'assets' when 'liability' then 'liabilities' else 'equity' end sec,
           case
             when a.type = 'asset' then
               case when a.system_key in ('cash', 'bank', 'other_funds') then 'Cash and bank'
                    when a.system_key in ('members_receivable', 'vendor_receivable', 'vat_receivable') then 'Receivables'
                    when a.system_key = 'inventory' then 'Inventory'
                    when a.system_key in ('fixed_assets', 'accumulated_depreciation') then 'Fixed assets (net of depreciation)'
                    else 'Other assets' end
             when a.type = 'liability' then 'Liabilities'
             else 'Equity' end g,
           a.id aid, a.code cd, a.name nm, a.system_key sk,
           case when a.type = 'asset' then a.d - a.c else a.c - a.d end amt
      from bal a
     where a.type in ('asset', 'liability', 'equity') and (a.d - a.c) <> 0
    union all
    select 'equity', 'Equity', null::uuid, '', 'Retained earnings / profit to date', 'profit_to_date',
           coalesce(sum(b.c - b.d) filter (where b.type = 'income'), 0)
           - coalesce(sum(b.d - b.c) filter (where b.type = 'expense'), 0)
      from bal b
  ), withtot as (
    select *, sum(amt) over (partition by sec, g) gt, sum(amt) over (partition by sec) st from lines
  ), totals as (
    select (select coalesce(sum(amt), 0) from lines where sec = 'assets') ta,
           (select coalesce(sum(amt), 0) from lines where sec = 'liabilities') tl,
           (select coalesce(sum(amt), 0) from lines where sec = 'equity') te
  )
  select 'account'::text, w.sec, w.g, w.aid, w.cd, w.nm, w.sk, w.amt, w.gt, w.st from withtot w
  union all select 'summary', 'assets', null, null, '', 'Total assets', 'total_assets', ta, ta, ta from totals
  union all select 'summary', 'liabilities', null, null, '', 'Total liabilities', 'total_liabilities', tl, tl, tl from totals
  union all select 'summary', 'equity', null, null, '', 'Total equity', 'total_equity', te, te, te from totals
  union all select 'summary', 'check', null, null, '', 'Difference', 'difference', ta - (tl + te), ta - (tl + te), ta - (tl + te) from totals
  order by 1, 2, 3, 5;
end; $$;

-- ---------------------------------------------------------------------------
-- 5. Expense summary from the expenses table (voided excluded), with a ledger cross-check.
-- ---------------------------------------------------------------------------
create or replace function public.report_expense_summary(p_from date, p_to date, p_category uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_total numeric;
  v_count integer;
  v_ledger numeric;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;

  select coalesce(sum(x.total), 0), count(*) into v_total, v_count
    from public.expenses x
   where x.voided_at is null
     and (p_from is null or x.expense_date >= p_from) and (p_to is null or x.expense_date <= p_to)
     and (p_category is null or x.category_id = p_category);

  select coalesce(sum(l.debit - l.credit), 0) into v_ledger
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
   where l.account_id in (select c.account_id from public.expense_categories c where p_category is null or c.id = p_category)
     and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to);

  return jsonb_build_object(
    'total', v_total,
    'count', v_count,
    'ledger_total', v_ledger,
    'difference', v_total - v_ledger,
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object(
               'category_id', t.id, 'name', t.name, 'account_id', t.account_id, 'amount', t.amt, 'count', t.n,
               'share', case when v_total > 0 then round(t.amt * 100 / v_total, 1) else 0 end) order by t.amt desc)
        from (select c.id, c.name, c.account_id, sum(x.total) amt, count(*) n
                from public.expenses x join public.expense_categories c on c.id = x.category_id
               where x.voided_at is null
                 and (p_from is null or x.expense_date >= p_from) and (p_to is null or x.expense_date <= p_to)
                 and (p_category is null or x.category_id = p_category)
               group by c.id, c.name, c.account_id) t), '[]'::jsonb),
    'by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', t.m, 'amount', t.amt, 'count', t.n,
               'share', case when v_total > 0 then round(t.amt * 100 / v_total, 1) else 0 end) order by t.m)
        from (select date_trunc('month', x.expense_date)::date m, sum(x.total) amt, count(*) n
                from public.expenses x
               where x.voided_at is null
                 and (p_from is null or x.expense_date >= p_from) and (p_to is null or x.expense_date <= p_to)
                 and (p_category is null or x.category_id = p_category)
               group by 1) t), '[]'::jsonb),
    'payees', coalesce((
      select jsonb_agg(jsonb_build_object('payee', t.p, 'amount', t.amt, 'count', t.n,
               'share', case when v_total > 0 then round(t.amt * 100 / v_total, 1) else 0 end) order by t.amt desc)
        from (select coalesce(nullif(btrim(x.payee), ''), '(no payee)') p, sum(x.total) amt, count(*) n
                from public.expenses x
               where x.voided_at is null
                 and (p_from is null or x.expense_date >= p_from) and (p_to is null or x.expense_date <= p_to)
                 and (p_category is null or x.category_id = p_category)
               group by 1 order by sum(x.total) desc limit 15) t), '[]'::jsonb)
  );
end; $$;

-- ---------------------------------------------------------------------------
-- 6. Cash and bank book: Cash in Hand, Bank Account and Other Funds.
--    Running balance is over ALL movements of the account (a source filter only hides rows).
-- ---------------------------------------------------------------------------
create or replace function public.report_cash_book(
  p_from date, p_to date, p_account uuid default null, p_source text default null, p_limit integer default 5000)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := greatest(least(coalesce(p_limit, 5000), 20000), 1);
  v_lines jsonb;
  v_n integer;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;

  with accts as (
    select a.id, a.code, a.name,
           coalesce((select sum(l.debit - l.credit)
                       from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                      where l.account_id = a.id and p_from is not null and e.entry_date < p_from), 0) opening
      from public.accounts a
     where a.system_key in ('cash', 'bank', 'other_funds') and (p_account is null or a.id = p_account)
  ), mv as (
    select a.id aid, a.code, a.name, e.id eid, e.entry_date, e.entry_number, e.memo, e.source_type, l.line_no,
           l.debit, l.credit,
           a.opening + sum(l.debit - l.credit) over (partition by a.id order by e.entry_date, e.entry_number, l.line_no) run
      from accts a
      join public.journal_lines l on l.account_id = a.id
      join public.journal_entries e on e.id = l.entry_id
     where (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
  ), shown as (
    select * from mv where p_source is null or p_source = '' or mv.source_type = p_source
     order by code, entry_date, entry_number, line_no limit v_limit + 1
  )
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
           'account_id', aid, 'code', code, 'account', name, 'entry_id', eid, 'date', entry_date,
           'entry_number', entry_number, 'memo', memo, 'source_type', source_type,
           'money_in', debit, 'money_out', credit, 'balance', run)
         order by code, entry_date, entry_number, line_no), '[]'::jsonb)
    into v_n, v_lines
    from shown;

  -- drop the probe row used to detect truncation
  if v_n > v_limit then
    v_lines := (select coalesce(jsonb_agg(x.e order by x.o), '[]'::jsonb)
                  from jsonb_array_elements(v_lines) with ordinality as x(e, o) where x.o <= v_limit);
  end if;

  return jsonb_build_object(
    'truncated', v_n > v_limit,
    'lines', v_lines,
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'account_id', a.id, 'code', a.code, 'name', a.name,
               'opening', coalesce(o.v, 0), 'money_in', coalesce(m.i, 0), 'money_out', coalesce(m.o, 0),
               'closing', coalesce(o.v, 0) + coalesce(m.i, 0) - coalesce(m.o, 0)) order by a.code)
        from public.accounts a
        left join lateral (
          select sum(l.debit - l.credit) v from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
           where l.account_id = a.id and p_from is not null and e.entry_date < p_from) o on true
        left join lateral (
          select sum(l.debit) i, sum(l.credit) o from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
           where l.account_id = a.id and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)) m on true
       where a.system_key in ('cash', 'bank', 'other_funds') and (p_account is null or a.id = p_account)), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(s.st order by s.st)
        from (select distinct e.source_type st
                from public.journal_lines l
                join public.journal_entries e on e.id = l.entry_id
                join public.accounts a on a.id = l.account_id
               where a.system_key in ('cash', 'bank', 'other_funds')
                 and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)) s), '[]'::jsonb)
  );
end; $$;

-- ---------------------------------------------------------------------------
-- 7. Receivables: what members and vendor apps owe today, compared with the ledger.
-- ---------------------------------------------------------------------------
create or replace function public.report_receivables()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return (
    with pend as (
      select p.membership_id, p.invoice_number, p.member_name, p.plan_name, p.start_date, p.total_due, p.paid,
             p.balance, p.balance_due_date,
             case when p.balance_due_date is null then 'no_date'
                  when p.balance_due_date >= v_today then 'not_due'
                  when v_today - p.balance_due_date <= 30 then 'd1_30'
                  when v_today - p.balance_due_date <= 60 then 'd31_60'
                  when v_today - p.balance_due_date <= 90 then 'd61_90'
                  else 'd90p' end bucket
        from public.v_pending_payments p
       where p.balance > 0 and p.vendor_id is null and p.membership_status <> 'cancelled'
    ), led as (
      select a.system_key, sum(l.debit - l.credit) b
        from public.journal_lines l join public.accounts a on a.id = l.account_id
       where a.system_key in ('members_receivable', 'vendor_receivable') group by a.system_key
    ), vb as (select * from public.vendor_balances() where outstanding <> 0 or orders > 0)
    select jsonb_build_object(
      'as_of', v_today,
      'members', jsonb_build_object(
        'total', coalesce((select sum(balance) from pend), 0),
        'count', (select count(*) from pend),
        'ledger', coalesce((select b from led where system_key = 'members_receivable'), 0),
        'buckets', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket, 'count', n, 'amount', amt) order by bucket)
                               from (select bucket, count(*) n, sum(balance) amt from pend group by bucket) t), '[]'::jsonb),
        'rows', coalesce((select jsonb_agg(jsonb_build_object(
                   'membership_id', membership_id, 'invoice', invoice_number, 'member', member_name, 'plan', plan_name,
                   'start_date', start_date, 'total_due', total_due, 'paid', paid, 'balance', balance,
                   'due_date', balance_due_date, 'days_overdue',
                   case when balance_due_date is not null and balance_due_date < v_today then v_today - balance_due_date else 0 end,
                   'bucket', bucket) order by balance_due_date nulls last, balance desc)
                          from (select * from pend order by balance_due_date nulls last, balance desc limit 500) r), '[]'::jsonb)),
      'vendors', jsonb_build_object(
        'total', coalesce((select sum(outstanding) from vb), 0),
        'ledger', coalesce((select b from led where system_key = 'vendor_receivable'), 0),
        'rows', coalesce((select jsonb_agg(jsonb_build_object(
                   'vendor_id', vendor_id, 'vendor', vendor_name, 'orders', orders, 'sold', sold, 'commission', commission,
                   'net_owed', net_owed, 'paid_out', paid_out, 'outstanding', outstanding) order by outstanding desc) from vb), '[]'::jsonb))
    )
  );
end; $$;

-- ---------------------------------------------------------------------------
-- 8. Revenue by channel for a period.
--    Income lines come from the ledger. Membership sales split by channel use the memberships
--    table by sale date (Sri Lanka); cancelled memberships are reported separately.
-- ---------------------------------------------------------------------------
create or replace function public.report_revenue_channels(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return (
    with inc as (
      select a.id, a.code, a.name, a.system_key, sum(l.credit - l.debit) amt
        from public.journal_lines l
        join public.journal_entries e on e.id = l.entry_id
        join public.accounts a on a.id = l.account_id
       where a.type = 'income'
         and (p_from is null or e.entry_date >= p_from) and (p_to is null or e.entry_date <= p_to)
       group by a.id, a.code, a.name, a.system_key
    ), sales as (
      select m.vendor_id, m.status, m.total_due, coalesce(m.vendor_commission_amount, 0) comm
        from public.memberships m
       where coalesce(m.total_due, 0) > 0
         and (p_from is null or (m.created_at at time zone 'Asia/Colombo')::date >= p_from)
         and (p_to is null or (m.created_at at time zone 'Asia/Colombo')::date <= p_to)
    )
    select jsonb_build_object(
      'income', coalesce((select jsonb_agg(jsonb_build_object(
                   'account_id', id, 'code', code, 'name', name, 'system_key', system_key, 'amount', amt) order by code)
                            from inc where amt <> 0), '[]'::jsonb),
      'income_total', coalesce((select sum(amt) from inc), 0),
      'channels', coalesce((select jsonb_agg(jsonb_build_object(
                   'vendor_id', t.vendor_id, 'channel', coalesce(v.name, 'Direct (walk-in)'), 'orders', t.n,
                   'gross', t.gross, 'commission', t.comm, 'net', t.gross - t.comm) order by (t.vendor_id is not null), t.gross desc)
                            from (select vendor_id, count(*) n, sum(total_due) gross, sum(comm) comm
                                    from sales where status <> 'cancelled' group by vendor_id) t
                            left join public.vendors v on v.id = t.vendor_id), '[]'::jsonb),
      'cancelled_count', (select count(*) from sales where status = 'cancelled'),
      'cancelled_gross', coalesce((select sum(total_due) from sales where status = 'cancelled'), 0)
    )
  );
end; $$;

-- ---------------------------------------------------------------------------
-- 9. Asset register summary (assets not disposed) compared with the ledger.
-- ---------------------------------------------------------------------------
create or replace function public.report_asset_summary()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return (
    with all_assets as (select * from public.asset_register()),
    r as (select * from all_assets where status <> 'disposed'),
    led as (
      select a.system_key, sum(l.debit - l.credit) b
        from public.journal_lines l join public.accounts a on a.id = l.account_id
       where a.system_key in ('fixed_assets', 'accumulated_depreciation') group by a.system_key
    )
    select jsonb_build_object(
      'count', (select count(*) from r),
      'disposed_count', (select count(*) from all_assets where status = 'disposed'),
      'cost', coalesce((select sum(cost) from r), 0),
      'accumulated', coalesce((select sum(accumulated_depreciation) from r), 0),
      'book_value', coalesce((select sum(net_book_value) from r), 0),
      'ledger_cost', coalesce((select b from led where system_key = 'fixed_assets'), 0),
      'ledger_accumulated', coalesce((select -b from led where system_key = 'accumulated_depreciation'), 0),
      'by_category', coalesce((select jsonb_agg(jsonb_build_object(
                'category', category_name, 'count', n, 'cost', cost, 'accumulated', acc, 'book_value', nbv) order by category_name)
              from (select category_name, count(*) n, sum(cost) cost, sum(accumulated_depreciation) acc, sum(net_book_value) nbv
                      from r group by category_name) t), '[]'::jsonb),
      'assets', coalesce((select jsonb_agg(jsonb_build_object(
                'id', id, 'code', asset_code, 'name', name, 'category', category_name, 'purchase_date', purchase_date,
                'cost', cost, 'accumulated', accumulated_depreciation, 'book_value', net_book_value) order by asset_code)
              from r), '[]'::jsonb)
    )
  );
end; $$;

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'report\_%'
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
