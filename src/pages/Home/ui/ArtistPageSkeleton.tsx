import { useEffect, useState } from 'react';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { AlbumsSkeleton } from '@shared/ui/skeleton/AlbumsSkeleton';
import { ArticlesSkeleton } from '@shared/ui/skeleton/ArticlesSkeleton';
import { ConcertsSkeleton } from '@shared/ui/skeleton/ConcertsSkeleton';
import { ArtistSectionHeading } from '@shared/ui/artistSectionHeading';
import { HeroArtistHubCoverPlaceholder } from '@widgets/hero/ui/HeroArtistHubCoverPlaceholder';
import {
  getArtistHubAlbumsSkeletonCount,
  getArtistHubArticlesSkeletonCount,
  getArtistHubConcertsSkeletonCount,
} from '../lib/artistHubSurfaceGridCount';
import aboutStyles from './AboutSection.module.scss';
import '@entities/album/ui/album-list.scss';
import '@entities/article/ui/style.scss';
import '@entities/concert/ui/concerts.scss';
import '@shared/ui/skeleton/skeleton.scss';
import './ArtistPageSkeleton.scss';

type ArtistPageSkeletonPart = 'hero' | 'main' | 'full';

type ArtistPageSkeletonProps = {
  part?: ArtistPageSkeletonPart;
};

export function ArtistPageSkeletonHero() {
  return (
    <div className="hero hero--artist-hub" aria-busy="true" aria-label="Loading artist page hero">
      <div className="hero__photo-wrap hero__photo-wrap--awaiting-cover">
        <div className="hero__photo-plate">
          <HeroArtistHubCoverPlaceholder />
        </div>
      </div>
    </div>
  );
}

export function ArtistPageSkeletonAbout() {
  return (
    <section
      id="about"
      className={`${aboutStyles.about} main-background`}
      aria-busy="true"
      aria-label="Loading artist about"
    >
      <div className="wrapper">
        <div className={aboutStyles.aboutPreviewTrigger} aria-hidden="true">
          <div
            className={`${aboutStyles.aboutText} ${aboutStyles.aboutTextPreview} artist-page-skeleton__about-preview`}
          >
            <span className="skeleton artist-page-skeleton__about-line" />
            <span className="skeleton artist-page-skeleton__about-line" />
            <span className="skeleton artist-page-skeleton__about-line artist-page-skeleton__about-line--short" />
          </div>
          <span className={aboutStyles.aboutPreviewFade} />
          <span className={aboutStyles.aboutPreviewMore}>
            <span className="skeleton artist-page-skeleton__about-more-bar" aria-hidden="true" />
          </span>
        </div>
      </div>
    </section>
  );
}

export function ArtistPageSkeletonConcerts() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

  return (
    <section
      id="concerts"
      className="concerts main-background"
      aria-busy="true"
      aria-label="Loading concerts"
    >
      <div className="wrapper concerts__wrapper">
        <ArtistSectionHeading id="home-concerts-heading" title={ui?.titles?.concerts ?? '…'} />
        <ConcertsSkeleton count={getArtistHubConcertsSkeletonCount()} />
      </div>
    </section>
  );
}

export function ArtistPageSkeletonAlbums() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const [count, setCount] = useState(getArtistHubAlbumsSkeletonCount);

  useEffect(() => {
    const handleResize = () => setCount(getArtistHubAlbumsSkeletonCount());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <section
      id="albums"
      className="albums main-background"
      aria-busy="true"
      aria-label="Loading albums"
    >
      <div className="wrapper">
        <ArtistSectionHeading id="home-albums-heading" title={ui?.titles?.albums ?? '…'} />
        <AlbumsSkeleton count={count} />
      </div>
    </section>
  );
}

export function ArtistPageSkeletonArticles() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const [count, setCount] = useState(getArtistHubArticlesSkeletonCount);

  useEffect(() => {
    const handleResize = () => setCount(getArtistHubArticlesSkeletonCount());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <section
      id="articles"
      className="articles main-background"
      aria-busy="true"
      aria-label="Loading articles"
    >
      <div className="wrapper articles__wrapper">
        <ArtistSectionHeading id="home-articles-heading" title={ui?.titles?.articles ?? '…'} />
        <ArticlesSkeleton count={count} />
      </div>
    </section>
  );
}

export type ArtistPageSkeletonMainProps = {
  /**
   * `ArtistHubHeadline` mounts on the published hub — headline skeleton duplicates the real title.
   */
  withHeadline?: boolean;
  withAbout?: boolean;
  withConcerts?: boolean;
  /** Artist page mounts the real albums grid ahead of the rest of the page (LCP cover). */
  withAlbums?: boolean;
  withArticles?: boolean;
};

export function ArtistPageSkeletonMain({
  withHeadline = false,
  withAbout = true,
  withConcerts = true,
  withAlbums = true,
  withArticles = true,
}: ArtistPageSkeletonMainProps = {}) {
  return (
    <div className="artist-page-skeleton__main" aria-busy="true" aria-label="Loading artist page">
      {withHeadline ? (
        <div className="artist-page-skeleton__headline-band" aria-hidden="true">
          <div className="skeleton artist-page-skeleton__headline-title" />
        </div>
      ) : null}
      {withAbout ? <ArtistPageSkeletonAbout /> : null}
      {withConcerts ? <ArtistPageSkeletonConcerts /> : null}
      {withAlbums ? <ArtistPageSkeletonAlbums /> : null}
      {withArticles ? <ArtistPageSkeletonArticles /> : null}
    </div>
  );
}

export function ArtistPageSkeleton({ part = 'full' }: ArtistPageSkeletonProps) {
  if (part === 'hero') return <ArtistPageSkeletonHero />;
  if (part === 'main') return <ArtistPageSkeletonMain />;

  return (
    <>
      <ArtistPageSkeletonHero />
      <ArtistPageSkeletonMain />
    </>
  );
}

export default ArtistPageSkeleton;
