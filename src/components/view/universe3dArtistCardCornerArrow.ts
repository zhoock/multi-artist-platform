import { ArrowRight } from 'lucide-react';

import { renderLucideIconMarkup } from '@shared/lib/lucide/renderLucideIconMarkup';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

/** Stream-style corner arrow (service-buttons__external-link-icon) for Universe3D artist cards. */
export function universe3dArtistCardCornerArrowMarkup(): string {
  return renderLucideIconMarkup(ArrowRight, {
    ...dashboardActionIconProps(),
    className: 'service-buttons__external-link-icon',
  });
}
