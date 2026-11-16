import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getAccount, getAccountLedger } from '@/app/actions/accounting';
import { isAdminRole } from '@/lib/roles';
import { AdminOnly, LoadError } from '@/components/accounting/admin-gate';
import { AccountLedgerClient } from '@/components/accounting/account-ledger-client';

export const dynamic = 'force-dynamic';

const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

export default async function AccountLedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const [{ id }, sp, { profile }] = await Promise.all([params, searchParams, getCurrentUserProfile()]);
  if (!isAdminRole(profile?.role)) return <AdminOnly />;

  const account = await getAccount(id);
  if (!account) notFound();

  const from = ok(sp.from);
  const to = ok(sp.to);
  const ledger = await getAccountLedger(id, from, to);

  return (
    <div className="space-y-5">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
        <ArrowLeft className="h-3.5 w-3.5" /> Accounts
      </Link>
      {ledger.error ? (
        <LoadError message={ledger.error} />
      ) : (
        <AccountLedgerClient
          account={{ id: account.id, code: account.code, name: account.name, type: account.type }}
          rows={ledger.rows}
          openingDebit={ledger.openingDebit}
          openingCredit={ledger.openingCredit}
          truncated={ledger.truncated}
          from={from}
          to={to}
        />
      )}
    </div>
  );
}
