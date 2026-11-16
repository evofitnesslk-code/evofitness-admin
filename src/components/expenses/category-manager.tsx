'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, Check, Loader2, Pencil, X } from 'lucide-react';
import {
  createExpenseCategory,
  renameExpenseCategory,
  setExpenseCategoryActive,
} from '@/app/actions/expenses';
import type { ExpenseCategory } from '@/types/expenses';

const input =
  'min-h-11 rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#E5B842]/60 focus:outline-none';
const iconBtn =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs text-[#D4D4D8] hover:bg-[#27272A] disabled:opacity-50';

export function CategoryManager({ categories }: { categories: ExpenseCategory[] }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<{ error?: string }>, onOk?: () => void) {
    if (busy) return;
    setBusy(key);
    setError(null);
    const res = await action();
    setBusy(null);
    if (res.error) return setError(res.error);
    onOk?.();
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError('Enter a category name.');
          run('new', () => createExpenseCategory(name), () => setName(''));
        }}
        className="card-luxury flex flex-wrap items-end gap-2 rounded-2xl bg-[#121214] p-4"
      >
        <label className="min-w-[200px] flex-1 text-[11px] font-medium text-[#A1A1AA]">
          New category
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Laundry" className={`${input} mt-1 w-full`} />
        </label>
        <button
          type="submit"
          disabled={busy !== null}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#E5B842] px-5 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50"
        >
          {busy === 'new' && <Loader2 className="h-4 w-4 animate-spin" />}
          Add category
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#EF4444]">
          {error}
        </p>
      )}

      <div className="card-luxury overflow-hidden rounded-2xl bg-[#121214]">
        {categories.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#A1A1AA]">No categories yet.</p>
        ) : (
          <ul className="divide-y divide-[#27272A]">
            {categories.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                {editId === c.id ? (
                  <form
                    className="flex flex-1 items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(`r${c.id}`, () => renameExpenseCategory(c.id, editName), () => setEditId(null));
                    }}
                  >
                    <input value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus className={`${input} flex-1`} aria-label="Category name" />
                    <button type="submit" disabled={busy !== null} className={iconBtn} aria-label="Save name">
                      {busy === `r${c.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4 text-[#10B981]" />}
                    </button>
                    <button type="button" onClick={() => setEditId(null)} className={iconBtn} aria-label="Cancel">
                      <X className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className={`text-sm ${c.is_active ? 'text-[#F4F4F5]' : 'text-[#71717A]'}`}>{c.name}</span>
                      {!c.is_active && (
                        <span className="rounded-full bg-[#3F3F46] px-2 py-0.5 text-[10px] text-[#D4D4D8]">Archived</span>
                      )}
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className={iconBtn}
                        onClick={() => {
                          setEditId(c.id);
                          setEditName(c.name);
                          setError(null);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Rename
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        className={iconBtn}
                        onClick={() => run(`a${c.id}`, () => setExpenseCategoryActive(c.id, !c.is_active))}
                      >
                        {busy === `a${c.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : c.is_active ? (
                          <Archive className="h-3.5 w-3.5" />
                        ) : (
                          <ArchiveRestore className="h-3.5 w-3.5" />
                        )}
                        {c.is_active ? 'Archive' : 'Unarchive'}
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
