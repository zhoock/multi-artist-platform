import { useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import type { IInterface } from '@models';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { bootstrapPublicArtistPageSurfaces } from '@shared/lib/bootstrapPublicArtistPageSurfaces';
import { ServicePageLayout } from '@shared/ui/serviceScreen';

type StemsPlaygroundVisitorEmptyStateProps = {
  ui: IInterface | null | undefined;
  artistSlug: string;
  artistHubPath: string;
};

export function StemsPlaygroundVisitorEmptyState({
  ui,
  artistSlug,
  artistHubPath,
}: StemsPlaygroundVisitorEmptyStateProps) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const stemsCopy = ui?.stems as Record<string, string | undefined> | undefined;
  const title = stemsCopy?.emptyTitle ?? 'Stems are not available yet';
  const description = stemsCopy?.emptyDescription ?? 'The artist has not published stems yet.';
  const goToArtistLabel = stemsCopy?.emptyGoToArtist ?? 'View artist';

  useLayoutEffect(() => {
    document.body.classList.add('page--service-screen', 'page--stems-visitor-empty');
    return () => {
      document.body.classList.remove('page--service-screen', 'page--stems-visitor-empty');
    };
  }, []);

  const handleGoToArtist = () => {
    bootstrapPublicArtistPageSurfaces(dispatch, artistSlug);
    navigate(artistHubPath, { replace: false });
  };

  return (
    <ServicePageLayout
      titleId="stems-visitor-empty-title"
      pageTitle={title}
      includePageTitle={false}
      includeNoindex={false}
      title={title}
      description={description}
      action={{
        label: goToArtistLabel,
        onClick: handleGoToArtist,
      }}
    />
  );
}
