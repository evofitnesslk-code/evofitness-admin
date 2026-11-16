import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAssetSummary } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { AssetsReportClient } from '@/components/reports/financial/assets-client';

export const dynamic = 'force-dynamic';

export default async function AssetsReportPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const res = await getAssetSummary();
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return <AssetsReportClient data={res.data} today={colomboToday()} />;
}
