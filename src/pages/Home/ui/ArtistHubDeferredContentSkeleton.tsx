import { resolveShowPublishedHeroChrome } from '@shared/lib/artistPageBuilder';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { ArtistHubHeadline } from './ArtistHubHeadline';
import './artistHubContent.scss';
import {
  ArtistPageSkeletonAbout,
  ArtistPageSkeletonMain,
  type ArtistPageSkeletonMainProps,
} from './ArtistPageSkeleton';

type ArtistHubDeferredContentSkeletonProps = {
  withAbout?: boolean;
} & Pick<ArtistPageSkeletonMainProps, 'withAlbums' | 'withArticles'>;

/**
 * Same DOM shell as published `HomePage` artist hub while lazy routes or catalog surfaces load.
 */
export function ArtistHubDeferredContentSkeleton({
  withAbout = true,
  withAlbums = true,
  withArticles = true,
}: ArtistHubDeferredContentSkeletonProps) {
  const [searchParams] = useEffectiveSearchParams();
  const artistSlug = searchParams.get('artist')?.trim() ?? '';
  const artistPageAccess = useArtistPageBuilder(artistSlug);
  const showPublishedArtistHubHeadline = resolveShowPublishedHeroChrome({
    hasArtistParam: artistSlug.length > 0,
    builderVisibility: artistPageAccess.builderVisibility,
    isOwner: artistPageAccess.isOwner,
    ownerContentLoaded: artistPageAccess.ownerContentLoaded,
    hasPublicReleases: artistPageAccess.hasPublicReleases,
    ownerHasPublicPageContent: artistPageAccess.ownerHasPublicPageContent,
    heroReleaseGatePending:
      artistPageAccess.albumDetailsReleaseGatePending || artistPageAccess.catalogReleaseGatePending,
  });

  return (
    <div className="artist-hub-content">
      {showPublishedArtistHubHeadline ? <ArtistHubHeadline /> : null}
      {withAbout ? <ArtistPageSkeletonAbout /> : null}
      <ArtistPageSkeletonMain
        withAbout={false}
        withAlbums={withAlbums}
        withArticles={withArticles}
      />
    </div>
  );
}
