import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAssetCategories } from '@/app/actions/assets';
import { isAdminRole } from '@/lib/roles';
import { AssetCategoriesClient } from '@/components/assets/asset-categories-client';
import { AdminOnly, LoadError } from '@/components/assets/asset-ui';

export const dynamic = 'force-dynamic';

export default async function AssetCategoriesPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <AdminOnly />;

  const categories = await getAssetCategories();
  if (categories.error !== undefined) return <LoadError message={categories.error} />;

  return <AssetCategoriesClient categories={categories.data} />;
}
