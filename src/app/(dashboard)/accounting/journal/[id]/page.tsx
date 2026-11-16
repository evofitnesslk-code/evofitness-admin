import { notFound } from 'next/navigation';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getJournalEntry } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly } from '@/components/accounting/admin-gate';
import { JournalEntryClient } from '@/components/accounting/journal-entry-client';

export const dynamic = 'force-dynamic';

export default async function JournalEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { profile }] = await Promise.all([params, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <AdminOnly />;
  const entry = await getJournalEntry(id);
  if (!entry) notFound();
  return <JournalEntryClient entry={entry} />;
}
