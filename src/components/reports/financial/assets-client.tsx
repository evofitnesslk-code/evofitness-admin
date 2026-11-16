'use client';

import Link from 'next/link';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate } from '@/lib/utils';
import type { AssetSummary } from '@/types/financial-reports';
import { FinEmpty, Money, Reconcile, ReportHeader, card, td, th } from './fin-ui';

type Cat = AssetSummary['by_category'][number];

export function AssetsReportClient({ data, today }: { data: AssetSummary; today: string }) {
  const subtitle = `As of ${today}`;
  return (
    <div className="space-y-5">
      <ReportHeader
        title="Asset register report"
        explain="The gym's equipment and other long-lived purchases: what each cost, how much value has been used up (depreciation) and what it is still worth on the books."
        subtitle={subtitle}
        actions={
          <ExportMenu
            filename={`asset-register-${today}`}
            title="Asset register by category"
            subtitle={subtitle}
            rows={data.by_category}
            columns={[
              { header: 'Category', value: (c: Cat) => c.category },
              { header: 'Assets', value: (c: Cat) => c.count, align: 'right' },
              { header: 'Cost', value: (c: Cat) => c.cost, align: 'right', money: true },
              { header: 'Accumulated depreciation', value: (c: Cat) => c.accumulated, align: 'right', money: true },
              { header: 'Book value', value: (c: Cat) => c.book_value, align: 'right', money: true },
            ]}
            footer={['Total', data.count, data.cost, data.accumulated, data.book_value]}
          />
        }
      />

      {data.count === 0 ? (
        <FinEmpty>No assets are registered yet.{data.disposed_count > 0 ? ` ${data.disposed_count} disposed.` : ''}</FinEmpty>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ['Cost', data.cost],
              ['Accumulated depreciation', data.accumulated],
              ['Book value (net)', data.book_value],
            ].map(([label, value]) => (
              <div key={label as string} className={`${card} p-4`}>
                <p className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">{label as string}</p>
                <p className="mt-1 text-xl font-bold text-[#F4F4F5]"><Money value={value as number} /></p>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <Reconcile label="Asset cost" report={data.cost} ledger={data.ledger_cost} href="/accounting" />
            <Reconcile label="Accumulated depreciation" report={data.accumulated} ledger={data.ledger_accumulated} href="/accounting" />
            {(data.cost !== data.ledger_cost || data.accumulated !== data.ledger_accumulated) && (
              <p className="text-[11px] text-[#71717A]">
                A difference can mean assets or depreciation were entered by journal or opening balances instead of the asset
                register.
              </p>
            )}
          </div>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">By category</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Category</th>
                    <th className={`${th} text-right`}>Assets</th>
                    <th className={`${th} text-right`}>Cost (LKR)</th>
                    <th className={`${th} text-right`}>Depreciation</th>
                    <th className={`${th} text-right`}>Book value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {data.by_category.map((c) => (
                    <tr key={c.category}>
                      <td className={td}>{c.category}</td>
                      <td className={`${td} text-right tabular-nums`}>{c.count}</td>
                      <td className={`${td} text-right`}><Money value={c.cost} /></td>
                      <td className={`${td} text-right`}><Money value={c.accumulated} /></td>
                      <td className={`${td} text-right`}><Money value={c.book_value} /></td>
                    </tr>
                  ))}
                  <tr className="font-semibold text-[#F5D061]">
                    <td className={td}>Total</td>
                    <td className={`${td} text-right tabular-nums`}>{data.count}</td>
                    <td className={`${td} text-right`}><Money value={data.cost} /></td>
                    <td className={`${td} text-right`}><Money value={data.accumulated} /></td>
                    <td className={`${td} text-right`}><Money value={data.book_value} /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F4F4F5]">Every asset</h3>
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-[#27272A] text-left">
                    <th className={th}>Asset</th>
                    <th className={th}>Category</th>
                    <th className={th}>Bought</th>
                    <th className={`${th} text-right`}>Cost</th>
                    <th className={`${th} text-right`}>Depreciation</th>
                    <th className={`${th} text-right`}>Book value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A] text-[#F4F4F5]">
                  {data.assets.map((a) => (
                    <tr key={a.id}>
                      <td className={td}>
                        <Link href={`/assets/${a.id}`} className="hover:text-[#F5D061]">
                          <span className="mr-2 text-xs tabular-nums text-[#71717A]">{a.code}</span>
                          {a.name}
                        </Link>
                      </td>
                      <td className={`${td} text-xs text-[#A1A1AA]`}>{a.category}</td>
                      <td className={`${td} whitespace-nowrap text-xs text-[#A1A1AA]`}>{formatDate(a.purchase_date)}</td>
                      <td className={`${td} text-right`}><Money value={a.cost} /></td>
                      <td className={`${td} text-right`}><Money value={a.accumulated} /></td>
                      <td className={`${td} text-right`}><Money value={a.book_value} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.disposed_count > 0 && (
              <p className="text-[11px] text-[#71717A]">
                {data.disposed_count} disposed {data.disposed_count === 1 ? 'asset is' : 'assets are'} not included.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
