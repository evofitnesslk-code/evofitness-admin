'use client';

import { useMemo, useState } from 'react';
import { BillsTab } from './bills-tab';
import { LoansTab } from './loans-tab';
import { Stat, formatCents, toCents } from './liability-ui';
import type { LiabilityOption, Loan, SupplierBill } from '@/types/liabilities';

export function LiabilitiesClient({
  bills,
  loans,
  suppliers,
  categories,
}: {
  bills: SupplierBill[];
  loans: Loan[];
  suppliers: LiabilityOption[];
  categories: LiabilityOption[];
}) {
  const [tab, setTab] = useState<'bills' | 'loans'>('bills');

  const tiles = useMemo(() => {
    let owed = 0, overdue = 0, loanOut = 0;
    for (const b of bills) {
      if (b.status === 'void') continue;
      owed += toCents(b.balance);
      if (b.days_overdue !== null && b.days_overdue > 0) overdue += toCents(b.balance);
    }
    for (const l of loans) if (!l.voided_at) loanOut += toCents(l.outstanding);
    return { owed, overdue, loanOut };
  }, [bills, loans]);

  const tabCls = (active: boolean) =>
    `min-h-11 rounded-xl px-4 text-sm font-medium ${
      active ? 'bg-[#362402]/60 text-[#E5B842] ring-1 ring-[#E5B842]/40' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
    }`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Liabilities</h1>
        <p className="mt-0.5 text-xs text-[#A1A1AA]">What the gym owes: supplier bills and loans. Every entry posts to the ledger.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Owed to suppliers" value={`LKR ${formatCents(tiles.owed)}`} tone="gold" />
        <Stat label="Overdue" value={`LKR ${formatCents(tiles.overdue)}`} tone={tiles.overdue > 0 ? 'red' : undefined} />
        <Stat label="Loans outstanding" value={`LKR ${formatCents(tiles.loanOut)}`} />
      </div>

      <div className="flex gap-2" role="tablist" aria-label="Liabilities">
        <button type="button" role="tab" aria-selected={tab === 'bills'} className={tabCls(tab === 'bills')} onClick={() => setTab('bills')}>
          Supplier bills
        </button>
        <button type="button" role="tab" aria-selected={tab === 'loans'} className={tabCls(tab === 'loans')} onClick={() => setTab('loans')}>
          Loans
        </button>
      </div>

      {tab === 'bills' ? (
        <BillsTab bills={bills} suppliers={suppliers} categories={categories} />
      ) : (
        <LoansTab loans={loans} />
      )}
    </div>
  );
}
