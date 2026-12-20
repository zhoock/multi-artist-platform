// src/widgets/hero/ui/Hero.tsx
import {
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useLocation, useNavigate, type Location } from 'react-router-dom';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import {
  buildHeroVisualKey,
  filterValidHeroHeaderImages,
  heroHeaderImagesSignature,
} from '@shared/lib/artistHeroHeaderImages';
import {
  resolveShowOwnerBuilderHero,
  resolveShowPublishedHeroChrome,
  shouldShowArtistPageBuilderBlock,
} from '@shared/lib/artistPageBuilder';
import {
  ArtistPageBuilderBlock,
  artistPageBuilderHeroImageIconProps,
  useArtistPageBuilderNav,
} from '@shared/ui/artistPageBuilder';
import { ImagePlus as ImagePlusIcon } from 'lucide-react';
import { useSiteArtistDisplayName } from '@shared/lib/hooks/useSiteArtistDisplayName';
import { selectArtistAlbumCatalogArtistMissing } from '@entities/album';
import { selectPublicArtistSlug } from '@shared/model/currentArtist';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { isAuthOverlayPathname } from '@shared/lib/publicArtistContext';
import { UNIVERSE_FOCUS_ARTIST_STORAGE_KEY } from '@/components/view/universe3dConstants';
import { useDashboardModalShell } from '@shared/lib/dashboardModalShellContext';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang';
import { ArtistArchiveButton } from '@features/artistArchive';
import { ensurePublicArtistsLoaded } from '@shared/lib/publicArtistsCache';
import { readStoredProfileDisplayName } from '@shared/lib/profileDisplayName';
import { HeroArtistHubCoverPlaceholder } from './HeroArtistHubCoverPlaceholder';
import { usePrefersReducedMotion } from '@shared/lib/motion/prefersReducedMotion';
import { HeroCoverImage } from './HeroCoverImage';
import { useArtistHeroScrollEffects } from '../lib/useArtistHeroScrollEffects';
import './style.scss';

const defaultArtistName = '';

