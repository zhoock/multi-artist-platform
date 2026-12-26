import { ArrowLeftRight, ChevronRight } from 'lucide-react';

import { DashboardCard } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

type Props = {
  label: string;
  count: number;
  onOpen: () => void;
};

export function CollectionExchangesEntry({ label, count, onOpen }: Props) {
  return (
    <DashboardCard className="collection__exchanges-entry-card">
      <button type="button" className="collection__exchanges-entry" onClick={onOpen}>
        <span className="collection__exchanges-entry-lead">
          <ArrowLeftRight {...dashboardActionIconProps()} />
          <span className="collection__exchanges-entry-label">{label}</span>
        </span>
        <span className="collection__exchanges-entry-trail">
          {count > 0 ? (
            <span className="collection__exchanges-entry-count" aria-label={String(count)}>
              {count}
            </span>
          ) : null}
          <ChevronRight {...dashboardActionIconProps({ size: 16 })} />
        </span>
      </button>
    </DashboardCard>
  );
}
