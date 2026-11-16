'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { ExportMenu } from '@/components/shared/export-menu';
import { fm, type BalanceSheetRow } from '@/types/financial-reports';
import { FinEmpty, Money, ReportHeader, card, td, th } from './fin-ui';
import { PeriodPicker } from './period-picker';

interface Line {
  kind: 'section' | 'group' | 'account' | 'subtotal' | 'total';
  label: string;
  code?: string;
  accountId?: string | null;
  amount: number | null;
}

const GROUP_ORDER = [
  'Cash and bank',
  'Receivables',
  'Inventory',
  'Fixed assets (net of depreciation)',
  'Other assets',
];

export function BalanceSheetClient({
  rows,
  asOf,
  today,
}: {
  rows: BalanceSheetRow[];
  asOf: string;
  today: string;
}) {
  const { lines, totals } = useMemo(() => {
    const summary = (key: string) => rows.find((r) => r.kind === 'summary' && r.system_key === key)?.amount ?? 0;
    const totals = {
      assets: summary('total_assets'),
      liabilities: summary('total_liabilities'),
      equity: summary('total_equity'),
      diff: summary('difference'),
    };
    const accounts = rows.filter((r) => r.kind === 'account');
    const lines: Line[] = [];

    const sectionLines = (section: BalanceSheetRow['section'], title: string, totalLabel: string, total: number) => {
      const inSection = accounts.filter((r) => r.section === section);
      lines.push({ kind: 'section', label: title, amount: null });
      const groups = [...new Set(inSection.map((r) => r.grp ?? ''))].sort((a, b) => {
        const ia = GROUP_ORDER.indexOf(a);
        const ib = GROUP_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
      for (const g of groups) {
        const items = inSection.filter((r) => (r.grp ?? '') === g);
        const showGroup = section === 'assets';
        if (showGroup) lines.push({ kind: 'group', label: g, amount: null });
        for (const r of items)
          lines.push({ kind: 'account', label: r.name, code: r.code, accountId: r.account_id, amount: r.amount });
        if (showGroup) lines.push({ kind: 'subtotal', label: `Total ${g.toLowerCase()}`, amount: items[0]?.grp_total ?? 0 });
      }
      lines.push({ kind: 'total', label: totalLabel, amount: total });
    };

    sectionLines('assets', 'Assets (what the gym owns)', 'Total assets', totals.assets);
    sectionLines('liabilities', 'Liabilities (what the gym owes)', 'Total liabilities', totals.liabilities);
    sectionLines('equity', 'Equity (the owner’s share)', 'Total equity', totals.equity);
    return { lines, totals };
  }, [rows]);

  const liabEquity = Math.round((totals.liabilities + totals.equity) * 100) / 100;
  const balanced = Math.round(totals.diff * 100) === 0;
  const q = `?to=${asOf}`;

  return (
    <div className="space-y-5">
      <ReportHeader
        title="Balance sheet"
        explain="A snapshot on one day: what the gym owns (assets), what it owes (liabilities) and what is left for the owner (equity). Assets must always equal liabilities plus equity."
        subtitle={`As of ${asOf}`}
        actions={
          <ExportMenu
            filename={`balance-sheet-${asOf}`}
            title="Balance sheet"
            subtitle={`As of ${asOf}`}
            rows={lines}
            columns={[
              { header: 'Item', value: (l: Line) => (l.code ? `${l.code} ${l.label}` : l.label) },
              { header: 'Amount', value: (l: Line) => l.amount, align: 'right', money: true },
            ]}
            footer={['Difference (assets - liabilities - equity)', totals.diff]}
          />
        }
      />
      <PeriodPicker basePath="/reports/financial/balance-sheet" from="" to={asOf} today={today} mode="asof" />

      {!rows.some((r) => r.kind === 'account') ? (
        <FinEmpty>Nothing had been recorded in the books by {asOf}.</FinEmpty>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-[#27272A] text-left">
                <th className={th}>Item</th>
                <th className={`${th} text-right`}>Amount (LKR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {lines.map((l, i) => {
                if (l.kind === 'section')
                  return (
                    <tr key={i} className="bg-[#18181B]">
                      <td colSpan={2} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-[#E5B842]">
                        {l.label}
                      </td>
                    </tr>
                  );
                if (l.kind === 'group')
                  return (
                    <tr key={i}>
                      <td colSpan={2} className="px-4 pb-1 pt-3 text-xs font-semibold text-[#D4D4D8]">
                        {l.label}
                      </td>
                    </tr>
                  );
                const bold = l.kind === 'subtotal' || l.kind === 'total';
                return (
                  <tr key={i} className={bold ? 'font-semibold text-[#F4F4F5]' : 'text-[#D4D4D8]'}>
                    <td className={`${td} ${l.kind === 'account' ? 'pl-8' : ''}`}>
                      {l.accountId ? (
                        <Link href={`/accounting/accounts/${l.accountId}${q}`} className="hover:text-[#F5D061]">
                          <span className="mr-2 text-xs tabular-nums text-[#71717A]">{l.code}</span>
                          {l.label}
                        </Link>
                      ) : (
                        <>
                          {l.code && <span className="mr-2 text-xs tabular-nums text-[#71717A]">{l.code}</span>}
                          {l.label}
                        </>
                      )}
                    </td>
                    <td className={`${td} text-right`}><Money value={l.amount ?? 0} /></td>
                  </tr>
                );
              })}
              <tr className="font-semibold text-[#F5D061]">
                <td className={td}>Total liabilities + equity</td>
                <td className={`${td} text-right tabular-nums`}>{fm(liabEquity)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div
        className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-semibold ${
          balanced ? 'border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]' : 'border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]'
        }`}
      >
        {balanced ? <CheckCircle2 className="mt-0.5 h-4 w-4" /> : <AlertTriangle className="mt-0.5 h-4 w-4" />}
        <span>
          {balanced
            ? `Balanced: total assets ${fm(totals.assets)} equal liabilities plus equity ${fm(liabEquity)}.`
            : `Out of balance by ${fm(Math.abs(totals.diff))}: total assets ${fm(totals.assets)} vs liabilities plus equity ${fm(liabEquity)}.`}
        </span>
      </div>
      <p className="text-[11px] text-[#71717A]">
        “Retained earnings / profit to date” is all income minus all expenses from the start of the books up to the chosen
        date. Accumulated depreciation reduces the value of equipment and is shown in (brackets).
      </p>
    </div>
  );
}
