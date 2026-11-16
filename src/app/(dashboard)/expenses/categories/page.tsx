import Link from 'next/link';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { getExpenseCategories } from '@/app/actions/expenses';
import { CategoryManager } from '@/components/expenses/category-manager';
import { isAdminRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

export default async function ExpenseCategoriesPage() {
  const { profile } = await getCurrentUserProfile();

  if (!isAdminRole(profile?.role)) {
    return (
      <div className="card-luxury mx-auto max-w-md rounded-2xl bg-[#121214] p-10 text-center">
        <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
        <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
        <p className="mt-1 text-xs text-[#A1A1AA]">Expense categories can only be managed by admin users.</p>
      </div>
    );
  }

  const categories = await getExpenseCategories();

  return (
    <div className="space-y-6">
      <Link href="/expenses" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
        <ArrowLeft className="h-3.5 w-3.5" /> Expenses
      </Link>
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Expense categories</h1>
        <p className="mt-0.5 text-xs text-[#A1A1AA]">
          Each category has its own account so profit and loss shows expenses by category.
        </p>
      </div>
      <CategoryManager categories={categories} />
    </div>
  );
}
