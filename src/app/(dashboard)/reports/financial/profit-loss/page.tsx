import { getCurrentUserProfile } from '@/app/actions/auth';
import { getProfitLoss } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday, resolvePeriod } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { ProfitLossClient } from '@/components/reports/financial/profit-loss-client';

export const dynamic = 'force-dynamic';

export default async function ProfitLossPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; compare?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const today = colomboToday();
  const period = resolvePeriod(sp, today);
  const res = await getProfitLoss(period, sp.compare === '1');
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return (
    <ProfitLossClient
      current={res.data.current}
      previous={res.data.previous}
      prevPeriod={res.data.previousPeriod}
      period={period}
      today={today}
    />
  );
}
