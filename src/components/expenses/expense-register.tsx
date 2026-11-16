'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Loader2, Search } from 'lucide-react';
import { voidExpense } from '@/app/actions/expenses';
import { DateRangeFilter } from '@/components/shared/date-range-filter';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate } from '@/lib/utils';
import type { ExportColumn } from '@/lib/export';
import type { Expense, ExpenseCategory } from '@/types/expenses';
import { formatCents, toCents } from './money';

const input =
  'min-h-11 rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#E5B842]/60 focus:outline-none [color-scheme:dark]';

const exportColumns: ExportColumn<Expense>[] = [
  { header: 'Date', value: (e) => e.expense_date },
  { header: 'Voucher No.', value: (e) => e.voucher_no },
  { header: 'Expense Category', value: (e) => e.expense_categories?.name ?? '' },
  { header: 'Description', value: (e) => e.description },
  { header: 'Supplier / Payee', value: (e) => e.payee ?? '' },
  { header: 'Cash', value: (e) => e.cash_amount, money: true },
  { header: 'Bank', value: (e) => e.bank_amount, money: true },
  { header: 'Other', value: (e) => e.other_amount, money: true },
  { header: 'On Credit', value: (e) => e.payable_amount, money: true },
  { header: 'Total Expense', value: (e) => e.total, money: true },
  { header: 'Remarks', value: (e) => [e.remarks, e.voided_at ? `VOID: ${e.void_reason}` : ''].filter(Boolean).join(' | ') },
];

