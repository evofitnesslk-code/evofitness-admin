-- Vendor payouts, vendor reporting functions, and vendor-aware payment objects.

create index if not exists vendor_payout_items_membership_idx on public.vendor_payout_items (membership_id);

-- 1. Record a payout ---------------------------------------------------------------
create or replace function public.record_vendor_payout(
  p_vendor_id uuid,
  p_payout_date date,
  p_period_from date,
  p_period_to date,
  p_membership_ids uuid[],
  p_amount_received numeric,
  p_method text,
  p_adjustment numeric default 0,
  p_notes text default null,
  p_request_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.vendor_payouts%rowtype;
  v_ids uuid[];
  v_count int;
  v_total numeric(14,2);
  v_adj numeric(14,2) := round(coalesce(p_adjustment, 0), 2);
  v_received numeric(14,2);
  v_payout public.vendor_payouts%rowtype;
  v_entry uuid;
  v_lines jsonb;
  v_vendor_name text;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_request_key is not null then
    select * into v_existing from public.vendor_payouts where request_key = p_request_key;
    if found then
      return jsonb_build_object('payout_id', v_existing.id, 'payout_no', v_existing.payout_no, 'duplicate', true);
    end if;
  end if;

  select name into v_vendor_name from public.vendors where id = p_vendor_id;
  if v_vendor_name is null then raise exception 'Vendor not found.'; end if;
  if p_payout_date is null or p_payout_date > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Payout date is required and cannot be in the future.';
  end if;
  if p_period_from is not null and p_period_to is not null and p_period_to < p_period_from then
    raise exception 'Period end cannot be before period start.';
  end if;
  if p_method is null or p_method not in ('cash', 'bank') then
    raise exception 'Payout method must be cash or bank.';
  end if;
  if p_amount_received is null or p_amount_received < 0 or p_amount_received <> round(p_amount_received, 2) then
    raise exception 'Amount received must be zero or more with at most 2 decimals.';
  end if;
  v_received := p_amount_received;
  if v_adj <> coalesce(p_adjustment, 0) then
    raise exception 'Adjustment can have at most 2 decimals.';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_membership_ids, '{}')) x;
  if cardinality(v_ids) = 0 then
    raise exception 'Select at least one order for the payout.';
  end if;

  -- Lock the orders, then validate them.
  perform 1 from public.memberships where id = any(v_ids) order by id for update;
  select count(*), coalesce(sum(m.vendor_net_amount), 0) into v_count, v_total
    from public.memberships m
   where m.id = any(v_ids) and m.vendor_id = p_vendor_id and m.status <> 'cancelled';
  if v_count <> cardinality(v_ids) then
    raise exception 'Some selected orders do not belong to this vendor or are cancelled.';
  end if;
  if exists (select 1 from public.vendor_payout_items i where i.membership_id = any(v_ids) and not i.voided) then
    raise exception 'Some selected orders are already included in another payout.';
  end if;

  if v_received + v_adj <> v_total then
    raise exception 'Amount received (%) plus adjustment (%) must equal the orders total (%).', v_received, v_adj, v_total;
  end if;
  if v_adj <> 0 and nullif(btrim(p_notes), '') is null then
    raise exception 'A note is required when the payout has an adjustment.';
  end if;

  insert into public.vendor_payouts (vendor_id, payout_date, period_from, period_to, amount_received,
                                     payment_method, adjustment, notes, request_key, recorded_by)
  values (p_vendor_id, p_payout_date, p_period_from, p_period_to, v_received, p_method, v_adj,
          nullif(btrim(p_notes), ''), p_request_key, auth.uid())
  returning * into v_payout;

  insert into public.vendor_payout_items (payout_id, membership_id, amount)
  select v_payout.id, m.id, m.vendor_net_amount from public.memberships m where m.id = any(v_ids);

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', public.payment_account(p_method), 'debit', v_received),
    jsonb_build_object('account', 'vendor_commission', 'debit', greatest(v_adj, 0), 'description', 'Extra fees deducted by vendor'),
    jsonb_build_object('account', 'vendor_commission', 'credit', greatest(-v_adj, 0), 'description', 'Extra paid by vendor'),
    jsonb_build_object('account', 'vendor_receivable', 'credit', v_total));

  v_entry := public.post_journal(p_payout_date,
    'Vendor payout ' || v_payout.payout_no || ' - ' || v_vendor_name,
    'vendor_payout', v_payout.id, 'vendor_payout:' || v_payout.id, v_lines);

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('record_vendor_payout', 'vendor_payouts', v_payout.id::text, auth.uid(), 'admin',
          jsonb_build_object('payout_no', v_payout.payout_no, 'vendor_id', p_vendor_id, 'orders', v_count,
                             'amount_received', v_received, 'adjustment', v_adj, 'items_total', v_total));

  return jsonb_build_object('payout_id', v_payout.id, 'payout_no', v_payout.payout_no, 'duplicate', false,
                            'journal_entry_id', v_entry);
