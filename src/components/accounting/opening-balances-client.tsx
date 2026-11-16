'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { AccountType } from '@/types/database';
import type { OpeningBalanceState } from '@/types/accounting';
import { ACCOUNT_TYPE_LABELS, fmtCents, toCents } from '@/types/accounting';
import { saveOpeningBalances } from '@/app/actions/accounting';

interface Acc {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  system_key: string | null;
}

const field =
  'min-h-11 rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] [color-scheme:dark]';

function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

export function OpeningBalancesClient({ accounts, state }: { accounts: Acc[]; state: OpeningBalanceState }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState(state.opening_date ?? '');
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(state.amounts).map(([id, v]) => [id, String(v)]))
  );
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const entered = useMemo(
    () => accounts.filter((a) => a.system_key !== 'opening_equity'),
    [accounts]
  );

  const calc = useMemo(() => {
    let debit = 0;
    let credit = 0;
    let bad = false;
    for (const a of entered) {
      const c = toCents(values[a.id] ?? '');
      if (c === null) {
        bad = true;
        continue;
      }
      const isDebit = (a.type === 'asset') === c > 0;
      if (isDebit) debit += Math.abs(c);
      else credit += Math.abs(c);
    }
    // Balancing amount goes to Opening Balance Equity (shown in its normal credit direction).
    return { bad, balancing: debit - credit };
  }, [entered, values]);

  const dateOk = Boolean(date) && date <= today();

  function save() {
    setError('');
    setSaved(false);
    const balances = entered
      .map((a) => ({ account_id: a.id, amount: (toCents(values[a.id] ?? '') ?? 0) / 100 }))
      .filter((b) => b.amount !== 0);
    startTransition(async () => {
      const res = await saveOpeningBalances(date, balances);
      setConfirming(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      setSaved(true);
      router.refresh();
    });
  }

  const groups: AccountType[] = ['asset', 'liability', 'equity'];

  return (
    <div className="space-y-5">
      <div className="card-luxury rounded-2xl border border-[#27272A] bg-[#121214] p-4 text-xs leading-relaxed text-[#A1A1AA]">
        Opening balances record what the gym already owned and owed (cash, bank, loans and so on) on the day you start using
        these books, so every report begins from the correct position.
        {state.entry_number && (
          <span className="mt-1 block text-[#D4D4D8]">
            Current opening entry: {state.entry_number}. Saving again replaces it; the old entry is reversed and kept in the
            journal.
          </span>
        )}
      </div>

      <label className="block text-[11px] text-[#A1A1AA]">
        Books opening date
        <input type="date" className={`${field} mt-1 block`} value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
      </label>

      {groups.map((type) => {
        const list = entered.filter((a) => a.type === type);
        if (!list.length) return null;
        return (
          <section key={type} className="card-luxury overflow-hidden rounded-2xl border border-[#27272A] bg-[#121214]">
            <div className="border-b border-[#27272A] px-4 py-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">{ACCOUNT_TYPE_LABELS[type]}</h2>
            </div>
            <ul className="divide-y divide-[#27272A]">
              {list.map((a) => {
                const invalid = toCents(values[a.id] ?? '') === null;
                return (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                    <span className="w-12 text-xs tabular-nums text-[#71717A]">{a.code}</span>
                    <span className="min-w-0 flex-1 text-sm text-[#F4F4F5]">
                      {a.name}
                      {a.system_key === 'accumulated_depreciation' && (
                        <span className="block text-[10px] text-[#71717A]">Enter as a negative number (reduces fixed assets)</span>
                      )}
                    </span>
                    <input
                      aria-label={`${a.name} opening balance`}
                      inputMode="decimal"
                      placeholder="0.00"
                      className={`${field} w-40 text-right tabular-nums ${invalid ? 'border-[#EF4444]' : ''}`}
                      value={values[a.id] ?? ''}
                      onChange={(e) => {
                        setSaved(false);
                        setValues({ ...values, [a.id]: e.target.value });
                      }}
                    />
                  </li>
                );
              })}
              {type === 'equity' && (
                <li className="flex flex-wrap items-center gap-3 bg-[#18181B] px-4 py-2">
                  <span className="w-12 text-xs tabular-nums text-[#71717A]">3100</span>
                  <span className="min-w-0 flex-1 text-sm text-[#F4F4F5]">
                    Opening Balance Equity
                    <span className="block text-[10px] text-[#71717A]">Calculated automatically so the books balance</span>
                  </span>
                  <span className="w-40 px-3 text-right text-sm font-semibold tabular-nums text-[#F5D061]">
                    {calc.bad ? '-' : fmtCents(calc.balancing)}
                  </span>
                </li>
              )}
            </ul>
          </section>
        );
      })}

      {error && (
        <p role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">
          {error}
        </p>
      )}
      {saved && <p className="text-xs text-[#10B981]">Opening balances saved.</p>}

      {!confirming ? (
        <button
          type="button"
          disabled={calc.bad || !dateOk || pending}
          onClick={() => setConfirming(true)}
          className="min-h-11 rounded-xl bg-[#E5B842] px-6 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50"
        >
          Save opening balances
        </button>
      ) : (
        <div className="card-luxury space-y-3 rounded-2xl border border-[#E5B842]/30 bg-[#121214] p-4">
          <p className="text-sm text-[#F4F4F5]">
            Post opening balances dated {date}?{state.entry_number ? ` ${state.entry_number} will be reversed and replaced.` : ''}
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={pending} onClick={save} className="min-h-11 rounded-xl bg-[#E5B842] px-4 text-sm font-semibold text-[#09090B] disabled:opacity-50">
              {pending ? 'Saving…' : 'Yes, save'}
            </button>
            <button type="button" disabled={pending} onClick={() => setConfirming(false)} className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8]">
              Cancel
            </button>
          </div>
        </div>
      )}
      {!dateOk && date && <p className="text-xs text-[#F59E0B]">The opening date cannot be in the future.</p>}
    </div>
  );
}