export function ExpenseRegister({
  expenses,
  categories,
  isAdmin,
  from,
  to,
  loadError,
}: {
  expenses: Expense[];
  categories: ExpenseCategory[];
  isAdmin: boolean;
  from: string;
  to: string;
  loadError?: string;
}) {
  const router = useRouter();
  const [categoryId, setCategoryId] = useState('');
  const [query, setQuery] = useState('');
  const [showVoided, setShowVoided] = useState(false);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const [reason, setReason] = useState('');
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((e) => {
      if (!showVoided && e.voided_at) return false;
      if (categoryId && e.category_id !== categoryId) return false;
      if (!q) return true;
      return [e.voucher_no, e.description, e.payee ?? ''].some((v) => v.toLowerCase().includes(q));
    });
  }, [expenses, categoryId, query, showVoided]);

  const totals = useMemo(() => {
    let cash = 0, bank = 0, other = 0, credit = 0;
    for (const e of rows) {
      if (e.voided_at) continue;
      cash += toCents(e.cash_amount);
      bank += toCents(e.bank_amount);
      other += toCents(e.other_amount);
      credit += toCents(e.payable_amount);
    }
    return { cash, bank, other, credit, total: cash + bank + other + credit };
  }, [rows]);

  const exportRows = rows;
  const voidedCount = expenses.filter((e) => e.voided_at).length;

  async function confirmVoid() {
    if (!voiding || voidBusy) return;
    if (!reason.trim()) return setVoidError('A reason is required.');
    setVoidBusy(true);
    setVoidError(null);
    const res = await voidExpense(voiding.id, reason);
    setVoidBusy(false);
    if (res.error) return setVoidError(res.error);
    setVoiding(null);
    setReason('');
    router.refresh();
  }

  const num = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums';

  return (
    <section className="card-luxury space-y-4 rounded-2xl bg-[#121214] p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <DateRangeFilter basePath="/expenses" from={from} to={to} />
        <ExportMenu
          filename={`expenses-${from || 'all'}-${to || 'all'}`}
          title="Daily Expense Register"
          subtitle={`${from || 'Start'} to ${to || 'Today'}`}
          columns={exportColumns}
          rows={exportRows}
          footer={['', '', '', '', 'Total', totals.cash / 100, totals.bank / 100, totals.other / 100, totals.credit / 100, totals.total / 100, '']}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search voucher, description, payee"
            className={`${input} w-full pl-9`}
            aria-label="Search expenses"
          />
        </div>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={input} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.is_active ? '' : ' (archived)'}
            </option>
          ))}
        </select>
        {voidedCount > 0 && (
          <label className="inline-flex min-h-11 items-center gap-2 text-xs text-[#A1A1AA]">
            <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} className="h-4 w-4" />
            Show voided ({voidedCount})
          </label>
        )}
      </div>

      {loadError ? (
        <p role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
          {loadError}
        </p>
      ) : expenses.length === 0 ? (
        <p className="py-10 text-center text-sm text-[#A1A1AA]">No expenses recorded in this period yet.</p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-[#A1A1AA]">No expenses match your filters.</p>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1040px] text-left text-xs text-[#D4D4D8]">
              <thead className="bg-[#18181B] text-[11px] uppercase tracking-wide text-[#A1A1AA]">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Voucher</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">Description</th>
                  <th className="px-3 py-2.5">Supplier / Payee</th>
                  <th className="px-3 py-2.5 text-right">Cash</th>
                  <th className="px-3 py-2.5 text-right">Bank</th>
                  <th className="px-3 py-2.5 text-right">Other</th>
                  <th className="px-3 py-2.5 text-right">On credit</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Remarks</th>
                  {isAdmin && <th className="px-3 py-2.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {rows.map((e) => (
                  <tr key={e.id} className={e.voided_at ? 'text-[#71717A] line-through decoration-[#71717A]/60' : 'hover:bg-[#18181B]'}>
                    <td className="whitespace-nowrap px-3 py-2.5">{formatDate(e.expense_date + 'T00:00:00')}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono">{e.voucher_no}</td>
                    <td className="px-3 py-2.5">{e.expense_categories?.name ?? '-'}</td>
                    <td className="px-3 py-2.5">
                      {e.description}
                      {e.voided_at && (
                        <span className="ml-2 inline-block rounded-full bg-[#EF4444]/15 px-2 py-0.5 text-[10px] font-medium text-[#EF4444] no-underline">
                          Voided
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">{e.payee ?? ''}</td>
                    <td className={num}>{e.cash_amount ? formatCents(toCents(e.cash_amount)) : ''}</td>
                    <td className={num}>{e.bank_amount ? formatCents(toCents(e.bank_amount)) : ''}</td>
                    <td className={num}>{e.other_amount ? formatCents(toCents(e.other_amount)) : ''}</td>
                    <td className={num}>{e.payable_amount ? formatCents(toCents(e.payable_amount)) : ''}</td>
                    <td className={`${num} font-semibold ${e.voided_at ? '' : 'text-[#F4F4F5]'}`}>{formatCents(toCents(e.total))}</td>
                    <td className="px-3 py-2.5">{e.voided_at ? `Void: ${e.void_reason}` : (e.remarks ?? '')}</td>
                    {isAdmin && (
                      <td className="px-3 py-2.5 no-underline">
                        {!e.voided_at && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoiding(e);
                              setReason('');
                              setVoidError(null);
                            }}
                            className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[#EF4444] hover:bg-[#EF4444]/10"
                            aria-label={`Void ${e.voucher_no}`}
                          >
                            <Ban className="h-3.5 w-3.5" /> Void
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-[#E5B842]/35 bg-[#18181B] font-semibold text-[#F4F4F5]">
                <tr>
                  <td className="px-3 py-3" colSpan={5}>
                    Totals ({rows.filter((e) => !e.voided_at).length} entries)
                  </td>
                  <td className={num}>{formatCents(totals.cash)}</td>
                  <td className={num}>{formatCents(totals.bank)}</td>
                  <td className={num}>{formatCents(totals.other)}</td>
                  <td className={num}>{formatCents(totals.credit)}</td>
                  <td className={`${num} text-[#E5B842]`}>{formatCents(totals.total)}</td>
                  <td colSpan={isAdmin ? 2 : 1} />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden">
            {rows.map((e) => (
              <li key={e.id} className={`rounded-xl border border-[#27272A] bg-[#09090B] p-3 ${e.voided_at ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-sm font-medium text-[#F4F4F5] ${e.voided_at ? 'line-through' : ''}`}>{e.description}</p>
                    <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                      {formatDate(e.expense_date + 'T00:00:00')} · {e.voucher_no} · {e.expense_categories?.name ?? '-'}
                    </p>
                    {e.payee && <p className="text-[11px] text-[#A1A1AA]">{e.payee}</p>}
                  </div>
                  <p className={`whitespace-nowrap text-sm font-semibold tabular-nums ${e.voided_at ? 'text-[#71717A] line-through' : 'text-[#E5B842]'}`}>
                    {formatCents(toCents(e.total))}
                  </p>
                </div>
                <p className="mt-1 text-[11px] tabular-nums text-[#71717A]">
                  Cash {formatCents(toCents(e.cash_amount))} · Bank {formatCents(toCents(e.bank_amount))} · Other {formatCents(toCents(e.other_amount))}
                  {e.payable_amount > 0 && ` · On credit ${formatCents(toCents(e.payable_amount))}`}
                </p>
                {e.voided_at ? (
                  <p className="mt-1 text-[11px] text-[#EF4444]">Voided: {e.void_reason}</p>
                ) : (
                  e.remarks && <p className="mt-1 text-[11px] text-[#A1A1AA]">{e.remarks}</p>
                )}
                {isAdmin && !e.voided_at && (
                  <button
                    type="button"
                    onClick={() => {
                      setVoiding(e);
                      setReason('');
                      setVoidError(null);
                    }}
                    className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs text-[#EF4444]"
                  >
                    <Ban className="h-3.5 w-3.5" /> Void
                  </button>
                )}
              </li>
            ))}
            <li className="rounded-xl border border-[#E5B842]/35 bg-[#18181B] p-3 text-xs tabular-nums text-[#F4F4F5]">
              <p className="font-semibold">Total {formatCents(totals.total)}</p>
              <p className="text-[#A1A1AA]">
                Cash {formatCents(totals.cash)} · Bank {formatCents(totals.bank)} · Other {formatCents(totals.other)} · On credit {formatCents(totals.credit)}
              </p>
            </li>
          </ul>
        </>
      )}

      {voiding && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="void-title">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#27272A] bg-[#18181B] p-5">
            <div>
              <h3 id="void-title" className="text-sm font-semibold text-[#F4F4F5]">
                Void {voiding.voucher_no}?
              </h3>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                {voiding.description} · {formatCents(toCents(voiding.total))}. The ledger entry is reversed and the row stays in the register as voided. This cannot be undone.
              </p>
            </div>
            <label className="block text-[11px] font-medium text-[#A1A1AA]">
              Reason (required)
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                autoFocus
                className={`${input} mt-1 w-full py-2`}
              />
            </label>
            {voidError && (
              <p role="alert" className="text-xs text-[#EF4444]">
                {voidError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoiding(null)}
                disabled={voidBusy}
                className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] hover:border-[#3F3F46]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmVoid}
                disabled={voidBusy || !reason.trim()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#EF4444] px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {voidBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                Void expense
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
