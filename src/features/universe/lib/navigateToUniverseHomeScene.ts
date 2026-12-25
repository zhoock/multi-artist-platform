import type { Location, NavigateFunction } from 'react-router-dom';

import { isDashboardAppPathname } from '@shared/lib/albumsRouteScope';
import { clearDashboardModalBackground } from '@shared/lib/dashboardModalBackground';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang/buildLocalizedPublicPath';
import type { RouteLang } from '@shared/lib/i18n/routeLang';

/** Leave dashboard modal (if open) and show localized universe home `/{lang}`. */
export function navigateToUniverseHomeScene(
  lang: RouteLang,
  location: Location,
  navigate: NavigateFunction
): void {
  const homePath = buildLocalizedPublicPath(lang, '/');
  if (isDashboardAppPathname(location.pathname)) {
    clearDashboardModalBackground();
    navigate(homePath, { replace: true });
    return;
  }

  const current = `${location.pathname}${location.search}`;
  if (current !== homePath) {
    navigate(homePath);
  }
}
