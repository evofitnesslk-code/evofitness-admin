import { getCurrentUserProfile } from '@/app/actions/auth';
import {
  getAssetCategories,
  getAssetRegister,
  getAssetSuppliers,
  getLastDepreciationRun,
} from '@/app/actions/assets';
import { isAdminRole } from '@/lib/roles';
import { AssetsRegisterClient } from '@/components/assets/assets-register-client';
import { AdminOnly, LoadError } from '@/components/assets/asset-ui';

export const dynamic = 'force-dynamic';

export default async function AssetsPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <AdminOnly />;

  const [register, categories, suppliers, lastRun] = await Promise.all([
    getAssetRegister(),
    getAssetCategories(),
    getAssetSuppliers(),
    getLastDepreciationRun(),
  ]);

  if (register.error !== undefined) return <LoadError message={register.error} />;
  if (categories.error !== undefined) return <LoadError message={categories.error} />;

  return (
    <AssetsRegisterClient
      assets={register.data}
      categories={categories.data}
      suppliers={suppliers}
      lastRun={lastRun}
    />
  );
}
