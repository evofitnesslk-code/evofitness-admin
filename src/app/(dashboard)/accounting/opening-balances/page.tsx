import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAccountBalances, getOpeningBalanceState } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly, LoadError } from '@/components/accounting/admin-gate';
import { OpeningBalancesClient } from '@/components/accounting/opening-balances-client';

export const dynamic = 'force-dynamic';

export default async function OpeningBalancesPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <AdminOnly />;
  const [{ rows, error }, state] = await Promise.all([getAccountBalances(), getOpeningBalanceState()]);
  if (error) return <LoadError message={error} />;
  const accounts = rows
    .filter((a) => (a.is_active || state.amounts[a.account_id] !== undefined) && ['asset', 'liability', 'equity'].includes(a.type))
    .map((a) => ({ id: a.account_id, code: a.code, name: a.name, type: a.type, system_key: a.system_key }));
  return <OpeningBalancesClient accounts={accounts} state={state} />;
}
