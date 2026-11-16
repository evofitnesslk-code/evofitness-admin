'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Loader2, PlusCircle, Search, Wallet } from 'lucide-react';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate } from '@/lib/utils';
import type { ExportColumn } from '@/lib/export';
import {
  createSupplierBill,
  getBillPayments,
  paySupplierBill,
  updateSupplierBill,
  voidBillPayment,
  voidSupplierBill,
} from '@/app/actions/liabilities';
import type { BillPayment, LiabilityOption, SettleMethod, SupplierBill } from '@/types/liabilities';
import {
  Badge,
  ErrorNote,
  Field,
  METHOD_LABEL,
  Modal,
  ReasonDialog,
  SOURCE_LABEL,
  centsInput,
  colomboToday,
  formatCents,
  ghostBtn,
  hintCls,
  inputCls,
  labelCls,
  parseCents,
  primaryBtn,
  toCents,
} from './liability-ui';

const filterCls =
  'min-h-11 rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#E5B842]/60 focus:outline-none [color-scheme:dark]';

type StatusFilter = 'outstanding' | 'unpaid' | 'part_paid' | 'paid' | 'void' | 'all';
type Bucket = 'not_due' | 'd1_30' | 'd31_60' | 'd60p';

function bucketOf(b: SupplierBill): Bucket | null {
  if (b.status === 'void' || b.balance <= 0) return null;
  const d = b.days_overdue;
  if (d === null || d <= 0) return 'not_due';
  if (d <= 30) return 'd1_30';
  if (d <= 60) return 'd31_60';
  return 'd60p';
}

const BUCKETS: { key: Bucket; label: string }[] = [
  { key: 'not_due', label: 'Not due' },
  { key: 'd1_30', label: '1-30 days overdue' },
  { key: 'd31_60', label: '31-60 days overdue' },
  { key: 'd60p', label: '60+ days overdue' },
];

function StatusBadge({ b }: { b: SupplierBill }) {
  if (b.status === 'void') return <Badge tone="grey">Void</Badge>;
  if (b.status === 'paid') return <Badge tone="green">Paid</Badge>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge tone={b.status === 'part_paid' ? 'gold' : 'amber'}>{b.status === 'part_paid' ? 'Part paid' : 'Unpaid'}</Badge>
      {b.days_overdue !== null && b.days_overdue > 0 && <Badge tone="red">Overdue {b.days_overdue}d</Badge>}
    </span>
  );
}

const exportColumns: ExportColumn<SupplierBill>[] = [
  { header: 'Bill No.', value: (b) => b.bill_no },
  { header: 'Supplier', value: (b) => b.supplier_name },
  { header: 'Source', value: (b) => SOURCE_LABEL[b.source_type] },
  { header: 'Reference', value: (b) => b.reference ?? '' },
  { header: 'Description', value: (b) => b.description },
  { header: 'Bill Date', value: (b) => b.bill_date },
  { header: 'Due Date', value: (b) => b.due_date ?? '' },
  { header: 'Amount', value: (b) => b.amount, align: 'right', money: true },
  { header: 'Paid', value: (b) => b.paid, align: 'right', money: true },
  { header: 'Balance', value: (b) => b.balance, align: 'right', money: true },
  { header: 'Days Overdue', value: (b) => b.days_overdue ?? '' },
  { header: 'Status', value: (b) => b.status.replace('_', ' ') },
];

