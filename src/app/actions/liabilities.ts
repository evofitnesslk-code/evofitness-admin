'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { isAdminRole } from '@/lib/roles';
import type {
  ActionResult,
  BillPayment,
  CreateBillInput,
  CreateLoanInput,
  LiabilityOption,
  Loan,
  LoanRepayment,
  PayBillInput,
  RepaymentInput,
  SupplierBill,
} from '@/types/liabilities';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_ADMIN = 'Only administrators can manage liabilities.';

function toNum<T extends object>(row: T, keys: string[]): T {
  const out = { ...row } as Record<string, unknown>;
  for (const k of keys) if (out[k] !== null && out[k] !== undefined) out[k] = Number(out[k]);
  return out as T;
}

function friendly(message: string): string {
  if (/not authorized/i.test(message)) return NOT_ADMIN;
  return message;
}

async function requireAdmin() {
  const { profile } = await getCurrentUserProfile();
  return isAdminRole(profile?.role);
}

function validMoney(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && Math.round(n * 100) / 100 === n;
}

// ---------------------------------------------------------------- reads

export async function getSupplierBills(): Promise<ActionResult<SupplierBill[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('v_supplier_bills')
    .select('*')
    .order('bill_date', { ascending: false })
    .order('bill_no', { ascending: false })
    .limit(5000);
  if (error) return { error: 'Could not load supplier bills. Please try again.' };
  return {
    data: ((data ?? []) as SupplierBill[]).map((r) => toNum(r, ['amount', 'paid', 'balance', 'days_overdue'])),
  };
}

export async function getBillPayments(billId: string): Promise<ActionResult<BillPayment[]>> {
  if (!UUID.test(billId)) return { error: 'Invalid bill.' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('supplier_bill_payments')
    .select('id, bill_id, amount, payment_method, paid_on, notes, voided_at, void_reason, created_at')
    .eq('bill_id', billId)
    .order('paid_on', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) return { error: 'Could not load payments.' };
  return { data: ((data ?? []) as BillPayment[]).map((r) => toNum(r, ['amount'])) };
}

export async function getLoans(): Promise<ActionResult<Loan[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('v_loans')
    .select('*')
    .order('start_date', { ascending: false })
    .order('loan_no', { ascending: false })
    .limit(2000);
  if (error) return { error: 'Could not load loans. Please try again.' };
  return {
    data: ((data ?? []) as Loan[]).map((r) =>
      toNum(r, ['principal', 'principal_repaid', 'interest_paid', 'outstanding', 'interest_rate', 'term_months'])
    ),
  };
}

export async function getLoanRepayments(loanId: string): Promise<ActionResult<LoanRepayment[]>> {
  if (!UUID.test(loanId)) return { error: 'Invalid loan.' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('loan_repayments')
    .select('id, loan_id, paid_on, principal_amount, interest_amount, payment_method, notes, voided_at, void_reason, created_at')
    .eq('loan_id', loanId)
    .order('paid_on', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) return { error: 'Could not load repayments.' };
  return { data: ((data ?? []) as LoanRepayment[]).map((r) => toNum(r, ['principal_amount', 'interest_amount'])) };
}

export async function getLiabilityLookups(): Promise<{
  suppliers: LiabilityOption[];
  categories: LiabilityOption[];
}> {
  const supabase = await createClient();
  const [s, c] = await Promise.all([
    supabase.from('suppliers').select('id, name').eq('is_active', true).order('name'),
    supabase.from('expense_categories').select('id, name').eq('is_active', true).order('name'),
  ]);
  return {
    suppliers: (s.data ?? []) as LiabilityOption[],
    categories: (c.data ?? []) as LiabilityOption[],
  };
}

// ---------------------------------------------------------------- bill writes

export async function createSupplierBill(input: CreateBillInput): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(input.supplier_id)) return { error: 'Choose a supplier.' };
  if (!UUID.test(input.category_id)) return { error: 'Choose what the bill was for.' };
  if (!DATE.test(input.bill_date)) return { error: 'Enter the bill date.' };
  if (input.due_date && !DATE.test(input.due_date)) return { error: 'Enter a valid due date.' };
  if (input.due_date && input.due_date < input.bill_date) return { error: 'Due date cannot be before the bill date.' };
  if (!input.description.trim()) return { error: 'Enter a description.' };
  if (!validMoney(input.amount) || input.amount <= 0) return { error: 'Amount must be greater than zero (up to 2 decimals).' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_supplier_bill', {
    p_supplier_id: input.supplier_id,
    p_category_id: input.category_id,
    p_bill_date: input.bill_date,
    p_due_date: input.due_date || null,
    p_reference: input.reference.trim() || null,
    p_description: input.description,
    p_amount: input.amount,
    p_request_key: input.request_key,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: data as string };
}

