'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_ORDER, fmtCents, toCents } from '@/types/accounting';
import type { AccountType } from '@/types/database';
import { createManualJournal } from '@/app/actions/accounting';

interface Opt {
  id: string;
  code: string;
  name: string;
  type: AccountType;
}
interface Line {
  key: number;
  account_id: string;
  description: string;
  debit: string;
  credit: string;
}

const field =
  'min-h-11 w-full rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B] [color-scheme:dark]';

function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

export function JournalFormClient({ accounts }: { accounts: Opt[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [date, setDate] = useState(today());
  const [memo, setMemo] = useState('');
  const [nextKey, setNextKey] = useState(3);
  const [lines, setLines] = useState<Line[]>([
    { key: 1, account_id: '', description: '', debit: '', credit: '' },
    { key: 2, account_id: '', description: '', debit: '', credit: '' },
  ]);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const calc = useMemo(() => {
    let debit = 0;
    let credit = 0;
    let bad = false;
    let used = 0;
    for (const l of lines) {
      const d = toCents(l.debit);
      const c = toCents(l.credit);
      if (d === null || c === null || d < 0 || c < 0) bad = true;
      else {
        debit += d;
        credit += c;
        if ((d > 0) !== (c > 0)) used++;
        else if (d > 0 && c > 0) bad = true;
      }
    }
    const missingAccount = lines.some((l) => (toCents(l.debit) || toCents(l.credit)) && !l.account_id);
    return { debit, credit, diff: debit - credit, bad, used, missingAccount };
  }, [lines]);

  const balanced = calc.diff === 0 && calc.debit > 0;
  const dateOk = Boolean(date) && date <= today();
  const canSubmit = balanced && !calc.bad && !calc.missingAccount && calc.used >= 2 && memo.trim() && dateOk && !pending && !done;

  function update(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function submit() {
    setError('');
    const payload = lines
      .filter((l) => (toCents(l.debit) ?? 0) > 0 || (toCents(l.credit) ?? 0) > 0)
      .map((l) => ({
        account_id: l.account_id,
        debit: (toCents(l.debit) ?? 0) / 100,
        credit: (toCents(l.credit) ?? 0) / 100,
        description: l.description,
      }));
    startTransition(async () => {
      const res = await createManualJournal({ date, memo, lines: payload, requestKey });
      if (res.error) {
        setError(res.error);
        return;
      }
      setDone(true);
      router.push(res.id ? `/accounting/journal/${res.id}` : '/accounting/journal');
    });
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) submit();
      }}
    >
      <div>
        <h2 className="text-lg font-bold text-[#F4F4F5]">New journal entry</h2>
        <p className="mt-0.5 text-xs text-[#A1A1AA]">
          Total debits must equal total credits. Use at least two lines.
        </p>
      </div>

      <div className="card-luxury grid gap-3 rounded-2xl border border-[#27272A] bg-[#121214] p-4 sm:grid-cols-[180px_1fr]">
        <label className="text-[11px] text-[#A1A1AA]">
          Date
          <input type="date" className={`${field} mt-1`} value={date} max={today()} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="text-[11px] text-[#A1A1AA]">
          Memo
          <input className={`${field} mt-1`} value={memo} maxLength={200} placeholder="What is this entry for?" onChange={(e) => setMemo(e.target.value)} />
        </label>
      </div>

      <div className="space-y-3">
        {lines.map((l, i) => (
          <div key={l.key} className="card-luxury grid gap-2 rounded-2xl border border-[#27272A] bg-[#121214] p-3 md:grid-cols-[2fr_2fr_1fr_1fr_44px]">
            <select
              aria-label={`Line ${i + 1} account`}
              className={field}
              value={l.account_id}
              onChange={(e) => update(l.key, { account_id: e.target.value })}
            >
              <option value="">Choose account…</option>
              {ACCOUNT_TYPE_ORDER.map((t) => (
                <optgroup key={t} label={ACCOUNT_TYPE_LABELS[t]}>
                  {accounts
                    .filter((a) => a.type === t)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} {a.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <input
              aria-label={`Line ${i + 1} description`}
              className={field}
              placeholder="Description (optional)"
              value={l.description}
              maxLength={200}
              onChange={(e) => update(l.key, { description: e.target.value })}
            />
            <input
              aria-label={`Line ${i + 1} debit`}
              className={`${field} text-right tabular-nums`}
              placeholder="Debit"
              inputMode="decimal"
              value={l.debit}
              onChange={(e) => update(l.key, { debit: e.target.value, credit: e.target.value ? '' : l.credit })}
            />
            <input
              aria-label={`Line ${i + 1} credit`}
              className={`${field} text-right tabular-nums`}
              placeholder="Credit"
              inputMode="decimal"
              value={l.credit}
              onChange={(e) => update(l.key, { credit: e.target.value, debit: e.target.value ? '' : l.debit })}
            />
            <button
              type="button"
              aria-label={`Remove line ${i + 1}`}
              disabled={lines.length <= 2}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              className="flex h-11 w-11 items-center justify-center text-[#A1A1AA] hover:text-[#EF4444] disabled:opacity-30"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => {
            setLines((ls) => [...ls, { key: nextKey, account_id: '', description: '', debit: '', credit: '' }]);
            setNextKey((k) => k + 1);
          }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] hover:border-[#3F3F46]"
        >
          <Plus className="h-4 w-4" /> Add line
        </button>
      </div>

      <div className="card-luxury flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#27272A] bg-[#121214] p-4">
        <div className="flex gap-6 text-sm tabular-nums">
          <span className="text-[#A1A1AA]">Debits <span className="font-semibold text-[#F4F4F5]">{fmtCents(calc.debit)}</span></span>
          <span className="text-[#A1A1AA]">Credits <span className="font-semibold text-[#F4F4F5]">{fmtCents(calc.credit)}</span></span>
        </div>
        {calc.bad ? (
          <span className="text-xs text-[#EF4444]">Check the amounts: numbers only, up to 2 decimals, one side per line.</span>
        ) : calc.diff !== 0 ? (
          <span className="rounded-full border border-[#F59E0B]/40 px-3 py-1 text-xs font-semibold text-[#F59E0B]">
            Out of balance by {fmtCents(Math.abs(calc.diff))} ({calc.diff > 0 ? 'more debit' : 'more credit'})
          </span>
        ) : calc.debit > 0 ? (
          <span className="rounded-full border border-[#10B981]/40 px-3 py-1 text-xs font-semibold text-[#10B981]">Balanced</span>
        ) : (
          <span className="text-xs text-[#71717A]">Enter amounts to begin</span>
        )}
      </div>

      {calc.missingAccount && <p className="text-xs text-[#F59E0B]">Choose an account on every line that has an amount.</p>}
      {error && (
        <p role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="min-h-11 rounded-xl bg-[#E5B842] px-6 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50"
      >
        {pending ? 'Posting…' : 'Post entry'}
      </button>
    </form>
  );
}
