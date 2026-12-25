import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { requestUniverseArtistFocus } from '@/components/view/stageUniverseArtistFocus';
import type { RouteLang } from '@shared/lib/i18n/routeLang';

import { navigateToUniverseHomeScene } from './navigateToUniverseHomeScene';

export function useOpenUniverseArtistFocus(lang: RouteLang) {
  const navigate = useNavigate();
  const location = useLocation();

  return useCallback(
    (publicSlug: string) => {
      if (!publicSlug?.trim()) return;
      requestUniverseArtistFocus(publicSlug);
      navigateToUniverseHomeScene(lang, location, navigate);
    },
    [lang, location, navigate]
  );
}
