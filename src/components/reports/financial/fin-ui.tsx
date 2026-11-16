'use client';

import Link from 'next/link';
import { Printer, ShieldAlert, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { fm } from '@/types/financial-reports';

/** Money with negatives in parentheses and red text. */
export function Money({ value, className = '' }: { value: number; className?: string }) {
  const neg = value < 0 && Math.abs(value) >= 0.005;
  return <span className={`tabular-nums ${neg ? 'text-[#EF4444]' : ''} ${className}`}>{fm(value)}</span>;
}

export const card = 'card-luxury rounded-2xl border border-[#27272A] bg-[#121214]';
export const th = 'px-4 py-3 text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]';
export const td = 'px-4 py-2.5';

/** Print rules shared by every financial report: white page, black text, no app chrome. */
export function PrintStyles() {
  return (
    <style>{`
      @media print {
        aside, nav, header, .print-hide { display: none !important; }
        body, main { background: #fff !important; }
        .fin-report, .fin-report * { color: #000 !important; background: transparent !important; border-color: #ccc !important; box-shadow: none !important; }
        .fin-report .overflow-x-auto { overflow: visible !important; }
      }
    `}</style>
  );
}

export function ReportHeader({
  title,
  explain,
  subtitle,
  actions,
}: {
  title: string;
  explain: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-bold tracking-tight text-[#F4F4F5]">{title}</h2>
        <p className="mt-0.5 max-w-2xl text-xs text-[#A1A1AA]">{explain}</p>
        {subtitle && <p className="mt-1 text-xs font-semibold text-[#E5B842]">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {actions}
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#27272A] px-3.5 text-sm text-[#D4D4D8] hover:border-[#3F3F46] hover:text-[#F4F4F5]"
        >
          <Printer className="h-4 w-4" />
          Print
        </button>
      </div>
    </div>
  );
}

export function FinAdminOnly() {
  return (
    <div className={`${card} mx-auto max-w-md p-10 text-center`}>
      <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
      <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
      <p className="mt-1 text-xs text-[#A1A1AA]">Financial reports are restricted to admin users.</p>
    </div>
  );
}

export function FinError({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
      Could not load this report: {message}
    </div>
  );
}

export function FinEmpty({ children }: { children: React.ReactNode }) {
  return <div className={`${card} p-10 text-center text-sm text-[#A1A1AA]`}>{children}</div>;
}

/** Green when the two figures agree to the cent, amber with the difference otherwise. */
export function Reconcile({
  label,
  report,
  ledger,
  href,
}: {
  label: string;
  report: number;
  ledger: number;
  href?: string;
}) {
  const diff = Math.round((report - ledger) * 100) / 100;
  const ok = diff === 0;
  const Icon = ok ? CheckCircle2 : AlertTriangle;
  return (
    <p className={`flex items-start gap-1.5 text-xs ${ok ? 'text-[#10B981]' : 'text-[#F59E0B]'}`}>
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        {ok ? (
          <>
            {label}: agrees with the ledger ({fm(ledger)}).
          </>
        ) : (
          <>
            {label}: this report shows {fm(report)} but the ledger shows {fm(ledger)} (difference {fm(diff)}).
          </>
        )}{' '}
        {href && (
          <Link href={href} className="underline underline-offset-2">
            Open ledger
          </Link>
        )}
      </span>
    </p>
  );
}