export async function updateSupplierBill(
  billId: string,
  dueDate: string,
  reference: string
): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(billId)) return { error: 'Invalid bill.' };
  if (dueDate && !DATE.test(dueDate)) return { error: 'Enter a valid due date.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('update_supplier_bill', {
    p_bill_id: billId,
    p_due_date: dueDate || null,
    p_reference: reference.trim() || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: null };
}

export async function paySupplierBill(input: PayBillInput): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(input.bill_id)) return { error: 'Invalid bill.' };
  if (!validMoney(input.amount) || input.amount <= 0) return { error: 'Amount must be greater than zero (up to 2 decimals).' };
  if (input.method !== 'cash' && input.method !== 'bank') return { error: 'Choose cash or bank.' };
  if (!DATE.test(input.paid_on)) return { error: 'Enter the payment date.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('pay_supplier_bill', {
    p_bill_id: input.bill_id,
    p_amount: input.amount,
    p_method: input.method,
    p_paid_on: input.paid_on,
    p_notes: input.notes.trim() || null,
    p_request_key: input.request_key,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: data as string };
}

export async function voidBillPayment(paymentId: string, reason: string): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(paymentId)) return { error: 'Invalid payment.' };
  if (!reason.trim()) return { error: 'A reason is required.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_supplier_bill_payment', { p_payment_id: paymentId, p_reason: reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: null };
}

export async function voidSupplierBill(billId: string, reason: string): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(billId)) return { error: 'Invalid bill.' };
  if (!reason.trim()) return { error: 'A reason is required.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_supplier_bill', { p_bill_id: billId, p_reason: reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: null };
}

// ---------------------------------------------------------------- loan writes

export async function createLoan(input: CreateLoanInput): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!input.lender.trim()) return { error: 'Enter the lender.' };
  if (!validMoney(input.principal) || input.principal <= 0) return { error: 'Principal must be greater than zero (up to 2 decimals).' };
  if (!DATE.test(input.start_date)) return { error: 'Enter the start date.' };
  if (!['cash', 'bank', 'opening'].includes(input.received_into)) return { error: 'Choose where the money was received.' };
  if (input.interest_rate !== null && (!Number.isFinite(input.interest_rate) || input.interest_rate < 0)) {
    return { error: 'Interest rate cannot be negative.' };
  }
  if (input.term_months !== null && (!Number.isInteger(input.term_months) || input.term_months <= 0)) {
    return { error: 'Term must be a whole number of months.' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_loan', {
    p_lender: input.lender,
    p_description: input.description.trim() || null,
    p_principal: input.principal,
    p_start_date: input.start_date,
    p_interest_rate: input.interest_rate,
    p_term_months: input.term_months,
    p_received_into: input.received_into,
    p_request_key: input.request_key,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: data as string };
}

export async function recordLoanRepayment(input: RepaymentInput): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(input.loan_id)) return { error: 'Invalid loan.' };
  if (!validMoney(input.principal) || !validMoney(input.interest)) return { error: 'Amounts must be zero or more (up to 2 decimals).' };
  if (input.principal + input.interest <= 0) return { error: 'Enter a principal and/or interest amount.' };
  if (input.method !== 'cash' && input.method !== 'bank') return { error: 'Choose cash or bank.' };
  if (!DATE.test(input.paid_on)) return { error: 'Enter the payment date.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('record_loan_repayment', {
    p_loan_id: input.loan_id,
    p_paid_on: input.paid_on,
    p_principal: input.principal,
    p_interest: input.interest,
    p_method: input.method,
    p_notes: input.notes.trim() || null,
    p_request_key: input.request_key,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: data as string };
}

export async function voidLoanRepayment(repaymentId: string, reason: string): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(repaymentId)) return { error: 'Invalid repayment.' };
  if (!reason.trim()) return { error: 'A reason is required.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_loan_repayment', { p_repayment_id: repaymentId, p_reason: reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: null };
}

export async function voidLoan(loanId: string, reason: string): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: NOT_ADMIN };
  if (!UUID.test(loanId)) return { error: 'Invalid loan.' };
  if (!reason.trim()) return { error: 'A reason is required.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_loan', { p_loan_id: loanId, p_reason: reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/liabilities');
  return { data: null };
}