export function Hero() {
  const [artistPageMeta, setArtistPageMeta] = useState<{
    userId: string;
  } | null>(null);
  const [heroCoverVisible, setHeroCoverVisible] = useState(true);
  const [heroCoverImageLoaded, setHeroCoverImageLoaded] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const publicArtistSlug = useAppSelector(selectPublicArtistSlug);
  const heroRootRef = useRef<HTMLDivElement | null>(null);
  const photoPlateRef = useRef<HTMLDivElement | null>(null);
  const { overlayOpen: dashboardOverlayOpen, surfaceLocation } = useDashboardModalShell();
  const isDashboardRoute = location.pathname.startsWith('/dashboard') && !dashboardOverlayOpen;
  const authOverlayBackground = useMemo<Location | null>(() => {
    if (!isAuthOverlayPathname(location.pathname)) return null;
    const bg = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation;
    return bg ?? null;
  }, [location.pathname, location.state]);
  const heroPathname =
    dashboardOverlayOpen && surfaceLocation?.pathname
      ? surfaceLocation.pathname
      : (authOverlayBackground?.pathname ?? location.pathname);
  const heroSearchString = useMemo(() => {
    if (dashboardOverlayOpen && surfaceLocation?.search !== undefined) {
      return surfaceLocation.search;
    }
    if (authOverlayBackground?.search !== undefined) {
      return authOverlayBackground.search;
    }
    return location.search;
  }, [
    dashboardOverlayOpen,
    surfaceLocation?.search,
    authOverlayBackground?.search,
    location.search,
  ]);
  const heroUrlParams = useMemo(
    () => new URLSearchParams(heroSearchString.replace(/^\?/, '')),
    [heroSearchString]
  );
  const hasArtistParam = !!heroUrlParams.get('artist');
  const artistParamKey = heroUrlParams.get('artist')?.trim() ?? '';
  const artistPageAccess = useArtistPageBuilder(artistParamKey);
  const {
    builderVisibility,
    hasPublicReleases,
    ownerHasPublicPageContent,
    headerImages,
    monetizationEnabled,
    albumDetailsReleaseGatePending,
    catalogReleaseGatePending,
  } = artistPageAccess;
  const heroReleaseGatePending = albumDetailsReleaseGatePending || catalogReleaseGatePending;
  const heroChromeInput = {
    hasArtistParam,
    builderVisibility,
    isOwner: artistPageAccess.isOwner,
    ownerContentLoaded: artistPageAccess.ownerContentLoaded,
    hasPublicReleases,
    ownerHasPublicPageContent,
    heroReleaseGatePending,
  };
  const showHeroImageBuilder =
    hasArtistParam &&
    shouldShowArtistPageBuilderBlock(builderVisibility, headerImages.length === 0);
  const showOwnerBuilderHero = resolveShowOwnerBuilderHero(heroChromeInput);
  const showPageBuilderPreReleaseShell = showOwnerBuilderHero && headerImages.length === 0;
  const showOwnerPreReleaseHeroImage = showOwnerBuilderHero && headerImages.length > 0;
  const showPublishedHeroChrome = resolveShowPublishedHeroChrome(heroChromeInput);
  const showArtistHubLayout = showPublishedHeroChrome;
  const { openDashboard } = useArtistPageBuilderNav();
  const hideHeroForArtistOnboarding =
    hasArtistParam && artistPageAccess.suppressPublishedArtistChrome;
  const heroPublicArtistSlug = (artistParamKey || publicArtistSlug || '').trim();
  const { displayName: profileDisplayName, isLoading: isProfileLoading } = useSiteArtistDisplayName(
    lang,
    {
      variant: isDashboardRoute ? 'authenticated' : 'public',
      artistSlug: isDashboardRoute ? undefined : heroPublicArtistSlug || undefined,
    }
  );

  const heroVisualKey = buildHeroVisualKey(heroPathname, heroPublicArtistSlug);
  const headerImagesSignature = useMemo(
    () => heroHeaderImagesSignature(headerImages),
    [headerImages]
  );
  const heroCoverCandidateCount = useMemo(
    () => filterValidHeroHeaderImages(headerImages).length,
    [headerImages]
  );
  const showHeroCoverImage =
    heroCoverCandidateCount > 0 && !showHeroImageBuilder && heroCoverVisible;
  const prefersReducedMotion = usePrefersReducedMotion();

  const handleHeroCoverUnavailable = useCallback(() => {
    setHeroCoverVisible(false);
  }, []);

  useEffect(() => {
    setHeroCoverVisible(true);
    setHeroCoverImageLoaded(false);
  }, [headerImagesSignature]);

  useEffect(() => {
    if (!hasArtistParam || !artistParamKey) {
      setArtistPageMeta(null);
      return;
    }

    let cancelled = false;

    void ensurePublicArtistsLoaded().then((artists) => {
      if (cancelled) return;

      const match = artists.find((artist) => artist.publicSlug?.trim() === artistParamKey) ?? null;
      if (match?.userId) {
        setArtistPageMeta({ userId: match.userId });
      } else {
        setArtistPageMeta(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [artistParamKey, hasArtistParam]);

  const catalogArtistMissing = useAppSelector(selectArtistAlbumCatalogArtistMissing);
  const isTitlePending =
    hasArtistParam && !catalogArtistMissing && isProfileLoading && !profileDisplayName.trim();
  const displayName = isTitlePending
    ? ''
    : catalogArtistMissing
      ? ''
      : profileDisplayName.trim() ||
        (hasArtistParam ? readStoredProfileDisplayName() : '') ||
        defaultArtistName;

  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const builderCopy = ui?.artistPageBuilder;

  const scrollEffectsEnabled = showArtistHubLayout && showHeroCoverImage && !prefersReducedMotion;

  useArtistHeroScrollEffects({
    enabled: scrollEffectsEnabled,
    heroRef: heroRootRef,
    photoPlateRef,
    parallaxRate: 0.45,
    blurMaxPx: 28,
  });

  if (hideHeroForArtistOnboarding) {
    return null;
  }

  const heroClassName = [
    'hero',
    showArtistHubLayout ? 'hero--artist-hub' : '',
    showHeroCoverImage && !showArtistHubLayout ? 'hero--has-cover-image' : '',
    showPageBuilderPreReleaseShell ? 'hero--page-builder-pre-release' : '',
    showOwnerPreReleaseHeroImage ? 'hero--page-builder-pre-release-with-image' : '',
    showPublishedHeroChrome ? 'hero--navigate-home' : '',
    showHeroImageBuilder ? 'hero--has-image-builder' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleNavigateHome = () => {
    if (artistParamKey) {
      sessionStorage.setItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY, artistParamKey);
    }
    navigate(buildLocalizedPublicPath(lang, '/'));
  };

  const handleHeroNavigateClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (
      target.closest(
        '.hero__archive-slot, .hero__image-slot, .artist-page-builder-block, .artist-archive-button'
      )
    ) {
      return;
    }
    handleNavigateHome();
  };

  const handleHeroNavigateKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    handleNavigateHome();
  };

  const heroNavigateAriaLabel =
    displayName.trim().length > 0
      ? lang === 'ru'
        ? `${displayName}, перейти на главную`
        : `${displayName}, go to home page`
      : undefined;

  const coverLayout = showArtistHubLayout ? 'artistHubFullBleed' : 'legacyStrip';

  const heroAwaitingCover = showArtistHubLayout && !showHeroCoverImage;
  const heroPhotoWrapClassName = [
    'hero__photo-wrap',
    heroAwaitingCover || (showHeroCoverImage && !heroCoverImageLoaded)
      ? 'hero__photo-wrap--awaiting-cover'
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  const heroPhotoBlock = showArtistHubLayout ? (
    <div className={heroPhotoWrapClassName}>
      <div ref={photoPlateRef} className="hero__photo-plate">
        {showHeroCoverImage ? (
          <>
            <div
              className={[
                'hero__photo-placeholder-layer',
                heroCoverImageLoaded ? 'hero__photo-placeholder-layer--hidden' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-hidden="true"
            >
              <HeroArtistHubCoverPlaceholder />
            </div>
            <HeroCoverImage
              headerImages={headerImages}
              visualKey={heroVisualKey}
              layout={coverLayout}
              onCoverUnavailable={handleHeroCoverUnavailable}
              onImageLoad={() => setHeroCoverImageLoaded(true)}
            />
          </>
        ) : (
          <HeroArtistHubCoverPlaceholder />
        )}
      </div>
    </div>
  ) : showHeroCoverImage ? (
    <div className="hero__photo-wrap">
      <HeroCoverImage
        headerImages={headerImages}
        visualKey={heroVisualKey}
        layout={coverLayout}
        onCoverUnavailable={handleHeroCoverUnavailable}
      />
    </div>
  ) : null;

  const legacyCoverBlock =
    showHeroCoverImage && !showArtistHubLayout ? (
      <HeroCoverImage
        headerImages={headerImages}
        visualKey={heroVisualKey}
        layout="legacyStrip"
        onCoverUnavailable={handleHeroCoverUnavailable}
      />
    ) : null;

  const heroContent = (
    <div className="hero__content">
      <div className="hero__headline">
        <div className="hero__headline-main">
          <h1 className="hero__title">{displayName}</h1>
          {showPublishedHeroChrome ? (
            <div className="hero__archive-slot">
              <ArtistArchiveButton
                artistUserId={artistPageMeta?.userId ?? null}
                monetizationEnabled={monetizationEnabled}
              />
            </div>
          ) : null}
        </div>
        {showHeroImageBuilder ? (
          <div className="hero__image-slot" aria-hidden={false}>
            <ArtistPageBuilderBlock
              layout="section"
              className="hero__builder-block"
              icon={<ImagePlusIcon {...artistPageBuilderHeroImageIconProps()} />}
              title={builderCopy?.hero?.imageTitle ?? 'Band cover'}
              actionLabel={builderCopy?.hero?.uploadImage ?? 'Upload'}
              onAction={() => openDashboard('settings', { scrollToHeaderImages: true })}
            />
          </div>
        ) : null}
      </div>
    </div>
  );

  const heroBody = showArtistHubLayout ? (
    heroPhotoBlock
  ) : (
    <>
      {legacyCoverBlock}
      {heroContent}
    </>
  );

  if (showPublishedHeroChrome) {
    return (
      <div
        ref={heroRootRef}
        className={heroClassName}
        tabIndex={0}
        role="button"
        aria-label={heroNavigateAriaLabel}
        onClick={handleHeroNavigateClick}
        onKeyDown={handleHeroNavigateKeyDown}
      >
        {heroBody}
      </div>
    );
  }

  return (
    <section ref={heroRootRef} className={heroClassName}>
      {heroBody}
    </section>
  );
}

export default Hero;
