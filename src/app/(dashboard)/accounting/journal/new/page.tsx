import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAccountBalances } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly, LoadError } from '@/components/accounting/admin-gate';
import { JournalFormClient } from '@/components/accounting/journal-form-client';

export const dynamic = 'force-dynamic';

export default async function NewJournalEntryPage() {
  const { profile } = await getCurrentUserProfile();
  if (!isAdminRole(profile?.role)) return <AdminOnly />;
  const { rows, error } = await getAccountBalances();
  if (error) return <LoadError message={error} />;
  const accounts = rows
    .filter((a) => a.is_active)
    .map((a) => ({ id: a.account_id, code: a.code, name: a.name, type: a.type }));
  return (
    <div className="space-y-5">
      <Link href="/accounting/journal" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
        <ArrowLeft className="h-3.5 w-3.5" /> Journal
      </Link>
      <JournalFormClient accounts={accounts} />
    </div>
  );
}
