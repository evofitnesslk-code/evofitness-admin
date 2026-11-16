import {
  LayoutDashboard,
  Users,
  CreditCard,
  Receipt,
  Dumbbell,
  BarChart3,
  UserCog,
  ClipboardList,
  Package,
  Wallet,
  Store,
  Boxes,
  Landmark,
  BookOpen,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Visible to administrators only. */
  adminOnly?: boolean;
  /** Section heading the item is grouped under in the sidebar. */
  group: 'Operations' | 'Finance' | 'Admin';
}

/**
 * Single source of truth for application navigation. The desktop sidebar, the
 * mobile tab bar and the mobile "More" page all read from this list.
 */
export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, group: 'Operations' },
  { label: 'Registrations', href: '/registrations', icon: ClipboardList, group: 'Operations' },
  { label: 'Members', href: '/members', icon: Users, group: 'Operations' },
  { label: 'Memberships', href: '/memberships', icon: Receipt, group: 'Operations' },
  { label: 'Payments', href: '/payments', icon: CreditCard, group: 'Operations' },
  { label: 'Shop', href: '/shop', icon: Package, group: 'Operations' },
  { label: 'Trainers', href: '/trainers', icon: Dumbbell, group: 'Operations' },
  { label: 'Expenses', href: '/expenses', icon: Wallet, group: 'Finance' },
  { label: 'Vendor Apps', href: '/vendors', icon: Store, group: 'Finance', adminOnly: true },
  { label: 'Assets', href: '/assets', icon: Boxes, group: 'Finance', adminOnly: true },
  { label: 'Liabilities', href: '/liabilities', icon: Landmark, group: 'Finance', adminOnly: true },
  { label: 'Accounting', href: '/accounting', icon: BookOpen, group: 'Finance', adminOnly: true },
  { label: 'Reports', href: '/reports', icon: BarChart3, group: 'Finance' },
  { label: 'Staff Users', href: '/users', icon: UserCog, group: 'Admin', adminOnly: true },
];

export function navItemsFor(isAdmin: boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => isAdmin || !item.adminOnly);
}

/** Routes shown directly in the mobile tab bar; everything else is under "More". */
export const MOBILE_PRIMARY_HREFS = ['/dashboard', '/members', '/memberships', '/payments', '/expenses'];
