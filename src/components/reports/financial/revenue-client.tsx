'use client';

import Link from 'next/link';
import { ExportMenu } from '@/components/shared/export-menu';
import type { Period, RevenueChannels } from '@/types/financial-reports';
import { FinEmpty, Money, ReportHeader, card, td, th } from './fin-ui';
import { PeriodPicker } from './period-picker';

type Channel = RevenueChannels['channels'][number];

export function RevenueClient({ data, period, today }: { data: RevenueChannels; period: Period; today: string }) {
  const subtitle = `${period.from} to ${period.to}`;
  const q = `?from=${period.from}&to=${period.to}`;
  const sum = (key: 'orders' | 'gross' | 'commission' | 'net') =>
    data.channels.reduce((s, c) => s + Math.round(c[key] * 100), 0) / 100;
  const totals = { orders: data.channels.reduce((s, c) => s + c.orders, 0), gross: sum('gross'), commission: sum('commission'), net: sum('net') };
  const empty = data.income.length === 0 && data.channels.length === 0;

  return (
    <div className="space-y-5">
      <ReportHeader
        title="Revenue by channel"
        explain="Where the gym's income came from: memberships, personal training and shop sales, and how many memberships were sold directly versus through each vendor app."
        subtitle={subtitle}
        actions={
          <ExportMenu
            filename={`revenue-by-channel-${period.from}-to-${period.to}`}
            title="Membership sales by channel"
            subtitle={subtitle}
            rows={data.channels}
            columns={[
              { header: 'Channel', value: (c: Channel) => c.channel },
              { header: 'Orders', value: (c: Channel) => c.orders, align: 'right' },
              { header: 'Gross sales', value: (c: Channel) => c.gross, align: 'right', money: true },
              { header: 'Commission', value: (c: Channel) => c.commission, align: 'right', money: true },
              { header: 'Net', value: (c: Channel) => c.net, align: 'right', money: true },
            ]}
            footer={['Total', totals.orders, totals.gross, totals.commission, totals.net]}
          />
        }
      />
      <PeriodPicker basePath="/reports/financial/revenue" from={period.from} to={period.to} today={today} />

      {empty ? (
        <FinEmpty>No income or membership sales were recorded in this period.</FinEmpty>
      ) : (
        <>
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Income by type</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[360px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Income</th>
                    <th className={`${th} text-right`}>Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {data.income.map((r) => (
                    <tr key={r.account_id}>
                      <td className={td}>
                        <Link href={`/accounting/accounts/${r.account_id}${q}`} className="hover:text-[#F5D061]">
                          <span className="mr-2 text-xs tabular-nums text-[#71717A]">{r.code}</span>
                          {r.name}
                        </Link>
                      </td>
                      <td className={`${td} text-right`}><Money value={r.amount} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold text-[#F5D061]">
                    <td className={td}>Total income</td>
                    <td className={`${td} text-right`}><Money value={data.income_total} /></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-[#71717A]">
              Income is net of cancellations: refunds and cancelled balances reduce membership income on the day they happen.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Membership sales: direct vs vendor apps</h3>
            {data.channels.length === 0 ? (
              <FinEmpty>No memberships were sold in this period.</FinEmpty>
            ) : (
              <div className={`${card} overflow-x-auto`}>
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-[#27272A] text-left">
                      <th className={th}>Channel</th>
                      <th className={`${th} text-right`}>Orders</th>
                      <th className={`${th} text-right`}>Gross (LKR)</th>
                      <th className={`${th} text-right`}>Commission</th>
                      <th className={`${th} text-right`}>Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                    {data.channels.map((c) => (
                      <tr key={c.vendor_id ?? 'direct'}>
                        <td className={td}>
                          {c.vendor_id ? (
                            <Link href={`/vendors/${c.vendor_id}`} className="hover:text-[#F5D061]">
                              {c.channel}
                            </Link>
                          ) : (
                            c.channel
                          )}
                        </td>
                        <td className={`${td} text-right tabular-nums`}>{c.orders}</td>
                        <td className={`${td} text-right`}><Money value={c.gross} /></td>
                        <td className={`${td} text-right`}><Money value={c.commission} /></td>
                        <td className={`${td} text-right`}><Money value={c.net} /></td>
                      </tr>
                    ))}
                    <tr className="font-semibold text-[#F5D061]">
                      <td className={td}>Total</td>
                      <td className={`${td} text-right tabular-nums`}>{totals.orders}</td>
                      <td className={`${td} text-right`}><Money value={totals.gross} /></td>
                      <td className={`${td} text-right`}><Money value={totals.commission} /></td>
                      <td className={`${td} text-right`}><Money value={totals.net} /></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-[#71717A]">
              Counted by sale date. Gross is what the member was charged; net is what the gym keeps after the vendor
              commission.
              {data.cancelled_count > 0 &&
                ` ${data.cancelled_count} cancelled ${data.cancelled_count === 1 ? 'membership' : 'memberships'} sold in this period (gross ${data.cancelled_gross.toLocaleString('en-LK', { minimumFractionDigits: 2 })}) ${data.cancelled_count === 1 ? 'is' : 'are'} not counted above.`}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
