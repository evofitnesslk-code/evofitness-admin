import { getCurrentUserProfile } from '@/app/actions/auth';
import { getJournal } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly, LoadError } from '@/components/accounting/admin-gate';
import { JournalListClient } from '@/components/accounting/journal-list-client';

export const dynamic = 'force-dynamic';

const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; source?: string; q?: string; page?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <AdminOnly />;

  const filters = {
    from: ok(sp.from),
    to: ok(sp.to),
    source: (sp.source ?? '').slice(0, 40),
    q: (sp.q ?? '').slice(0, 80),
    page: Math.max(1, Number(sp.page) || 1),
  };
  const res = await getJournal(filters);
  if (res.error) return <LoadError message={res.error} />;
  return (
    <JournalListClient
      rows={res.rows}
      total={res.total}
      pageSize={res.pageSize}
      sources={res.sources}
      filters={filters}
    />
  );
}
