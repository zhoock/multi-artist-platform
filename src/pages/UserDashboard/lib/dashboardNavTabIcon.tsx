import {
  BadgeCheck as BadgeCheckIcon,
  ChartNoAxesCombined as ChartNoAxesCombinedIcon,
  CreditCard as CreditCardIcon,
  Disc as DiscIcon,
  FileText as FileTextIcon,
  CalendarDays as CalendarDaysIcon,
  HeartHandshake as HeartHandshakeIcon,
  ShoppingBag as ShoppingBagIcon,
  Settings as SettingsIcon,
  SlidersHorizontal as SlidersHorizontalIcon,
  type LucideIcon,
} from 'lucide-react';

import type { DashboardTab } from '@shared/lib/accountType';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

const DASHBOARD_NAV_TAB_ICONS: Record<DashboardTab, LucideIcon> = {
  settings: SettingsIcon,
  albums: DiscIcon,
  audience: ChartNoAxesCombinedIcon,
  posts: FileTextIcon,
  concerts: CalendarDaysIcon,
  mixer: SlidersHorizontalIcon,
  collection: HeartHandshakeIcon,
  subscription: BadgeCheckIcon,
  'payment-settings': CreditCardIcon,
  'my-purchases': ShoppingBagIcon,
};

export function DashboardNavTabIcon({ tab }: { tab: DashboardTab }) {
  const Icon = DASHBOARD_NAV_TAB_ICONS[tab];

  return (
    <Icon
      {...dashboardActionIconProps({
        size: 16,
        className: 'user-dashboard__nav-item-icon',
      })}
    />
  );
}
