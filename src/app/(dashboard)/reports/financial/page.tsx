import { getCurrentUserProfile } from '@/app/actions/auth';
import { getOverview } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday, resolvePeriod } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { OverviewClient } from '@/components/reports/financial/overview-client';

export const dynamic = 'force-dynamic';

export default async function FinancialOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const today = colomboToday();
  const period = resolvePeriod(sp, today);
  const res = await getOverview(period.from, period.to);
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return <OverviewClient {...res.data} from={period.from} to={period.to} today={today} />;
}
