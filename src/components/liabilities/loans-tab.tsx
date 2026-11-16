'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Loader2, PlusCircle, Search, Wallet } from 'lucide-react';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate } from '@/lib/utils';
import type { ExportColumn } from '@/lib/export';
import {
  createLoan,
  getLoanRepayments,
  recordLoanRepayment,
  voidLoan,
  voidLoanRepayment,
} from '@/app/actions/liabilities';
import type { Loan, LoanReceivedInto, LoanRepayment, SettleMethod } from '@/types/liabilities';
import {
  Badge,
  ErrorNote,
  Field,
  METHOD_LABEL,
  Modal,
  ReasonDialog,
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

const RECEIVED_LABEL: Record<LoanReceivedInto, string> = {
  cash: 'Cash in hand',
  bank: 'Bank account',
  opening: 'Existed before the books opened',
};

function LoanStatus({ l }: { l: Loan }) {
  if (l.voided_at) return <Badge tone="grey">Void</Badge>;
  return l.status === 'settled' ? <Badge tone="green">Settled</Badge> : <Badge tone="gold">Active</Badge>;
}

const exportColumns: ExportColumn<Loan>[] = [
  { header: 'Loan No.', value: (l) => l.loan_no },
  { header: 'Lender', value: (l) => l.lender },
  { header: 'Description', value: (l) => l.description ?? '' },
  { header: 'Start Date', value: (l) => l.start_date },
  { header: 'Interest Rate %', value: (l) => l.interest_rate ?? '' },
  { header: 'Term (months)', value: (l) => l.term_months ?? '' },
  { header: 'Principal', value: (l) => l.principal, align: 'right', money: true },
  { header: 'Principal Repaid', value: (l) => l.principal_repaid, align: 'right', money: true },
  { header: 'Interest Paid', value: (l) => l.interest_paid, align: 'right', money: true },
  { header: 'Outstanding', value: (l) => l.outstanding, align: 'right', money: true },
  { header: 'Status', value: (l) => (l.voided_at ? 'void' : l.status) },
];

export function LoansTab({ loans }: { loans: Loan[] }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'active' | 'settled' | 'void' | 'all'>('all');
  const [adding, setAdding] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const refresh = useCallback(() => router.refresh(), [router]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return loans.filter((l) => {
      const st = l.voided_at ? 'void' : l.status;
      if (status === 'all' ? st === 'void' : st !== status) return false;
      if (!q) return true;
      return [l.loan_no, l.lender, l.description ?? ''].some((v) => v.toLowerCase().includes(q));
    });
  }, [loans, query, status]);

  const totals = useMemo(() => {
    let principal = 0, repaid = 0, interest = 0, outstanding = 0;
    for (const l of rows) {
      if (l.voided_at) continue;
      principal += toCents(l.principal);
      repaid += toCents(l.principal_repaid);
      interest += toCents(l.interest_paid);
      outstanding += toCents(l.outstanding);
    }
    return { principal, repaid, interest, outstanding };
  }, [rows]);

  const viewing = viewingId ? loans.find((l) => l.id === viewingId) ?? null : null;
  const num = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-xs text-[#A1A1AA]">
          A loan is money the gym borrowed and must pay back. Each repayment is split into principal (reduces what you
          owe) and interest (a cost of borrowing).
        </p>
        <div className="flex flex-wrap gap-2">
          <ExportMenu
            filename="loans"
            title="Loans"
            subtitle={`Status: ${status}`}
            columns={exportColumns}
            rows={rows}
            footer={['', '', '', '', '', 'Total', totals.principal / 100, totals.repaid / 100, totals.interest / 100, totals.outstanding / 100, '']}
          />
          <button type="button" className={primaryBtn} onClick={() => setAdding(true)}>
            <PlusCircle className="h-4 w-4" /> Add loan
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search loan no. or lender" className={`${filterCls} w-full pl-9`} aria-label="Search loans" />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={filterCls} aria-label="Filter by status">
          <option value="all">Active and settled</option>
          <option value="active">Active</option>
          <option value="settled">Settled</option>
          <option value="void">Voided</option>
        </select>
      </div>

      {loans.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          No loans recorded. Use <span className="text-[#F4F4F5]">Add loan</span> when the gym borrows money.
        </div>
      ) : rows.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">No loans match your filters.</div>
      ) : (
        <>
          <div className="card-luxury hidden overflow-x-auto rounded-2xl bg-[#121214] md:block">
            <table className="w-full min-w-[900px] text-left text-xs text-[#D4D4D8]">
              <thead className="bg-[#18181B] text-[11px] uppercase tracking-wide text-[#A1A1AA]">
                <tr>
                  <th className="px-3 py-2.5">Loan</th>
                  <th className="px-3 py-2.5">Lender</th>
                  <th className="px-3 py-2.5">Start</th>
                  <th className="px-3 py-2.5 text-right">Principal</th>
                  <th className="px-3 py-2.5 text-right">Repaid</th>
                  <th className="px-3 py-2.5 text-right">Outstanding</th>
                  <th className="px-3 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {rows.map((l) => (
                  <tr key={l.id} className={`cursor-pointer hover:bg-[#18181B] ${l.voided_at ? 'text-[#71717A]' : ''}`} onClick={() => setViewingId(l.id)}>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono">{l.loan_no}</td>
                    <td className="px-3 py-2.5">{l.lender}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">{formatDate(l.start_date + 'T00:00:00')}</td>
                    <td className={num}>{formatCents(toCents(l.principal))}</td>
                    <td className={num}>{formatCents(toCents(l.principal_repaid))}</td>
                    <td className={`${num} font-semibold ${l.outstanding > 0 ? 'text-[#E5B842]' : ''}`}>{formatCents(toCents(l.outstanding))}</td>
                    <td className="px-3 py-2.5"><LoanStatus l={l} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-[#E5B842]/35 bg-[#18181B] font-semibold text-[#F4F4F5]">
                <tr>
                  <td className="px-3 py-3" colSpan={3}>Totals</td>
                  <td className={num}>{formatCents(totals.principal)}</td>
                  <td className={num}>{formatCents(totals.repaid)}</td>
                  <td className={`${num} text-[#E5B842]`}>{formatCents(totals.outstanding)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <ul className="space-y-2 md:hidden">
            {rows.map((l) => (
              <li key={l.id} className={`rounded-xl border border-[#27272A] bg-[#121214] ${l.voided_at ? 'opacity-60' : ''}`}>
                <button type="button" className="block w-full p-3 text-left" onClick={() => setViewingId(l.id)}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F5]">{l.lender}</p>
                      <p className="text-[11px] text-[#A1A1AA]">{l.loan_no} · {formatDate(l.start_date + 'T00:00:00')}</p>
                    </div>
                    <p className="whitespace-nowrap text-sm font-semibold tabular-nums text-[#E5B842]">{formatCents(toCents(l.outstanding))}</p>
                  </div>
                  <p className="mt-1 text-[11px] tabular-nums text-[#71717A]">Principal {formatCents(toCents(l.principal))} · Repaid {formatCents(toCents(l.principal_repaid))}</p>
                  <div className="mt-1"><LoanStatus l={l} /></div>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {adding && <NewLoanModal onClose={() => setAdding(false)} onDone={() => { setAdding(false); refresh(); }} />}
      {viewing && <LoanDetailModal loan={viewing} onClose={() => setViewingId(null)} onChanged={refresh} />}
    </div>
  );
}

// ------------------------------------------------------------------ New loan

function NewLoanModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [requestKey] = useState(() => crypto.randomUUID());
  const [lender, setLender] = useState('');
  const [description, setDescription] = useState('');
  const [principal, setPrincipal] = useState('');
  const [startDate, setStartDate] = useState(colomboToday());
  const [rate, setRate] = useState('');
  const [term, setTerm] = useState('');
  const [received, setReceived] = useState<LoanReceivedInto>('bank');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const principalC = parseCents(principal);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    if (!lender.trim()) return setError('Enter the lender.');
    if (Number.isNaN(principalC) || principalC <= 0) return setError('Enter the principal as an amount greater than zero (up to 2 decimals).');
    if (!startDate || startDate > colomboToday()) return setError('Start date cannot be empty or in the future.');
    const rateN = rate.trim() === '' ? null : Number(rate);
    if (rateN !== null && (!Number.isFinite(rateN) || rateN < 0)) return setError('Interest rate must be zero or more.');
    const termN = term.trim() === '' ? null : Number(term);
    if (termN !== null && (!Number.isInteger(termN) || termN <= 0)) return setError('Term must be a whole number of months.');
    setSaving(true);
    const res = await createLoan({
      lender, description, principal: principalC / 100, start_date: startDate,
      interest_rate: rateN, term_months: termN, received_into: received, request_key: requestKey,
    });
    setSaving(false);
    if (res.error !== undefined) setError(res.error);
    else onDone();
  }

  return (
    <Modal title="Add loan" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <ErrorNote message={error} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Lender *</label>
            <input className={inputCls} value={lender} onChange={(e) => setLender(e.target.value)} placeholder="e.g. Bank name or person" />
          </div>
          <div>
            <label className={labelCls}>Principal (LKR) *</label>
            <input className={`${inputCls} text-right tabular-nums`} inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="0.00" aria-invalid={Number.isNaN(principalC)} />
          </div>
          <div>
            <label className={labelCls}>Start date *</label>
            <input type="date" className={inputCls} value={startDate} max={colomboToday()} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Money received into *</label>
            <select className={inputCls} value={received} onChange={(e) => setReceived(e.target.value as LoanReceivedInto)}>
              <option value="bank">Bank account</option>
              <option value="cash">Cash in hand</option>
              <option value="opening">Existed before the books opened</option>
            </select>
            {received === 'opening' && (
              <p className={hintCls}>No cash or bank is touched; the loan is recorded against opening balance equity.</p>
            )}
          </div>
          <div>
            <label className={labelCls}>Interest rate % (for reference)</label>
            <input className={inputCls} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Optional" />
          </div>
          <div>
            <label className={labelCls}>Term (months)</label>
            <input className={inputCls} inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Optional" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Description</label>
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save loan
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Detail

function LoanDetailModal({ loan, onClose, onChanged }: { loan: Loan; onClose: () => void; onChanged: () => void }) {
  const [repayments, setRepayments] = useState<LoanRepayment[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [voidingRepayment, setVoidingRepayment] = useState<LoanRepayment | null>(null);
  const [voidingLoan, setVoidingLoan] = useState(false);

  const load = useCallback(async () => {
    const res = await getLoanRepayments(loan.id);
    if (res.error !== undefined) setLoadError(res.error);
    else {
      setLoadError(null);
      setRepayments(res.data);
    }
  }, [loan.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open
    void load();
  }, [load, loan.principal_repaid, loan.interest_paid]);

  const isVoid = !!loan.voided_at;

  return (
    <>
      <Modal title={`${loan.loan_no} - ${loan.lender}`} onClose={onClose} wide>
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
            <Field label="Status" value={<LoanStatus l={loan} />} />
            <Field label="Start date" value={formatDate(loan.start_date + 'T00:00:00')} />
            <Field label="Received into" value={RECEIVED_LABEL[loan.received_into]} />
            <Field label="Principal" value={formatCents(toCents(loan.principal))} />
            <Field label="Principal repaid" value={formatCents(toCents(loan.principal_repaid))} />
            <Field label="Outstanding" value={<span className="font-semibold text-[#E5B842]">{formatCents(toCents(loan.outstanding))}</span>} />
            <Field label="Interest paid so far" value={formatCents(toCents(loan.interest_paid))} />
            <Field label="Interest rate" value={loan.interest_rate !== null ? `${loan.interest_rate}%` : null} />
            <Field label="Term" value={loan.term_months ? `${loan.term_months} months` : null} />
            {loan.description && <div className="col-span-2 sm:col-span-3"><Field label="Description" value={loan.description} /></div>}
            {isVoid && <div className="col-span-2 sm:col-span-3"><Field label="Voided" value={loan.void_reason} /></div>}
          </div>

          <div>
            <h4 className="mb-2 text-xs font-semibold text-[#F4F4F5]">Repayment history</h4>
            {loadError ? (
              <ErrorNote message={loadError} />
            ) : repayments === null ? (
              <div className="h-16 animate-pulse rounded-xl bg-[#18181B]" aria-label="Loading repayments" />
            ) : repayments.length === 0 ? (
              <p className="rounded-xl border border-[#27272A] p-4 text-center text-xs text-[#A1A1AA]">No repayments yet.</p>
            ) : (
              <ul className="divide-y divide-[#27272A] rounded-xl border border-[#27272A]">
                {repayments.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <div className={r.voided_at ? 'text-[#71717A] line-through' : 'text-[#D4D4D8]'}>
                      <span className="tabular-nums font-semibold">{formatCents(toCents(r.principal_amount + r.interest_amount))}</span>
                      {' '}(principal {formatCents(toCents(r.principal_amount))} + interest {formatCents(toCents(r.interest_amount))}) · {METHOD_LABEL[r.payment_method]} · {formatDate(r.paid_on + 'T00:00:00')}
                      {r.notes && <span className="text-[#71717A]"> · {r.notes}</span>}
                    </div>
                    {r.voided_at ? (
                      <span className="text-[11px] text-[#EF4444]">Voided: {r.void_reason}</span>
                    ) : (
                      <button type="button" className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-[#EF4444] hover:bg-[#EF4444]/10" onClick={() => setVoidingRepayment(r)}>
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
              <button type="button" className={`${ghostBtn} !border-[#EF4444]/40 !text-[#EF4444]`} onClick={() => setVoidingLoan(true)}>
                <Ban className="h-4 w-4" /> Void loan
              </button>
              <button type="button" className={primaryBtn} onClick={() => setRecording(true)}>
                <Wallet className="h-4 w-4" /> Record repayment
              </button>
            </div>
          )}
        </div>
      </Modal>

      {recording && (
        <RepaymentModal
          loan={loan}
          onClose={() => setRecording(false)}
          onDone={() => { setRecording(false); onChanged(); void load(); }}
        />
      )}
      {voidingRepayment && (
        <ReasonDialog
          title="Void this repayment?"
          description={`${formatCents(toCents(voidingRepayment.principal_amount + voidingRepayment.interest_amount))} paid on ${formatDate(voidingRepayment.paid_on + 'T00:00:00')}. The principal is added back to what you owe and the ledger entry is reversed. This cannot be undone.`}
          confirmLabel="Void repayment"
          onClose={() => setVoidingRepayment(null)}
          onConfirm={async (reason) => {
            const res = await voidLoanRepayment(voidingRepayment.id, reason);
            if (res.error !== undefined) return res.error;
            setVoidingRepayment(null);
            onChanged();
            void load();
            return null;
          }}
        />
      )}
      {voidingLoan && (
        <ReasonDialog
          title={`Void ${loan.loan_no}?`}
          description="Use this only for a loan entered by mistake. The receipt of the money is reversed in the ledger. A loan with repayments cannot be voided until they are voided. This cannot be undone."
          confirmLabel="Void loan"
          onClose={() => setVoidingLoan(false)}
          onConfirm={async (reason) => {
            const res = await voidLoan(loan.id, reason);
            if (res.error !== undefined) return res.error;
            setVoidingLoan(false);
            onChanged();
            return null;
          }}
        />
      )}
    </>
  );
}

function RepaymentModal({ loan, onClose, onDone }: { loan: Loan; onClose: () => void; onDone: () => void }) {
  const [requestKey] = useState(() => crypto.randomUUID());
  const [principal, setPrincipal] = useState('');
  const [interest, setInterest] = useState('');
  const [method, setMethod] = useState<SettleMethod>('bank');
  const [date, setDate] = useState(colomboToday());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const outstandingC = toCents(loan.outstanding);
  const pC = parseCents(principal);
  const iC = parseCents(interest);
  const valid = !Number.isNaN(pC) && !Number.isNaN(iC);
  const totalC = valid ? pC + iC : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    if (!valid) return setError('Amounts must be numbers with at most 2 decimals.');
    if (totalC <= 0) return setError('Enter a principal and/or interest amount.');
    if (pC > outstandingC) return setError(`Principal cannot exceed the outstanding balance (${formatCents(outstandingC)}).`);
    if (!date || date > colomboToday()) return setError('Payment date cannot be empty or in the future.');
    if (date < loan.start_date) return setError('Payment date cannot be before the loan start date.');
    setSaving(true);
    const res = await recordLoanRepayment({
      loan_id: loan.id, paid_on: date, principal: pC / 100, interest: iC / 100, method, notes, request_key: requestKey,
    });
    setSaving(false);
    if (res.error !== undefined) setError(res.error);
    else onDone();
  }

  return (
    <Modal title={`Repayment - ${loan.loan_no}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-xs text-[#A1A1AA]">
          Outstanding principal <span className="font-semibold tabular-nums text-[#E5B842]">{formatCents(outstandingC)}</span>.
          Split the payment into the part that repays the loan and the part that is interest.
        </p>
        <ErrorNote message={error} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Principal (LKR)</label>
            <input className={`${inputCls} text-right tabular-nums`} inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="0.00" aria-invalid={Number.isNaN(pC)} />
          </div>
          <div>
            <label className={labelCls}>Interest (LKR)</label>
            <input className={`${inputCls} text-right tabular-nums`} inputMode="decimal" value={interest} onChange={(e) => setInterest(e.target.value)} placeholder="0.00" aria-invalid={Number.isNaN(iC)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Total paid</label>
            <div className="flex min-h-11 items-center justify-end rounded-xl border border-[#E5B842]/35 bg-[#18181B] px-3 text-sm font-semibold tabular-nums text-[#E5B842]" aria-live="polite">
              {formatCents(totalC)}
            </div>
          </div>
          <div>
            <label className={labelCls}>Paid from *</label>
            <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as SettleMethod)}>
              <option value="bank">Bank account</option>
              <option value="cash">Cash in hand</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Payment date *</label>
            <input type="date" className={inputCls} value={date} min={loan.start_date} max={colomboToday()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Notes</label>
            <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Record repayment
          </button>
        </div>
      </form>
    </Modal>
  );
}
