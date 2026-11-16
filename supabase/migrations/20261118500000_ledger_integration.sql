-- Ledger integration: member payments, shop sales, stock purchases and trainer
-- payouts post to the double-entry ledger from triggers.
--
-- Approach
--   * One generic helper, acct_sync_source(), makes the ledger match the desired
--     state of ONE source row: it reverses any active entry that no longer
--     matches (reversal is dated like the original entry, so reports for past
--     periods always show the corrected truth) and posts a new entry with a
--     versioned key (payment:<id>, payment:<id>:v2, ...). Calling it twice with
--     the same input changes nothing (idempotent), which makes triggers and the
--     backfill share the same code path.
--   * Triggers are SECURITY DEFINER and never raise: a ledger problem must not
--     block a front-desk payment or sale. Failures become warnings and show up
--     in accounting_source_check().
--   * Shop sales and stock purchases use DEFERRED constraint triggers: the
--     header is inserted before its items and totals are updated afterwards, so
--     only a commit-time trigger sees the complete picture. This also works for
--     rows written by the already deployed app or by direct writes, so
--     create_product_sale needs no change.

-- 1. Stock purchases: how they were paid -------------------------------------------
alter table public.stock_purchases
  add column if not exists payment_method text not null default 'cash';
do $$ begin
  alter table public.stock_purchases
    add constraint stock_purchases_payment_method_check check (payment_method in ('cash', 'bank', 'credit'));
exception when duplicate_object then null; end $$;

