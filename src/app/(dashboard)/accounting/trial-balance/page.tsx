import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAccountBalances } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly, LoadError } from '@/components/accounting/admin-gate';
import { TrialBalanceClient } from '@/components/accounting/trial-balance-client';

export const dynamic = 'force-dynamic';

const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

export default async function TrialBalancePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <AdminOnly />;
  const from = ok(sp.from);
  const to = ok(sp.to);
  const { rows, error } = await getAccountBalances(from || null, to || null);
  if (error) return <LoadError message={error} />;
  return <TrialBalanceClient rows={rows} from={from} to={to} />;
}
