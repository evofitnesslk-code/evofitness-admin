import { getCurrentUserProfile } from '@/app/actions/auth';
import { getExpenseSummary } from '@/app/actions/financial-reports';
import { isAdminRole } from '@/lib/roles';
import { colomboToday, resolvePeriod } from '@/types/financial-reports';
import { FinAdminOnly, FinError } from '@/components/reports/financial/fin-ui';
import { ExpensesClient } from '@/components/reports/financial/expenses-client';

export const dynamic = 'force-dynamic';

export default async function ExpenseSummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; category?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <FinAdminOnly />;
  const today = colomboToday();
  const period = resolvePeriod(sp, today);
  const categoryId = sp.category ?? '';
  const res = await getExpenseSummary(period, categoryId);
  if (!res.data) return <FinError message={res.error ?? 'No data returned.'} />;
  return (
    <ExpensesClient
      summary={res.data.summary}
      categories={res.data.categories}
      categoryId={res.data.categories.some((c) => c.id === categoryId) ? categoryId : ''}
      period={period}
      today={today}
    />
  );
}
