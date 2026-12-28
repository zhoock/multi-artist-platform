import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import { DashboardButton } from './DashboardButton';

type Props = Omit<ComponentPropsWithoutRef<'button'>, 'children'> & {
  children: ReactNode;
  loading?: boolean;
  className?: string;
};

/** Compact back control: arrow-left plus the current screen title (content width). */
export function DashboardBackButton({ children, loading, className, ...rest }: Props) {
  return (
    <DashboardButton variant="outline" className={className} loading={loading} {...rest}>
      <ArrowLeft {...dashboardActionIconProps()} aria-hidden />
      {children}
    </DashboardButton>
  );
}
