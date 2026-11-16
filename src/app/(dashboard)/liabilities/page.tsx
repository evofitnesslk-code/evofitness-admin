import { getCurrentUserProfile } from '@/app/actions/auth';
import { getLiabilityLookups, getLoans, getSupplierBills } from '@/app/actions/liabilities';
import { isAdminRole } from '@/lib/roles';
import { LiabilitiesClient } from '@/components/liabilities/liabilities-client';
import { AdminOnly, LoadError } from '@/components/liabilities/liability-ui';

export const dynamic = 'force-dynamic';

export default async function LiabilitiesPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <AdminOnly />;

  const [bills, loans, lookups] = await Promise.all([getSupplierBills(), getLoans(), getLiabilityLookups()]);
  if (bills.error !== undefined) return <LoadError message={bills.error} />;
  if (loans.error !== undefined) return <LoadError message={loans.error} />;

  return (
    <LiabilitiesClient bills={bills.data} loans={loans.data} suppliers={lookups.suppliers} categories={lookups.categories} />
  );
}
