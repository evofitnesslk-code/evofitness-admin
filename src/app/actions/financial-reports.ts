'use server';

import { createClient } from '@/lib/supabase/server';
import {
  DATE_RE,
  num,
  previousPeriod,
  type AssetSummary,
  type BalanceSheetRow,
  type CashBook,
  type CashBookAccount,
  type ExpenseSummary,
  type MonthlyPoint,
  type OverviewMetrics,
  type Period,
  type PlRow,
  type Receivables,
  type Result,
  type RevenueChannels,
} from '@/types/financial-reports';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail<T>(message: string): Result<T> {
  const denied = /not authorized|permission denied/i.test(message);
  return { data: null, error: denied ? 'Only administrators can view financial reports.' : message, denied };
}

const date = (v: string | null | undefined) => (v && DATE_RE.test(v) ? v : null);

/** Months shown on the overview chart: at least the last 6 months ending at `to`. */
function chartFrom(from: string, to: string): string {
  const [y, m] = to.split('-').map(Number);
  const sixBack = new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10);
  return from < sixBack ? from : sixBack;
}

export async function getOverview(
  from: string,
  to: string
): Promise<Result<{ metrics: OverviewMetrics; monthly: MonthlyPoint[] }>> {
  const supabase = await createClient();
  const [ov, mo] = await Promise.all([
    supabase.rpc('report_overview', { p_from: date(from), p_to: date(to) }),
    supabase.rpc('report_monthly', { p_from: chartFrom(from, to), p_to: to }),
  ]);
  if (ov.error) return fail(ov.error.message);
  if (mo.error) return fail(mo.error.message);
  const metrics = Object.fromEntries(
    ((ov.data ?? []) as Array<{ metric: string; amount: unknown }>).map((r) => [r.metric, num(r.amount)])
  ) as unknown as OverviewMetrics;
  const monthly = ((mo.data ?? []) as MonthlyPoint[]).map((r) => ({
    month: r.month,
    income: num(r.income),
    expenses: num(r.expenses),
  }));
  return { data: { metrics, monthly } };
}

export async function getProfitLoss(
  period: Period,
  compare: boolean
): Promise<Result<{ current: PlRow[]; previous: PlRow[] | null; previousPeriod: Period | null }>> {
  const supabase = await createClient();
  const prev = compare ? previousPeriod(period) : null;
  const [cur, pr] = await Promise.all([
    supabase.rpc('report_profit_loss', { p_from: period.from, p_to: period.to }),
    prev ? supabase.rpc('report_profit_loss', { p_from: prev.from, p_to: prev.to }) : Promise.resolve(null),
  ]);
  if (cur.error) return fail(cur.error.message);
  if (pr?.error) return fail(pr.error.message);
  const map = (rows: unknown): PlRow[] => ((rows ?? []) as PlRow[]).map((r) => ({ ...r, amount: num(r.amount) }));
  return { data: { current: map(cur.data), previous: pr ? map(pr.data) : null, previousPeriod: prev } };
}

export async function getExpenseSummary(
  period: Period,
  categoryId: string
): Promise<Result<{ summary: ExpenseSummary; categories: Array<{ id: string; name: string }> }>> {
  const supabase = await createClient();
  const cat = UUID.test(categoryId) ? categoryId : null;
  const [res, cats] = await Promise.all([
    supabase.rpc('report_expense_summary', { p_from: period.from, p_to: period.to, p_category: cat }),
    supabase.from('expense_categories').select('id, name').order('name'),
  ]);
  if (res.error) return fail(res.error.message);
  const s = res.data as ExpenseSummary;
  const summary: ExpenseSummary = {
    total: num(s.total),
    count: num(s.count),
    ledger_total: num(s.ledger_total),
    difference: num(s.difference),
    by_category: s.by_category.map((r) => ({ ...r, amount: num(r.amount), count: num(r.count), share: num(r.share) })),
    by_month: s.by_month.map((r) => ({ ...r, amount: num(r.amount), count: num(r.count), share: num(r.share) })),
    payees: s.payees.map((r) => ({ ...r, amount: num(r.amount), count: num(r.count), share: num(r.share) })),
  };
  return { data: { summary, categories: (cats.data ?? []) as Array<{ id: string; name: string }> } };
}

