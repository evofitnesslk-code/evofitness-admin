import Link from 'next/link';
import { Tags } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getExpenseCategories, getExpenseSuppliers, getExpenses, getPayeeSuggestions } from '@/app/actions/expenses';
import { ExpenseEntryForm } from '@/components/expenses/expense-entry-form';
import { ExpenseRegister } from '@/components/expenses/expense-register';
import { colomboToday } from '@/components/expenses/money';
import { isAdminRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const [sp, { profile }] = await Promise.all([searchParams, getCurrentUserProfile()]);

  // Default range: the current month (Sri Lanka time).
  let from = ok(sp.from);
  let to = ok(sp.to);
  if (!sp.from && !sp.to) {
    const today = colomboToday();
    from = `${today.slice(0, 7)}-01`;
    to = today;
  }

  const isAdmin = isAdminRole(profile?.role);
  const [categories, payees, { rows, error }, suppliers] = await Promise.all([
    getExpenseCategories(),
    getPayeeSuggestions(),
    getExpenses(from, to),
    isAdmin ? getExpenseSuppliers() : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Expenses</h1>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">Daily expense register. Every entry posts to the ledger.</p>
        </div>
        {isAdmin && (
          <Link
            href="/expenses/categories"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#27272A] px-3.5 text-sm text-[#D4D4D8] hover:border-[#3F3F46]"
          >
            <Tags className="h-4 w-4" /> Categories
          </Link>
        )}
      </div>

      {categories.filter((c) => c.is_active).length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-6 text-center text-sm text-[#A1A1AA]">
          No active expense categories.{' '}
          {isAdmin ? 'Add one under Categories to start recording expenses.' : 'Ask an administrator to add one.'}
        </div>
      ) : (
        <ExpenseEntryForm categories={categories} payees={payees} suppliers={suppliers} canUseCredit={isAdmin} />
      )}

      <ExpenseRegister
        expenses={rows}
        categories={categories}
        isAdmin={isAdmin}
        from={from}
        to={to}
        loadError={error}
      />
    </div>
  );
}
