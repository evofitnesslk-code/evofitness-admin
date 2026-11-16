'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import type { JournalEntryDetail } from '@/types/accounting';
import { REVERSIBLE_SOURCES, fmtCents, sourceLabel } from '@/types/accounting';
import { formatDate } from '@/lib/utils';
import { reverseJournalEntry } from '@/app/actions/accounting';
import { ExportMenu } from '@/components/shared/export-menu';

const cents = (n: number) => Math.round(n * 100);
const field =
  'min-h-11 w-full rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] [color-scheme:dark]';

function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

export function JournalEntryClient({ entry }: { entry: JournalEntryDetail }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<'idle' | 'form' | 'confirm'>('idle');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today());
  const [error, setError] = useState('');

  const totalDebit = entry.lines.reduce((s, l) => s + cents(l.debit), 0);
  const totalCredit = entry.lines.reduce((s, l) => s + cents(l.credit), 0);
  const reversible = REVERSIBLE_SOURCES.includes(entry.source_type) && !entry.reversed_by_id && !entry.reverses_entry_id;

  function submit() {
    setError('');
    startTransition(async () => {
      const res = await reverseJournalEntry(entry.id, reason, date);
      if (res.error) {
        setError(res.error);
        setStep('form');
        return;
      }
      setStep('idle');
      if (res.id) router.push(`/accounting/journal/${res.id}`);
      else router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <Link href="/accounting/journal" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
        <ArrowLeft className="h-3.5 w-3.5" /> Journal
      </Link>

      <div className="card-luxury rounded-2xl border border-[#27272A] bg-[#121214] p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold tabular-nums text-[#F5D061]">{entry.entry_number}</h2>
          <span className="rounded-full border border-[#3F3F46] px-2 py-0.5 text-[10px] text-[#A1A1AA]">{sourceLabel(entry.source_type)}</span>
          {entry.reversed_by_id && (
            <span className="rounded-full border border-[#F59E0B]/40 px-2 py-0.5 text-[10px] text-[#F59E0B]">Reversed</span>
          )}
        </div>
        <p className="mt-2 text-sm text-[#F4F4F5]">{entry.memo}</p>
        <p className="mt-1 text-xs text-[#A1A1AA]">Dated {formatDate(entry.entry_date)}</p>
        {entry.reversed_by_id && (
          <p className="mt-3 text-xs text-[#F59E0B]">
            This entry was reversed by{' '}
            <Link className="underline" href={`/accounting/journal/${entry.reversed_by_id}`}>
              {entry.reversed_by_number}
            </Link>
            .
          </p>
        )}
        {entry.reverses_entry_id && (
          <p className="mt-3 text-xs text-[#A1A1AA]">
            This entry reverses{' '}
            <Link className="text-[#F5D061] underline" href={`/accounting/journal/${entry.reverses_entry_id}`}>
              {entry.reverses_number}
            </Link>
            .
          </p>
        )}
      </div>

      <div className="flex justify-end">
        <ExportMenu
          filename={`journal-${entry.entry_number}`}
          title={`Journal entry ${entry.entry_number}`}
          subtitle={`${formatDate(entry.entry_date)} - ${entry.memo}`}
          rows={entry.lines}
          columns={[
            { header: 'Account', value: (l) => `${l.account_code} ${l.account_name}` },
            { header: 'Description', value: (l) => l.description },
            { header: 'Debit', value: (l) => (l.debit ? l.debit : null), align: 'right', money: true },
            { header: 'Credit', value: (l) => (l.credit ? l.credit : null), align: 'right', money: true },
          ]}
          footer={['Total', '', totalDebit / 100, totalCredit / 100]}
        />
      </div>

      <div className="card-luxury overflow-x-auto rounded-2xl border border-[#27272A] bg-[#121214]">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-[#27272A] text-left text-[11px] uppercase tracking-wider text-[#A1A1AA]">
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3 text-right">Debit</th>
              <th className="px-4 py-3 text-right">Credit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#27272A]">
            {entry.lines.map((l) => (
              <tr key={l.line_no} className="text-[#F4F4F5]">
                <td className="px-4 py-2">
                  <Link href={`/accounting/accounts/${l.account_id}`} className="hover:text-[#F5D061]">
                    <span className="mr-2 text-xs tabular-nums text-[#71717A]">{l.account_code}</span>
                    {l.account_name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-[#A1A1AA]">{l.description}</td>
                <td className="px-4 py-2 text-right tabular-nums">{l.debit ? fmtCents(cents(l.debit)) : ''}</td>
                <td className="px-4 py-2 text-right tabular-nums">{l.credit ? fmtCents(cents(l.credit)) : ''}</td>
              </tr>
            ))}
            <tr className="font-semibold text-[#F5D061]">
              <td className="px-4 py-2" colSpan={2}>Total</td>
              <td className="px-4 py-2 text-right tabular-nums">{fmtCents(totalDebit)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{fmtCents(totalCredit)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {!REVERSIBLE_SOURCES.includes(entry.source_type) && entry.source_type !== 'reversal' && (
        <p className="text-xs text-[#A1A1AA]">
          This entry was created automatically. To correct it, change the original record (payment, expense, sale and so on);
          the books update from there.
        </p>
      )}
      {entry.source_type === 'reversal' && (
        <p className="text-xs text-[#A1A1AA]">Reversal entries cannot themselves be reversed.</p>
      )}

      {reversible && step === 'idle' && (
        <button
          type="button"
          onClick={() => setStep('form')}
          className="min-h-11 rounded-xl border border-[#EF4444]/40 px-4 text-sm text-[#EF4444] hover:bg-[#EF4444]/10"
        >
          Reverse this entry
        </button>
      )}

      {reversible && step !== 'idle' && (
        <div className="card-luxury space-y-3 rounded-2xl border border-[#EF4444]/30 bg-[#121214] p-5">
          <p className="text-sm font-semibold text-[#F4F4F5]">Reverse {entry.entry_number}</p>
          <p className="text-xs text-[#A1A1AA]">
            Entries are never deleted. A new entry is posted that cancels this one, and both stay in the journal.
          </p>
          {step === 'form' ? (
            <>
              <label className="block text-[11px] text-[#A1A1AA]">
                Reason (required)
                <input className={`${field} mt-1`} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
              </label>
              <label className="block text-[11px] text-[#A1A1AA]">
                Reversal date
                <input type="date" className={`${field} mt-1`} value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
              </label>
              {error && <p role="alert" className="text-xs text-[#EF4444]">{error}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!reason.trim() || !date}
                  onClick={() => setStep('confirm')}
                  className="min-h-11 rounded-xl bg-[#EF4444] px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Continue
                </button>
                <button type="button" onClick={() => setStep('idle')} className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8]">
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[#F4F4F5]">
                Reverse {entry.entry_number} on {formatDate(date)}? Reason: “{reason.trim()}”. This cannot be undone.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={submit}
                  className="min-h-11 rounded-xl bg-[#EF4444] px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {pending ? 'Reversing…' : 'Yes, reverse entry'}
                </button>
                <button type="button" disabled={pending} onClick={() => setStep('form')} className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8]">
                  Back
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
