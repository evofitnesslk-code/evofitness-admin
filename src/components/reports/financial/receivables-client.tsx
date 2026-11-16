'use client';

import Link from 'next/link';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate } from '@/lib/utils';
import { BUCKET_LABELS, BUCKET_ORDER, type Receivables } from '@/types/financial-reports';
import { FinEmpty, Money, Reconcile, ReportHeader, card, td, th } from './fin-ui';

type MemberRow = Receivables['members']['rows'][number];
type VendorRow = Receivables['vendors']['rows'][number];

export function ReceivablesClient({ data }: { data: Receivables }) {
  const { members, vendors } = data;
  const buckets = BUCKET_ORDER.map((b) => members.buckets.find((x) => x.bucket === b) ?? { bucket: b, count: 0, amount: 0 });
  const subtitle = `As of ${data.as_of}`;
  const memberTotals = Math.round(members.rows.reduce((s, r) => s + r.balance * 100, 0)) / 100;

  return (
    <div className="space-y-6">
      <ReportHeader
        title="Receivables"
        explain="Money the gym is still owed: unpaid balances on member memberships, and sales made through vendor apps that the vendor has not yet paid out. Always shown as of today."
        subtitle={subtitle}
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Owed by members</h3>
          <ExportMenu
            filename={`receivables-members-${data.as_of}`}
            title="Receivables - owed by members"
            subtitle={subtitle}
            rows={members.rows}
            columns={[
              { header: 'Invoice', value: (r: MemberRow) => r.invoice },
              { header: 'Member', value: (r: MemberRow) => r.member },
              { header: 'Plan', value: (r: MemberRow) => r.plan },
              { header: 'Total', value: (r: MemberRow) => r.total_due, align: 'right', money: true },
              { header: 'Paid', value: (r: MemberRow) => r.paid, align: 'right', money: true },
              { header: 'Balance', value: (r: MemberRow) => r.balance, align: 'right', money: true },
              { header: 'Due date', value: (r: MemberRow) => r.due_date ?? '' },
              { header: 'Days overdue', value: (r: MemberRow) => r.days_overdue, align: 'right' },
            ]}
            footer={['', 'Total listed', '', '', '', memberTotals, '', '']}
          />
        </div>
        <div className={`${card} p-4`}>
          <p className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">Total owed by members</p>
          <p className="mt-1 text-2xl font-bold text-[#F4F4F5]"><Money value={members.total} /></p>
          <p className="text-[11px] text-[#71717A]">{members.count} {members.count === 1 ? 'membership' : 'memberships'} with a balance</p>
        </div>
        <Reconcile label="Members receivable" report={members.total} ledger={members.ledger} href="/accounting" />

        {members.count === 0 ? (
          <FinEmpty>No member owes the gym anything right now.</FinEmpty>
        ) : (
          <>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[360px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Ageing (by balance due date)</th>
                    <th className={`${th} text-right`}>Memberships</th>
                    <th className={`${th} text-right`}>Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {buckets.map((b) => (
                    <tr key={b.bucket} className={b.count === 0 ? 'text-[#71717A]' : ''}>
                      <td className={td}>{BUCKET_LABELS[b.bucket]}</td>
                      <td className={`${td} text-right tabular-nums`}>{b.count}</td>
                      <td className={`${td} text-right`}><Money value={b.amount} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold text-[#F5D061]">
                    <td className={td}>Total</td>
                    <td className={`${td} text-right tabular-nums`}>{members.count}</td>
                    <td className={`${td} text-right`}><Money value={members.total} /></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Invoice</th>
                    <th className={th}>Member</th>
                    <th className={th}>Plan</th>
                    <th className={`${th} text-right`}>Total</th>
                    <th className={`${th} text-right`}>Paid</th>
                    <th className={`${th} text-right`}>Balance</th>
                    <th className={th}>Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {members.rows.map((r) => (
                    <tr key={r.membership_id}>
                      <td className={td}>
                        <Link href={`/memberships/${r.membership_id}`} className="text-[#F5D061] hover:underline">
                          {r.invoice}
                        </Link>
                      </td>
                      <td className={td}>{r.member}</td>
                      <td className={`${td} text-xs text-[#A1A1AA]`}>{r.plan}</td>
                      <td className={`${td} text-right`}><Money value={r.total_due} /></td>
                      <td className={`${td} text-right`}><Money value={r.paid} /></td>
                      <td className={`${td} text-right font-semibold`}><Money value={r.balance} /></td>
                      <td className={`${td} whitespace-nowrap text-xs ${r.days_overdue > 0 ? 'text-[#EF4444]' : 'text-[#A1A1AA]'}`}>
                        {r.due_date ? `${formatDate(r.due_date)}${r.days_overdue > 0 ? ` (${r.days_overdue}d late)` : ''}` : 'Not set'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {members.rows.length < members.count && (
              <p className="text-[11px] text-[#F59E0B]">
                Only the first {members.rows.length} of {members.count} memberships are listed (oldest due dates first). The
                totals above include all of them.
              </p>
            )}
          </>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Owed by vendor apps</h3>
          <ExportMenu
            filename={`receivables-vendors-${data.as_of}`}
            title="Receivables - owed by vendor apps"
            subtitle={subtitle}
            rows={vendors.rows}
            columns={[
              { header: 'Vendor app', value: (r: VendorRow) => r.vendor },
              { header: 'Orders', value: (r: VendorRow) => r.orders, align: 'right' },
              { header: 'Sold', value: (r: VendorRow) => r.sold, align: 'right', money: true },
              { header: 'Commission', value: (r: VendorRow) => r.commission, align: 'right', money: true },
              { header: 'Net owed', value: (r: VendorRow) => r.net_owed, align: 'right', money: true },
              { header: 'Paid out', value: (r: VendorRow) => r.paid_out, align: 'right', money: true },
              { header: 'Outstanding', value: (r: VendorRow) => r.outstanding, align: 'right', money: true },
            ]}
            footer={['Total', '', '', '', '', '', vendors.total]}
          />
        </div>
        <Reconcile label="Vendor app receivable" report={vendors.total} ledger={vendors.ledger} href="/accounting" />
        {vendors.rows.length === 0 ? (
          <FinEmpty>No vendor app sales yet.</FinEmpty>
        ) : (
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-[#27272A] text-left">
                  <th className={th}>Vendor app</th>
                  <th className={`${th} text-right`}>Orders</th>
                  <th className={`${th} text-right`}>Sold</th>
                  <th className={`${th} text-right`}>Commission</th>
                  <th className={`${th} text-right`}>Paid out</th>
                  <th className={`${th} text-right`}>Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                {vendors.rows.map((r) => (
                  <tr key={r.vendor_id}>
                    <td className={td}>
                      <Link href={`/vendors/${r.vendor_id}`} className="hover:text-[#F5D061]">
                        {r.vendor}
                      </Link>
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{r.orders}</td>
                    <td className={`${td} text-right`}><Money value={r.sold} /></td>
                    <td className={`${td} text-right`}><Money value={r.commission} /></td>
                    <td className={`${td} text-right`}><Money value={r.paid_out} /></td>
                    <td className={`${td} text-right font-semibold`}><Money value={r.outstanding} /></td>
                  </tr>
                ))}
                <tr className="font-semibold text-[#F5D061]">
                  <td className={td} colSpan={5}>Total outstanding</td>
                  <td className={`${td} text-right`}><Money value={vendors.total} /></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
