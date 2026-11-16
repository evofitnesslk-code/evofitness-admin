/** Shapes returned by the admin-only `report_*` SQL functions, plus small date helpers. */

export interface OverviewMetrics {
  income: number;
  expenses: number;
  net_profit: number;
  cash_bank: number;
  members_receivable: number;
  vendor_receivable: number;
  accounts_payable: number;
  loans_payable: number;
}

export interface MonthlyPoint {
  month: string; // YYYY-MM-01
  income: number;
  expenses: number;
}

export interface PlRow {
  account_id: string;
  code: string;
  name: string;
  type: 'income' | 'expense';
  system_key: string | null;
  amount: number;
}

export interface BalanceSheetRow {
  kind: 'account' | 'summary';
  section: 'assets' | 'liabilities' | 'equity' | 'check';
  grp: string | null;
  account_id: string | null;
  code: string;
  name: string;
  system_key: string | null;
  amount: number;
  grp_total: number;
  section_total: number;
}

export interface ExpenseSummary {
  total: number;
  count: number;
  ledger_total: number;
  difference: number;
  by_category: Array<{ category_id: string; name: string; account_id: string; amount: number; count: number; share: number }>;
  by_month: Array<{ month: string; amount: number; count: number; share: number }>;
  payees: Array<{ payee: string; amount: number; count: number; share: number }>;
}

export interface CashBookAccount {
  account_id: string;
  code: string;
  name: string;
  opening: number;
  money_in: number;
  money_out: number;
  closing: number;
}

export interface CashBookLine {
  account_id: string;
  code: string;
  account: string;
  entry_id: string;
  date: string;
  entry_number: string;
  memo: string;
  source_type: string;
  money_in: number;
  money_out: number;
  balance: number;
}

export interface CashBook {
  truncated: boolean;
  lines: CashBookLine[];
  accounts: CashBookAccount[];
  /** Every cash/bank account (for the picker), regardless of the selected one. */
  all_accounts: CashBookAccount[];
  sources: string[];
}

export interface AgeingBucket {
  bucket: 'not_due' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90p' | 'no_date';
  count: number;
  amount: number;
}

export const BUCKET_LABELS: Record<AgeingBucket['bucket'], string> = {
  not_due: 'Not yet due',
  d1_30: '1-30 days overdue',
  d31_60: '31-60 days overdue',
  d61_90: '61-90 days overdue',
  d90p: 'Over 90 days overdue',
  no_date: 'No due date set',
};
export const BUCKET_ORDER: AgeingBucket['bucket'][] = ['not_due', 'd1_30', 'd31_60', 'd61_90', 'd90p', 'no_date'];

export interface Receivables {
  as_of: string;
  members: {
    total: number;
    count: number;
    ledger: number;
    buckets: AgeingBucket[];
    rows: Array<{
      membership_id: string;
      invoice: string;
      member: string;
      plan: string;
      start_date: string;
      total_due: number;
      paid: number;
      balance: number;
      due_date: string | null;
      days_overdue: number;
      bucket: AgeingBucket['bucket'];
    }>;
  };
  vendors: {
    total: number;
    ledger: number;
    rows: Array<{
      vendor_id: string;
      vendor: string;
      orders: number;
      sold: number;
      commission: number;
      net_owed: number;
      paid_out: number;
      outstanding: number;
    }>;
  };
}

export interface RevenueChannels {
  income: Array<{ account_id: string; code: string; name: string; system_key: string | null; amount: number }>;
  income_total: number;
  channels: Array<{ vendor_id: string | null; channel: string; orders: number; gross: number; commission: number; net: number }>;
  cancelled_count: number;
  cancelled_gross: number;
}

export interface AssetSummary {
  count: number;
  disposed_count: number;
  cost: number;
  accumulated: number;
  book_value: number;
  ledger_cost: number;
  ledger_accumulated: number;
  by_category: Array<{ category: string; count: number; cost: number; accumulated: number; book_value: number }>;
  assets: Array<{
    id: string;
    code: string;
    name: string;
    category: string;
    purchase_date: string;
    cost: number;
    accumulated: number;
    book_value: number;
  }>;
}

export type Result<T> = { data: T | null; error?: string; denied?: boolean };

// ---------------------------------------------------------------------------
// Dates (Sri Lanka)
// ---------------------------------------------------------------------------

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function colomboToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

function parts(d: string): [number, number, number] {
  const [y, m, day] = d.split('-').map(Number);
  return [y, m, day];
}

function iso(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  return iso(y, m - 1, d + days);
}

export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = parts(from);
  const [ty, tm, td] = parts(to);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

export type PresetKey = 'this_month' | 'last_month' | 'this_quarter' | 'this_year';

export const PRESET_LABELS: Record<PresetKey, string> = {
  this_month: 'This month',
  last_month: 'Last month',
  this_quarter: 'This quarter',
  this_year: 'This year',
};

export function presetRange(key: PresetKey, today: string): { from: string; to: string } {
  const [y, m] = parts(today);
  switch (key) {
    case 'this_month':
      return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
    case 'last_month':
      return { from: iso(y, m - 2, 1), to: iso(y, m - 1, 0) };
    case 'this_quarter': {
      const q = Math.floor((m - 1) / 3) * 3;
      return { from: iso(y, q, 1), to: iso(y, q + 3, 0) };
    }
    case 'this_year':
      return { from: iso(y, 0, 1), to: iso(y, 12, 0) };
  }
}

/** Presets for "as of a date" reports (balance sheet). */
export function asOfPresets(today: string): Array<{ label: string; to: string }> {
  const [y, m] = parts(today);
  const q = Math.floor((m - 1) / 3) * 3;
  return [
    { label: 'Today', to: today },
    { label: 'End of last month', to: iso(y, m - 1, 0) },
    { label: 'End of last quarter', to: iso(y, q, 0) },
    { label: 'End of last year', to: iso(y, 0, 0) },
  ];
}

export interface Period {
  from: string;
  to: string;
}

/** Read ?from=&to= (both must be valid and ordered) else default to this month. */
export function resolvePeriod(sp: { from?: string; to?: string }, today = colomboToday()): Period {
  const ok = (v?: string) => (v && DATE_RE.test(v) ? v : '');
  const from = ok(sp.from);
  const to = ok(sp.to);
  if (from && to && from <= to) return { from, to };
  return presetRange('this_month', today);
}

export function resolveAsOf(sp: { to?: string }, today = colomboToday()): string {
  return sp.to && DATE_RE.test(sp.to) ? sp.to : today;
}

/** The period of equal length immediately before the given one. */
export function previousPeriod(p: Period): Period {
  const days = daysBetween(p.from, p.to) + 1;
  const to = addDays(p.from, -1);
  return { from: addDays(to, -(days - 1)), to };
}

export function periodLabel(p: Period): string {
  return `${p.from} to ${p.to}`;
}

export function monthLabel(month: string): string {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Money with negatives in parentheses, e.g. (1,250.00). */
export function fm(n: number): string {
  const s = Math.abs(n).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 && Math.abs(n) >= 0.005 ? `(${s})` : s;
}

export const num = (v: unknown): number => Number(v ?? 0);
