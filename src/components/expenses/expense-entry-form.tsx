'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { recordExpense } from '@/app/actions/expenses';
import type { ExpenseCategory } from '@/types/expenses';
import { colomboToday, formatCents, parseCents } from './money';

const field =
  'min-h-11 w-full rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#E5B842]/60 focus:outline-none [color-scheme:dark]';
const label = 'block text-[11px] font-medium text-[#A1A1AA]';

export function ExpenseEntryForm({
  categories,
  payees,
  suppliers = [],
  canUseCredit = false,
}: {
  categories: ExpenseCategory[];
  payees: string[];
  suppliers?: { id: string; name: string }[];
  /** Admins can leave part of an expense unpaid on supplier credit. */
  canUseCredit?: boolean;
}) {
  const router = useRouter();
  const active = categories.filter((c) => c.is_active);
  const [date, setDate] = useState(colomboToday());
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [payee, setPayee] = useState('');
  const [cash, setCash] = useState('');
  const [bank, setBank] = useState('');
  const [other, setOther] = useState('');
  const [credit, setCredit] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const requestKey = useRef<string>(crypto.randomUUID());
  const descRef = useRef<HTMLInputElement>(null);
  const keepContext = useRef(true);

  const cashC = parseCents(cash);
  const bankC = parseCents(bank);
  const otherC = parseCents(other);
  const creditC = canUseCredit ? parseCents(credit) : 0;
  const amountsValid =
    !Number.isNaN(cashC) && !Number.isNaN(bankC) && !Number.isNaN(otherC) && !Number.isNaN(creditC);
  const totalC = amountsValid ? cashC + bankC + otherC + creditC : 0;
  const usingCredit = amountsValid && creditC > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaved(null);
    if (!categoryId) return setError('Choose a category.');
    if (!description.trim()) return setError('Description is required.');
    if (!amountsValid) return setError('Amounts must be numbers with at most 2 decimals.');
    if (totalC <= 0) return setError('Enter an amount in Cash, Bank, Other or On credit.');
    if (date > colomboToday()) return setError('Date cannot be in the future.');
    if (usingCredit && !supplierId) return setError('Choose the supplier you owe for the on-credit part.');
    if (usingCredit && dueDate && dueDate < date) return setError('Due date cannot be before the expense date.');

    setSaving(true);
    const res = await recordExpense({
      expense_date: date,
      category_id: categoryId,
      description,
      payee,
      cash: cashC / 100,
      bank: bankC / 100,
      other: otherC / 100,
      payable: creditC / 100,
      supplier_id: usingCredit ? supplierId : null,
      due_date: usingCredit ? dueDate || null : null,
      remarks,
      request_key: requestKey.current,
    });
    setSaving(false);
    if (res.error) {
      // Keep the same request key so a retry of an unknown outcome stays idempotent.
      setError(res.error);
      return;
    }
    requestKey.current = crypto.randomUUID();
    setSaved(`Saved ${formatCents(totalC)}`);
    setDescription('');
    setPayee('');
    setCash('');
    setBank('');
    setOther('');
    setCredit('');
    setSupplierId('');
    setDueDate('');
    setRemarks('');
    if (!keepContext.current) {
      setDate(colomboToday());
      setCategoryId('');
    }
    router.refresh();
    descRef.current?.focus();
  }

  return (
    <form onSubmit={submit} className="card-luxury space-y-4 rounded-2xl bg-[#121214] p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#F4F4F5]">Quick entry</h2>
        {saved && (
          <span className="inline-flex items-center gap-1 text-xs text-[#10B981]" role="status">
            <Check className="h-3.5 w-3.5" /> {saved}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Date
          <input
            type="date"
            value={date}
            max={colomboToday()}
            onChange={(e) => setDate(e.target.value)}
            required
            className={`${field} mt-1`}
          />
        </label>
        <label className={label}>
          Category
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            required
            className={`${field} mt-1`}
          >
            <option value="">Select…</option>
            {active.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={`${label} sm:col-span-2`}>
          Description
          <input
            ref={descRef}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. November electricity bill"
            required
            className={`${field} mt-1`}
          />
        </label>
        <label className={`${label} sm:col-span-2 lg:col-span-1`}>
          Supplier / Payee
          <input
            value={payee}
            onChange={(e) => setPayee(e.target.value)}
            list="expense-payees"
            autoComplete="off"
            placeholder="Optional"
            className={`${field} mt-1`}
          />
          <datalist id="expense-payees">
            {payees.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        {([
          ['Cash', cash, setCash, cashC],
          ['Bank', bank, setBank, bankC],
          ['Other', other, setOther, otherC],
          ...(canUseCredit ? [['On credit', credit, setCredit, creditC] as const] : []),
        ] as const).map(([name, value, set, cents]) => (
          <label key={name} className={label}>
            {name} (LKR)
            <input
              value={value}
              onChange={(e) => set(e.target.value)}
              inputMode="decimal"
              placeholder="0.00"
              aria-invalid={Number.isNaN(cents)}
              className={`${field} mt-1 text-right tabular-nums ${Number.isNaN(cents) ? 'border-[#EF4444]' : ''}`}
            />
          </label>
        ))}
        {usingCredit && (
          <>
            <label className={`${label} sm:col-span-2`}>
              Supplier you owe (for the on-credit part)
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required className={`${field} mt-1`}>
                <option value="">Select…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={`${label} sm:col-span-2`}>
              Due date
              <input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} className={`${field} mt-1`} />
            </label>
            <p className="text-[11px] text-[#71717A] sm:col-span-2 lg:col-span-4">
              The on-credit part becomes a supplier bill under Liabilities. Pay it there when the money goes out.
            </p>
          </>
        )}
        <div className={label}>
          Total
          <div className="mt-1 flex min-h-11 items-center justify-end rounded-xl border border-[#E5B842]/35 bg-[#18181B] px-3 text-sm font-semibold tabular-nums text-[#E5B842]">
            {formatCents(totalC)}
          </div>
        </div>
        <label className={`${label} sm:col-span-2 lg:col-span-4`}>
          Remarks
          <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" className={`${field} mt-1`} />
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#EF4444]">
          {error}
        </p>
      )}

      <div className="flex flex-row-reverse flex-wrap justify-start gap-2">
        <button
          type="submit"
          disabled={saving}
          onClick={() => (keepContext.current = true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#E5B842] px-5 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Save &amp; add another
        </button>
        <button
          type="submit"
          disabled={saving}
          onClick={() => (keepContext.current = false)}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] hover:border-[#3F3F46] disabled:opacity-50"
        >
          Save
        </button>
      </div>
    </form>
  );
}
