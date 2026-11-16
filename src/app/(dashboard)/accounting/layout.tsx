import { AccountingTabs } from '@/components/accounting/accounting-tabs';

export default function AccountingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Accounting</h1>
        <p className="text-xs text-[#A1A1AA] mt-0.5">
          Chart of accounts, journal entries, trial balance and opening balances
        </p>
      </div>
      <AccountingTabs />
      {children}
    </div>
  );
}
