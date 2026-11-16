'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExportMenu } from '@/components/shared/export-menu';
import type { Period, PlRow } from '@/types/financial-reports';
import { FinEmpty, Money, ReportHeader, card, td, th } from './fin-ui';
import { PeriodPicker } from './period-picker';

interface Line {
  kind: 'section' | 'account' | 'total' | 'grand';
  label: string;
  accountId?: string;
  code?: string;
  cur: number | null;
  prev: number | null;
}

const c = (n: number) => Math.round(n * 100);
const d = (cents: number) => cents / 100;

export function ProfitLossClient({
  current,
  previous,
  prevPeriod,
  period,
  today,
}: {
  current: PlRow[];
  previous: PlRow[] | null;
  prevPeriod: Period | null;
  period: Period;
  today: string;
}) {
  const router = useRouter();
  const compare = previous !== null;

  const { lines, empty } = useMemo(() => {
    const prevMap = new Map((previous ?? []).map((r) => [r.account_id, r]));
    const curMap = new Map(current.map((r) => [r.account_id, r]));
    // union of accounts (an account may only have activity in one of the two periods)
    const all = new Map<string, PlRow>();
    for (const r of [...(previous ?? []), ...current]) all.set(r.account_id, r);
    const rows = [...all.values()].sort((a, b) => a.code.localeCompare(b.code));
    const cell = (r: PlRow) => ({
      cur: curMap.has(r.account_id) ? c(curMap.get(r.account_id)!.amount) : 0,
      prev: prevMap.has(r.account_id) ? c(prevMap.get(r.account_id)!.amount) : 0,
    });
    const income = rows.filter((r) => r.type === 'income');
    const cogs = rows.filter((r) => r.type === 'expense' && r.system_key === 'cogs');
    const exp = rows.filter((r) => r.type === 'expense' && r.system_key !== 'cogs');
    const sum = (list: PlRow[]) =>
      list.reduce((s, r) => ({ cur: s.cur + cell(r).cur, prev: s.prev + cell(r).prev }), { cur: 0, prev: 0 });
    const t = (kind: Line['kind'], label: string, v: { cur: number; prev: number }): Line => ({
      kind,
      label,
      cur: d(v.cur),
      prev: compare ? d(v.prev) : null,
    });
    const acc = (r: PlRow): Line => ({
      kind: 'account',
      label: r.name,
      code: r.code,
      accountId: r.account_id,
      cur: d(cell(r).cur),
      prev: compare ? d(cell(r).prev) : null,
    });
    const inc = sum(income);
    const cg = sum(cogs);
    const ex = sum(exp);
    const gross = { cur: inc.cur - cg.cur, prev: inc.prev - cg.prev };
    const net = { cur: gross.cur - ex.cur, prev: gross.prev - ex.prev };
    const lines: Line[] = [
      { kind: 'section', label: 'Income', cur: null, prev: null },
      ...income.map(acc),
      t('total', 'Total income', inc),
      { kind: 'section', label: 'Cost of goods sold (cost of items sold in the shop)', cur: null, prev: null },
      ...cogs.map(acc),
      t('total', 'Total cost of goods sold', cg),
      t('grand', 'Gross profit', gross),
      { kind: 'section', label: 'Expenses', cur: null, prev: null },
      ...exp.map(acc),
      t('total', 'Total expenses', ex),
      t('grand', 'Net profit', net),
    ];
    return { lines, empty: rows.length === 0 };
  }, [current, previous, compare]);

  const q = `?from=${period.from}&to=${period.to}`;
  const subtitle = `${period.from} to ${period.to}${compare && prevPeriod ? ` (compared with ${prevPeriod.from} to ${prevPeriod.to})` : ''}`;

  function toggleCompare(on: boolean) {
    const p = new URLSearchParams({ from: period.from, to: period.to });
    if (on) p.set('compare', '1');
    router.push(`/reports/financial/profit-loss?${p}`);
  }

  return (
    <div className="space-y-5">
      <ReportHeader
        title="Profit and loss"
        explain="Shows whether the gym made or lost money in the period: what came in, what it cost to earn it, and what was spent. Click an account to see every entry behind the number."
        subtitle={subtitle}
        actions={
          <ExportMenu
            filename={`profit-and-loss-${period.from}-to-${period.to}`}
            title="Profit and loss"
            subtitle={subtitle}
            rows={lines}
            columns={[
              { header: 'Account', value: (l) => (l.code ? `${l.code} ${l.label}` : l.label) },
              { header: 'Amount', value: (l) => l.cur, align: 'right', money: true },
              ...(compare ? [{ header: 'Previous period', value: (l: Line) => l.prev, align: 'right' as const, money: true }] : []),
            ]}
            footer={compare ? ['Net profit', lines[lines.length - 1].cur, lines[lines.length - 1].prev] : ['Net profit', lines[lines.length - 1].cur]}
          />
        }
      />
      <PeriodPicker basePath="/reports/financial/profit-loss" from={period.from} to={period.to} today={today} extra={compare ? { compare: '1' } : {}} />
      <label className="flex min-h-11 items-center gap-2 text-xs text-[#A1A1AA] print:hidden">
        <input type="checkbox" checked={compare} onChange={(e) => toggleCompare(e.target.checked)} />
        Compare with the previous period of the same length
      </label>

      {empty ? (
        <FinEmpty>No income or expenses were recorded in this period.</FinEmpty>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="border-b border-[#27272A] text-left">
                <th className={th}>Account</th>
                <th className={`${th} text-right`}>Amount (LKR)</th>
                {compare && <th className={`${th} text-right`}>Previous</th>}
                {compare && <th className={`${th} text-right`}>Change</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {lines.map((l, i) => {
                if (l.kind === 'section')
                  return (
                    <tr key={i} className="bg-[#18181B]">
                      <td colSpan={compare ? 4 : 2} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-[#E5B842]">
                        {l.label}
                      </td>
                    </tr>
                  );
                const strong = l.kind !== 'account';
                return (
                  <tr key={i} className={strong ? 'font-semibold text-[#F4F4F5]' : 'text-[#D4D4D8]'}>
                    <td className={`${td} ${l.kind === 'account' ? 'pl-8' : ''}`}>
                      {l.accountId ? (
                        <Link href={`/accounting/accounts/${l.accountId}${q}`} className="hover:text-[#F5D061]">
                          <span className="mr-2 text-xs tabular-nums text-[#71717A]">{l.code}</span>
                          {l.label}
                        </Link>
                      ) : (
                        l.label
                      )}
                    </td>
                    <td className={`${td} text-right`}><Money value={l.cur ?? 0} /></td>
                    {compare && <td className={`${td} text-right`}><Money value={l.prev ?? 0} /></td>}
                    {compare && <td className={`${td} text-right`}><Money value={d(c(l.cur ?? 0) - c(l.prev ?? 0))} /></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-[#71717A]">
        Amounts in (brackets) are negative. A negative net profit means a loss. Vendor commissions, trainer commissions and
        depreciation are included under expenses.
      </p>
    </div>
  );
}
