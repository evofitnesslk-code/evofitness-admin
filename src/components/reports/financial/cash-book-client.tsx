'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ExportMenu } from '@/components/shared/export-menu';
import { sourceLabel } from '@/types/accounting';
import { formatDate } from '@/lib/utils';
import type { CashBook, CashBookLine, Period } from '@/types/financial-reports';
import { FinEmpty, Money, ReportHeader, card, td, th } from './fin-ui';
import { PeriodPicker } from './period-picker';

const select = 'mt-1 block min-h-11 w-full rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5]';

export function CashBookClient({
  book,
  period,
  accountId,
  source,
  today,
}: {
  book: CashBook;
  period: Period;
  accountId: string;
  source: string;
  today: string;
}) {
  const router = useRouter();
  const subtitle = `${period.from} to ${period.to}`;

  function setFilter(next: { account?: string; source?: string }) {
    const p = new URLSearchParams({ from: period.from, to: period.to });
    const a = next.account ?? accountId;
    const s = next.source ?? source;
    if (a) p.set('account', a);
    if (s) p.set('source', s);
    router.push(`/reports/financial/cash-book?${p}`);
  }

  const groups = book.accounts
    .map((a) => ({ account: a, lines: book.lines.filter((l) => l.account_id === a.account_id) }))
    .filter((g) => g.lines.length > 0);
  const totalIn = book.lines.reduce((s, l) => s + Math.round(l.money_in * 100), 0) / 100;
  const totalOut = book.lines.reduce((s, l) => s + Math.round(l.money_out * 100), 0) / 100;
  const noActivity = book.accounts.every((a) => a.money_in === 0 && a.money_out === 0);

  return (
    <div className="space-y-5">
      <ReportHeader
        title="Cash and bank book"
        explain="Every movement of money in and out of Cash in Hand, the Bank Account and Other Funds, with the balance after each one."
        subtitle={subtitle}
        actions={
          <ExportMenu
            filename={`cash-and-bank-book-${period.from}-to-${period.to}`}
            title="Cash and bank book"
            subtitle={`${subtitle}${source ? ` - ${sourceLabel(source)}` : ''}`}
            rows={book.lines}
            columns={[
              { header: 'Account', value: (l: CashBookLine) => l.account },
              { header: 'Date', value: (l: CashBookLine) => l.date },
              { header: 'Entry', value: (l: CashBookLine) => l.entry_number },
              { header: 'Type', value: (l: CashBookLine) => sourceLabel(l.source_type) },
              { header: 'Description', value: (l: CashBookLine) => l.memo },
              { header: 'Money in', value: (l: CashBookLine) => l.money_in, align: 'right', money: true },
              { header: 'Money out', value: (l: CashBookLine) => l.money_out, align: 'right', money: true },
              { header: 'Balance', value: (l: CashBookLine) => l.balance, align: 'right', money: true },
            ]}
            footer={['', '', '', '', 'Total shown', totalIn, totalOut, '']}
          />
        }
      />
      <PeriodPicker
        basePath="/reports/financial/cash-book"
        from={period.from}
        to={period.to}
        today={today}
        extra={{ account: accountId, source }}
      />
      <div className="grid gap-3 sm:grid-cols-2 print:hidden">
        <label className="text-[11px] text-[#A1A1AA]">
          Account
          <select className={select} value={accountId} onChange={(e) => setFilter({ account: e.target.value })}>
            <option value="">All cash and bank accounts</option>
            {book.all_accounts.map((a) => (
              <option key={a.account_id} value={a.account_id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-[#A1A1AA]">
          Type of movement
          <select className={select} value={source} onChange={(e) => setFilter({ source: e.target.value })}>
            <option value="">All types</option>
            {book.sources.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {book.accounts.map((a) => (
          <div key={a.account_id} className={`${card} space-y-1 p-4`}>
            <Link href={`/accounting/accounts/${a.account_id}?from=${period.from}&to=${period.to}`} className="text-sm font-semibold text-[#F4F4F5] hover:text-[#F5D061]">
              {a.name}
            </Link>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-[#A1A1AA]">Opening</dt>
              <dd className="text-right"><Money value={a.opening} /></dd>
              <dt className="text-[#A1A1AA]">Money in</dt>
              <dd className="text-right"><Money value={a.money_in} /></dd>
              <dt className="text-[#A1A1AA]">Money out</dt>
              <dd className="text-right"><Money value={a.money_out} /></dd>
              <dt className="font-semibold text-[#F5D061]">Closing</dt>
              <dd className="text-right font-semibold text-[#F5D061]"><Money value={a.closing} /></dd>
            </dl>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-[#71717A]">
        The summary cards always include every type of movement. The balance column is the account&apos;s real running balance,
        even when you filter the list below by type.
      </p>

      {book.truncated && (
        <p className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs text-[#F59E0B]">
          Only the first 5,000 movements are listed. Choose a shorter period or a single account to see the rest. The summary
          cards above are complete.
        </p>
      )}

      {groups.length === 0 ? (
        <FinEmpty>
          {noActivity ? 'No money moved in or out of these accounts in this period.' : 'No movements match these filters.'}
        </FinEmpty>
      ) : (
        groups.map(({ account, lines }) => (
          <section key={account.account_id} className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">{account.name}</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Date</th>
                    <th className={th}>Description</th>
                    <th className={th}>Type</th>
                    <th className={`${th} text-right`}>In</th>
                    <th className={`${th} text-right`}>Out</th>
                    <th className={`${th} text-right`}>Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  <tr className="text-[#A1A1AA]">
                    <td className={td} colSpan={5}>Opening balance</td>
                    <td className={`${td} text-right`}><Money value={account.opening} /></td>
                  </tr>
                  {lines.map((l, i) => (
                    <tr key={`${l.entry_id}-${i}`}>
                      <td className={`${td} whitespace-nowrap text-xs text-[#A1A1AA]`}>{formatDate(l.date)}</td>
                      <td className={td}>
                        <Link href={`/accounting/journal/${l.entry_id}`} className="hover:text-[#F5D061]">
                          <span className="mr-2 text-xs tabular-nums text-[#71717A]">{l.entry_number}</span>
                          {l.memo}
                        </Link>
                      </td>
                      <td className={`${td} text-xs text-[#A1A1AA]`}>{sourceLabel(l.source_type)}</td>
                      <td className={`${td} text-right`}>{l.money_in ? <Money value={l.money_in} /> : ''}</td>
                      <td className={`${td} text-right`}>{l.money_out ? <Money value={l.money_out} /> : ''}</td>
                      <td className={`${td} text-right`}><Money value={l.balance} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold text-[#F5D061]">
                    <td className={td} colSpan={3}>Closing balance</td>
                    <td className={`${td} text-right`}><Money value={account.money_in} /></td>
                    <td className={`${td} text-right`}><Money value={account.money_out} /></td>
                    <td className={`${td} text-right`}><Money value={account.closing} /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </div>
  );
}