-- New function holds the logic; the old 5-argument signature delegates to it.
create or replace function public.create_stock_purchase(
  p_supplier_id uuid, p_invoice_grn_no text, p_purchase_date date, p_notes text, p_items jsonb,
  p_payment_method text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_subtotal numeric := 0;
  v_item jsonb;
  v_product_id uuid;
  v_qty int;
  v_unit_price numeric;
  v_sale_price numeric;
  v_amount numeric;
  v_count int;
begin
  if not public.is_shop_manager() then
    raise exception 'Permission denied. Shop manager role required.';
  end if;
  if p_supplier_id is null then
    raise exception 'Supplier is required.';
  end if;
  if char_length(trim(coalesce(p_invoice_grn_no, ''))) = 0 then
    raise exception 'Invoice / GRN number is required.';
  end if;
  if p_purchase_date is null then
    raise exception 'Purchase date is required.';
  end if;
  if p_payment_method is null or p_payment_method not in ('cash', 'bank', 'credit') then
    raise exception 'Payment method must be cash, bank or credit.';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one purchase line is required.';
  end if;

  insert into public.stock_purchases (supplier_id, invoice_grn_no, purchase_date, subtotal, notes, created_by, payment_method)
  values (p_supplier_id, trim(p_invoice_grn_no), p_purchase_date, 0, nullif(trim(coalesce(p_notes, '')), ''), auth.uid(), p_payment_method)
  returning id into v_purchase_id;

  v_count := 0;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := nullif(v_item ->> 'product_id', '')::uuid;
    v_qty := (v_item ->> 'qty')::int;
    v_unit_price := (v_item ->> 'unit_price')::numeric;
    v_sale_price := (v_item ->> 'sale_price')::numeric;
    if v_product_id is null or v_qty is null or v_qty <= 0
      or v_unit_price is null or v_unit_price < 0
      or v_sale_price is null or v_sale_price < 0 then
      raise exception 'Invalid purchase line: product, positive qty, unit price and sale price are required.';
    end if;
    v_amount := v_unit_price * v_qty;
    insert into public.stock_purchase_items (purchase_id, product_id, unit_price, qty, amount, sale_price)
    values (v_purchase_id, v_product_id, v_unit_price, v_qty, v_amount, v_sale_price);
    update public.products
      set sale_price = v_sale_price, updated_at = now()
      where id = v_product_id;
    v_subtotal := v_subtotal + v_amount;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'At least one purchase line is required.';
  end if;

  update public.stock_purchases set subtotal = v_subtotal where id = v_purchase_id;

  insert into public.audit_log (action, entity_type, entity_id, user_id, details)
  values ('stock_purchase_created', 'stock_purchase', v_purchase_id::text, auth.uid(),
    jsonb_build_object('supplier_id', p_supplier_id, 'invoice_grn_no', trim(p_invoice_grn_no), 'lines', v_count,
                       'subtotal', v_subtotal, 'payment_method', p_payment_method));

  return v_purchase_id;
end;
$$;

-- Old signature kept for the deployed app: always "cash".
create or replace function public.create_stock_purchase(
  p_supplier_id uuid, p_invoice_grn_no text, p_purchase_date date, p_notes text, p_items jsonb
) returns uuid
language sql
security definer
set search_path = public
as $$
  select public.create_stock_purchase(p_supplier_id, p_invoice_grn_no, p_purchase_date, p_notes, p_items, 'cash');
$$;

-- 2. Generic sync helper -----------------------------------------------------------
-- p_lines null (or all zero) means "this source should have no ledger effect".
create or replace function public.acct_sync_source(
  p_type text, p_id uuid, p_date date, p_memo text, p_lines jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sig text;
  v_active record;
  v_matched boolean := false;
  v_key text;
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtext('acct_sync:' || p_type || ':' || p_id::text));

  if p_lines is not null then
    select string_agg(x.a || ':' || x.d || ':' || x.c, '|' order by x.a, x.d, x.c) into v_sig
    from (
      select coalesce(nullif(l ->> 'account_id', '')::uuid, public.account_id(l ->> 'account'))::text as a,
             sum(round(coalesce((l ->> 'debit')::numeric, 0), 2)) as d,
             sum(round(coalesce((l ->> 'credit')::numeric, 0), 2)) as c
        from jsonb_array_elements(p_lines) l
       group by 1
      having sum(round(coalesce((l ->> 'debit')::numeric, 0), 2)) <> 0
          or sum(round(coalesce((l ->> 'credit')::numeric, 0), 2)) <> 0
    ) x;
  end if;

  for v_active in
    select e.id, e.entry_date,
           (select string_agg(y.a || ':' || y.d || ':' || y.c, '|' order by y.a, y.d, y.c)
              from (select jl.account_id::text as a, sum(jl.debit) as d, sum(jl.credit) as c
                      from public.journal_lines jl where jl.entry_id = e.id group by jl.account_id) y) as sig
      from public.journal_entries e
     where e.source_type = p_type and e.source_id = p_id and e.reverses_entry_id is null
       and not exists (select 1 from public.journal_entries r where r.reverses_entry_id = e.id)
     order by e.created_at, e.id
  loop
    if v_sig is not null and not v_matched and v_active.sig = v_sig and v_active.entry_date = p_date then
      v_matched := true;
    else
      perform public.post_journal_reversal(v_active.id, v_active.entry_date, 'Reversal: ' || p_memo);
    end if;
  end loop;

  if v_sig is not null and not v_matched then
    v_key := p_type || ':' || p_id::text;
    v_n := 1;
    while exists (select 1 from public.journal_entries where source_key = v_key) loop
      v_n := v_n + 1;
      v_key := p_type || ':' || p_id::text || ':v' || v_n;
    end loop;
    perform public.post_journal(p_date, p_memo, p_type, p_id, v_key, p_lines);
  end if;
end;
$$;

-- 3. Per-flow sync functions ---------------------------------------------------------
create or replace function public.acct_sync_payment(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.payments;
begin
  select * into r from public.payments where id = p_id;
  if not found then
    perform public.acct_sync_source('payment', p_id, current_date, 'Member payment removed', null);
    return;
  end if;
  perform public.acct_sync_source('payment', p_id,
    (coalesce(r.payment_date, r.created_at, now()) at time zone 'Asia/Colombo')::date,
    'Member payment (' || r.payment_method || ')',
    jsonb_build_array(
      jsonb_build_object('account_id', coalesce(public.payment_account(r.payment_method), public.account_id('cash')),
                         'debit', r.amount),
      jsonb_build_object('account', 'members_receivable', 'credit', r.amount)));
end; $$;

-- Weighted-average purchase unit price of a product up to a date (all purchases
-- when none are dated on or before it; 0 when it was never purchased).
create or replace function public.acct_unit_cost(p_product uuid, p_on date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (select sum(i.unit_price * i.qty) / nullif(sum(i.qty), 0)
       from public.stock_purchase_items i join public.stock_purchases p on p.id = i.purchase_id
      where i.product_id = p_product and p.purchase_date <= p_on),
    (select sum(i.unit_price * i.qty) / nullif(sum(i.qty), 0)
       from public.stock_purchase_items i where i.product_id = p_product),
    0);
$$;

create or replace function public.acct_sale_cogs(p_sale uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(i.qty * public.acct_unit_cost(i.product_id,
           (s.sold_at at time zone 'Asia/Colombo')::date)), 2), 0)
    from public.product_sales s join public.product_sale_items i on i.sale_id = s.id
   where s.id = p_sale;
$$;

create or replace function public.acct_sync_shop_sale(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.product_sales; v_cogs numeric;
begin
  select * into r from public.product_sales where id = p_id;
  if not found then
    perform public.acct_sync_source('shop_sale', p_id, current_date, 'Shop sale removed', null);
    return;
  end if;
  v_cogs := public.acct_sale_cogs(p_id);
  perform public.acct_sync_source('shop_sale', p_id,
    (r.sold_at at time zone 'Asia/Colombo')::date,
    'Shop sale ' || r.sale_number,
    jsonb_build_array(
      jsonb_build_object('account_id', coalesce(public.payment_account(r.payment_method), public.account_id('cash')),
                         'debit', r.total_due),
      jsonb_build_object('account', 'shop_income', 'credit', r.total_due),
      jsonb_build_object('account', 'cogs', 'debit', v_cogs),
      jsonb_build_object('account', 'inventory', 'credit', v_cogs)));
end; $$;

create or replace function public.acct_purchase_total(p_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(sum(i.amount), 0) from public.stock_purchase_items i where i.purchase_id = p.id),
    p.subtotal)
  from public.stock_purchases p where p.id = p_id;
$$;

create or replace function public.acct_sync_stock_purchase(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.stock_purchases; v_total numeric; v_cr jsonb;
begin
  select * into r from public.stock_purchases where id = p_id;
  if not found then
    perform public.acct_sync_source('stock_purchase', p_id, current_date, 'Stock purchase removed', null);
    return;
  end if;
  v_total := public.acct_purchase_total(p_id);
  if r.payment_method = 'credit' then
    v_cr := jsonb_build_object('account', 'accounts_payable', 'credit', v_total);
  else
    v_cr := jsonb_build_object('account_id', coalesce(public.payment_account(r.payment_method), public.account_id('cash')),
                               'credit', v_total);
  end if;
  perform public.acct_sync_source('stock_purchase', p_id, r.purchase_date,
    'Stock purchase ' || r.invoice_grn_no,
    jsonb_build_array(jsonb_build_object('account', 'inventory', 'debit', v_total), v_cr));
end; $$;

create or replace function public.acct_sync_trainer_payout(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.trainer_payouts;
begin
  select * into r from public.trainer_payouts where id = p_id;
  if not found then
    perform public.acct_sync_source('trainer_payout', p_id, current_date, 'Trainer payout removed', null);
    return;
  end if;
  perform public.acct_sync_source('trainer_payout', p_id, r.paid_at, 'Trainer payout',
    case when r.voided_at is not null then null else
      jsonb_build_array(
        jsonb_build_object('account', 'trainer_commission', 'debit', r.amount),
        jsonb_build_object('account_id', coalesce(public.payment_account(r.payment_method), public.account_id('cash')),
                           'credit', r.amount)) end);
end; $$;

-- 4. Trigger functions (never raise) ----------------------------------------------------
create or replace function public.trg_ledger_payments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.amount, new.payment_method, new.payment_date)
       is not distinct from (old.amount, old.payment_method, old.payment_date) then
    return null;
  end if;
  perform public.acct_sync_payment(coalesce(new.id, old.id));
  return null;
exception when others then
  raise warning 'ledger sync failed for payment %: %', coalesce(new.id, old.id), sqlerrm;
  return null;
end; $$;

create or replace function public.trg_ledger_trainer_payouts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.amount, new.payment_method, new.paid_at, new.voided_at)
       is not distinct from (old.amount, old.payment_method, old.paid_at, old.voided_at) then
    return null;
  end if;
  perform public.acct_sync_trainer_payout(coalesce(new.id, old.id));
  return null;
exception when others then
  raise warning 'ledger sync failed for trainer payout %: %', coalesce(new.id, old.id), sqlerrm;
  return null;
end; $$;

create or replace function public.trg_ledger_product_sales() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.acct_sync_shop_sale(coalesce(new.id, old.id));
  return null;
exception when others then
  raise warning 'ledger sync failed for shop sale %: %', coalesce(new.id, old.id), sqlerrm;
  return null;
end; $$;

create or replace function public.trg_ledger_product_sale_items() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.acct_sync_shop_sale(old.sale_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.acct_sync_shop_sale(new.sale_id); end if;
  return null;
exception when others then
  raise warning 'ledger sync failed for shop sale item: %', sqlerrm;
  return null;
end; $$;

create or replace function public.trg_ledger_stock_purchases() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.acct_sync_stock_purchase(coalesce(new.id, old.id));
  return null;
exception when others then
  raise warning 'ledger sync failed for stock purchase %: %', coalesce(new.id, old.id), sqlerrm;
  return null;
end; $$;

create or replace function public.trg_ledger_stock_purchase_items() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_sale uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.acct_sync_stock_purchase(old.purchase_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.acct_sync_stock_purchase(new.purchase_id); end if;
  -- Stock cost changed: refresh sales of the affected product (cost of goods).
  for v_sale in
    select distinct i.sale_id from public.product_sale_items i
     where i.product_id = coalesce(new.product_id, old.product_id)
  loop
    perform public.acct_sync_shop_sale(v_sale);
  end loop;
  return null;
exception when others then
  raise warning 'ledger sync failed for stock purchase item: %', sqlerrm;
  return null;
end; $$;

create or replace trigger trg_ledger_payments after insert or update or delete on public.payments
  for each row execute function public.trg_ledger_payments();

create or replace trigger trg_ledger_trainer_payouts after insert or update or delete on public.trainer_payouts
  for each row execute function public.trg_ledger_trainer_payouts();

do $$ begin
  create constraint trigger trg_ledger_product_sales after insert or update or delete on public.product_sales
    deferrable initially deferred for each row execute function public.trg_ledger_product_sales();
exception when duplicate_object then null; end $$;
do $$ begin
  create constraint trigger trg_ledger_product_sale_items after insert or update or delete on public.product_sale_items
    deferrable initially deferred for each row execute function public.trg_ledger_product_sale_items();
exception when duplicate_object then null; end $$;
do $$ begin
  create constraint trigger trg_ledger_stock_purchases after insert or update or delete on public.stock_purchases
    deferrable initially deferred for each row execute function public.trg_ledger_stock_purchases();
exception when duplicate_object then null; end $$;
do $$ begin
  create constraint trigger trg_ledger_stock_purchase_items after insert or update or delete on public.stock_purchase_items
    deferrable initially deferred for each row execute function public.trg_ledger_stock_purchase_items();
exception when duplicate_object then null; end $$;

-- 5. Backfill (idempotent; re-runnable; not callable from the API) -------------------------
create or replace function public.accounting_backfill_sources()
returns table (flow text, source_rows bigint, entries_posted bigint)
language plpgsql security definer set search_path = public as $$
declare
  v_before bigint; v_after bigint; v_rows bigint; r record;
begin
  select count(*) into v_before from public.journal_entries where source_type = 'payment';
  v_rows := 0; for r in select id from public.payments loop perform public.acct_sync_payment(r.id); v_rows := v_rows + 1; end loop;
  select count(*) into v_after from public.journal_entries where source_type = 'payment';
  flow := 'payments'; source_rows := v_rows; entries_posted := v_after - v_before; return next;

  select count(*) into v_before from public.journal_entries where source_type = 'shop_sale';
  v_rows := 0; for r in select id from public.product_sales loop perform public.acct_sync_shop_sale(r.id); v_rows := v_rows + 1; end loop;
  select count(*) into v_after from public.journal_entries where source_type = 'shop_sale';
  flow := 'shop_sales'; source_rows := v_rows; entries_posted := v_after - v_before; return next;

  select count(*) into v_before from public.journal_entries where source_type = 'stock_purchase';
  v_rows := 0; for r in select id from public.stock_purchases loop perform public.acct_sync_stock_purchase(r.id); v_rows := v_rows + 1; end loop;
  select count(*) into v_after from public.journal_entries where source_type = 'stock_purchase';
  flow := 'stock_purchases'; source_rows := v_rows; entries_posted := v_after - v_before; return next;

  select count(*) into v_before from public.journal_entries where source_type = 'trainer_payout';
  v_rows := 0; for r in select id from public.trainer_payouts loop perform public.acct_sync_trainer_payout(r.id); v_rows := v_rows + 1; end loop;
  select count(*) into v_after from public.journal_entries where source_type = 'trainer_payout';
  flow := 'trainer_payouts'; source_rows := v_rows; entries_posted := v_after - v_before; return next;
end; $$;

-- 6. Integrity check (admin only) ------------------------------------------------------------
-- Net ledger effect on one account of all entries for a source type, reversals included.
create or replace function public.acct_ledger_net(p_source_type text, p_account text, p_side text)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when p_side = 'credit' then l.credit - l.debit else l.debit - l.credit end), 0)
    from public.journal_lines l
    join public.journal_entries e on e.id = l.entry_id
   where l.account_id = public.account_id(p_account)
     and (e.source_type = p_source_type
          or exists (select 1 from public.journal_entries o
                      where o.id = e.reverses_entry_id and o.source_type = p_source_type));
$$;

create or replace function public.accounting_source_check()
returns table (flow text, source_total numeric, ledger_total numeric, difference numeric)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  select f.flow, round(f.s, 2), round(f.l, 2), round(f.s - f.l, 2) from (
    select 'member_payments -> members_receivable (credit)'::text as flow,
           (select coalesce(sum(amount), 0) from public.payments) as s,
           public.acct_ledger_net('payment', 'members_receivable', 'credit') as l
    union all
    select 'shop_sales -> shop_income (credit)',
           (select coalesce(sum(total_due), 0) from public.product_sales),
           public.acct_ledger_net('shop_sale', 'shop_income', 'credit')
    union all
    select 'shop_cogs -> cogs (debit)',
           (select coalesce(sum(public.acct_sale_cogs(id)), 0) from public.product_sales),
           public.acct_ledger_net('shop_sale', 'cogs', 'debit')
    union all
    select 'stock_purchases -> inventory (debit)',
           (select coalesce(sum(public.acct_purchase_total(id)), 0) from public.stock_purchases),
           public.acct_ledger_net('stock_purchase', 'inventory', 'debit')
    union all
    select 'stock_purchases_on_credit -> accounts_payable (credit)',
           (select coalesce(sum(public.acct_purchase_total(id)), 0) from public.stock_purchases where payment_method = 'credit'),
           public.acct_ledger_net('stock_purchase', 'accounts_payable', 'credit')
    union all
    select 'trainer_payouts (not voided) -> trainer_commission (debit)',
           (select coalesce(sum(amount), 0) from public.trainer_payouts where voided_at is null),
           public.acct_ledger_net('trainer_payout', 'trainer_commission', 'debit')
  ) f;
end; $$;

-- 7. Privileges -------------------------------------------------------------------------------
revoke all on function public.acct_sync_source(text, uuid, date, text, jsonb) from public, anon, authenticated;
revoke all on function public.acct_sync_payment(uuid) from public, anon, authenticated;
revoke all on function public.acct_sync_shop_sale(uuid) from public, anon, authenticated;
revoke all on function public.acct_sync_stock_purchase(uuid) from public, anon, authenticated;
revoke all on function public.acct_sync_trainer_payout(uuid) from public, anon, authenticated;
revoke all on function public.acct_unit_cost(uuid, date) from public, anon, authenticated;
revoke all on function public.acct_sale_cogs(uuid) from public, anon, authenticated;
revoke all on function public.acct_purchase_total(uuid) from public, anon, authenticated;
revoke all on function public.acct_ledger_net(text, text, text) from public, anon, authenticated;
revoke all on function public.trg_ledger_payments() from public, anon, authenticated;
revoke all on function public.trg_ledger_trainer_payouts() from public, anon, authenticated;
revoke all on function public.trg_ledger_product_sales() from public, anon, authenticated;
revoke all on function public.trg_ledger_product_sale_items() from public, anon, authenticated;
revoke all on function public.trg_ledger_stock_purchases() from public, anon, authenticated;
revoke all on function public.trg_ledger_stock_purchase_items() from public, anon, authenticated;
revoke all on function public.accounting_backfill_sources() from public, anon, authenticated;
revoke all on function public.accounting_source_check() from public, anon;
grant execute on function public.accounting_source_check() to authenticated;
revoke all on function public.create_stock_purchase(uuid, text, date, text, jsonb, text) from public, anon;
grant execute on function public.create_stock_purchase(uuid, text, date, text, jsonb, text) to authenticated;
