'use client';

import { useState } from 'react';
import { AlertTriangle, Loader2, ShieldAlert } from 'lucide-react';
import { Modal, ghostBtn, inputCls, labelCls } from '@/components/assets/asset-ui';

export { Modal, ghostBtn, inputCls, labelCls, hintCls, primaryBtn } from '@/components/assets/asset-ui';
export { colomboToday, formatCents, parseCents, toCents } from '@/components/expenses/money';
// toCents here converts a number of rupees to integer cents (parseCents parses typed text).

export function AdminOnly() {
  return (
    <div className="card-luxury mx-auto max-w-md rounded-2xl bg-[#121214] p-10 text-center">
      <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
      <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
      <p className="mt-1 text-xs text-[#A1A1AA]">Supplier bills and loans are restricted to admin users.</p>
    </div>
  );
}

export function LoadError({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-5 text-sm text-[#EF4444]">
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4" /> Could not load liabilities
      </div>
      <p className="mt-1 text-xs">{message}</p>
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">
      {message}
    </div>
  );
}

export function Badge({ tone, children }: { tone: 'green' | 'gold' | 'red' | 'grey' | 'amber'; children: React.ReactNode }) {
  const cls = {
    green: 'border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]',
    gold: 'border-[#E5B842]/30 bg-[#E5B842]/10 text-[#E5B842]',
    red: 'border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]',
    amber: 'border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]',
    grey: 'border-[#3F3F46] text-[#A1A1AA]',
  }[tone];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>
      {children}
    </span>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'gold' | 'red' }) {
  const color = tone === 'gold' ? 'text-[#E5B842]' : tone === 'red' ? 'text-[#EF4444]' : 'text-[#F4F4F5]';
  return (
    <div className="card-luxury rounded-2xl bg-[#121214] p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-[#A1A1AA]">{label}</p>
      <p className={`mt-1 text-lg font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

export function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[#71717A]">{label}</p>
      <div className="text-[#F4F4F5]">{value || '-'}</div>
    </div>
  );
}

/** Confirmation dialog that requires a written reason. `onConfirm` returns an error message or null. */
export function ReasonDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    if (busy) return;
    if (!reason.trim()) return setError('A reason is required.');
    setBusy(true);
    setError(null);
    const err = await onConfirm(reason.trim());
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-[#A1A1AA]">{description}</p>
        <div>
          <label className={labelCls}>Reason (required)</label>
          <textarea className={`${inputCls} py-2`} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </div>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            onClick={go}
            disabled={busy || !reason.trim()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#EF4444] px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export const SOURCE_LABEL: Record<string, string> = {
  stock_purchase: 'Stock purchase',
  expense: 'Expense',
  asset: 'Fixed asset',
  manual: 'Manual bill',
};

export const METHOD_LABEL: Record<string, string> = { cash: 'Cash', bank: 'Bank' };

/** cents -> "1234.50" for a money input default. */
export function centsInput(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
