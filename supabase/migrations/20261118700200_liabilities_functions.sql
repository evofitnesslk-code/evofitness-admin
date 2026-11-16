-- Liabilities: write functions for supplier bills and loans.
-- Admin only, SECURITY DEFINER, idempotent on request_key, audited, posted via post_journal().

-- ===================== Supplier bills ==========================================================

-- Manual bill: debit the chosen expense category's account, credit accounts_payable.
create or replace function public.create_supplier_bill(
  p_supplier_id uuid,
  p_category_id uuid,
  p_bill_date date,
  p_due_date date,
  p_reference text,
  p_description text,
  p_amount numeric,
  p_request_key text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_cat public.expense_categories;
  v_no text;
  v_sup text;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('bills:bill_no'));
  if p_request_key is not null then
    select id into v_id from public.supplier_bills where request_key = p_request_key;
    if v_id is not null then return v_id; end if;
  end if;

  select name into v_sup from public.suppliers where id = p_supplier_id;
  if v_sup is null then raise exception 'Choose a supplier.'; end if;
  select * into v_cat from public.expense_categories where id = p_category_id;
  if v_cat.id is null then raise exception 'Choose what the bill was for.'; end if;
  if not v_cat.is_active then raise exception 'Category "%" is archived.', v_cat.name; end if;
  if p_description is null or btrim(p_description) = '' then raise exception 'Description is required.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Amount must be greater than zero with at most 2 decimals.';
  end if;
  if p_bill_date is null then raise exception 'Bill date is required.'; end if;
  if p_bill_date > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Bill date cannot be in the future.';
  end if;
  if p_due_date is not null and p_due_date < p_bill_date then
    raise exception 'Due date cannot be before the bill date.';
  end if;

  v_id := public.bill_create_internal(p_supplier_id, p_bill_date, p_due_date, 'manual', null,
                                      p_category_id, p_reference, p_description, p_amount,
                                      p_request_key, auth.uid());
  select bill_no into v_no from public.supplier_bills where id = v_id;

  perform public.post_journal(
    p_bill_date,
    'Supplier bill ' || v_no || ' - ' || v_sup || ' - ' || btrim(p_description),
    'supplier_bill', v_id, 'supplier_bill:' || v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cat.account_id, 'debit', p_amount),
      jsonb_build_object('account', 'accounts_payable', 'credit', p_amount)));

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('create_supplier_bill', 'supplier_bill', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('bill_no', v_no, 'supplier_id', p_supplier_id, 'amount', p_amount,
                             'category', v_cat.name, 'bill_date', p_bill_date, 'due_date', p_due_date));
  return v_id;
end;
$$;

