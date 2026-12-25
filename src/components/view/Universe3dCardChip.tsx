import clsx from 'clsx';
import type { HTMLAttributes, KeyboardEvent, MouseEvent } from 'react';
import { Link } from 'react-router-dom';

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
  linkTo?: string;
  onLinkClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
} & HTMLAttributes<HTMLSpanElement>;

function ChipDot({ dot }: { dot: Universe3dCardChipDotStyle }) {
  return (
    <span
      className={clsx(
        UNIVERSE3D_CARD_CHIP_DOT_CLASS,
        dot.type === 'siteAccent' && UNIVERSE3D_CARD_CHIP_DOT_SITE_ACCENT_CLASS
      )}
      style={dot.type === 'inlineColor' ? { backgroundColor: dot.cssColor } : undefined}
      aria-hidden
    />
  );
}

export function Universe3dCardChip({
  label,
  dot,
  className,
  linkTo,
  onLinkClick,
  onClick,
  onKeyDown,
  ...rest
}: Universe3dCardChipProps) {
  const interactive = Boolean(linkTo?.trim()) || typeof onClick === 'function';

  const chipClass = clsx(
    UNIVERSE3D_CARD_CHIP_CLASS,
    interactive && UNIVERSE3D_CARD_CHIP_INTERACTIVE_CLASS,
    className
  );

  const labelEl = <span className={UNIVERSE3D_CARD_CHIP_LABEL_CLASS}>{label}</span>;

  const trimmedLink = linkTo?.trim();
  if (trimmedLink) {
    return (
      <Link
        to={trimmedLink}
        className={chipClass}
        onClick={(event) => {
          event.stopPropagation();
          onLinkClick?.(event);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          onKeyDown?.(event as unknown as KeyboardEvent<HTMLSpanElement>);
        }}
      >
        <ChipDot dot={dot} />
        {labelEl}
      </Link>
    );
  }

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
      className={chipClass}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      <ChipDot dot={dot} />
      {labelEl}
    </span>
  );
}
