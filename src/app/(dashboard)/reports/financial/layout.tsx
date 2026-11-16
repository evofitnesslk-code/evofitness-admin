import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { isAdminRole } from '@/lib/roles';
import { FinTabs } from '@/components/reports/financial/fin-tabs';
import { FinAdminOnly, PrintStyles } from '@/components/reports/financial/fin-ui';

export default async function FinancialReportsLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  return (
    <div className="fin-report space-y-5">
      <PrintStyles />
      <div className="print:hidden">
        <Link href="/reports" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
          <ArrowLeft className="h-3.5 w-3.5" /> Reports
        </Link>
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Financial reports</h1>
        <p className="mt-0.5 text-xs text-[#A1A1AA]">
          Every figure comes from the accounting ledger, so all reports agree with the trial balance.
        </p>
      </div>
      <FinTabs />
      {children}
    </div>
  );
}
