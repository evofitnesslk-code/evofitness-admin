import { getCurrentUserProfile } from '@/app/actions/auth';
import { getRevenueChannels } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday, resolvePeriod } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { RevenueClient } from '@/components/reports/financial/revenue-client';

export const dynamic = 'force-dynamic';

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const today = colomboToday();
  const period = resolvePeriod(sp, today);
  const res = await getRevenueChannels(period);
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return <RevenueClient data={res.data} period={period} today={today} />;
}
