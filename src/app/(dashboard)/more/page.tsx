import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { navItemsFor, type NavItem } from '@/lib/navigation';

/** Full navigation list for small screens, where the tab bar only fits a few items. */
export default async function MorePage() {
  const { profile } = await getCurrentUserProfile();
  const items = navItemsFor(profile?.role === 'admin');
  const groups = items.reduce<Record<string, NavItem[]>>((acc, item) => {
    (acc[item.group] ??= []).push(item);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">More</h1>
        <p className="text-xs text-[#A1A1AA] mt-0.5">All sections of the application</p>
      </div>

      {Object.entries(groups).map(([group, groupItems]) => (
        <section key={group} className="space-y-2">
          <h2 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">{group}</h2>
          <div className="overflow-hidden rounded-2xl border border-[#27272A] bg-[#121214] divide-y divide-[#27272A]">
            {groupItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex min-h-12 items-center gap-3 px-4 text-sm text-[#F4F4F5] hover:bg-[#18181B]"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#E5B842]" />
                  <span className="flex-1">{item.label}</span>
                  <ChevronRight className="h-4 w-4 text-[#71717A]" />
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
