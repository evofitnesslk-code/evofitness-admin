-- Assets: purchase on supplier credit (payment_source = 'payable') and edit asset.
-- register_asset gets a new overload (no defaults) with p_due_date; the old signature delegates.

create or replace function public.register_asset(
  p_name text,
  p_category_id uuid,
  p_cost numeric,
  p_purchase_date date,
  p_payment_source text,
  p_useful_life_months integer,
  p_residual_value numeric,
  p_quantity integer,
  p_description text,
  p_supplier_id uuid,
  p_invoice_grn_no text,
  p_serial_no text,
  p_location text,
  p_depreciation_start date,
  p_due_date date,
  p_request_key text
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
  if p_payment_source is null or p_payment_source not in ('cash', 'bank', 'other', 'opening', 'payable') then
    raise exception 'Choose how the asset was paid for.';
  end if;
  if p_payment_source = 'payable' then
    if p_supplier_id is null then raise exception 'Choose the supplier you owe for an asset bought on credit.'; end if;
    if p_due_date is not null and p_due_date < p_purchase_date then
      raise exception 'Due date cannot be before the purchase date.';
    end if;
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
  elsif p_payment_source = 'payable' then
    v_credit := jsonb_build_object('account', 'accounts_payable', 'credit', p_cost);
  else
    v_credit := jsonb_build_object('account_id', public.payment_account(p_payment_source), 'credit', p_cost);
  end if;

  perform public.post_journal(
    p_purchase_date,
    'Asset ' || v_code || ' - ' || btrim(p_name),
    'asset_purchase', v_id, 'asset_purchase:' || v_id,
    jsonb_build_array(jsonb_build_object('account', 'fixed_assets', 'debit', p_cost), v_credit));

  if p_payment_source = 'payable' then
    perform public.bill_create_internal(p_supplier_id, p_purchase_date, p_due_date, 'asset', v_id, null,
                                        p_invoice_grn_no, 'Asset ' || v_code || ' - ' || btrim(p_name),
                                        p_cost, null, auth.uid());
  end if;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('register_asset', 'asset', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('asset_code', v_code, 'cost', p_cost, 'payment_source', p_payment_source,
                             'purchase_date', p_purchase_date, 'useful_life_months', v_life));
  return v_id;
end; $$;

-- Old 15-argument signature (defaults kept): delegates, no due date.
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
returns uuid language sql security definer set search_path = public as $$
  select public.register_asset(p_name, p_category_id, p_cost, p_purchase_date, p_payment_source,
    p_useful_life_months, p_residual_value, p_quantity, p_description, p_supplier_id, p_invoice_grn_no,
    p_serial_no, p_location, p_depreciation_start, null::date, p_request_key);
$$;

-- Edit an asset. Descriptive fields are always editable. Cost, residual value, useful life
-- and depreciation start are locked once any depreciation has been posted (or it is disposed).
create or replace function public.update_asset(
  p_asset_id uuid,
  p_name text,
  p_category_id uuid,
  p_description text,
  p_supplier_id uuid,
  p_invoice_grn_no text,
  p_serial_no text,
  p_location text,
  p_cost numeric,
  p_residual_value numeric,
  p_useful_life_months integer,
  p_depreciation_start date
)
returns void language plpgsql security definer set search_path = public as $$
declare
  a public.assets;
  v_cat public.asset_categories;
  v_cost numeric;
  v_res numeric;
  v_fin_changed boolean;
  v_lines jsonb;
  v_bill public.supplier_bills;
  v_paid numeric;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into a from public.assets where id = p_asset_id for update;
  if a.id is null then raise exception 'Asset not found.'; end if;

  if p_name is null or btrim(p_name) = '' then raise exception 'Asset name is required.'; end if;
  select * into v_cat from public.asset_categories where id = p_category_id;
  if v_cat.id is null then raise exception 'Choose a valid category.'; end if;
  if not v_cat.is_active and p_category_id <> a.category_id then
    raise exception 'That category is archived.';
  end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'Supplier not found.';
  end if;
  if a.payment_source = 'payable' and p_supplier_id is null then
    raise exception 'This asset was bought on credit, so a supplier is required.';
  end if;

  v_cost := round(coalesce(p_cost, 0), 2);
  v_res := round(coalesce(p_residual_value, 0), 2);
  v_fin_changed := v_cost <> a.cost or v_res <> a.residual_value
                   or p_useful_life_months is distinct from a.useful_life_months
                   or p_depreciation_start is distinct from a.depreciation_start;

  if v_fin_changed then
    if a.status <> 'active' then
      raise exception 'A disposed asset cannot change its cost, residual value, life or depreciation start.';
    end if;
    if exists (select 1 from public.asset_depreciation where asset_id = a.id) then
      raise exception 'Depreciation has already been posted for this asset, so cost, residual value, useful life and depreciation start can no longer be changed.';
    end if;
    if v_cost <= 0 then raise exception 'Cost must be greater than zero.'; end if;
    if v_res < 0 or v_res >= v_cost then
      raise exception 'Residual value must be zero or more and less than the cost.';
    end if;
    if p_useful_life_months is null or p_useful_life_months <= 0 or p_useful_life_months > 1200 then
      raise exception 'Useful life must be between 1 and 1200 months.';
    end if;
    if p_depreciation_start is null or p_depreciation_start <> date_trunc('month', p_depreciation_start)::date then
      raise exception 'Depreciation must start on the first day of a month.';
    end if;
    if p_depreciation_start < date_trunc('month', a.purchase_date)::date then
      raise exception 'Depreciation cannot start before the purchase month.';
    end if;
  end if;

  -- Cost changed: reverse and repost the purchase entry (versioned key).
  if v_cost <> a.cost then
    if a.payment_source = 'opening' then
      v_lines := jsonb_build_array(
        jsonb_build_object('account', 'fixed_assets', 'debit', v_cost),
        jsonb_build_object('account', 'opening_equity', 'credit', v_cost));
    elsif a.payment_source = 'payable' then
      v_lines := jsonb_build_array(
        jsonb_build_object('account', 'fixed_assets', 'debit', v_cost),
        jsonb_build_object('account', 'accounts_payable', 'credit', v_cost));
    else
      v_lines := jsonb_build_array(
        jsonb_build_object('account', 'fixed_assets', 'debit', v_cost),
        jsonb_build_object('account_id', public.payment_account(a.payment_source), 'credit', v_cost));
    end if;
    perform public.acct_sync_source('asset_purchase', a.id, a.purchase_date,
      'Asset ' || a.asset_code || ' - ' || btrim(p_name), v_lines);
  end if;

  -- Keep the supplier bill of a credit purchase in step.
  if a.payment_source = 'payable' then
    select * into v_bill from public.supplier_bills
     where source_type = 'asset' and source_id = a.id and voided_at is null for update;
    if v_bill.id is not null then
      select coalesce(sum(amount), 0) into v_paid from public.supplier_bill_payments
       where bill_id = v_bill.id and voided_at is null;
      if v_cost < v_paid then
        raise exception 'The supplier bill % already has payments of LKR %, more than the new cost.', v_bill.bill_no, v_paid;
      end if;
      if p_supplier_id <> v_bill.supplier_id and v_paid > 0 then
        raise exception 'The supplier cannot be changed because bill % already has payments.', v_bill.bill_no;
      end if;
      update public.supplier_bills
         set amount = v_cost, supplier_id = p_supplier_id,
             reference = nullif(btrim(coalesce(p_invoice_grn_no, '')), ''),
             description = 'Asset ' || a.asset_code || ' - ' || btrim(p_name), updated_at = now()
       where id = v_bill.id;
    end if;
  end if;

  update public.assets
     set name = btrim(p_name), category_id = p_category_id,
         description = nullif(btrim(coalesce(p_description, '')), ''), supplier_id = p_supplier_id,
         invoice_grn_no = nullif(btrim(coalesce(p_invoice_grn_no, '')), ''),
         serial_no = nullif(btrim(coalesce(p_serial_no, '')), ''),
         location = nullif(btrim(coalesce(p_location, '')), ''),
         cost = case when v_fin_changed then v_cost else cost end,
         residual_value = case when v_fin_changed then v_res else residual_value end,
         useful_life_months = case when v_fin_changed then p_useful_life_months else useful_life_months end,
         depreciation_start = case when v_fin_changed then p_depreciation_start else depreciation_start end
   where id = a.id;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('update_asset', 'asset', a.id::text, auth.uid(), 'admin',
          jsonb_build_object('asset_code', a.asset_code,
            'from', jsonb_build_object('name', a.name, 'cost', a.cost, 'residual_value', a.residual_value,
                                       'useful_life_months', a.useful_life_months,
                                       'depreciation_start', a.depreciation_start,
                                       'supplier_id', a.supplier_id, 'category_id', a.category_id),
            'to', jsonb_build_object('name', btrim(p_name), 'cost', case when v_fin_changed then v_cost else a.cost end,
                                     'residual_value', case when v_fin_changed then v_res else a.residual_value end,
                                     'useful_life_months', case when v_fin_changed then p_useful_life_months else a.useful_life_months end,
                                     'depreciation_start', case when v_fin_changed then p_depreciation_start else a.depreciation_start end,
                                     'supplier_id', p_supplier_id, 'category_id', p_category_id)));
end; $$;

revoke all on function public.register_asset(text, uuid, numeric, date, text, integer, numeric, integer, text, uuid, text, text, text, date, date, text) from public, anon;
grant execute on function public.register_asset(text, uuid, numeric, date, text, integer, numeric, integer, text, uuid, text, text, text, date, date, text) to authenticated;
revoke all on function public.update_asset(uuid, text, uuid, text, uuid, text, text, text, numeric, numeric, integer, date) from public, anon;
grant execute on function public.update_asset(uuid, text, uuid, text, uuid, text, text, text, numeric, numeric, integer, date) to authenticated;
