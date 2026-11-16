import Link from 'next/link';
import { ShieldAlert, AlertTriangle, ArrowLeft } from 'lucide-react';

export const inputCls =
  'w-full min-h-11 px-3 bg-[#18181B] border border-[#27272A] rounded-xl text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E5B842]';
export const labelCls = 'block text-xs font-medium text-[#D4D4D8] mb-1';
export const hintCls = 'mt-1 text-[11px] text-[#71717A]';
export const primaryBtn =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gold-gradient px-4 text-sm font-semibold text-[#09090B] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50';
export const ghostBtn =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#27272A] px-3.5 text-sm text-[#D4D4D8] hover:border-[#3F3F46] hover:text-[#F4F4F5] disabled:cursor-not-allowed disabled:opacity-50';

export function AdminOnly() {
  return (
    <div className="card-luxury mx-auto max-w-md rounded-2xl bg-[#121214] p-10 text-center">
      <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
      <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
      <p className="mt-1 text-xs text-[#A1A1AA]">Fixed assets are restricted to admin users.</p>
    </div>
  );
}

export function LoadError({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-5 text-sm text-[#EF4444]">
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4" /> Could not load assets
      </div>
      <p className="mt-1 text-xs">{message}</p>
    </div>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
      <ArrowLeft className="h-3.5 w-3.5" /> {label}
    </Link>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className={`relative my-6 w-full ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-2xl border border-[#27272A] bg-[#121214] p-5 shadow-2xl`}>
        <div className="mb-3 flex items-center justify-between border-b border-[#27272A] pb-3">
          <h3 className="text-sm font-bold text-[#F4F4F5]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F4F4F5]"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Whole-LKR-cents helpers: money previews never use floating point math on cents. */
export function toCents(value: string): number | null {
  const v = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const [whole, frac = ''] = v.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function fmtCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-LK');
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}LKR ${whole}.${frac}`;
}

export function todayColombo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
}
