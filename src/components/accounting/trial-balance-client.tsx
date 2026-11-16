'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { AccountBalance } from '@/types/database';
import { fmtCents } from '@/types/accounting';
import { DateRangeFilter } from '@/components/shared/date-range-filter';
import { ExportMenu } from '@/components/shared/export-menu';

const cents = (n: number) => Math.round(n * 100);

interface Row {
  id: string;
  code: string;
  name: string;
  debit: number; // cents
  credit: number; // cents
}

export function TrialBalanceClient({ rows, from, to }: { rows: AccountBalance[]; from: string; to: string }) {
  const [showZero, setShowZero] = useState(false);

  const { lines, totalDebit, totalCredit } = useMemo(() => {
    const all: Row[] = rows.map((r) => {
      const net = cents(r.total_debit) - cents(r.total_credit);
      return { id: r.account_id, code: r.code, name: r.name, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    });
    const lines = showZero ? all : all.filter((r) => r.debit || r.credit);
    return {
      lines,
      totalDebit: all.reduce((s, r) => s + r.debit, 0),
      totalCredit: all.reduce((s, r) => s + r.credit, 0),
    };
  }, [rows, showZero]);

  const matches = totalDebit === totalCredit;
  const range = `${from ? `From ${from} ` : ''}${to ? `as of ${to}` : 'to date'}`;

  return (
    <div className="space-y-5">
      <p className="text-xs text-[#A1A1AA]">
        Every account&apos;s net balance, split into Debit and Credit columns. The two totals must match. Leave “From” empty to
        include everything since the books began.
      </p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <DateRangeFilter basePath="/accounting/trial-balance" from={from} to={to} />
        <ExportMenu
          filename={`trial-balance-${to || 'to-date'}`}
          title="Trial balance"
          subtitle={range}
          rows={lines}
          columns={[
            { header: 'Code', value: (r) => r.code },
            { header: 'Account', value: (r) => r.name },
            { header: 'Debit', value: (r) => (r.debit ? r.debit / 100 : null), align: 'right', money: true },
            { header: 'Credit', value: (r) => (r.credit ? r.credit / 100 : null), align: 'right', money: true },
          ]}
          footer={['', 'Total', totalDebit / 100, totalCredit / 100]}
        />
      </div>

      <label className="flex min-h-11 items-center gap-2 text-xs text-[#A1A1AA]">
        <input type="checkbox" checked={showZero} onChange={(e) => setShowZero(e.target.checked)} />
        Show accounts with no balance
      </label>

      {lines.length === 0 ? (
        <div className="rounded-2xl border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          {from || to ? 'No balances in this period.' : 'No entries have been posted yet.'}
        </div>
      ) : (
        <div className="card-luxury overflow-x-auto rounded-2xl border border-[#27272A] bg-[#121214]">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-[#27272A] text-left text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3 text-right">Debit</th>
                <th className="px-4 py-3 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {lines.map((r) => (
                <tr key={r.id} className="text-[#F4F4F5]">
                  <td className="px-4 py-2">
                    <Link href={`/accounting/accounts/${r.id}`} className="hover:text-[#F5D061]">
                      <span className="mr-2 text-xs tabular-nums text-[#71717A]">{r.code}</span>
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.debit ? fmtCents(r.debit) : ''}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.credit ? fmtCents(r.credit) : ''}</td>
                </tr>
              ))}
              <tr className="font-semibold text-[#F5D061]">
                <td className="px-4 py-3">Total</td>
                <td className="px-4 py-3 text-right tabular-nums">{fmtCents(totalDebit)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{fmtCents(totalCredit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <p className={`text-xs font-semibold ${matches ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
        {matches ? 'Debits and credits match.' : `Totals differ by ${fmtCents(Math.abs(totalDebit - totalCredit))}.`}
      </p>
    </div>
  );
}
