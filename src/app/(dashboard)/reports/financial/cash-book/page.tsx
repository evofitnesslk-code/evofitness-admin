import { getCurrentUserProfile } from '@/app/actions/auth';
import { getCashBook } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday, resolvePeriod } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { CashBookClient } from '@/components/reports/financial/cash-book-client';

export const dynamic = 'force-dynamic';

export default async function CashBookPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; account?: string; source?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const today = colomboToday();
  const period = resolvePeriod(sp, today);
  const accountId = sp.account ?? '';
  const source = (sp.source ?? '').slice(0, 40);
  const res = await getCashBook(period, accountId, source);
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return <CashBookClient book={res.data} period={period} accountId={accountId} source={source} today={today} />;
}
