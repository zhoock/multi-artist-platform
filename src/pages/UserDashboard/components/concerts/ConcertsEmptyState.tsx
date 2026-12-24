import { CalendarDays as CalendarDaysIcon, Plus as PlusIcon } from 'lucide-react';

import type { IInterface } from '@models';
import { DashboardEmptyState } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

type ConcertsEmptyStateProps = {
  ui: IInterface | null | undefined;
  onCreateConcert: () => void;
};

const CONCERTS_EMPTY_ICON_SIZE = 108;

export function ConcertsEmptyState({ ui, onCreateConcert }: ConcertsEmptyStateProps) {
  const d = ui?.dashboard;

  return (
    <DashboardEmptyState
      variant="tab"
      icon={<CalendarDaysIcon {...dashboardActionIconProps({ size: CONCERTS_EMPTY_ICON_SIZE })} />}
      title={d?.concertsEmptyTitle ?? 'No concerts yet'}
      description={
        d?.concertsEmptyDescription ??
        'Add upcoming shows with city, venue, and ticket link for your fans.'
      }
      primaryAction={{
        label: d?.createConcert ?? 'Create concert',
        onClick: onCreateConcert,
        icon: <PlusIcon {...dashboardActionIconProps({ size: 18 })} />,
      }}
    />
  );
}
