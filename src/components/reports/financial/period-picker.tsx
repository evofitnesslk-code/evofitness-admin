'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PRESET_LABELS, asOfPresets, presetRange, type PresetKey } from '@/types/financial-reports';

const input =
  'min-h-11 rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] [color-scheme:dark]';
const chip = (active: boolean) =>
  `min-h-11 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
    active
      ? 'border-[#E5B842]/40 bg-[#E5B842]/10 text-[#E5B842]'
      : 'border-[#27272A] text-[#D4D4D8] hover:border-[#3F3F46]'
  }`;

/**
 * Period picker for the financial reports: quick presets plus a custom From/To (or a single
 * "as of" date). Writes `?from=&to=` (or `?to=`) so the link can be shared. `extra` holds other
 * filters (category, account, ...) that must survive a change of period.
 */
export function PeriodPicker({
  basePath,
  from,
  to,
  today,
  mode = 'range',
  extra = {},
}: {
  basePath: string;
  from: string;
  to: string;
  today: string;
  mode?: 'range' | 'asof';
  extra?: Record<string, string>;
}) {
  const router = useRouter();
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const invalid = mode === 'range' && Boolean(f && t && f > t);

  function go(nextFrom: string, nextTo: string) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    if (mode === 'range' && nextFrom) q.set('from', nextFrom);
    if (nextTo) q.set('to', nextTo);
    router.push(`${basePath}${q.size ? `?${q}` : ''}`);
  }

  return (
    <div className="space-y-3 print:hidden">
      <div className="flex flex-wrap gap-2">
        {mode === 'range'
          ? (Object.keys(PRESET_LABELS) as PresetKey[]).map((k) => {
              const r = presetRange(k, today);
              return (
                <button
                  key={k}
                  type="button"
                  className={chip(r.from === from && r.to === to)}
                  onClick={() => {
                    setF(r.from);
                    setT(r.to);
                    go(r.from, r.to);
                  }}
                >
                  {PRESET_LABELS[k]}
                </button>
              );
            })
          : asOfPresets(today).map((p) => (
              <button
                key={p.label}
                type="button"
                className={chip(p.to === to)}
                onClick={() => {
                  setT(p.to);
                  go('', p.to);
                }}
              >
                {p.label}
              </button>
            ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        {mode === 'range' && (
          <label className="text-[11px] text-[#A1A1AA]">
            From
            <input type="date" value={f} onChange={(e) => setF(e.target.value)} className={`${input} mt-1 block`} />
          </label>
        )}
        <label className="text-[11px] text-[#A1A1AA]">
          {mode === 'range' ? 'To' : 'As of'}
          <input type="date" value={t} onChange={(e) => setT(e.target.value)} className={`${input} mt-1 block`} />
        </label>
        <button
          type="button"
          disabled={invalid || !t || (mode === 'range' && !f)}
          onClick={() => go(f, t)}
          className="min-h-11 rounded-xl bg-[#E5B842] px-4 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50"
        >
          Apply custom dates
        </button>
        {invalid && <p className="w-full text-[11px] text-[#EF4444]">“From” must be on or before “To”.</p>}
      </div>
    </div>
  );
}
