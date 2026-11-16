-- Membership sales and cancellations post to the ledger.
--
-- Sale (membership_sale:<id>), dated on created_at in Sri Lanka time:
--   direct : Dr members_receivable total_due
--   vendor : Dr vendor_receivable (total - commission), Dr vendor_commission
--   Cr membership_income (net plan) and pt_income (net PT), where
--   net PT = round(trainer_fee * total_due / subtotal, 2); net plan = rest.
--
-- Cancellation (membership_cancel:<id>), dated on cancelled_at in Sri Lanka time:
--   direct : income is reduced by refund + unpaid balance
--            (unpaid = total_due - payments, floored at 0).
--            Dr income (split plan/PT in proportion to the sale),
--            Cr cash/bank (refund, per refund_method, default cash),
--            Cr members_receivable (unpaid balance).
--   vendor, NOT yet in a live payout: the vendor will never owe us for it, so
--            the sale is fully reversed (Dr income total_due, Cr vendor_receivable
--            net, Cr vendor_commission commission). Any refund_amount is ignored:
--            the member paid the vendor, not EVO.
--   vendor, already paid out: EVO records the refund as normal (Dr income,
--            Cr money account). Clawback from the vendor is expected via a negative
--            `adjustment` on a later payout.
-- Financial fields cannot change after insert (membership_financial_guard), so
-- no repost logic is needed. Deleting a membership reverses its entries.

create or replace function public.membership_net_pt(p_fee numeric, p_total numeric, p_subtotal numeric)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when coalesce(p_subtotal, 0) > 0 and coalesce(p_fee, 0) > 0
              then round(p_fee * p_total / p_subtotal, 2) else 0 end;
$$;