export async function getBalanceSheet(asOf: string): Promise<Result<BalanceSheetRow[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_balance_sheet', { p_as_of: date(asOf) });
  if (error) return fail(error.message);
  return {
    data: ((data ?? []) as BalanceSheetRow[]).map((r) => ({
      ...r,
      amount: num(r.amount),
      grp_total: num(r.grp_total),
      section_total: num(r.section_total),
    })),
  };
}

export async function getCashBook(period: Period, accountId: string, source: string): Promise<Result<CashBook>> {
  const supabase = await createClient();
  const account = UUID.test(accountId) ? accountId : null;
  const args = { p_from: period.from, p_to: period.to };
  const [main, all] = await Promise.all([
    supabase.rpc('report_cash_book', {
      ...args,
      p_account: account,
      p_source: source ? source.slice(0, 40) : null,
      p_limit: 5000,
    }),
    // the account picker must list every account even when one is selected
    account ? supabase.rpc('report_cash_book', { ...args, p_account: null, p_source: null, p_limit: 1 }) : Promise.resolve(null),
  ]);
  if (main.error) return fail(main.error.message);
  if (all?.error) return fail(all.error.message);
  const mapAccounts = (list: CashBookAccount[]) =>
    list.map((a) => ({
      ...a,
      opening: num(a.opening),
      money_in: num(a.money_in),
      money_out: num(a.money_out),
      closing: num(a.closing),
    }));
  const d = main.data as CashBook;
  const accounts = mapAccounts(d.accounts);
  return {
    data: {
      truncated: Boolean(d.truncated),
      sources: d.sources ?? [],
      accounts,
      all_accounts: all ? mapAccounts((all.data as CashBook).accounts) : accounts,
      lines: d.lines.map((l) => ({ ...l, money_in: num(l.money_in), money_out: num(l.money_out), balance: num(l.balance) })),
    },
  };
}

export async function getReceivables(): Promise<Result<Receivables>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_receivables');
  if (error) return fail(error.message);
  const d = data as Receivables;
  return {
    data: {
      as_of: d.as_of,
      members: {
        total: num(d.members.total),
        count: num(d.members.count),
        ledger: num(d.members.ledger),
        buckets: d.members.buckets.map((b) => ({ ...b, count: num(b.count), amount: num(b.amount) })),
        rows: d.members.rows.map((r) => ({
          ...r,
          total_due: num(r.total_due),
          paid: num(r.paid),
          balance: num(r.balance),
          days_overdue: num(r.days_overdue),
        })),
      },
      vendors: {
        total: num(d.vendors.total),
        ledger: num(d.vendors.ledger),
        rows: d.vendors.rows.map((r) => ({
          ...r,
          orders: num(r.orders),
          sold: num(r.sold),
          commission: num(r.commission),
          net_owed: num(r.net_owed),
          paid_out: num(r.paid_out),
          outstanding: num(r.outstanding),
        })),
      },
    },
  };
}

export async function getRevenueChannels(period: Period): Promise<Result<RevenueChannels>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_revenue_channels', { p_from: period.from, p_to: period.to });
  if (error) return fail(error.message);
  const d = data as RevenueChannels;
  return {
    data: {
      income: d.income.map((r) => ({ ...r, amount: num(r.amount) })),
      income_total: num(d.income_total),
      channels: d.channels.map((c) => ({
        ...c,
        orders: num(c.orders),
        gross: num(c.gross),
        commission: num(c.commission),
        net: num(c.net),
      })),
      cancelled_count: num(d.cancelled_count),
      cancelled_gross: num(d.cancelled_gross),
    },
  };
}

export async function getAssetSummary(): Promise<Result<AssetSummary>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_asset_summary');
  if (error) return fail(error.message);
  const d = data as AssetSummary;
  return {
    data: {
      count: num(d.count),
      disposed_count: num(d.disposed_count),
      cost: num(d.cost),
      accumulated: num(d.accumulated),
      book_value: num(d.book_value),
      ledger_cost: num(d.ledger_cost),
      ledger_accumulated: num(d.ledger_accumulated),
      by_category: d.by_category.map((c) => ({
        ...c,
        count: num(c.count),
        cost: num(c.cost),
        accumulated: num(c.accumulated),
        book_value: num(c.book_value),
      })),
      assets: d.assets.map((a) => ({ ...a, cost: num(a.cost), accumulated: num(a.accumulated), book_value: num(a.book_value) })),
    },
  };
}
