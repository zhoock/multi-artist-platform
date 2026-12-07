import { ChevronRight } from 'lucide-react';

import { renderLucideIconMarkup } from '@shared/lib/lucide/renderLucideIconMarkup';

/** Inline Lucide chevron for the artist profile link in the Universe3D card title. */
export function universe3dArtistCardTitleChevronMarkup(): string {
  return renderLucideIconMarkup(ChevronRight, {
    className: 'universe3d-card__title-chevron-svg',
    strokeWidth: 2,
    'aria-hidden': true,
  });
}
