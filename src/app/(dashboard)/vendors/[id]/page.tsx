import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getVendor, getVendorBalances, getVendorOrders, getVendorPayouts } from '@/app/actions/vendors';
import { isAdminRole } from '@/lib/roles';
import { VendorDetailClient } from '@/components/vendors/vendor-detail-client';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function VendorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { profile }] = await Promise.all([params, getCurrentUserProfile()]);

  if (!isAdminRole(profile?.role)) {
    return (
      <div className="card-luxury mx-auto max-w-md rounded-2xl bg-[#121214] p-10 text-center">
        <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
        <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
        <p className="mt-1 text-xs text-[#A1A1AA]">Vendor apps and payouts are restricted to admin users.</p>
      </div>
    );
  }

  if (!UUID.test(id)) notFound();
  const vendor = await getVendor(id);
  if (!vendor) notFound();

  const [balances, orders, payouts] = await Promise.all([
    getVendorBalances(),
    getVendorOrders(id),
    getVendorPayouts(id),
  ]);
  const balance = balances.rows.find((b) => b.vendor_id === id) ?? null;
  const error = balances.error ?? orders.error ?? payouts.error;

  return (
    <div className="space-y-6">
      <Link href="/vendors" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
        <ArrowLeft className="h-3.5 w-3.5" /> Vendor apps
      </Link>
      {error ? (
        <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
          Could not load vendor data: {error}
        </div>
      ) : (
        <VendorDetailClient vendor={vendor} balance={balance} orders={orders.rows} payouts={payouts.rows} />
      )}
    </div>
  );
}
