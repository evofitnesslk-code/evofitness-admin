'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Pencil, Archive, ArchiveRestore, X } from 'lucide-react';
import type { AccountBalance, AccountType } from '@/types/database';
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_ORDER, fmtMoney } from '@/types/accounting';
import { createAccount, setAccountActive, updateAccount } from '@/app/actions/accounting';

const field =
  'min-h-11 w-full rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B]';
const btnGold =
  'min-h-11 rounded-xl bg-[#E5B842] px-4 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50';
const btnGhost =
  'min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] hover:border-[#3F3F46] disabled:opacity-50';

export function ChartOfAccountsClient({
  accounts,
  descriptions,
}: {
  accounts: AccountBalance[];
  descriptions: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; description: string; system: boolean; code: string } | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<{ type: AccountType; name: string; code: string; description: string }>({
    type: 'expense',
    name: '',
    code: '',
    description: '',
  });

  const visible = accounts.filter((a) => showArchived || a.is_active);
  const archivedCount = accounts.filter((a) => !a.is_active).length;

  function run(fn: () => Promise<{ error?: string }>, after?: () => void) {
    setError('');
    startTransition(async () => {
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      after?.();
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-11 items-center gap-2 text-xs text-[#A1A1AA]">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived accounts{archivedCount ? ` (${archivedCount})` : ''}
        </label>
        <div className="flex gap-2">
          <Link href="/accounting/journal/new" className={`${btnGhost} inline-flex items-center`}>
            New journal entry
          </Link>
          <button type="button" className={`${btnGold} inline-flex items-center gap-1.5`} onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add account
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">
          {error}
        </p>
      )}

      {adding && (
        <form
          className="card-luxury space-y-3 rounded-2xl border border-[#E5B842]/30 bg-[#121214] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => createAccount(form),
              () => {
                setAdding(false);
                setForm({ type: 'expense', name: '', code: '', description: '' });
              }
            );
          }}
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-[#F4F4F5]">New account</p>
            <button type="button" aria-label="Close" className="p-2 text-[#A1A1AA]" onClick={() => setAdding(false)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[11px] text-[#A1A1AA]">
              Type
              <select
                className={`${field} mt-1`}
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })}
              >
                {ACCOUNT_TYPE_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {ACCOUNT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-[#A1A1AA]">
              Name
              <input
                className={`${field} mt-1`}
                value={form.name}
                maxLength={80}
                required
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="text-[11px] text-[#A1A1AA]">
              Code (optional, 4 digits - leave blank to assign automatically)
              <input
                className={`${field} mt-1`}
                value={form.code}
                inputMode="numeric"
                maxLength={4}
                onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '') })}
              />
            </label>
            <label className="text-[11px] text-[#A1A1AA]">
              Description (optional)
              <input
                className={`${field} mt-1`}
                value={form.description}
                maxLength={200}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
          </div>
          <button type="submit" className={btnGold} disabled={pending || !form.name.trim()}>
            {pending ? 'Saving…' : 'Create account'}
          </button>
        </form>
      )}

      {editing && (
        <form
          className="card-luxury space-y-3 rounded-2xl border border-[#E5B842]/30 bg-[#121214] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => updateAccount(editing.id, editing),
              () => setEditing(null)
            );
          }}
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-[#F4F4F5]">Edit account {editing.code}</p>
            <button type="button" aria-label="Close" className="p-2 text-[#A1A1AA]" onClick={() => setEditing(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
          {editing.system && (
            <p className="text-[11px] text-[#A1A1AA]">
              This is a system account. You can rename it, but its type and code stay fixed because the app posts to it automatically.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[11px] text-[#A1A1AA]">
              Name
              <input
                className={`${field} mt-1`}
                value={editing.name}
                maxLength={80}
                required
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <label className="text-[11px] text-[#A1A1AA]">
              Description
              <input
                className={`${field} mt-1`}
                value={editing.description}
                maxLength={200}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              />
            </label>
          </div>
          <button type="submit" className={btnGold} disabled={pending || !editing.name.trim()}>
            {pending ? 'Saving…' : 'Save changes'}
          </button>
        </form>
      )}

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          No accounts yet.
        </div>
      ) : (
        ACCOUNT_TYPE_ORDER.map((type) => {
          const rows = visible.filter((a) => a.type === type);
          if (!rows.length) return null;
          const total = rows.reduce((s, r) => s + Math.round(r.balance * 100), 0);
          return (
            <section key={type} className="card-luxury overflow-hidden rounded-2xl border border-[#27272A] bg-[#121214]">
              <div className="flex items-center justify-between border-b border-[#27272A] px-4 py-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">{ACCOUNT_TYPE_LABELS[type]}</h2>
                <span className="text-xs font-semibold tabular-nums text-[#F5D061]">LKR {fmtMoney(total / 100)}</span>
              </div>
              <ul className="divide-y divide-[#27272A]">
                {rows.map((a) => (
                  <li key={a.account_id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 ${a.is_active ? '' : 'opacity-60'}`}>
                    <span className="w-12 text-xs tabular-nums text-[#71717A]">{a.code}</span>
                    <Link
                      href={`/accounting/accounts/${a.account_id}`}
                      className="min-w-0 flex-1 truncate text-sm text-[#F4F4F5] hover:text-[#F5D061]"
                    >
                      {a.name}
                      {a.system_key && (
                        <span className="ml-2 rounded-full border border-[#3F3F46] px-2 py-0.5 text-[10px] text-[#A1A1AA]">System</span>
                      )}
                      {!a.is_active && (
                        <span className="ml-2 rounded-full border border-[#3F3F46] px-2 py-0.5 text-[10px] text-[#F59E0B]">Archived</span>
                      )}
                    </Link>
                    <span className={`text-sm tabular-nums ${a.balance < 0 ? 'text-[#EF4444]' : 'text-[#F4F4F5]'}`}>
                      {fmtMoney(a.balance)}
                    </span>
                    <span className="flex">
                      <button
                        type="button"
                        aria-label={`Edit ${a.name}`}
                        className="flex h-11 w-11 items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5]"
                        onClick={() =>
                          setEditing({ id: a.account_id, name: a.name, description: descriptions[a.account_id] ?? '', system: Boolean(a.system_key), code: a.code })
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      {!a.system_key && (
                        <button
                          type="button"
                          aria-label={a.is_active ? `Archive ${a.name}` : `Restore ${a.name}`}
                          disabled={pending}
                          className="flex h-11 w-11 items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] disabled:opacity-50"
                          onClick={() => run(() => setAccountActive(a.account_id, !a.is_active))}
                        >
                          {a.is_active ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
      <p className="text-[11px] leading-relaxed text-[#71717A]">
        Balances are shown in each account&apos;s normal direction; a red figure means the account is on the opposite side.
        Archived accounts keep their history but cannot be used in new entries.
      </p>
    </div>
  );
}
