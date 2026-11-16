'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, PlusCircle, Tags } from 'lucide-react';
import {
  createAssetCategory,
  setAssetCategoryActive,
  updateAssetCategory,
} from '@/app/actions/assets';
import type { AssetCategory } from '@/types/assets';
import { BackLink, Modal, ghostBtn, hintCls, inputCls, labelCls, primaryBtn } from './asset-ui';

export function AssetCategoriesClient({ categories }: { categories: AssetCategory[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<AssetCategory | 'new' | null>(null);
  const [name, setName] = useState('');
  const [life, setLife] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function open(c: AssetCategory | 'new') {
    setEditing(c);
    setName(c === 'new' ? '' : c.name);
    setLife(c === 'new' ? '' : String(c.default_useful_life_months));
    setError(null);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const months = Number(life);
    if (!name.trim()) return setError('Enter a category name.');
    if (!Number.isInteger(months) || months <= 0) return setError('Useful life must be a whole number of months.');
    start(async () => {
      const res =
        editing === 'new'
          ? await createAssetCategory(name, months)
          : await updateAssetCategory((editing as AssetCategory).id, name, months);
      if (res.error !== undefined) setError(res.error);
      else {
        setEditing(null);
        router.refresh();
      }
    });
  }

  function toggle(c: AssetCategory) {
    setRowError(null);
    start(async () => {
      const res = await setAssetCategoryActive(c.id, !c.is_active);
      if (res.error !== undefined) setRowError(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <BackLink href="/assets" label="Fixed assets" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Asset categories</h1>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            The default useful life pre-fills the form when you add an asset. Changing it does not affect assets already recorded.
          </p>
        </div>
        <button type="button" className={primaryBtn} onClick={() => open('new')}>
          <PlusCircle className="h-4 w-4" /> Add category
        </button>
      </div>

      {rowError && (
        <div role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">{rowError}</div>
      )}

      {categories.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-12 text-center">
          <Tags className="mx-auto mb-2 h-8 w-8 text-[#71717A]" />
          <p className="text-sm text-[#D4D4D8]">No categories yet.</p>
        </div>
      ) : (
        <div className="card-luxury divide-y divide-[#27272A] rounded-2xl bg-[#121214]">
          {categories.map((c) => (
            <div key={c.id} className={`flex flex-wrap items-center justify-between gap-3 p-4 ${c.is_active ? '' : 'opacity-60'}`}>
              <div>
                <p className="text-sm font-semibold text-[#F4F4F5]">{c.name}</p>
                <p className="text-xs text-[#A1A1AA]">
                  Default life: {c.default_useful_life_months} months ({(c.default_useful_life_months / 12).toFixed(1).replace(/\.0$/, '')} years)
                  {!c.is_active && ' - archived'}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className={ghostBtn} onClick={() => open(c)}>Edit</button>
                <button type="button" className={ghostBtn} disabled={pending} onClick={() => toggle(c)}>
                  {c.is_active ? 'Archive' : 'Restore'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <Modal title={editing === 'new' ? 'Add category' : 'Edit category'} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="space-y-4">
            {error && (
              <div role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">{error}</div>
            )}
            <div>
              <label className={labelCls}>Name</label>
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Default useful life (months)</label>
              <input className={inputCls} inputMode="numeric" value={life} onChange={(e) => setLife(e.target.value)} />
              <p className={hintCls}>For example 120 months for 10 years.</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={ghostBtn} onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className={primaryBtn} disabled={pending}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
