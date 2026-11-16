'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { monthLabel, type MonthlyPoint, type OverviewMetrics } from '@/types/financial-reports';
import { Money, ReportHeader, card } from './fin-ui';
import { PeriodPicker } from './period-picker';

export function OverviewClient({
  metrics,
  monthly,
  from,
  to,
  today,
}: {
  metrics: OverviewMetrics;
  monthly: MonthlyPoint[];
  from: string;
  to: string;
  today: string;
}) {
  const q = `?from=${from}&to=${to}`;
  const tiles: Array<{ label: string; value: number; hint: string; href: string; tone?: 'profit' }> = [
    { label: 'Income', value: metrics.income, hint: 'Earned in the period', href: `/reports/financial/revenue${q}` },
    { label: 'Expenses', value: metrics.expenses, hint: 'Spent in the period', href: `/reports/financial/expenses${q}` },
    { label: 'Net profit', value: metrics.net_profit, hint: 'Income minus expenses', href: `/reports/financial/profit-loss${q}`, tone: 'profit' },
    { label: 'Cash and bank', value: metrics.cash_bank, hint: `Money held on ${to}`, href: `/reports/financial/cash-book${q}` },
    { label: 'Owed by members', value: metrics.members_receivable, hint: `Unpaid balances on ${to}`, href: '/reports/financial/receivables' },
    { label: 'Owed by vendor apps', value: metrics.vendor_receivable, hint: `Not yet paid out on ${to}`, href: '/reports/financial/receivables' },
    { label: 'Owed to suppliers', value: metrics.accounts_payable, hint: 'Bills still to pay', href: '/liabilities' },
    { label: 'Loans outstanding', value: metrics.loans_payable, hint: 'Borrowed money still owed', href: '/liabilities' },
  ];

  const max = Math.max(1, ...monthly.flatMap((m) => [m.income, m.expenses]));
  const links = [
    ['Profit and loss', 'Income, costs and profit', '/reports/financial/profit-loss'],
    ['Expense summary', 'Where the money went', '/reports/financial/expenses'],
    ['Balance sheet', 'What the gym owns and owes', '/reports/financial/balance-sheet'],
    ['Cash and bank book', 'Every movement of money', '/reports/financial/cash-book'],
    ['Receivables', 'Who owes the gym', '/reports/financial/receivables'],
    ['Revenue by channel', 'Direct vs vendor apps', '/reports/financial/revenue'],
    ['Asset register', 'Equipment and its value', '/reports/financial/assets'],
  ] as const;

  return (
    <div className="space-y-5">
      <ReportHeader
        title="Finance overview"
        explain="The headline numbers at a glance. Income, expenses and profit cover the chosen period; the other figures are balances on the last day of it."
        subtitle={`${from} to ${to}`}
      />
      <PeriodPicker basePath="/reports/financial" from={from} to={to} today={today} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className={`${card} block p-4 transition-colors hover:border-[#E5B842]/40`}>
            <p className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">{t.label}</p>
            <p className={`mt-1.5 text-xl font-bold ${t.tone === 'profit' && t.value >= 0 ? 'text-[#10B981]' : 'text-[#F4F4F5]'}`}>
              <Money value={t.value} />
            </p>
            <p className="mt-1 text-[11px] text-[#71717A]">{t.hint}</p>
          </Link>
        ))}
      </div>
      <p className="text-[11px] text-[#71717A]">All amounts in LKR. Amounts in (brackets) are negative.</p>

      <div className={`${card} space-y-3 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Income vs expenses by month</h3>
            <p className="text-[11px] text-[#A1A1AA]">Shows at least the last 6 months up to the end of the period.</p>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-[#A1A1AA]">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#10B981]" /> Income
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#EF4444]" /> Expenses
            </span>
          </div>
        </div>
        {monthly.every((m) => m.income === 0 && m.expenses === 0) ? (
          <p className="py-8 text-center text-sm text-[#A1A1AA]">No income or expenses recorded in these months.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="flex h-44 min-w-[360px] items-end gap-3 border-b border-[#27272A] px-2">
              {monthly.map((m) => (
                <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end">
                  <div className="flex h-full w-full items-end justify-center gap-1">
                    <div
                      className="w-full max-w-[22px] rounded-t bg-[#10B981]"
                      style={{ height: `${m.income > 0 ? Math.max(3, (m.income / max) * 100) : 0}%` }}
                      title={`Income ${m.income.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`}
                    />
                    <div
                      className="w-full max-w-[22px] rounded-t bg-[#EF4444]"
                      style={{ height: `${m.expenses > 0 ? Math.max(3, (m.expenses / max) * 100) : 0}%` }}
                      title={`Expenses ${m.expenses.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex min-w-[360px] gap-3 px-2 pt-1">
              {monthly.map((m) => (
                <span key={m.month} className="flex-1 truncate text-center text-[10px] text-[#71717A]">
                  {monthLabel(m.month)}
                </span>
              ))}
            </div>
            <table className="mt-3 w-full min-w-[360px] text-xs">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                  <th className="py-1.5 font-medium">Month</th>
                  <th className="py-1.5 text-right font-medium">Income</th>
                  <th className="py-1.5 text-right font-medium">Expenses</th>
                  <th className="py-1.5 text-right font-medium">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {monthly.map((m) => (
                  <tr key={m.month} className="text-[#F4F4F5]">
                    <td className="py-1.5">{monthLabel(m.month)}</td>
                    <td className="py-1.5 text-right"><Money value={m.income} /></td>
                    <td className="py-1.5 text-right"><Money value={m.expenses} /></td>
                    <td className="py-1.5 text-right"><Money value={Math.round((m.income - m.expenses) * 100) / 100} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 print:hidden">
        {links.map(([title, desc, href]) => (
          <Link
            key={href}
            href={`${href}${href.includes('receivables') || href.includes('assets') || href.includes('balance') ? '' : q}`}
            className={`${card} flex min-h-[64px] items-center justify-between gap-3 p-4 hover:border-[#E5B842]/40`}
          >
            <span>
              <span className="block text-sm font-semibold text-[#F4F4F5]">{title}</span>
              <span className="block text-[11px] text-[#A1A1AA]">{desc}</span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-[#E5B842]" />
          </Link>
        ))}
      </div>
    </div>
  );
}
