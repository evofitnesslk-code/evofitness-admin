'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import type { Expense, ExpenseCategory, RecordExpenseInput } from '@/types/expenses';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getAuthed() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, role: null as string | null };
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  return { supabase, user, role: (profile?.role as string | null) ?? null };
}

function friendly(message: string): string {
  if (message.includes('not authorized')) return 'You do not have permission to do that.';
  if (message.includes('expenses_total_positive')) {
    return 'An expense bought entirely on credit is not enabled yet. Enter at least a small Cash, Bank or Other amount, or ask your developer to apply the pending database update.';
  }
  return message;
}

export async function getExpenseCategories(): Promise<ExpenseCategory[]> {
  const { supabase } = await getAuthed();
  const { data, error } = await supabase.from('expense_categories').select('*').order('name');
  if (error) return [];
  return data as ExpenseCategory[];
}

export async function getExpenses(from: string, to: string): Promise<{ rows: Expense[]; error?: string }> {
  const { supabase } = await getAuthed();
  let query = supabase
    .from('expenses')
    .select('*, expense_categories(name)')
    .order('expense_date', { ascending: false })
    .order('voucher_no', { ascending: false })
    .limit(5000);
  if (DATE.test(from)) query = query.gte('expense_date', from);
  if (DATE.test(to)) query = query.lte('expense_date', to);
  const { data, error } = await query;
  if (error) {
    console.error('Error fetching expenses:', error);
    return { rows: [], error: 'Could not load expenses. Please try again.' };
  }
  return { rows: (data ?? []) as unknown as Expense[] };
}

/** Active suppliers, for choosing who an on-credit expense is owed to. */
export async function getExpenseSuppliers(): Promise<{ id: string; name: string }[]> {
  const { supabase } = await getAuthed();
  const { data } = await supabase.from('suppliers').select('id, name').eq('is_active', true).order('name');
  return (data ?? []) as { id: string; name: string }[];
}

/** Supplier names and previously used payees, for the payee datalist. */
export async function getPayeeSuggestions(): Promise<string[]> {
  const { supabase } = await getAuthed();
  const [suppliers, payees] = await Promise.all([
    supabase.from('suppliers').select('name').eq('is_active', true).order('name').limit(500),
    supabase
      .from('expenses')
      .select('payee')
      .not('payee', 'is', null)
      .order('created_at', { ascending: false })
      .limit(500),
  ]);
  const seen = new Map<string, string>();
  for (const s of suppliers.data ?? []) seen.set(s.name.trim().toLowerCase(), s.name.trim());
  for (const p of payees.data ?? []) {
    const v = (p.payee ?? '').trim();
    if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export async function recordExpense(input: RecordExpenseInput): Promise<{ error?: string; id?: string }> {
  const { supabase, user, role } = await getAuthed();
  if (!user) return { error: 'You must be signed in.' };
  if (!DATE.test(input.expense_date)) return { error: 'Enter a valid date.' };
  if (!input.category_id) return { error: 'Choose a category.' };
  if (!input.description.trim()) return { error: 'Description is required.' };
  const payable = input.payable ?? 0;
  for (const n of [input.cash, input.bank, input.other, payable]) {
    if (!Number.isFinite(n) || n < 0 || Math.round(n * 100) / 100 !== n) {
      return { error: 'Amounts must be positive with at most 2 decimals.' };
    }
  }
  if (input.cash + input.bank + input.other + payable <= 0) {
    return { error: 'Enter an amount in Cash, Bank, Other or On credit.' };
  }
  if (payable > 0) {
    if (role !== 'admin') return { error: 'Only administrators can record an expense on supplier credit.' };
    if (!input.supplier_id || !UUID.test(input.supplier_id)) return { error: 'Choose the supplier you owe.' };
    if (input.due_date && !DATE.test(input.due_date)) return { error: 'Enter a valid due date.' };
    if (input.due_date && input.due_date < input.expense_date) return { error: 'Due date cannot be before the expense date.' };
  }

  // Link to a supplier: the explicit choice, else when the payee exactly matches a supplier name.
  let supplierId: string | null = payable > 0 ? (input.supplier_id ?? null) : null;
  const payee = input.payee.trim();
  if (!supplierId && payee) {
    const { data } = await supabase
      .from('suppliers')
      .select('id')
      .ilike('name', payee.replace(/[%_\\]/g, '\\$&'))
      .limit(1);
    supplierId = data?.[0]?.id ?? null;
  }

  const { data, error } = await supabase.rpc('record_expense', {
    p_expense_date: input.expense_date,
    p_category_id: input.category_id,
    p_description: input.description,
    p_payee: payee || null,
    p_supplier_id: supplierId,
    p_cash: input.cash,
    p_bank: input.bank,
    p_other: input.other,
    p_payable: payable,
    p_due_date: payable > 0 ? input.due_date || null : null,
    p_remarks: input.remarks.trim() || null,
    p_request_key: input.request_key,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/expenses');
  revalidatePath('/liabilities');
  return { id: data as string };
}

export async function voidExpense(expenseId: string, reason: string): Promise<{ error?: string }> {
  const { supabase, user, role } = await getAuthed();
  if (!user) return { error: 'You must be signed in.' };
  if (role !== 'admin') return { error: 'Only administrators can void expenses.' };
  if (!reason.trim()) return { error: 'A reason is required.' };
  const { error } = await supabase.rpc('void_expense', { p_expense_id: expenseId, p_reason: reason });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/expenses');
  revalidatePath('/liabilities');
  return {};
}

async function categoryAdmin(
  fn: 'create_expense_category' | 'rename_expense_category' | 'set_expense_category_active',
  args: Record<string, unknown>
): Promise<{ error?: string }> {
  const { supabase, user, role } = await getAuthed();
  if (!user) return { error: 'You must be signed in.' };
  if (role !== 'admin') return { error: 'Only administrators can manage categories.' };
  const { error } = await supabase.rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  revalidatePath('/expenses', 'layout');
  return {};
}

export async function createExpenseCategory(name: string) {
  return categoryAdmin('create_expense_category', { p_name: name });
}

export async function renameExpenseCategory(id: string, name: string) {
  return categoryAdmin('rename_expense_category', { p_id: id, p_name: name });
}

export async function setExpenseCategoryActive(id: string, active: boolean) {
  return categoryAdmin('set_expense_category_active', { p_id: id, p_active: active });
}
