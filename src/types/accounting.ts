import type { AccountType } from '@/types/database';

export interface JournalListRow {
  id: string;
  entry_number: string;
  entry_date: string;
  memo: string;
  source_type: string;
  reverses_entry_id: string | null;
  reversed: boolean;
  total: number;
  line_count: number;
}

export interface JournalEntryLine {
  line_no: number;
  account_id: string;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  description: string | null;
}

export interface JournalEntryDetail {
  id: string;
  entry_number: string;
  entry_date: string;
  memo: string;
  source_type: string;
  created_at: string;
  reverses_entry_id: string | null;
  /** Entry number of the entry this one reverses. */
  reverses_number: string | null;
  /** The reversal entry that cancels this one, when it has been reversed. */
  reversed_by_id: string | null;
  reversed_by_number: string | null;
  lines: JournalEntryLine[];
}

export interface LedgerRow {
  line_id: string;
  entry_id: string;
  entry_number: string;
  entry_date: string;
  memo: string;
  source_type: string;
  description: string | null;
  debit: number;
  credit: number;
}

export interface OpeningBalanceState {
  opening_date: string | null;
  entry_id: string | null;
  entry_number: string | null;
  /** account_id -> amount in the account's natural direction (negative for contra). */
  amounts: Record<string, number>;
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  asset: 'Assets',
  liability: 'Liabilities',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expenses',
};

export const ACCOUNT_TYPE_ORDER: AccountType[] = ['asset', 'liability', 'equity', 'income', 'expense'];

export const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual entry',
  opening_balance: 'Opening balances',
  reversal: 'Reversal',
  payment: 'Member payment',
  membership_sale: 'Membership sale',
  membership_cancel: 'Membership cancellation',
  vendor_payout: 'Vendor payout',
  shop_sale: 'Shop sale',
  stock_purchase: 'Stock purchase',
  trainer_payout: 'Trainer payout',
  expense: 'Expense',
  asset_purchase: 'Asset purchase',
  depreciation: 'Depreciation',
  asset_disposal: 'Asset disposal',
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** Entries of these types can be reversed from the journal. */
export const REVERSIBLE_SOURCES = ['manual', 'opening_balance'];

/** Convert a typed amount to integer cents; null when invalid (max 2 decimals). */
export function toCents(value: string): number | null {
  const v = value.trim().replace(/,/g, '');
  if (v === '') return 0;
  if (!/^-?\d+(\.\d{1,2})?$/.test(v)) return null;
  return Math.round(Number(v) * 100);
}

export function centsToNumber(cents: number): number {
  return cents / 100;
}

export function fmtMoney(value: number): string {
  return value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtCents(cents: number): string {
  return fmtMoney(cents / 100);
}
