import clsx from 'clsx';
import { Info } from 'lucide-react';

import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { useDashboardHoverTooltip } from '@pages/UserDashboard/lib/useDashboardHoverTooltip';

function recipientInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

export function GiftRecipientAvatar({
  name,
  avatarUrl,
}: {
  name: string;
  avatarUrl: string | null;
}) {
  const src = avatarUrl?.trim() || null;

  return (
    <span className="collection__gift-avatar" aria-hidden>
      {src ? <img src={src} alt="" /> : <span>{recipientInitial(name)}</span>}
    </span>
  );
}

export function GiftRecipientAlreadyHasCardStatus({
  label,
  tooltip,
}: {
  label: string;
  tooltip: string;
}) {
  const hint = useDashboardHoverTooltip<HTMLSpanElement>({
    tooltipClassName: 'collection__lock-tooltip collection__lock-tooltip--portal',
  });

  return (
    <span className="collection__gift-result-status">
      <span className="collection__gift-result-status-pill">{label}</span>
      <span
        ref={hint.triggerRef}
        className={clsx(
          'collection__gift-result-status-info',
          hint.tooltipOpen && 'collection__gift-result-status-info--open'
        )}
        onMouseEnter={hint.showTooltip}
        onMouseLeave={hint.scheduleHideTooltip}
      >
        <button
          type="button"
          className="collection__gift-result-status-info-btn"
          aria-label={tooltip}
          aria-describedby={hint.tooltipId}
          onFocus={hint.showTooltip}
          onBlur={hint.scheduleHideTooltip}
          onClick={hint.togglePinnedTooltip}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <Info {...dashboardActionIconProps({ size: 14 })} />
        </button>
        {hint.renderTooltipPortal(<p className="collection__lock-tooltip-primary">{tooltip}</p>)}
      </span>
    </span>
  );
}