-- Change the due date / supplier invoice number of a bill.
create or replace function public.update_supplier_bill(
  p_bill_id uuid, p_due_date date, p_reference text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare b public.supplier_bills;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into b from public.supplier_bills where id = p_bill_id for update;
  if b.id is null then raise exception 'Bill not found.'; end if;
  if b.voided_at is not null then raise exception 'This bill has been voided.'; end if;
  if p_due_date is not null and p_due_date < b.bill_date then
    raise exception 'Due date cannot be before the bill date.';
  end if;
  update public.supplier_bills
     set due_date = p_due_date, reference = nullif(btrim(coalesce(p_reference, '')), ''), updated_at = now()
   where id = b.id;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('update_supplier_bill', 'supplier_bill', b.id::text, auth.uid(), 'admin',
          jsonb_build_object('bill_no', b.bill_no, 'due_date_from', b.due_date, 'due_date_to', p_due_date,
                             'reference_from', b.reference, 'reference_to', nullif(btrim(coalesce(p_reference, '')), '')));
end;
$$;

-- Pay (part of) a bill. Debit accounts_payable, credit the payment account.
create or replace function public.pay_supplier_bill(
  p_bill_id uuid,
  p_amount numeric,
  p_method text,
  p_paid_on date,
  p_notes text,
  p_request_key text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.supplier_bills;
  v_id uuid;
  v_paid numeric;
  v_acc uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into b from public.supplier_bills where id = p_bill_id for update;
  if b.id is null then raise exception 'Bill not found.'; end if;

  if p_request_key is not null then
    select id into v_id from public.supplier_bill_payments where request_key = p_request_key;
    if v_id is not null then return v_id; end if;
  end if;

  if b.voided_at is not null then raise exception 'This bill has been voided.'; end if;
  if p_method is null or p_method not in ('cash', 'bank') then
    raise exception 'Payment method must be cash or bank.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Amount must be greater than zero with at most 2 decimals.';
  end if;
  if p_paid_on is null then raise exception 'Payment date is required.'; end if;
  if p_paid_on > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Payment date cannot be in the future.';
  end if;
  if p_paid_on < b.bill_date then
    raise exception 'Payment date cannot be before the bill date.';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.supplier_bill_payments
   where bill_id = b.id and voided_at is null;
  if v_paid + p_amount > b.amount then
    raise exception 'Payment exceeds the balance of this bill (LKR % outstanding).', b.amount - v_paid;
  end if;

  insert into public.supplier_bill_payments (bill_id, amount, payment_method, paid_on, notes, request_key, recorded_by)
  values (b.id, p_amount, p_method, p_paid_on, nullif(btrim(coalesce(p_notes, '')), ''), p_request_key, auth.uid())
  returning id into v_id;

  v_acc := public.payment_account(p_method);
  perform public.post_journal(
    p_paid_on, 'Payment of bill ' || b.bill_no || ' (' || p_method || ')',
    'bill_payment', v_id, 'bill_payment:' || v_id,
    jsonb_build_array(
      jsonb_build_object('account', 'accounts_payable', 'debit', p_amount),
      jsonb_build_object('account_id', v_acc, 'credit', p_amount)));

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('pay_supplier_bill', 'supplier_bill_payment', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('bill_no', b.bill_no, 'amount', p_amount, 'method', p_method, 'paid_on', p_paid_on));
  return v_id;
end;
$$;

create or replace function public.void_supplier_bill_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill uuid;
  b public.supplier_bills;
  pay public.supplier_bill_payments;
  v_entry uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void a payment.';
  end if;
  select bill_id into v_bill from public.supplier_bill_payments where id = p_payment_id;
  if v_bill is null then raise exception 'Payment not found.'; end if;
  select * into b from public.supplier_bills where id = v_bill for update;
  select * into pay from public.supplier_bill_payments where id = p_payment_id for update;
  if pay.voided_at is not null then raise exception 'Payment is already voided.'; end if;

  update public.supplier_bill_payments
     set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
   where id = pay.id;

  select id into v_entry from public.journal_entries where source_key = 'bill_payment:' || pay.id;
  if v_entry is not null then
    perform public.post_journal_reversal(v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of payment of bill ' || b.bill_no || ' - ' || btrim(p_reason));
  end if;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_supplier_bill_payment', 'supplier_bill_payment', pay.id::text, auth.uid(), 'admin',
          jsonb_build_object('bill_no', b.bill_no, 'amount', pay.amount, 'reason', btrim(p_reason)));
end;
$$;

-- Only manual bills are voided here. Bills that came from an expense, an asset or a
-- stock purchase follow their source record.
create or replace function public.void_supplier_bill(p_bill_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.supplier_bills;
  v_entry uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void a bill.';
  end if;
  select * into b from public.supplier_bills where id = p_bill_id for update;
  if b.id is null then raise exception 'Bill not found.'; end if;
  if b.voided_at is not null then raise exception 'This bill is already voided.'; end if;
  if b.source_type <> 'manual' then
    raise exception 'Bill % came from %. Void or correct that record instead.', b.bill_no,
      case b.source_type when 'expense' then 'an expense' when 'asset' then 'an asset purchase'
                         else 'a stock purchase' end;
  end if;
  if not public.bill_void_internal(b.id, btrim(p_reason)) then
    raise exception 'Bill % has payments. Void its payments first.', b.bill_no;
  end if;

  select id into v_entry from public.journal_entries where source_key = 'supplier_bill:' || b.id;
  if v_entry is not null then
    perform public.post_journal_reversal(v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of bill ' || b.bill_no || ' - ' || btrim(p_reason));
  end if;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_supplier_bill', 'supplier_bill', b.id::text, auth.uid(), 'admin',
          jsonb_build_object('bill_no', b.bill_no, 'amount', b.amount, 'reason', btrim(p_reason)));
end;
$$;

-- ===================== Loans ===================================================================

create or replace function public.create_loan(
  p_lender text,
  p_description text,
  p_principal numeric,
  p_start_date date,
  p_interest_rate numeric,
  p_term_months integer,
  p_received_into text,
  p_request_key text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_next integer;
  v_no text;
  v_debit jsonb;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('loans:loan_no'));
  if p_request_key is not null then
    select id into v_id from public.loans where request_key = p_request_key;
    if v_id is not null then return v_id; end if;
  end if;

  if p_lender is null or btrim(p_lender) = '' then raise exception 'Lender is required.'; end if;
  if p_principal is null or p_principal <= 0 or p_principal <> round(p_principal, 2) then
    raise exception 'Principal must be greater than zero with at most 2 decimals.';
  end if;
  if p_start_date is null then raise exception 'Start date is required.'; end if;
  if p_start_date > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Start date cannot be in the future.';
  end if;
  if p_received_into is null or p_received_into not in ('cash', 'bank', 'opening') then
    raise exception 'Choose where the loan money was received.';
  end if;
  if p_interest_rate is not null and p_interest_rate < 0 then
    raise exception 'Interest rate cannot be negative.';
  end if;
  if p_term_months is not null and p_term_months <= 0 then
    raise exception 'Term must be at least 1 month.';
  end if;

  select coalesce(max(substring(loan_no from 3)::integer), 0) + 1 into v_next from public.loans;
  v_no := 'LN' || lpad(v_next::text, 4, '0');

  insert into public.loans (loan_no, lender, description, principal, start_date, interest_rate,
                            term_months, received_into, request_key, created_by)
  values (v_no, btrim(p_lender), nullif(btrim(coalesce(p_description, '')), ''), p_principal, p_start_date,
          p_interest_rate, p_term_months, p_received_into, p_request_key, auth.uid())
  returning id into v_id;

  if p_received_into = 'opening' then
    v_debit := jsonb_build_object('account', 'opening_equity', 'debit', p_principal);
  else
    v_debit := jsonb_build_object('account_id', public.payment_account(p_received_into), 'debit', p_principal);
  end if;
  perform public.post_journal(
    p_start_date, 'Loan ' || v_no || ' from ' || btrim(p_lender),
    'loan', v_id, 'loan:' || v_id,
    jsonb_build_array(v_debit, jsonb_build_object('account', 'loans_payable', 'credit', p_principal)));

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('create_loan', 'loan', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('loan_no', v_no, 'lender', btrim(p_lender), 'principal', p_principal,
                             'received_into', p_received_into, 'start_date', p_start_date));
  return v_id;
end;
$$;

create or replace function public.record_loan_repayment(
  p_loan_id uuid,
  p_paid_on date,
  p_principal numeric,
  p_interest numeric,
  p_method text,
  p_notes text,
  p_request_key text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.loans;
  v_id uuid;
  v_principal numeric := coalesce(p_principal, 0);
  v_interest numeric := coalesce(p_interest, 0);
  v_repaid numeric;
  v_outstanding numeric;
  v_lines jsonb;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into l from public.loans where id = p_loan_id for update;
  if l.id is null then raise exception 'Loan not found.'; end if;

  if p_request_key is not null then
    select id into v_id from public.loan_repayments where request_key = p_request_key;
    if v_id is not null then return v_id; end if;
  end if;

  if l.voided_at is not null then raise exception 'This loan has been voided.'; end if;
  if p_method is null or p_method not in ('cash', 'bank') then
    raise exception 'Payment method must be cash or bank.';
  end if;
  if v_principal < 0 or v_interest < 0
     or v_principal <> round(v_principal, 2) or v_interest <> round(v_interest, 2) then
    raise exception 'Amounts must be zero or more with at most 2 decimals.';
  end if;
  if v_principal + v_interest <= 0 then
    raise exception 'Enter a principal and/or interest amount.';
  end if;
  if p_paid_on is null then raise exception 'Payment date is required.'; end if;
  if p_paid_on > (now() at time zone 'Asia/Colombo')::date then
    raise exception 'Payment date cannot be in the future.';
  end if;
  if p_paid_on < l.start_date then
    raise exception 'Payment date cannot be before the loan start date.';
  end if;
  select coalesce(sum(principal_amount), 0) into v_repaid from public.loan_repayments
   where loan_id = l.id and voided_at is null;
  v_outstanding := l.principal - v_repaid;
  if v_principal > v_outstanding then
    raise exception 'Principal repaid cannot exceed the outstanding balance (LKR % outstanding).', v_outstanding;
  end if;

  insert into public.loan_repayments (loan_id, paid_on, principal_amount, interest_amount, payment_method,
                                      notes, request_key, recorded_by)
  values (l.id, p_paid_on, v_principal, v_interest, p_method, nullif(btrim(coalesce(p_notes, '')), ''),
          p_request_key, auth.uid())
  returning id into v_id;

  v_lines := jsonb_build_array(
    jsonb_build_object('account', 'loans_payable', 'debit', v_principal),
    jsonb_build_object('account', 'loan_interest', 'debit', v_interest),
    jsonb_build_object('account_id', public.payment_account(p_method), 'credit', v_principal + v_interest));
  perform public.post_journal(
    p_paid_on, 'Repayment of loan ' || l.loan_no || ' (' || p_method || ')',
    'loan_repayment', v_id, 'loan_repayment:' || v_id, v_lines);

  update public.loans
     set status = case when l.principal - (v_repaid + v_principal) <= 0 then 'settled' else 'active' end,
         updated_at = now()
   where id = l.id;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('record_loan_repayment', 'loan_repayment', v_id::text, auth.uid(), 'admin',
          jsonb_build_object('loan_no', l.loan_no, 'principal', v_principal, 'interest', v_interest,
                             'method', p_method, 'paid_on', p_paid_on));
  return v_id;
end;
$$;

create or replace function public.void_loan_repayment(p_repayment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan uuid;
  l public.loans;
  r public.loan_repayments;
  v_entry uuid;
  v_repaid numeric;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void a repayment.';
  end if;
  select loan_id into v_loan from public.loan_repayments where id = p_repayment_id;
  if v_loan is null then raise exception 'Repayment not found.'; end if;
  select * into l from public.loans where id = v_loan for update;
  select * into r from public.loan_repayments where id = p_repayment_id for update;
  if r.voided_at is not null then raise exception 'Repayment is already voided.'; end if;

  update public.loan_repayments
     set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
   where id = r.id;

  select id into v_entry from public.journal_entries where source_key = 'loan_repayment:' || r.id;
  if v_entry is not null then
    perform public.post_journal_reversal(v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of repayment of loan ' || l.loan_no || ' - ' || btrim(p_reason));
  end if;

  select coalesce(sum(principal_amount), 0) into v_repaid from public.loan_repayments
   where loan_id = l.id and voided_at is null;
  update public.loans
     set status = case when l.principal - v_repaid <= 0 then 'settled' else 'active' end, updated_at = now()
   where id = l.id;

  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_loan_repayment', 'loan_repayment', r.id::text, auth.uid(), 'admin',
          jsonb_build_object('loan_no', l.loan_no, 'principal', r.principal_amount,
                             'interest', r.interest_amount, 'reason', btrim(p_reason)));
end;
$$;

-- Void a loan entered by mistake (refused while it has live repayments).
create or replace function public.void_loan(p_loan_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.loans;
  v_entry uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required to void a loan.';
  end if;
  select * into l from public.loans where id = p_loan_id for update;
  if l.id is null then raise exception 'Loan not found.'; end if;
  if l.voided_at is not null then raise exception 'This loan is already voided.'; end if;
  if exists (select 1 from public.loan_repayments where loan_id = l.id and voided_at is null) then
    raise exception 'Loan % has repayments. Void its repayments first.', l.loan_no;
  end if;

  update public.loans
     set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason), updated_at = now()
   where id = l.id;
  select id into v_entry from public.journal_entries where source_key = 'loan:' || l.id;
  if v_entry is not null then
    perform public.post_journal_reversal(v_entry, (now() at time zone 'Asia/Colombo')::date,
      'Void of loan ' || l.loan_no || ' - ' || btrim(p_reason));
  end if;
  insert into public.audit_log (action, entity_type, entity_id, user_id, user_role, details)
  values ('void_loan', 'loan', l.id::text, auth.uid(), 'admin',
          jsonb_build_object('loan_no', l.loan_no, 'principal', l.principal, 'reason', btrim(p_reason)));
end;
$$;

-- ===================== Privileges ==============================================================
revoke all on function public.create_supplier_bill(uuid, uuid, date, date, text, text, numeric, text) from public, anon;
revoke all on function public.update_supplier_bill(uuid, date, text) from public, anon;
revoke all on function public.pay_supplier_bill(uuid, numeric, text, date, text, text) from public, anon;
revoke all on function public.void_supplier_bill_payment(uuid, text) from public, anon;
revoke all on function public.void_supplier_bill(uuid, text) from public, anon;
revoke all on function public.create_loan(text, text, numeric, date, numeric, integer, text, text) from public, anon;
revoke all on function public.record_loan_repayment(uuid, date, numeric, numeric, text, text, text) from public, anon;
revoke all on function public.void_loan_repayment(uuid, text) from public, anon;
revoke all on function public.void_loan(uuid, text) from public, anon;
grant execute on function public.create_supplier_bill(uuid, uuid, date, date, text, text, numeric, text) to authenticated;
grant execute on function public.update_supplier_bill(uuid, date, text) to authenticated;
grant execute on function public.pay_supplier_bill(uuid, numeric, text, date, text, text) to authenticated;
grant execute on function public.void_supplier_bill_payment(uuid, text) to authenticated;
grant execute on function public.void_supplier_bill(uuid, text) to authenticated;
grant execute on function public.create_loan(text, text, numeric, date, numeric, integer, text, text) to authenticated;
grant execute on function public.record_loan_repayment(uuid, date, numeric, numeric, text, text, text) to authenticated;
grant execute on function public.void_loan_repayment(uuid, text) to authenticated;
grant execute on function public.void_loan(uuid, text) to authenticated;
