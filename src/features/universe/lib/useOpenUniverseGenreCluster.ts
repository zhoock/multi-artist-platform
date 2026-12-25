import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { requestUniverseGenreFocus } from '@/components/view/stageUniverseGenreFocus';
import type { RouteLang } from '@shared/lib/i18n/routeLang';

import { navigateToUniverseHomeScene } from './navigateToUniverseHomeScene';

export function useOpenUniverseGenreCluster(lang: RouteLang) {
  const navigate = useNavigate();
  const location = useLocation();

  return useCallback(
    (genreCode: string) => {
      if (!genreCode?.trim()) return;

      requestUniverseGenreFocus(genreCode);
      navigateToUniverseHomeScene(lang, location, navigate);
    },
    [lang, location, navigate]
  );
}
