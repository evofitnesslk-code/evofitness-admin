'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const tabs = [
  { label: 'Overview', href: '/reports/financial' },
  { label: 'Profit & loss', href: '/reports/financial/profit-loss' },
  { label: 'Expenses', href: '/reports/financial/expenses' },
  { label: 'Balance sheet', href: '/reports/financial/balance-sheet' },
  { label: 'Cash & bank', href: '/reports/financial/cash-book' },
  { label: 'Receivables', href: '/reports/financial/receivables' },
  { label: 'Revenue', href: '/reports/financial/revenue' },
  { label: 'Assets', href: '/reports/financial/assets' },
];

export function FinTabs() {
  const pathname = usePathname();
  return (
    <div className="flex gap-1 overflow-x-auto rounded-2xl border border-[#27272A] bg-[#121214] p-1 print:hidden">
      {tabs.map((t) => {
        const active = t.href === '/reports/financial' ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`flex min-h-[44px] items-center whitespace-nowrap rounded-xl border px-4 text-xs font-semibold transition-colors ${
              active
                ? 'border-[#E5B842]/30 bg-[#E5B842]/10 text-[#E5B842]'
                : 'border-transparent text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
