'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { Account, AccountBalance, AccountType } from '@/types/database';
import type {
  JournalEntryDetail,
  JournalListRow,
  LedgerRow,
  OpeningBalanceState,
} from '@/types/accounting';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50;

const num = (v: unknown) => Number(v ?? 0);

function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function colomboToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

function mapBalance(r: AccountBalance): AccountBalance {
  return {
    ...r,
    total_debit: num(r.total_debit),
    total_credit: num(r.total_credit),
    balance: num(r.balance),
  };
}

// ---------------------------------------------------------------------------
// Chart of accounts
// ---------------------------------------------------------------------------

export async function getAccountBalances(
  from: string | null = null,
  to: string | null = null
): Promise<{ rows: AccountBalance[]; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('account_balances', {
    p_from: from && DATE.test(from) ? from : null,
    p_to: to && DATE.test(to) ? to : null,
  });
  if (error) return { rows: [], error: error.message };
  return { rows: ((data ?? []) as AccountBalance[]).map(mapBalance) };
}

export async function getAccountDescriptions(): Promise<Record<string, string>> {
  const supabase = await createClient();
  const { data } = await supabase.from('accounts').select('id, description');
  return Object.fromEntries((data ?? []).map((a) => [a.id as string, (a.description as string | null) ?? '']));
}

export async function getAccount(id: string): Promise<Account | null> {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from('accounts').select('*').eq('id', id).maybeSingle();
  return (data as Account | null) ?? null;
}