end;
$$;

-- 2. Void a payout -------------------------------------------------------------------
-- Blocked when an order in the payout was cancelled afterwards: restoring the
-- receivable for a cancelled order would be wrong; record an adjustment instead.
create or replace function public.void_vendor_payout(p_payout_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_p public.vendor_payouts%rowtype;
  v_entry uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void a payout.';
  end if;
  select * into v_p from public.vendor_payouts where id = p_payout_id for update;
  if not found then raise exception 'Payout not found.'; end if;
  if v_p.voided_at is not null then
    return jsonb_build_object('payout_id', v_p.id, 'duplicate', true);
  end if;
  if exists (
    select 1 from public.vendor_payout_items i join public.memberships m on m.id = i.membership_id
     where i.payout_id = p_payout_id and m.status = 'cancelled'
  ) then
    raise exception 'An order in this payout has been cancelled since. Voiding is not possible; record the difference as an adjustment on a later payout.';
  end if;

  select id into v_entry from public.journal_entries where source_key = 'vendor_payout:' || p_payout_id;
  if v_entry is not null then
    perform public.post_journal_reversal(v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of vendor payout ' || v_p.payout_no);
  end if;

  update public.vendor_payouts set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
   where id = p_payout_id;
  update public.vendor_payout_items set voided = true where payout_id = p_payout_id;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_vendor_payout', 'vendor_payouts', p_payout_id::text, auth.uid(), 'admin',
          jsonb_build_object('payout_no', v_p.payout_no, 'reason', btrim(p_reason)));

  return jsonb_build_object('payout_id', v_p.id, 'duplicate', false);
end;
$$;

-- 3. Reporting ------------------------------------------------------------------------
-- Effective orders exclude cancelled ones that never reached a live payout (their
-- receivable was reversed on cancellation).
create or replace function public.vendor_balances()
returns table (vendor_id uuid, vendor_name text, commission_rate numeric, is_active boolean,
               orders integer, sold numeric, commission numeric, net_owed numeric,
               paid_out numeric, outstanding numeric)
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
  select v.id, v.name, v.commission_rate, v.is_active,
         count(m.id)::int,
         coalesce(sum(m.total_due), 0),
         coalesce(sum(m.vendor_commission_amount), 0),
         coalesce(sum(m.vendor_net_amount), 0),
         coalesce(sum(case when pi.membership_id is not null then m.vendor_net_amount else 0 end), 0),
         coalesce(sum(case when pi.membership_id is null then m.vendor_net_amount else 0 end), 0)
    from public.vendors v
    left join public.memberships m on m.vendor_id = v.id
         and (m.status <> 'cancelled'
              or exists (select 1 from public.vendor_payout_items x where x.membership_id = m.id and not x.voided))
    left join public.vendor_payout_items pi on pi.membership_id = m.id and not pi.voided
   group by v.id, v.name, v.commission_rate, v.is_active
   order by v.name;
end;
$$;

create or replace function public.vendor_orders(p_vendor_id uuid)
returns table (membership_id uuid, invoice_number text, member_name text, plan_name text,
               sale_date date, start_date date, status text, total_due numeric,
               commission_rate numeric, commission numeric, net_amount numeric,
               payout_id uuid, payout_no text, payout_date date)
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
  select m.id, m.invoice_number::text, mem.full_name, pl.name,
         (m.created_at at time zone 'Asia/Colombo')::date, m.start_date, m.status,
         m.total_due, m.vendor_commission_rate, m.vendor_commission_amount, m.vendor_net_amount,
         p.id, p.payout_no, p.payout_date
    from public.memberships m
    join public.members mem on mem.id = m.member_id
    join public.membership_plans pl on pl.id = m.plan_id
    left join public.vendor_payout_items pi on pi.membership_id = m.id and not pi.voided
    left join public.vendor_payouts p on p.id = pi.payout_id
   where m.vendor_id = p_vendor_id
   order by m.created_at desc;
end;
$$;

-- Payout status per membership, admin only (empty for staff).
create or replace function public.membership_vendor_payout_status(p_membership_ids uuid[])
returns table (membership_id uuid, payout_id uuid, payout_no text, payout_date date)
language sql
stable
security definer
set search_path = public
as $$
  select pi.membership_id, p.id, p.payout_no, p.payout_date
    from public.vendor_payout_items pi
    join public.vendor_payouts p on p.id = pi.payout_id
   where public.is_admin() and not pi.voided and pi.membership_id = any(p_membership_ids);
$$;

-- 4. Vendor orders are settled by the vendor -----------------------------------------
create or replace function public.record_membership_payment(
  p_membership_id uuid, p_amount numeric, p_method text, p_notes text default null,
  p_request_key text default null, p_balance_due_date date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text; v_m public.memberships%rowtype; v_paid numeric; v_balance_before numeric;
  v_balance_after numeric; v_id uuid;
  v_today date := (now() at time zone 'Asia/Colombo')::date;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if auth.uid() is null or v_role is null then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Payment amount must be greater than zero with at most 2 decimals.'; end if;
  if p_method is null or p_method not in ('cash', 'card', 'bank') then
    raise exception 'Payment method must be cash, card or bank.'; end if;
  if p_balance_due_date is not null and p_balance_due_date < v_today then
    raise exception 'Promised-by date cannot be in the past.'; end if;
  select * into v_m from public.memberships where id = p_membership_id for update;
  if not found then raise exception 'Membership not found.'; end if;
  if p_request_key is not null then
    select id into v_id from public.payments where request_key = p_request_key;
    if v_id is not null then
      select coalesce(sum(amount), 0) into v_paid from public.payments where membership_id = p_membership_id;
      return jsonb_build_object('payment_id', v_id, 'duplicate', true, 'paid', v_paid, 'balance', greatest(v_m.total_due - v_paid, 0));
    end if;
  end if;
  if v_m.status = 'cancelled' then raise exception 'Cannot record payments against a cancelled membership.'; end if;
  if v_m.vendor_id is not null then
    raise exception 'This membership was sold through a vendor app and is settled by the vendor. Payments cannot be recorded against it.';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where membership_id = p_membership_id;
  v_balance_before := v_m.total_due - v_paid;
  if v_balance_before <= 0 then raise exception 'This membership is already paid in full.'; end if;
  if p_amount > v_balance_before then
    raise exception 'Payment of % exceeds the outstanding balance of %.', p_amount, v_balance_before; end if;
  insert into public.payments (membership_id, amount, payment_method, notes, recorded_by, request_key)
  values (p_membership_id, p_amount, p_method, nullif(btrim(p_notes), ''), auth.uid(), p_request_key)
  returning id into v_id;
  v_balance_after := v_balance_before - p_amount;
  if v_balance_after <= 0 then
    update public.memberships set balance_due_date = null where id = p_membership_id and balance_due_date is not null;
  elsif p_balance_due_date is not null then
    update public.memberships set balance_due_date = p_balance_due_date where id = p_membership_id;
  end if;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('record_payment', 'payments', v_id::text, auth.uid(), v_role,
    jsonb_build_object('membership_id', p_membership_id, 'invoice_number', v_m.invoice_number, 'amount', p_amount,
      'payment_method', p_method, 'balance_before', v_balance_before, 'balance_after', v_balance_after,
      'balance_due_date', p_balance_due_date));
  return jsonb_build_object('payment_id', v_id, 'duplicate', false, 'paid', v_paid + p_amount, 'balance', v_balance_after);
end; $$;

-- Pending balances: vendor orders read as paid (via the vendor). Same columns,
-- one appended (vendor_id).
create or replace view public.v_pending_payments as
 WITH pay AS (
         SELECT payments.membership_id,
            sum(payments.amount) AS paid,
            max(payments.payment_date) AS last_payment_at
           FROM payments
          GROUP BY payments.membership_id
        )
 SELECT m.id AS membership_id,
    m.invoice_number,
    m.member_id,
    mem.full_name AS member_name,
    mem.phone AS member_phone,
    mem.email AS member_email,
    pl.name AS plan_name,
    m.start_date,
    m.status AS membership_status,
    m.total_due,
    CASE WHEN m.vendor_id IS NOT NULL THEN m.total_due ELSE COALESCE(pay.paid, (0)::numeric) END AS paid,
        CASE
            WHEN (m.status = 'cancelled'::text) THEN (0)::numeric
            WHEN m.vendor_id IS NOT NULL THEN (0)::numeric
            ELSE GREATEST((m.total_due - COALESCE(pay.paid, (0)::numeric)), (0)::numeric)
        END AS balance,
    pay.last_payment_at,
    m.balance_due_date,
        CASE
            WHEN (m.status = 'cancelled'::text) THEN 'cancelled'::text
            WHEN m.vendor_id IS NOT NULL THEN 'paid'::text
            WHEN ((m.total_due - COALESCE(pay.paid, (0)::numeric)) <= (0)::numeric) THEN 'paid'::text
            WHEN (COALESCE(pay.paid, (0)::numeric) = (0)::numeric) THEN 'unpaid'::text
            ELSE 'partial'::text
        END AS payment_status,
    ((m.vendor_id IS NULL) AND (m.status <> 'cancelled'::text) AND ((m.total_due - COALESCE(pay.paid, (0)::numeric)) > (0)::numeric) AND (m.balance_due_date IS NOT NULL) AND (m.balance_due_date < ((now() AT TIME ZONE 'Asia/Colombo'::text))::date)) AS is_overdue,
    (((now() AT TIME ZONE 'Asia/Colombo'::text))::date - COALESCE(((pay.last_payment_at AT TIME ZONE 'Asia/Colombo'::text))::date, m.start_date)) AS days_since_activity,
    (((now() AT TIME ZONE 'Asia/Colombo'::text))::date - m.start_date) AS days_since_start,
    m.vendor_id
   FROM (((memberships m
     JOIN members mem ON ((mem.id = m.member_id)))
     JOIN membership_plans pl ON ((pl.id = m.plan_id)))
     LEFT JOIN pay ON ((pay.membership_id = m.id)));

-- Trainer commission: vendor orders count as fully collected. Same columns.
create or replace view public.v_trainer_commission_lines as
 SELECT m.id AS membership_id,
    m.invoice_number,
    m.trainer_id,
    m.member_id,
    m.plan_id,
    m.start_date,
    m.status,
    m.trainer_fee,
    m.subtotal,
    m.discount_amount,
    m.total_due,
    COALESCE(m.refund_amount, (0)::numeric) AS refund_amount,
    COALESCE(m.trainer_commission_rate, (0)::numeric) AS rate,
    c.paid_gross,
    c.net_pt_fee,
    c.collected_net,
    round((c.net_pt_fee * c.ratio), 2) AS pt_collected,
    round((((c.net_pt_fee * c.ratio) * COALESCE(m.trainer_commission_rate, (0)::numeric)) / (100)::numeric), 2) AS commission_earned,
    round(((c.net_pt_fee * COALESCE(m.trainer_commission_rate, (0)::numeric)) / (100)::numeric), 2) AS commission_potential
   FROM ((memberships m
     LEFT JOIN ( SELECT payments.membership_id,
            sum(payments.amount) AS paid
           FROM payments
          GROUP BY payments.membership_id) pay ON ((pay.membership_id = m.id)))
     CROSS JOIN LATERAL ( SELECT g.paid_gross,
                CASE
                    WHEN (m.subtotal > (0)::numeric) THEN round(((COALESCE(m.trainer_fee, (0)::numeric) * m.total_due) / m.subtotal), 2)
                    ELSE (0)::numeric
                END AS net_pt_fee,
            LEAST(GREATEST((g.paid_gross - COALESCE(m.refund_amount, (0)::numeric)), (0)::numeric), m.total_due) AS collected_net,
                CASE
                    WHEN (m.total_due > (0)::numeric) THEN (LEAST(GREATEST((g.paid_gross - COALESCE(m.refund_amount, (0)::numeric)), (0)::numeric), m.total_due) / m.total_due)
                    ELSE (0)::numeric
                END AS ratio
           FROM ( SELECT CASE WHEN m.vendor_id IS NOT NULL THEN m.total_due ELSE COALESCE(pay.paid, (0)::numeric) END AS paid_gross) g) c)
  WHERE (m.trainer_id IS NOT NULL);

-- Membership status summary: vendor orders count as paid.
create or replace view public.v_membership_status_summary as
 SELECT m.status,
    count(m.id) AS total_memberships,
    COALESCE(sum(m.total_due), (0)::numeric) AS total_value,
    COALESCE(sum(x.paid), (0)::numeric) AS total_paid,
    COALESCE(sum((m.total_due - x.paid)), (0)::numeric) AS total_outstanding
   FROM memberships m
   CROSS JOIN LATERAL ( SELECT CASE WHEN m.vendor_id IS NOT NULL THEN m.total_due ELSE
        ( SELECT COALESCE(sum(p.amount), (0)::numeric) FROM payments p WHERE (p.membership_id = m.id)) END AS paid) x
  GROUP BY m.status;

-- 5. Grants -----------------------------------------------------------------------------
revoke all on function public.record_vendor_payout(uuid, date, date, date, uuid[], numeric, text, numeric, text, text) from public, anon;
revoke all on function public.void_vendor_payout(uuid, text) from public, anon;
revoke all on function public.vendor_balances() from public, anon;
revoke all on function public.vendor_orders(uuid) from public, anon;
revoke all on function public.membership_vendor_payout_status(uuid[]) from public, anon;
grant execute on function public.record_vendor_payout(uuid, date, date, date, uuid[], numeric, text, numeric, text, text) to authenticated;
grant execute on function public.void_vendor_payout(uuid, text) to authenticated;
grant execute on function public.vendor_balances() to authenticated;
grant execute on function public.vendor_orders(uuid) to authenticated;
grant execute on function public.membership_vendor_payout_status(uuid[]) to authenticated;
