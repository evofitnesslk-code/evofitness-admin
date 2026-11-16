import { getCurrentUserProfile } from '@/app/actions/auth';
import { getBalanceSheet } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday, resolveAsOf } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { BalanceSheetClient } from '@/components/reports/financial/balance-sheet-client';

export const dynamic = 'force-dynamic';

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const today = colomboToday();
  const asOf = resolveAsOf(sp, today);
  const res = await getBalanceSheet(asOf);
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return <BalanceSheetClient rows={res.data} asOf={asOf} today={today} />;
}
