-- Credit stock purchases get a supplier bill automatically. The ledger credit to
-- accounts_payable already exists (acct_sync_stock_purchase); this only maintains the bill row.
-- The trigger never raises: a problem here must not block a stock purchase.

create or replace function public.bill_sync_stock_purchase(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.stock_purchases;
  v_total numeric;
  v_bill public.supplier_bills;
  v_paid numeric;
begin
  perform pg_advisory_xact_lock(hashtext('bill_sync:' || p_id::text));
  select * into r from public.stock_purchases where id = p_id;
  if found then
    v_total := public.acct_purchase_total(p_id);
  end if;
  select * into v_bill from public.supplier_bills
   where source_type = 'stock_purchase' and source_id = p_id and voided_at is null;

  if r.id is null or r.payment_method <> 'credit' or coalesce(v_total, 0) <= 0 then
    if v_bill.id is not null then
      if not public.bill_void_internal(v_bill.id, 'Source stock purchase is no longer on credit or was removed') then
        raise warning 'supplier bill % has payments but its stock purchase is no longer on credit', v_bill.bill_no;
      end if;
    end if;
    return;
  end if;

  if v_bill.id is null then
    perform public.bill_create_internal(r.supplier_id, r.purchase_date, null, 'stock_purchase', p_id, null,
                                        r.invoice_grn_no, 'Stock purchase ' || r.invoice_grn_no,
                                        v_total, null, r.created_by);
  else
    select coalesce(sum(amount), 0) into v_paid from public.supplier_bill_payments
     where bill_id = v_bill.id and voided_at is null;
    if v_total < v_paid then
      raise warning 'stock purchase % total is below payments already made on bill %', p_id, v_bill.bill_no;
      return;
    end if;
    update public.supplier_bills
       set amount = v_total, supplier_id = r.supplier_id, bill_date = r.purchase_date,
           reference = r.invoice_grn_no, description = 'Stock purchase ' || r.invoice_grn_no,
           due_date = case when due_date is not null and due_date < r.purchase_date then r.purchase_date else due_date end,
           updated_at = now()
     where id = v_bill.id;
  end if;
end;
$$;

create or replace function public.trg_bill_stock_purchases() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.bill_sync_stock_purchase(coalesce(new.id, old.id));
  return null;
exception when others then
  raise warning 'supplier bill sync failed for stock purchase %: %', coalesce(new.id, old.id), sqlerrm;
  return null;
end; $$;

do $$ begin
  create constraint trigger trg_bill_stock_purchases after insert or update or delete on public.stock_purchases
    deferrable initially deferred for each row execute function public.trg_bill_stock_purchases();
exception when duplicate_object then null; end $$;

-- Idempotent backfill; re-runnable; not callable from the API.
create or replace function public.bill_backfill_stock_purchases()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare r record; v_before integer; v_after integer;
begin
  select count(*) into v_before from public.supplier_bills where source_type = 'stock_purchase' and voided_at is null;
  for r in select id from public.stock_purchases where payment_method = 'credit' loop
    perform public.bill_sync_stock_purchase(r.id);
  end loop;
  select count(*) into v_after from public.supplier_bills where source_type = 'stock_purchase' and voided_at is null;
  return v_after - v_before;
end;
$$;

revoke all on function public.bill_sync_stock_purchase(uuid) from public, anon, authenticated;
revoke all on function public.trg_bill_stock_purchases() from public, anon, authenticated;
revoke all on function public.bill_backfill_stock_purchases() from public, anon, authenticated;

select public.bill_backfill_stock_purchases();
