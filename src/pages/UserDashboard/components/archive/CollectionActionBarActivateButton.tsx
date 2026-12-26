import clsx from 'clsx';
import type { KeyboardEvent, MouseEvent } from 'react';

import { DashboardButton } from '@shared/ui/dashboard';

import { useCollectionActionTooltip } from './useCollectionActionTooltip';

type Props = {
  label: string;
  disabled: boolean;
  showSubscriptionTooltip: boolean;
  subscriptionTooltip: string;
  onClick: () => void;
};

export function CollectionActionBarActivateButton({
  label,
  disabled,
  showSubscriptionTooltip,
  subscriptionTooltip,
  onClick,
}: Props) {
  const tooltip = useCollectionActionTooltip();

  if (!showSubscriptionTooltip) {
    return (
      <DashboardButton variant="primary" disabled={disabled} onClick={onClick}>
        {label}
      </DashboardButton>
    );
  }

  const handleTooltipTriggerKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    tooltip.togglePinnedTooltip(event as unknown as MouseEvent);
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- wraps disabled button for tooltip hover/tap
    <span
      ref={tooltip.triggerRef}
      className={clsx(
        'collection__action-bar-activate-tooltip-wrap',
        tooltip.tooltipOpen && 'collection__action-bar-activate-tooltip-wrap--open'
      )}
      onMouseEnter={tooltip.showTooltip}
      onMouseLeave={tooltip.scheduleHideTooltip}
      onFocus={tooltip.showTooltip}
      onBlur={tooltip.scheduleHideTooltip}
      onClick={tooltip.togglePinnedTooltip}
      onKeyDown={handleTooltipTriggerKeyDown}
    >
      <DashboardButton
        variant="primary"
        disabled={disabled}
        aria-describedby={tooltip.tooltipId}
        onClick={onClick}
      >
        {label}
      </DashboardButton>
      {tooltip.renderTooltipPortal(
        <p className="collection__lock-tooltip-primary">{subscriptionTooltip}</p>
      )}
    </span>
  );
}
