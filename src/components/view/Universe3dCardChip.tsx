import clsx from 'clsx';
import type { HTMLAttributes, KeyboardEvent, MouseEvent } from 'react';

import {
  UNIVERSE3D_CARD_CHIP_CLASS,
  UNIVERSE3D_CARD_CHIP_DOT_CLASS,
  UNIVERSE3D_CARD_CHIP_DOT_SITE_ACCENT_CLASS,
  UNIVERSE3D_CARD_CHIP_INTERACTIVE_CLASS,
  UNIVERSE3D_CARD_CHIP_LABEL_CLASS,
  type Universe3dCardChipDotStyle,
} from './universe3dCardChipShared';
import './universe3dCardChip.scss';

type Universe3dCardChipProps = {
  label: string;
  dot: Universe3dCardChipDotStyle;
} & HTMLAttributes<HTMLSpanElement>;

export function Universe3dCardChip({
  label,
  dot,
  className,
  onClick,
  onKeyDown,
  ...rest
}: Universe3dCardChipProps) {
  const interactive = typeof onClick === 'function';

  const handleKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || !interactive || !onClick) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      onClick(event as unknown as MouseEvent<HTMLSpanElement>);
    }
  };

  return (
    <span
      className={clsx(
        UNIVERSE3D_CARD_CHIP_CLASS,
        interactive && UNIVERSE3D_CARD_CHIP_INTERACTIVE_CLASS,
        className
      )}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      <span
        className={clsx(
          UNIVERSE3D_CARD_CHIP_DOT_CLASS,
          dot.type === 'siteAccent' && UNIVERSE3D_CARD_CHIP_DOT_SITE_ACCENT_CLASS
        )}
        style={dot.type === 'inlineColor' ? { backgroundColor: dot.cssColor } : undefined}
        aria-hidden
      />
      <span className={UNIVERSE3D_CARD_CHIP_LABEL_CLASS}>{label}</span>
    </span>
  );
}
