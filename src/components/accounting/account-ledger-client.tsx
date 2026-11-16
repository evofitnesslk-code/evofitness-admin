'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { AccountType } from '@/types/database';
import type { LedgerRow } from '@/types/accounting';
import { fmtCents, sourceLabel } from '@/types/accounting';
import { formatDate } from '@/lib/utils';
import { DateRangeFilter } from '@/components/shared/date-range-filter';
import { ExportMenu } from '@/components/shared/export-menu';

const cents = (n: number) => Math.round(n * 100);

interface Row extends LedgerRow {
  balance: number; // cents, natural direction
}

export function AccountLedgerClient({
  account,
  rows,
  openingDebit,
  openingCredit,
  truncated,
  from,
  to,
}: {
  account: { id: string; code: string; name: string; type: AccountType };
  rows: LedgerRow[];
  openingDebit: number;
  openingCredit: number;
  truncated: boolean;
  from: string;
  to: string;
}) {
  const debitNormal = account.type === 'asset' || account.type === 'expense';
  const dir = debitNormal ? 1 : -1;

  const { lines, opening, totalDebit, totalCredit, closing } = useMemo(() => {
    const opening = dir * (cents(openingDebit) - cents(openingCredit));
    let running = opening;
    let td = 0;
    let tc = 0;
    const lines: Row[] = [];
    for (const r of rows) {
      td += cents(r.debit);
      tc += cents(r.credit);
      running += dir * (cents(r.debit) - cents(r.credit));
      lines.push({ ...r, balance: running });
    }
    return { lines, opening, totalDebit: td, totalCredit: tc, closing: running };
  }, [rows, openingDebit, openingCredit, dir]);

  const range = from || to ? `${from || 'start'} to ${to || 'today'}` : 'All dates';

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-[#F4F4F5]">
          <span className="mr-2 text-sm tabular-nums text-[#71717A]">{account.code}</span>
          {account.name}
        </h2>
        <p className="mt-0.5 text-xs capitalize text-[#A1A1AA]">{account.type} account - every movement, oldest first</p>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <DateRangeFilter basePath={`/accounting/accounts/${account.id}`} from={from} to={to} />
        <ExportMenu
          filename={`ledger-${account.code}-${from || 'start'}-${to || 'today'}`}
          title={`Account ledger - ${account.code} ${account.name}`}
          subtitle={range}
          rows={lines}
          columns={[
            { header: 'Date', value: (r) => r.entry_date },
            { header: 'Entry', value: (r) => r.entry_number },
            { header: 'Memo', value: (r) => r.description || r.memo },
            { header: 'Debit', value: (r) => (r.debit ? r.debit : null), align: 'right', money: true },
            { header: 'Credit', value: (r) => (r.credit ? r.credit : null), align: 'right', money: true },
            { header: 'Balance', value: (r) => r.balance / 100, align: 'right', money: true },
          ]}
          footer={['', '', `Opening ${fmtCents(opening)}`, totalDebit / 100, totalCredit / 100, closing / 100]}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Opening balance', opening],
          ['Total debits', totalDebit],
          ['Total credits', totalCredit],
          ['Closing balance', closing],
        ].map(([label, v]) => (
          <div key={label as string} className="card-luxury rounded-2xl border border-[#27272A] bg-[#121214] p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1AA]">{label as string}</p>
            <p className="mt-1 text-base font-bold tabular-nums text-[#F5D061]">{fmtCents(v as number)}</p>
          </div>
        ))}
      </div>

      {truncated && (
        <p className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs text-[#F59E0B]">
          Only the first 10,000 movements are shown. Narrow the date range to see the rest; the closing balance above is
          incomplete.
        </p>
      )}

      {lines.length === 0 ? (
        <div className="rounded-2xl border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          {from || to ? 'No movements in this date range.' : 'No movements in this account yet.'}
        </div>
      ) : (
        <div className="card-luxury overflow-x-auto rounded-2xl border border-[#27272A] bg-[#121214]">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-[#27272A] text-left text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Entry</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Debit</th>
                <th className="px-4 py-3 text-right">Credit</th>
                <th className="px-4 py-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]">
              {from && (
                <tr className="text-[#A1A1AA]">
                  <td className="px-4 py-2" colSpan={5}>Opening balance</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmtCents(opening)}</td>
                </tr>
              )}
              {lines.map((r) => (
                <tr key={r.line_id} className="text-[#F4F4F5]">
                  <td className="whitespace-nowrap px-4 py-2">{formatDate(r.entry_date)}</td>
                  <td className="whitespace-nowrap px-4 py-2">
                    <Link href={`/accounting/journal/${r.entry_id}`} className="text-[#F5D061] hover:underline">
                      {r.entry_number}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span>{r.description || r.memo}</span>
                    <span className="ml-2 text-[10px] text-[#71717A]">{sourceLabel(r.source_type)}</span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.debit ? fmtCents(cents(r.debit)) : ''}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.credit ? fmtCents(cents(r.credit)) : ''}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${r.balance < 0 ? 'text-[#EF4444]' : ''}`}>
                    {fmtCents(r.balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
