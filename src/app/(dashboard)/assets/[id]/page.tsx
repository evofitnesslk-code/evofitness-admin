import { notFound } from 'next/navigation';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAssetRegister, getAssetSchedule } from '@/app/actions/assets';
import { isAdminRole } from '@/lib/roles';
import { AssetDetailClient } from '@/components/assets/asset-detail-client';
import { AdminOnly, LoadError } from '@/components/assets/asset-ui';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AssetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { profile }] = await Promise.all([params, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <AdminOnly />;
  if (!UUID.test(id)) notFound();

  const [register, schedule] = await Promise.all([getAssetRegister(), getAssetSchedule(id)]);
  if (register.error !== undefined) return <LoadError message={register.error} />;
  const asset = register.data.find((a) => a.id === id);
  if (!asset) notFound();
  if (schedule.error !== undefined) return <LoadError message={schedule.error} />;

  return <AssetDetailClient asset={asset} schedule={schedule.data} />;
}
