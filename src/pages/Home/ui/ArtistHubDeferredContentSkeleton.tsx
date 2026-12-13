import { ArtistHubHeadline } from './ArtistHubHeadline';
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
  return (
    <div className="artist-hub-content">
      <ArtistHubHeadline />
      {withAbout ? <ArtistPageSkeletonAbout /> : null}
      <ArtistPageSkeletonMain
        withAbout={false}
        withAlbums={withAlbums}
        withArticles={withArticles}
      />
    </div>
  );
}