export function BillsTab({
  bills,
  suppliers,
  categories,
}: {
  bills: SupplierBill[];
  suppliers: LiabilityOption[];
  categories: LiabilityOption[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [status, setStatus] = useState<StatusFilter>('outstanding');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bucket, setBucket] = useState<Bucket | ''>('');
  const [paying, setPaying] = useState<SupplierBill | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const refresh = useCallback(() => router.refresh(), [router]);

  const ageing = useMemo(() => {
    const totals: Record<Bucket, number> = { not_due: 0, d1_30: 0, d31_60: 0, d60p: 0 };
    for (const b of bills) {
      const k = bucketOf(b);
      if (k) totals[k] += toCents(b.balance);
    }
    return totals;
  }, [bills]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bills.filter((b) => {
      if (status === 'outstanding' ? b.status !== 'unpaid' && b.status !== 'part_paid' : status !== 'all' && b.status !== status) {
        return false;
      }
      if (supplierId && b.supplier_id !== supplierId) return false;
      if (from && b.bill_date < from) return false;
      if (to && b.bill_date > to) return false;
      if (bucket && bucketOf(b) !== bucket) return false;
      if (!q) return true;
      return [b.bill_no, b.supplier_name, b.reference ?? '', b.description].some((v) => v.toLowerCase().includes(q));
    });
  }, [bills, query, supplierId, status, from, to, bucket]);

  const totals = useMemo(() => {
    let amount = 0, paid = 0, balance = 0;
    for (const b of rows) {
      if (b.status === 'void') continue;
      amount += toCents(b.amount);
      paid += toCents(b.paid);
      balance += toCents(b.balance);
    }
    return { amount, paid, balance };
  }, [rows]);

  const viewing = viewingId ? bills.find((b) => b.id === viewingId) ?? null : null;
  const filtered = !!(query || supplierId || from || to || bucket || status !== 'outstanding');
  const num = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-xs text-[#A1A1AA]">
          A supplier bill is money the gym owes a supplier for something bought now and paid for later. Bills from
          credit stock purchases, on-credit expenses and credit asset purchases appear here automatically.
        </p>
        <div className="flex flex-wrap gap-2">
          <ExportMenu
            filename="supplier-bills"
            title="Supplier Bills"
            subtitle={`Status: ${status.replace('_', ' ')}${supplierId ? ' | supplier filtered' : ''}${from || to ? ` | ${from || 'start'} to ${to || 'today'}` : ''}`}
            columns={exportColumns}
            rows={rows}
            footer={['', '', '', '', '', '', 'Total', totals.amount / 100, totals.paid / 100, totals.balance / 100, '', '']}
          />
          <button type="button" className={primaryBtn} onClick={() => setAdding(true)}>
            <PlusCircle className="h-4 w-4" /> New bill
          </button>
        </div>
      </div>

      {/* Ageing buckets double as filters */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="group" aria-label="Ageing of unpaid balances">
        {BUCKETS.map((k) => (
          <button
            key={k.key}
            type="button"
            aria-pressed={bucket === k.key}
            onClick={() => {
              setBucket(bucket === k.key ? '' : k.key);
              setStatus('outstanding');
            }}
            className={`rounded-xl border p-3 text-left ${
              bucket === k.key ? 'border-[#E5B842]/60 bg-[#362402]/30' : 'border-[#27272A] bg-[#121214] hover:border-[#3F3F46]'
            }`}
          >
            <p className="text-[11px] text-[#A1A1AA]">{k.label}</p>
            <p className={`mt-0.5 text-sm font-semibold tabular-nums ${k.key === 'not_due' ? 'text-[#F4F4F5]' : 'text-[#F59E0B]'}`}>
              {formatCents(ageing[k.key])}
            </p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bill no., supplier, reference"
            className={`${filterCls} w-full pl-9`}
            aria-label="Search bills"
          />
        </div>
        <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={filterCls} aria-label="Filter by supplier">
          <option value="">All suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={filterCls} aria-label="Filter by status">
          <option value="outstanding">Outstanding</option>
          <option value="unpaid">Unpaid</option>
          <option value="part_paid">Part paid</option>
          <option value="paid">Paid</option>
          <option value="void">Voided</option>
          <option value="all">All</option>
        </select>
        <label className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
          From
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={filterCls} />
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
          To
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={filterCls} />
        </label>
        {filtered && (
          <button
            type="button"
            className={ghostBtn}
            onClick={() => {
              setQuery(''); setSupplierId(''); setFrom(''); setTo(''); setBucket(''); setStatus('outstanding');
            }}
          >
            Clear
          </button>
        )}
      </div>

      {bills.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          No supplier bills yet. Use <span className="text-[#F4F4F5]">New bill</span> to add one, or buy stock, an
          expense or an asset on credit.
        </div>
      ) : rows.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          No bills match your filters.
        </div>
      ) : (
        <>
          <div className="card-luxury hidden overflow-x-auto rounded-2xl bg-[#121214] md:block">
            <table className="w-full min-w-[1040px] text-left text-xs text-[#D4D4D8]">
              <thead className="bg-[#18181B] text-[11px] uppercase tracking-wide text-[#A1A1AA]">
                <tr>
                  <th className="px-3 py-2.5">Bill</th>
                  <th className="px-3 py-2.5">Supplier</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5">Bill date</th>
                  <th className="px-3 py-2.5">Due</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {rows.map((b) => (
                  <tr key={b.id} className={`cursor-pointer hover:bg-[#18181B] ${b.status === 'void' ? 'text-[#71717A]' : ''}`} onClick={() => setViewingId(b.id)}>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono">{b.bill_no}</td>
                    <td className="px-3 py-2.5">
                      {b.supplier_name}
                      {b.reference && <span className="block text-[11px] text-[#71717A]">{b.reference}</span>}
                    </td>
                    <td className="px-3 py-2.5">{SOURCE_LABEL[b.source_type]}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{formatDate(b.bill_date + 'T00:00:00')}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{b.due_date ? formatDate(b.due_date + 'T00:00:00') : '-'}</td>
                    <td className={num}>{formatCents(toCents(b.amount))}</td>
                    <td className={num}>{formatCents(toCents(b.paid))}</td>
                    <td className={`${num} font-semibold ${b.balance > 0 ? 'text-[#E5B842]' : ''}`}>{formatCents(toCents(b.balance))}</td>
                    <td className="px-3 py-2.5"><StatusBadge b={b} /></td>
                    <td className="px-3 py-2.5">
                      {b.balance > 0 && b.status !== 'void' && (
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[#E5B842] hover:bg-[#E5B842]/10"
                          onClick={(e) => { e.stopPropagation(); setPaying(b); }}
                          aria-label={`Pay ${b.bill_no}`}
                        >
                          <Wallet className="h-3.5 w-3.5" /> Pay
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-[#E5B842]/35 bg-[#18181B] font-semibold text-[#F4F4F5]">
                <tr>
                  <td className="px-3 py-3" colSpan={5}>Totals ({rows.filter((b) => b.status !== 'void').length} bills)</td>
                  <td className={num}>{formatCents(totals.amount)}</td>
                  <td className={num}>{formatCents(totals.paid)}</td>
                  <td className={`${num} text-[#E5B842]`}>{formatCents(totals.balance)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>

          <ul className="space-y-2 md:hidden">
            {rows.map((b) => (
              <li key={b.id} className={`rounded-xl border border-[#27272A] bg-[#121214] p-3 ${b.status === 'void' ? 'opacity-60' : ''}`}>
                <button type="button" className="block w-full text-left" onClick={() => setViewingId(b.id)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F4F4F5]">{b.supplier_name}</p>
                      <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
                        {b.bill_no} · {SOURCE_LABEL[b.source_type]} · {formatDate(b.bill_date + 'T00:00:00')}
                      </p>
                      <p className="text-[11px] text-[#A1A1AA]">Due {b.due_date ? formatDate(b.due_date + 'T00:00:00') : '-'}</p>
                    </div>
                    <p className="whitespace-nowrap text-sm font-semibold tabular-nums text-[#E5B842]">{formatCents(toCents(b.balance))}</p>
                  </div>
                  <p className="mt-1 text-[11px] tabular-nums text-[#71717A]">
                    Amount {formatCents(toCents(b.amount))} · Paid {formatCents(toCents(b.paid))}
                  </p>
                  <div className="mt-1"><StatusBadge b={b} /></div>
                </button>
                {b.balance > 0 && b.status !== 'void' && (
                  <button type="button" className={`${ghostBtn} mt-2 w-full`} onClick={() => setPaying(b)}>
                    <Wallet className="h-4 w-4" /> Pay
                  </button>
                )}
              </li>
            ))}
            <li className="rounded-xl border border-[#E5B842]/35 bg-[#18181B] p-3 text-xs tabular-nums text-[#F4F4F5]">
              <p className="font-semibold">Balance {formatCents(totals.balance)}</p>
              <p className="text-[#A1A1AA]">Amount {formatCents(totals.amount)} · Paid {formatCents(totals.paid)}</p>
            </li>
          </ul>
        </>
      )}

      {paying && (
        <PayBillModal
          bill={paying}
          onClose={() => setPaying(null)}
          onDone={() => { setPaying(null); refresh(); }}
        />
      )}
      {viewing && (
        <BillDetailModal
          bill={viewing}
          onClose={() => setViewingId(null)}
          onChanged={refresh}
          onPay={() => { setPaying(viewing); setViewingId(null); }}
        />
      )}
      {adding && (
        <NewBillModal
          suppliers={suppliers}
          categories={categories}
          onClose={() => setAdding(false)}
          onDone={() => { setAdding(false); refresh(); }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Pay

function PayBillModal({ bill, onClose, onDone }: { bill: SupplierBill; onClose: () => void; onDone: () => void }) {
  const [requestKey] = useState(() => crypto.randomUUID());
  const balanceC = toCents(bill.balance);
  const [amount, setAmount] = useState(centsInput(balanceC));
  const [method, setMethod] = useState<SettleMethod>('cash');
  const [date, setDate] = useState(colomboToday());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const amountC = parseCents(amount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    if (Number.isNaN(amountC) || amountC <= 0) return setError('Enter an amount greater than zero (up to 2 decimals).');
    if (amountC > balanceC) return setError(`Amount is more than the balance (${formatCents(balanceC)}).`);
    if (!date) return setError('Enter the payment date.');
    if (date > colomboToday()) return setError('Payment date cannot be in the future.');
    if (date < bill.bill_date) return setError('Payment date cannot be before the bill date.');
    setSaving(true);
    const res = await paySupplierBill({
      bill_id: bill.id, amount: amountC / 100, method, paid_on: date, notes, request_key: requestKey,
    });
    setSaving(false);
    if (res.error !== undefined) setError(res.error);
    else onDone();
  }

  return (
    <Modal title={`Pay ${bill.bill_no} - ${bill.supplier_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-xs text-[#A1A1AA]">
          Balance due <span className="font-semibold tabular-nums text-[#E5B842]">{formatCents(balanceC)}</span>. You can pay part of it now and the rest later.
        </p>
        <ErrorNote message={error} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Amount (LKR) *</label>
            <input className={`${inputCls} text-right tabular-nums`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={Number.isNaN(amountC)} />
          </div>
          <div>
            <label className={labelCls}>Paid from *</label>
            <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as SettleMethod)}>
              <option value="cash">Cash in hand</option>
              <option value="bank">Bank account</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Payment date *</label>
            <input type="date" className={inputCls} value={date} min={bill.bill_date} max={colomboToday()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Notes</label>
            <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Record payment
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Detail

function BillDetailModal({
  bill,
  onClose,
  onChanged,
  onPay,
}: {
  bill: SupplierBill;
  onClose: () => void;
  onChanged: () => void;
  onPay: () => void;
}) {
  const [payments, setPayments] = useState<BillPayment[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voidingPayment, setVoidingPayment] = useState<BillPayment | null>(null);
  const [voidingBill, setVoidingBill] = useState(false);
  const [due, setDue] = useState(bill.due_date ?? '');
  const [reference, setReference] = useState(bill.reference ?? '');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const res = await getBillPayments(bill.id);
    if (res.error !== undefined) setLoadError(res.error);
    else {
      setLoadError(null);
      setPayments(res.data);
    }
  }, [bill.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open
    void load();
  }, [load, bill.paid]);

  const isVoid = bill.status === 'void';
  const detailsChanged = due !== (bill.due_date ?? '') || reference.trim() !== (bill.reference ?? '');

  async function saveDetails() {
    if (saving) return;
    setSaving(true);
    setEditError(null);
    setSaved(false);
    const res = await updateSupplierBill(bill.id, due, reference);
    setSaving(false);
    if (res.error !== undefined) setEditError(res.error);
    else {
      setSaved(true);
      onChanged();
    }
  }

  return (
    <>
      <Modal title={`${bill.bill_no} - ${bill.supplier_name}`} onClose={onClose} wide>
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
            <Field label="Status" value={<StatusBadge b={bill} />} />
            <Field label="Source" value={SOURCE_LABEL[bill.source_type]} />
            <Field label="Bill date" value={formatDate(bill.bill_date + 'T00:00:00')} />
            <Field label="Amount" value={formatCents(toCents(bill.amount))} />
            <Field label="Paid" value={formatCents(toCents(bill.paid))} />
            <Field label="Balance" value={<span className="font-semibold text-[#E5B842]">{formatCents(toCents(bill.balance))}</span>} />
            <div className="col-span-2 sm:col-span-3"><Field label="Description" value={bill.description} /></div>
            {isVoid && <div className="col-span-2 sm:col-span-3"><Field label="Voided" value={bill.void_reason} /></div>}
          </div>

          {!isVoid && (
            <div className="space-y-3 rounded-xl border border-[#27272A] bg-[#18181B] p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Due date</label>
                  <input type="date" className={inputCls} value={due} min={bill.bill_date} onChange={(e) => { setDue(e.target.value); setSaved(false); }} />
                </div>
                <div>
                  <label className={labelCls}>Supplier invoice no.</label>
                  <input className={inputCls} value={reference} onChange={(e) => { setReference(e.target.value); setSaved(false); }} />
                </div>
              </div>
              <ErrorNote message={editError} />
              <div className="flex items-center justify-end gap-3">
                {saved && <span role="status" className="text-xs text-[#10B981]">Saved</span>}
                <button type="button" className={ghostBtn} disabled={!detailsChanged || saving} onClick={saveDetails}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save details
                </button>
              </div>
            </div>
          )}

          <div>
            <h4 className="mb-2 text-xs font-semibold text-[#F4F4F5]">Payment history</h4>
            {loadError ? (
              <ErrorNote message={loadError} />
            ) : payments === null ? (
              <div className="h-16 animate-pulse rounded-xl bg-[#18181B]" aria-label="Loading payments" />
            ) : payments.length === 0 ? (
              <p className="rounded-xl border border-[#27272A] p-4 text-center text-xs text-[#A1A1AA]">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-[#27272A] rounded-xl border border-[#27272A]">
                {payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <div className={p.voided_at ? 'text-[#71717A] line-through' : 'text-[#D4D4D8]'}>
                      <span className="tabular-nums font-semibold">{formatCents(toCents(p.amount))}</span> · {METHOD_LABEL[p.payment_method]} · {formatDate(p.paid_on + 'T00:00:00')}
                      {p.notes && <span className="text-[#71717A]"> · {p.notes}</span>}
                    </div>
                    {p.voided_at ? (
                      <span className="text-[11px] text-[#EF4444]">Voided: {p.void_reason}</span>
                    ) : (
                      <button type="button" className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[#EF4444] hover:bg-[#EF4444]/10" onClick={() => setVoidingPayment(p)}>
                        <Ban className="h-3.5 w-3.5" /> Void
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!isVoid && (
            <div className="flex flex-wrap justify-between gap-2 border-t border-[#27272A] pt-4">
              {bill.source_type === 'manual' ? (
                <button type="button" className={`${ghostBtn} !border-[#EF4444]/40 !text-[#EF4444]`} onClick={() => setVoidingBill(true)}>
                  <Ban className="h-4 w-4" /> Void bill
                </button>
              ) : (
                <p className="max-w-sm text-[11px] text-[#71717A]">
                  This bill comes from {bill.source_type === 'expense' ? 'an expense' : bill.source_type === 'asset' ? 'an asset purchase' : 'a stock purchase'}.
                  To cancel it, void or correct that record.
                </p>
              )}
              {bill.balance > 0 && (
                <button type="button" className={primaryBtn} onClick={onPay}>
                  <Wallet className="h-4 w-4" /> Pay
                </button>
              )}
            </div>
          )}
        </div>
      </Modal>

      {voidingPayment && (
        <ReasonDialog
          title="Void this payment?"
          description={`${formatCents(toCents(voidingPayment.amount))} paid on ${formatDate(voidingPayment.paid_on + 'T00:00:00')}. The money goes back onto the bill as unpaid and the ledger entry is reversed. This cannot be undone.`}
          confirmLabel="Void payment"
          onClose={() => setVoidingPayment(null)}
          onConfirm={async (reason) => {
            const res = await voidBillPayment(voidingPayment.id, reason);
            if (res.error !== undefined) return res.error;
            setVoidingPayment(null);
            onChanged();
            void load();
            return null;
          }}
        />
      )}
      {voidingBill && (
        <ReasonDialog
          title={`Void ${bill.bill_no}?`}
          description="The bill is removed from what you owe and its ledger entry is reversed. It stays in the list as voided. This cannot be undone."
          confirmLabel="Void bill"
          onClose={() => setVoidingBill(false)}
          onConfirm={async (reason) => {
            const res = await voidSupplierBill(bill.id, reason);
            if (res.error !== undefined) return res.error;
            setVoidingBill(false);
            onChanged();
            return null;
          }}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------ New bill

function NewBillModal({
  suppliers,
  categories,
  onClose,
  onDone,
}: {
  suppliers: LiabilityOption[];
  categories: LiabilityOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [requestKey] = useState(() => crypto.randomUUID());
  const [supplierId, setSupplierId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [billDate, setBillDate] = useState(colomboToday());
  const [due, setDue] = useState('');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const amountC = parseCents(amount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    if (!supplierId) return setError('Choose a supplier.');
    if (!categoryId) return setError('Choose what the bill was for.');
    if (!description.trim()) return setError('Enter a description.');
    if (Number.isNaN(amountC) || amountC <= 0) return setError('Enter an amount greater than zero (up to 2 decimals).');
    if (!billDate || billDate > colomboToday()) return setError('Bill date cannot be empty or in the future.');
    if (due && due < billDate) return setError('Due date cannot be before the bill date.');
    setSaving(true);
    const res = await createSupplierBill({
      supplier_id: supplierId, category_id: categoryId, bill_date: billDate, due_date: due,
      reference, description, amount: amountC / 100, request_key: requestKey,
    });
    setSaving(false);
    if (res.error !== undefined) setError(res.error);
    else onDone();
  }

  return (
    <Modal title="New supplier bill" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <ErrorNote message={error} />
        {suppliers.length === 0 && (
          <p className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs text-[#F59E0B]">
            There are no active suppliers yet. Add one in the shop section first.
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Supplier *</label>
            <select className={inputCls} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Choose a supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>What was it for? *</label>
            <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Choose a category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p className={hintCls}>Recorded as an expense in this category until you pay it.</p>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Description *</label>
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. November equipment servicing" />
          </div>
          <div>
            <label className={labelCls}>Bill date *</label>
            <input type="date" className={inputCls} value={billDate} max={colomboToday()} onChange={(e) => setBillDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Due date</label>
            <input type="date" className={inputCls} value={due} min={billDate} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Supplier invoice no.</label>
            <input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" />
          </div>
          <div>
            <label className={labelCls}>Amount (LKR) *</label>
            <input className={`${inputCls} text-right tabular-nums`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" aria-invalid={Number.isNaN(amountC)} />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save bill
          </button>
        </div>
      </form>
    </Modal>
  );
}