-- INTERNAL: post (idempotently) the sale entry of one membership.
create or replace function public.post_membership_sale(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.memberships%rowtype;
  v_pt numeric(14,2);
  v_plan numeric(14,2);
  v_debits jsonb;
begin
  select * into m from public.memberships where id = p_id;
  if not found or coalesce(m.total_due, 0) <= 0 then
    return null;
  end if;

  v_pt := public.membership_net_pt(m.trainer_fee, m.total_due, m.subtotal);
  v_plan := m.total_due - v_pt;

  if m.vendor_id is not null then
    v_debits := jsonb_build_array(
      jsonb_build_object('account', 'vendor_receivable', 'debit', coalesce(m.vendor_net_amount, m.total_due)),
      jsonb_build_object('account', 'vendor_commission', 'debit', coalesce(m.vendor_commission_amount, 0)));
  else
    v_debits := jsonb_build_array(
      jsonb_build_object('account', 'members_receivable', 'debit', m.total_due));
  end if;

  return public.post_journal(
    (m.created_at at time zone 'Asia/Colombo')::date,
    'Membership sale ' || m.invoice_number,
    'membership_sale', m.id, 'membership_sale:' || m.id,
    v_debits || jsonb_build_array(
      jsonb_build_object('account', 'membership_income', 'credit', v_plan),
      jsonb_build_object('account', 'pt_income', 'credit', v_pt)));
end;
$$;

-- INTERNAL: post (idempotently) the cancellation entry of one membership.
create or replace function public.post_membership_cancellation(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.memberships%rowtype;
  v_paid numeric(14,2);
  v_refund numeric(14,2);
  v_unpaid numeric(14,2);
  v_reduction numeric(14,2);
  v_pt_total numeric(14,2);
  v_pt numeric(14,2);
  v_plan numeric(14,2);
  v_in_payout boolean;
  v_credits jsonb := '[]'::jsonb;
begin
  select * into m from public.memberships where id = p_id;
  if not found or m.status <> 'cancelled' or coalesce(m.total_due, 0) <= 0 then
    return null;
  end if;

  v_pt_total := public.membership_net_pt(m.trainer_fee, m.total_due, m.subtotal);

  if m.vendor_id is not null then
    select exists (
      select 1 from public.vendor_payout_items i where i.membership_id = m.id and not i.voided
    ) into v_in_payout;

    if not v_in_payout then
      -- Reverse everything the vendor owed for this order.
      return public.post_journal(
        (coalesce(m.cancelled_at, now()) at time zone 'Asia/Colombo')::date,
        'Membership cancelled ' || m.invoice_number || ' (vendor order, not yet paid out)',
        'membership_cancel', m.id, 'membership_cancel:' || m.id,
        jsonb_build_array(
          jsonb_build_object('account', 'membership_income', 'debit', m.total_due - v_pt_total),
          jsonb_build_object('account', 'pt_income', 'debit', v_pt_total),
          jsonb_build_object('account', 'vendor_receivable', 'credit', coalesce(m.vendor_net_amount, m.total_due)),
          jsonb_build_object('account', 'vendor_commission', 'credit', coalesce(m.vendor_commission_amount, 0))));
    end if;
    v_paid := m.total_due;       -- already settled by the vendor
    v_unpaid := 0;
  else
    select coalesce(sum(amount), 0) into v_paid from public.payments where membership_id = m.id;
    v_unpaid := greatest(m.total_due - v_paid, 0);
  end if;

  v_refund := coalesce(m.refund_amount, 0);
  v_reduction := v_refund + v_unpaid;
  if v_reduction <= 0 then
    return null;
  end if;

  -- Proportional split of the income reduction between plan and PT.
  v_pt := round(v_reduction * v_pt_total / m.total_due, 2);
  v_plan := v_reduction - v_pt;

  if v_refund > 0 then
    v_credits := v_credits || jsonb_build_array(jsonb_build_object(
      'account_id', public.payment_account(coalesce(m.refund_method, 'cash')), 'credit', v_refund));
  end if;
  if v_unpaid > 0 then
    v_credits := v_credits || jsonb_build_array(jsonb_build_object('account', 'members_receivable', 'credit', v_unpaid));
  end if;

  return public.post_journal(
    (coalesce(m.cancelled_at, now()) at time zone 'Asia/Colombo')::date,
    'Membership cancelled ' || m.invoice_number,
    'membership_cancel', m.id, 'membership_cancel:' || m.id,
    jsonb_build_array(
      jsonb_build_object('account', 'membership_income', 'debit', v_plan),
      jsonb_build_object('account', 'pt_income', 'debit', v_pt)) || v_credits);
end;
$$;

-- Triggers must never block a real sale: failures are downgraded to a warning
-- and repaired by post_membership_ledger_backfill().
create or replace function public.membership_ledger_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    if tg_op = 'INSERT' then
      perform public.post_membership_sale(new.id);
    elsif tg_op = 'UPDATE' then
      if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
        perform public.post_membership_cancellation(new.id);
      end if;
    elsif tg_op = 'DELETE' then
      perform public.post_journal_reversal(e.id, current_date, 'Membership ' || old.invoice_number || ' deleted')
        from public.journal_entries e
       where e.source_key in ('membership_cancel:' || old.id, 'membership_sale:' || old.id)
         and e.reverses_entry_id is null;
    end if;
  exception when others then
    raise warning 'membership ledger posting failed for %: %', coalesce(new.id, old.id), sqlerrm;
  end;
  return null;
end;
$$;

create trigger trg_membership_ledger_insert
  after insert on public.memberships
  for each row execute function public.membership_ledger_trigger();
create trigger trg_membership_ledger_cancel
  after update of status on public.memberships
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function public.membership_ledger_trigger();
create trigger trg_membership_ledger_delete
  after delete on public.memberships
  for each row execute function public.membership_ledger_trigger();

-- Idempotent backfill / repair: posts any missing sale and cancellation entries.
create or replace function public.post_membership_ledger_backfill()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_sales int := 0;
  v_cancels int := 0;
begin
  for r in select id from public.memberships order by created_at loop
    if not exists (select 1 from public.journal_entries where source_key = 'membership_sale:' || r.id)
       and public.post_membership_sale(r.id) is not null then
      v_sales := v_sales + 1;
    end if;
  end loop;
  for r in select id from public.memberships where status = 'cancelled' order by cancelled_at loop
    if not exists (select 1 from public.journal_entries where source_key = 'membership_cancel:' || r.id)
       and public.post_membership_cancellation(r.id) is not null then
      v_cancels := v_cancels + 1;
    end if;
  end loop;
  return jsonb_build_object('sales_posted', v_sales, 'cancellations_posted', v_cancels);
end;
$$;

revoke all on function public.post_membership_sale(uuid) from public, anon, authenticated;
revoke all on function public.post_membership_cancellation(uuid) from public, anon, authenticated;
revoke all on function public.membership_ledger_trigger() from public, anon, authenticated;
revoke all on function public.post_membership_ledger_backfill() from public, anon, authenticated;
