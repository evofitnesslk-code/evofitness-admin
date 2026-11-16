import { getCurrentUserProfile } from '@/app/actions/auth';
import { getReceivables } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { ReceivablesClient } from '@/components/reports/financial/receivables-client';

export const dynamic = 'force-dynamic';

export default async function ReceivablesPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const res = await getReceivables();
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return <ReceivablesClient data={res.data} />;
}