export async function createAccount(input: {
  type: AccountType;
  name: string;
  code?: string;
  description?: string;
}): Promise<{ error?: string; id?: string }> {
  const name = input.name.trim();
  if (!name) return { error: 'Account name is required.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_account', {
    p_type: input.type,
    p_name: name,
    p_code: input.code?.trim() || null,
    p_description: input.description?.trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath('/accounting');
  return { id: data as string };
}

export async function updateAccount(
  id: string,
  input: { name: string; description: string }
): Promise<{ error?: string }> {
  const name = input.name.trim();
  if (!name) return { error: 'Account name is required.' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('accounts')
    .update({
      name,
      description: input.description.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/accounting');
  return {};
}

export async function setAccountActive(id: string, isActive: boolean): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data: acc } = await supabase.from('accounts').select('system_key').eq('id', id).maybeSingle();
  if (!acc) return { error: 'Account not found.' };
  if (acc.system_key) return { error: 'System accounts cannot be archived.' };
  const { error } = await supabase
    .from('accounts')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/accounting');
  return {};
}

// ---------------------------------------------------------------------------
// Account ledger
// ---------------------------------------------------------------------------

export async function getAccountLedger(
  accountId: string,
  from: string,
  to: string
): Promise<{ rows: LedgerRow[]; openingDebit: number; openingCredit: number; truncated: boolean; error?: string }> {
  const empty = { rows: [], openingDebit: 0, openingCredit: 0, truncated: false };
  if (!UUID.test(accountId)) return { ...empty, error: 'Invalid account.' };
  const supabase = await createClient();

  let openingDebit = 0;
  let openingCredit = 0;
  if (from) {
    const { data, error } = await supabase.rpc('account_balances', { p_from: null, p_to: dayBefore(from) });
    if (error) return { ...empty, error: error.message };
    const row = ((data ?? []) as AccountBalance[]).find((r) => r.account_id === accountId);
    openingDebit = num(row?.total_debit);
    openingCredit = num(row?.total_credit);
  }

  const rows: LedgerRow[] = [];
  const page = 1000;
  const cap = 10000;
  let truncated = false;
  for (let start = 0; start < cap; start += page) {
    let q = supabase
      .from('v_ledger_lines')
      .select('line_id, entry_id, entry_number, entry_date, memo, source_type, description, debit, credit')
      .eq('account_id', accountId)
      .order('entry_date', { ascending: true })
      .order('entry_number', { ascending: true })
      .order('line_no', { ascending: true })
      .range(start, start + page - 1);
    if (from) q = q.gte('entry_date', from);
    if (to) q = q.lte('entry_date', to);
    const { data, error } = await q;
    if (error) return { ...empty, error: error.message };
    const batch = (data ?? []) as LedgerRow[];
    rows.push(...batch.map((r) => ({ ...r, debit: num(r.debit), credit: num(r.credit) })));
    if (batch.length < page) break;
    if (start + page >= cap) truncated = true;
  }
  return { rows, openingDebit, openingCredit, truncated };
}

// ---------------------------------------------------------------------------
// Journal
// ---------------------------------------------------------------------------

export async function getJournal(filters: {
  from?: string;
  to?: string;
  source?: string;
  q?: string;
  page?: number;
}): Promise<{ rows: JournalListRow[]; total: number; pageSize: number; sources: string[]; error?: string }> {
  const supabase = await createClient();
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const start = (page - 1) * PAGE_SIZE;

  let q = supabase
    .from('journal_entries')
    .select('id, entry_number, entry_date, memo, source_type, reverses_entry_id, journal_lines(debit)', {
      count: 'exact',
    })
    .order('entry_date', { ascending: false })
    .order('entry_number', { ascending: false })
    .range(start, start + PAGE_SIZE - 1);

  if (filters.from && DATE.test(filters.from)) q = q.gte('entry_date', filters.from);
  if (filters.to && DATE.test(filters.to)) q = q.lte('entry_date', filters.to);
  if (filters.source) q = q.eq('source_type', filters.source);
  const text = (filters.q ?? '').trim().replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ');
  if (text) q = q.or(`memo.ilike.%${text}%,entry_number.ilike.%${text}%`);

  const [{ data, error, count }, srcRes] = await Promise.all([
    q,
    supabase.from('journal_entries').select('source_type').limit(5000),
  ]);
  if (error) return { rows: [], total: 0, pageSize: PAGE_SIZE, sources: [], error: error.message };

  const entries = (data ?? []) as unknown as Array<{
    id: string;
    entry_number: string;
    entry_date: string;
    memo: string;
    source_type: string;
    reverses_entry_id: string | null;
    journal_lines: Array<{ debit: number }>;
  }>;

  let reversedIds = new Set<string>();
  if (entries.length) {
    const { data: rev } = await supabase
      .from('journal_entries')
      .select('reverses_entry_id')
      .in('reverses_entry_id', entries.map((e) => e.id));
    reversedIds = new Set((rev ?? []).map((r) => r.reverses_entry_id as string));
  }

  const rows: JournalListRow[] = entries.map((e) => ({
    id: e.id,
    entry_number: e.entry_number,
    entry_date: e.entry_date,
    memo: e.memo,
    source_type: e.source_type,
    reverses_entry_id: e.reverses_entry_id,
    reversed: reversedIds.has(e.id),
    total: Math.round(e.journal_lines.reduce((s, l) => s + Math.round(num(l.debit) * 100), 0)) / 100,
    line_count: e.journal_lines.length,
  }));

  const sources = Array.from(new Set((srcRes.data ?? []).map((r) => r.source_type as string))).sort();
  return { rows, total: count ?? 0, pageSize: PAGE_SIZE, sources };
}

const EXPORT_CAP = 10000;

/** Every entry matching the journal filters (not just the current page), for Excel/PDF export. */
export async function exportJournalEntries(filters: {
  from?: string;
  to?: string;
  source?: string;
  q?: string;
}): Promise<{ rows: JournalListRow[]; capped: boolean; error?: string }> {
  const supabase = await createClient();
  const text = (filters.q ?? '').trim().replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ');
  const rows: JournalListRow[] = [];
  const batch = 1000;
  let capped = false;

  for (let start = 0; start < EXPORT_CAP; start += batch) {
    let q = supabase
      .from('journal_entries')
      .select('id, entry_number, entry_date, memo, source_type, reverses_entry_id, journal_lines(debit)')
      .order('entry_date', { ascending: false })
      .order('entry_number', { ascending: false })
      .range(start, start + batch - 1);
    if (filters.from && DATE.test(filters.from)) q = q.gte('entry_date', filters.from);
    if (filters.to && DATE.test(filters.to)) q = q.lte('entry_date', filters.to);
    if (filters.source) q = q.eq('source_type', filters.source);
    if (text) q = q.or(`memo.ilike.%${text}%,entry_number.ilike.%${text}%`);
    const { data, error } = await q;
    if (error) return { rows: [], capped: false, error: error.message };
    const entries = (data ?? []) as unknown as Array<{
      id: string;
      entry_number: string;
      entry_date: string;
      memo: string;
      source_type: string;
      reverses_entry_id: string | null;
      journal_lines: Array<{ debit: number }>;
    }>;
    for (const e of entries) {
      rows.push({
        id: e.id,
        entry_number: e.entry_number,
        entry_date: e.entry_date,
        memo: e.memo,
        source_type: e.source_type,
        reverses_entry_id: e.reverses_entry_id,
        reversed: false,
        total: Math.round(e.journal_lines.reduce((sum, l) => sum + Math.round(num(l.debit) * 100), 0)) / 100,
        line_count: e.journal_lines.length,
      });
    }
    if (entries.length < batch) break;
    if (start + batch >= EXPORT_CAP) capped = true;
  }
  return { rows, capped };
}

export async function getJournalEntry(id: string): Promise<JournalEntryDetail | null> {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data: e } = await supabase.from('journal_entries').select('*').eq('id', id).maybeSingle();
  if (!e) return null;

  const [{ data: lines }, { data: reversedBy }, { data: reverses }] = await Promise.all([
    supabase
      .from('v_ledger_lines')
      .select('line_no, account_id, account_code, account_name, debit, credit, description')
      .eq('entry_id', id)
      .order('line_no', { ascending: true }),
    supabase.from('journal_entries').select('id, entry_number').eq('reverses_entry_id', id).maybeSingle(),
    e.reverses_entry_id
      ? supabase.from('journal_entries').select('entry_number').eq('id', e.reverses_entry_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return {
    id: e.id,
    entry_number: e.entry_number,
    entry_date: e.entry_date,
    memo: e.memo,
    source_type: e.source_type,
    created_at: e.created_at,
    reverses_entry_id: e.reverses_entry_id,
    reverses_number: (reverses as { entry_number: string } | null)?.entry_number ?? null,
    reversed_by_id: reversedBy?.id ?? null,
    reversed_by_number: reversedBy?.entry_number ?? null,
    lines: ((lines ?? []) as JournalEntryDetail['lines']).map((l) => ({
      ...l,
      debit: num(l.debit),
      credit: num(l.credit),
    })),
  };
}

export async function createManualJournal(input: {
  date: string;
  memo: string;
  lines: Array<{ account_id: string; debit: number; credit: number; description: string }>;
  requestKey: string;
}): Promise<{ error?: string; id?: string }> {
  if (!DATE.test(input.date)) return { error: 'Enter a valid date.' };
  if (input.date > colomboToday()) return { error: 'Entry date cannot be in the future.' };
  if (!input.memo.trim()) return { error: 'A memo is required.' };
  if (!input.requestKey || input.requestKey.length > 80) return { error: 'Invalid request. Reload the page.' };
  const lines = input.lines.map((l) => ({
    account_id: l.account_id,
    debit: Math.round(l.debit * 100) / 100,
    credit: Math.round(l.credit * 100) / 100,
    description: l.description.trim(),
  }));
  if (lines.length < 2) return { error: 'Add at least two lines.' };
  if (lines.some((l) => !UUID.test(l.account_id))) return { error: 'Choose an account on every line.' };
  if (lines.some((l) => !(l.debit >= 0 && l.credit >= 0) || (l.debit > 0) === (l.credit > 0))) {
    return { error: 'Each line needs either a debit or a credit amount (not both).' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_manual_journal', {
    p_date: input.date,
    p_memo: input.memo.trim(),
    p_lines: lines,
    p_request_key: input.requestKey,
  });
  if (error) return { error: error.message };
  revalidatePath('/accounting', 'layout');
  return { id: data as string };
}

export async function reverseJournalEntry(
  entryId: string,
  reason: string,
  date: string
): Promise<{ error?: string; id?: string }> {
  if (!UUID.test(entryId)) return { error: 'Invalid entry.' };
  if (!reason.trim()) return { error: 'A reason is required.' };
  if (!DATE.test(date) || date > colomboToday()) return { error: 'Enter a valid reversal date (not in the future).' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('reverse_journal_entry', {
    p_entry_id: entryId,
    p_reason: reason.trim(),
    p_date: date,
  });
  if (error) return { error: error.message };
  revalidatePath('/accounting', 'layout');
  return { id: data as string };
}

// ---------------------------------------------------------------------------
// Opening balances
// ---------------------------------------------------------------------------

export async function getOpeningBalanceState(): Promise<OpeningBalanceState> {
  const supabase = await createClient();
  const [{ data: setting }, { data: entries }] = await Promise.all([
    supabase.from('app_settings').select('value').eq('key', 'books').maybeSingle(),
    supabase
      .from('journal_entries')
      .select('id, entry_number, entry_date, created_at')
      .eq('source_type', 'opening_balance')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);
  const state: OpeningBalanceState = {
    opening_date: (setting?.value as { opening_date?: string | null } | null)?.opening_date ?? null,
    entry_id: null,
    entry_number: null,
    amounts: {},
  };
  const list = entries ?? [];
  if (!list.length) return state;
  const { data: rev } = await supabase
    .from('journal_entries')
    .select('reverses_entry_id')
    .in('reverses_entry_id', list.map((e) => e.id));
  const reversed = new Set((rev ?? []).map((r) => r.reverses_entry_id as string));
  const current = list.find((e) => !reversed.has(e.id));
  if (!current) return state;
  state.entry_id = current.id;
  state.entry_number = current.entry_number;
  state.opening_date = current.entry_date;

  const { data: lines } = await supabase
    .from('v_ledger_lines')
    .select('account_id, account_type, system_key, debit, credit')
    .eq('entry_id', current.id);
  for (const l of lines ?? []) {
    if (l.system_key === 'opening_equity') continue;
    const natural = l.account_type === 'asset' ? num(l.debit) - num(l.credit) : num(l.credit) - num(l.debit);
    state.amounts[l.account_id as string] = Math.round(natural * 100) / 100;
  }
  return state;
}

export async function saveOpeningBalances(
  date: string,
  balances: Array<{ account_id: string; amount: number }>
): Promise<{ error?: string }> {
  if (!DATE.test(date)) return { error: 'Choose the opening date.' };
  if (date > colomboToday()) return { error: 'Opening date cannot be in the future.' };
  if (balances.some((b) => !UUID.test(b.account_id) || !Number.isFinite(b.amount))) {
    return { error: 'Invalid amounts.' };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_opening_balances', {
    p_date: date,
    p_balances: balances.map((b) => ({ account_id: b.account_id, amount: Math.round(b.amount * 100) / 100 })),
  });
  if (error) return { error: error.message };
  revalidatePath('/accounting', 'layout');
  return {};
}
