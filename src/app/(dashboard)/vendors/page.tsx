import { ShieldAlert } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getVendorBalances, getVendors } from '@/app/actions/vendors';
import { isAdminRole } from '@/lib/roles';
import { VendorsListClient } from '@/components/vendors/vendors-list-client';

export const dynamic = 'force-dynamic';

export default async function VendorsPage() {
  const { profile } = await getCurrentUserProfile();

  if (!isAdminRole(profile?.role)) {
    return (
      <div className="card-luxury mx-auto max-w-md rounded-2xl bg-[#121214] p-10 text-center">
        <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
        <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
        <p className="mt-1 text-xs text-[#A1A1AA]">Vendor apps and payouts are restricted to admin users.</p>
      </div>
    );
  }

  const [{ rows, error }, vendors] = await Promise.all([getVendorBalances(), getVendors()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Vendor Apps</h1>
        <p className="mt-0.5 text-xs text-[#A1A1AA]">
          Third-party apps that sell EVO memberships, their commission and weekly payouts
        </p>
      </div>
      <VendorsListClient balances={rows} vendors={vendors} loadError={error} />
    </div>
  );
}
