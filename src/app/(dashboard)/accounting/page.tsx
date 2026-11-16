import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAccountBalances, getAccountDescriptions } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly, LoadError } from '@/components/accounting/admin-gate';
import { ChartOfAccountsClient } from '@/components/accounting/chart-of-accounts-client';

export const dynamic = 'force-dynamic';

export default async function AccountingPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <AdminOnly />;
  const [{ rows, error }, descriptions] = await Promise.all([getAccountBalances(), getAccountDescriptions()]);
  if (error) return <LoadError message={error} />;
  return <ChartOfAccountsClient accounts={rows} descriptions={descriptions} />;
}
