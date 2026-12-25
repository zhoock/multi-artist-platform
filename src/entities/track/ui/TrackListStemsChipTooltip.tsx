import type { CSSProperties, MouseEvent } from 'react';

import { Universe3dCardChip } from '@/components/view/Universe3dCardChip';
import { useDashboardHoverTooltip } from '@pages/UserDashboard/lib/useDashboardHoverTooltip';

const STEMS_TOOLTIP_GAP_PX = 8;
const STEMS_TOOLTIP_MAX_WIDTH_PX = 280;
const STEMS_TOOLTIP_Z_INDEX = 120;

function computeTrackStemsTooltipStyle(trigger: HTMLElement): CSSProperties {
  const rect = trigger.getBoundingClientRect();
  const maxWidth = Math.min(STEMS_TOOLTIP_MAX_WIDTH_PX, window.innerWidth - 16);
  const anchorRight = Math.min(Math.max(8, rect.right), window.innerWidth - 8);

  return {
    position: 'fixed',
    top: rect.top - STEMS_TOOLTIP_GAP_PX,
    left: anchorRight,
    maxWidth,
    width: 'max-content',
    transform: 'translate(-100%, -100%)',
    zIndex: STEMS_TOOLTIP_Z_INDEX,
  };
}

function isCoarsePointerEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(hover: none), (pointer: coarse)').matches;
}

type TrackListStemsChipTooltipProps = {
  title: string;
  body: string;
  onOpenMixer: () => void;
};

export function TrackListStemsChipTooltip({
  title,
  body,
  onOpenMixer,
}: TrackListStemsChipTooltipProps) {
  const {
    triggerRef,
    tooltipId,
    tooltipOpen,
    showTooltip,
    scheduleHideTooltip,
    togglePinnedTooltip,
    closeTooltip,
    renderTooltipPortal,
  } = useDashboardHoverTooltip<HTMLSpanElement>({
    tooltipClassName: 'tracks__stems-tooltip',
    computeStyle: computeTrackStemsTooltipStyle,
  });

  const handleChipClick = (event: MouseEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (isCoarsePointerEnvironment()) {
      if (!tooltipOpen) {
        togglePinnedTooltip(event);
        return;
      }
      closeTooltip();
    }

    onOpenMixer();
  };

  return (
    <>
      <span
        ref={triggerRef}
        className="tracks__stems-tooltip-trigger"
        onMouseEnter={showTooltip}
        onMouseLeave={scheduleHideTooltip}
      >
        <Universe3dCardChip
          label="Stems"
          dot={{ type: 'siteAccent' }}
          aria-describedby={tooltipOpen ? tooltipId : undefined}
          onFocus={showTooltip}
          onBlur={scheduleHideTooltip}
          onClick={handleChipClick}
        />
      </span>
      {renderTooltipPortal(
        <>
          <p className="tracks__stems-tooltip-title">{title}</p>
          <p className="tracks__stems-tooltip-body">{body}</p>
        </>
      )}
    </>
  );
}
