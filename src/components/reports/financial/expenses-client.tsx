'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExportMenu } from '@/components/shared/export-menu';
import { monthLabel, type ExpenseSummary, type Period } from '@/types/financial-reports';
import { FinEmpty, Money, Reconcile, ReportHeader, card, td, th } from './fin-ui';
import { PeriodPicker } from './period-picker';

type Cat = ExpenseSummary['by_category'][number];

function Share({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="hidden h-1.5 w-16 overflow-hidden rounded bg-[#27272A] sm:inline-block print:hidden">
        <span className="block h-full bg-[#E5B842]" style={{ width: `${Math.min(100, value)}%` }} />
      </span>
      <span className="w-12 tabular-nums">{value.toFixed(1)}%</span>
    </span>
  );
}

export function ExpensesClient({
  summary,
  categories,
  categoryId,
  period,
  today,
}: {
  summary: ExpenseSummary;
  categories: Array<{ id: string; name: string }>;
  categoryId: string;
  period: Period;
  today: string;
}) {
  const router = useRouter();
  const q = `?from=${period.from}&to=${period.to}`;
  const catName = categories.find((c) => c.id === categoryId)?.name;
  const subtitle = `${period.from} to ${period.to}${catName ? ` - ${catName}` : ''}`;

  function setCategory(id: string) {
    const p = new URLSearchParams({ from: period.from, to: period.to });
    if (id) p.set('category', id);
    router.push(`/reports/financial/expenses?${p}`);
  }

  return (
    <div className="space-y-5">
      <ReportHeader
        title="Expense summary"
        explain="Where the gym's money was spent, by category, by month and by who was paid. Voided expenses are left out."
        subtitle={subtitle}
        actions={
          <ExportMenu
            filename={`expense-summary-${period.from}-to-${period.to}`}
            title="Expense summary"
            subtitle={subtitle}
            rows={summary.by_category}
            columns={[
              { header: 'Category', value: (r: Cat) => r.name },
              { header: 'Entries', value: (r: Cat) => r.count, align: 'right' },
              { header: 'Amount', value: (r: Cat) => r.amount, align: 'right', money: true },
              { header: 'Share %', value: (r: Cat) => r.share, align: 'right' },
            ]}
            footer={['Total', summary.count, summary.total, summary.total > 0 ? 100 : 0]}
          />
        }
      />
      <PeriodPicker basePath="/reports/financial/expenses" from={period.from} to={period.to} today={today} extra={{ category: categoryId }} />
      <label className="block text-[11px] text-[#A1A1AA] print:hidden">
        Category
        <select
          value={categoryId}
          onChange={(e) => setCategory(e.target.value)}
          className="mt-1 block min-h-11 w-full max-w-xs rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5]"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      {summary.count === 0 ? (
        <FinEmpty>No expenses were recorded{catName ? ` for ${catName}` : ''} in this period.</FinEmpty>
      ) : (
        <>
          <div className={`${card} p-4`}>
            <p className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">Total spent</p>
            <p className="mt-1 text-2xl font-bold text-[#F4F4F5]"><Money value={summary.total} /></p>
            <p className="text-[11px] text-[#71717A]">{summary.count} {summary.count === 1 ? 'expense' : 'expenses'}</p>
          </div>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">By category</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Category</th>
                    <th className={`${th} text-right`}>Entries</th>
                    <th className={`${th} text-right`}>Amount (LKR)</th>
                    <th className={`${th} text-right`}>Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {summary.by_category.map((r) => (
                    <tr key={r.category_id}>
                      <td className={td}>
                        <Link href={`/accounting/accounts/${r.account_id}${q}`} className="hover:text-[#F5D061]">
                          {r.name}
                        </Link>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{r.count}</td>
                      <td className={`${td} text-right`}><Money value={r.amount} /></td>
                      <td className={`${td} text-right`}><Share value={r.share} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold text-[#F5D061]">
                    <td className={td}>Total</td>
                    <td className={`${td} text-right tabular-nums`}>{summary.count}</td>
                    <td className={`${td} text-right`}><Money value={summary.total} /></td>
                    <td className={`${td} text-right`}>100.0%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">By month</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Month</th>
                    <th className={`${th} text-right`}>Entries</th>
                    <th className={`${th} text-right`}>Amount (LKR)</th>
                    <th className={`${th} text-right`}>Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {summary.by_month.map((r) => (
                    <tr key={r.month}>
                      <td className={td}>{monthLabel(r.month)}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.count}</td>
                      <td className={`${td} text-right`}><Money value={r.amount} /></td>
                      <td className={`${td} text-right`}><Share value={r.share} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Top payees</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Paid to</th>
                    <th className={`${th} text-right`}>Entries</th>
                    <th className={`${th} text-right`}>Amount (LKR)</th>
                    <th className={`${th} text-right`}>Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {summary.payees.map((r) => (
                    <tr key={r.payee}>
                      <td className={td}>{r.payee}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.count}</td>
                      <td className={`${td} text-right`}><Money value={r.amount} /></td>
                      <td className={`${td} text-right`}><Share value={r.share} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <Reconcile
        label="Expense total"
        report={summary.total}
        ledger={summary.ledger_total}
      />
      {summary.difference !== 0 && (
        <p className="text-[11px] text-[#71717A]">
          A difference can come from journal entries posted by hand to these expense accounts, which are not in the expense
          list.
        </p>
      )}
    </div>
  );
}
