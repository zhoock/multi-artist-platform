import clsx from 'clsx';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import type { KeyboardEvent, MouseEvent } from 'react';

import { DashboardCard } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import { useCollectionActionTooltip } from './useCollectionActionTooltip';

type Props = {
  label: string;
  count: number;
  onOpen: () => void;
  disabled?: boolean;
  disabledTooltip?: string;
};

export function CollectionExchangesEntry({
  label,
  count,
  onOpen,
  disabled = false,
  disabledTooltip,
}: Props) {
  const tooltip = useCollectionActionTooltip();
  const showTooltip = disabled && Boolean(disabledTooltip?.trim());

  const handleTooltipTriggerKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    tooltip.togglePinnedTooltip(event as unknown as MouseEvent);
  };

  const entryButton = (
    <button
      type="button"
      className="collection__exchanges-entry"
      disabled={disabled}
      aria-describedby={showTooltip ? tooltip.tooltipId : undefined}
      onClick={() => {
        if (disabled) return;
        onOpen();
      }}
    >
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
  );

  return (
    <DashboardCard className="collection__exchanges-entry-card">
      {showTooltip ? (
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- tooltip target for disabled control
        <span
          ref={tooltip.triggerRef}
          className={clsx(
            'collection__action-bar-activate-tooltip-wrap',
            tooltip.tooltipOpen && 'collection__action-bar-activate-tooltip-wrap--open'
          )}
          style={{ width: '100%' }}
          onMouseEnter={tooltip.showTooltip}
          onMouseLeave={tooltip.scheduleHideTooltip}
          onFocus={tooltip.showTooltip}
          onBlur={tooltip.scheduleHideTooltip}
          onClick={tooltip.togglePinnedTooltip}
          onKeyDown={handleTooltipTriggerKeyDown}
        >
          {entryButton}
          {tooltip.renderTooltipPortal(
            <p className="collection__lock-tooltip-primary">{disabledTooltip}</p>
          )}
        </span>
      ) : (
        entryButton
      )}
    </DashboardCard>
  );
}
