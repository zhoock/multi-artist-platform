import type { SceneArtist } from '../../../components/view/universe3dTypes';
import {
  UNIVERSE_FOCUS_ARTIST_STORAGE_KEY,
  UNIVERSE_FOCUS_GENRE_STORAGE_KEY,
} from '../../../components/view/universe3dConstants';
import { UNIVERSE_ARTIST_FOCUS_REQUEST_EVENT } from '../../../components/view/stageUniverseArtistFocus';
import { UNIVERSE_GENRE_FOCUS_REQUEST_EVENT } from '../../../components/view/stageUniverseGenreFocus';
import { loadUniverse3DModule } from '../../../components/view/loadUniverse3DModule';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useEffectiveLocation,
  useEffectiveSearchParams,
} from '@shared/lib/hooks/useEffectiveLocation';
import { useLang } from '@app/providers/lang';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { ArtistNotFound } from '@shared/ui/artistNotFound';
import { useRedirectHomeAfterOwnAccountDeleted } from '@shared/lib/hooks/useRedirectHomeAfterOwnAccountDeleted';
import { shouldUsePublicArtistCatalogInRedux } from '@shared/lib/dashboardModalBackground';
import {
  bootstrapPublicArtistArticlesCatalog,
  bootstrapPublicArtistConcertsCatalog,
  bootstrapPublicArtistPageSurfaces,
} from '@shared/lib/bootstrapPublicArtistPageSurfaces';
import { fetchDashboardAlbums } from '@entities/album';
import { fetchArticles } from '@entities/article';
import { generateMockArtists } from '@shared/lib/generateMockArtists';
import { startUniverseArtistPlayback } from '@features/universe/lib/startUniverseArtistPlayback';
import { artistPlayTrace, artistPlayTraceStart } from '@features/universe/lib/artistPlayTrace';
import { runArtistCardPlayAction } from '@features/universe/lib/runArtistCardPlayAction';
import { resolveHomeArtistCardPlayLabels } from '@features/universe/lib/homeArtistPlayStartingLabels';
import { playerActions, playerSelectors } from '@features/player';
import { buildArtistCardPlayPlayerSnapshot } from '@features/universe/lib/buildArtistCardPlayPlayerSnapshot';
import { setHomeArtistCardPlayButtonSync } from '@features/universe/lib/homeArtistCardPlayButtonSync';
import { prepareUniverseData } from '@features/universe/model/prepareUniverseData';
import { fetchWithAuthSession } from '@shared/lib/authFetch';
import { fetchPublicProfileForDisplay } from '@shared/lib/profileDisplayName';
import { buildArtistPagePath } from '@shared/lib/seo/publicPagePaths';
import { clearPremiumCheckoutAuthIntent } from '@shared/lib/authIntent';
import { appendReturnTo } from '@shared/lib/authReturnUrl';
import { isAuthenticated } from '@shared/lib/auth';
import { HeaderNotificationsBell, ProfileAvatarMenu } from '@widgets/header';
import { UniverseFloatingSearch } from '@features/universeSearch';
import { AboutSection } from './AboutSection';
import { ArtistSocialLinksSection } from './ArtistSocialLinksSection';
import { AlbumsSection } from './AlbumsSection';
import { ArticlesSection } from './ArticlesSection';
import { ConcertsSection } from './ConcertsSection';
import { ArtistOnboarding } from './ArtistOnboarding';
import { ArtistOnboardingSkeleton } from './ArtistOnboardingSkeleton';
import { ArtistPageUnderConstruction } from './ArtistPageUnderConstruction';
import {
  ArtistPageSkeletonArticles,
  ArtistPageSkeletonConcerts,
  ArtistPageSkeletonMain,
} from './ArtistPageSkeleton';
import { ArtistHubHeadline } from './ArtistHubHeadline';
import { ScrollToExploreHint } from './ScrollToExploreHint';
import { UNIVERSE_SCENE_OVERLAY_ATTR } from '@shared/lib/universeSceneOverlay';
import { resolveShowPublishedHeroChrome } from '@shared/lib/artistPageBuilder';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import { useArtistPageSeo } from '@shared/lib/hooks/useArtistPageSeo';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang';
import { buildPublicPageHreflangUrls } from '@shared/lib/seo/buildPublicPageHreflangUrls';
import { ArtistPageSeoHelmet } from './ArtistPageSeoHelmet';
import { scheduleAfterPostPaint } from '@shared/lib/scheduleAfterPostPaint';
import { usePrefersReducedMotion } from '@shared/lib/motion/prefersReducedMotion';
import './homeSceneChrome.scss';
import './artistHubContent.scss';

const HOME_USE_MOCKS_STORAGE_KEY = 'homeUseMocks';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  const contentEditableAttr = target.getAttribute('contenteditable');
  if (contentEditableAttr !== null && contentEditableAttr.toLowerCase() !== 'false') {
    return true;
  }
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable]:not([contenteditable="false"])'));
}

type HomeUniverseHandle = {
  destroy: () => void;
  setSearchHighlight: (matchedSlugs: string[] | null) => void;
  navigateToArtistFromSearch: (publicSlug: string) => void;
  focusOnArtist: (publicSlug: string) => void;
  navigateToGenreCluster: (genreCode: string) => void;
  syncArtistCardPlayButtonState: () => void;
};

export function HomePage() {
  const dispatch = useAppDispatch();
  const location = useEffectiveLocation();
  const navigate = useNavigate();
  const [searchParams] = useEffectiveSearchParams();
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const universeRef = useRef<HomeUniverseHandle | null>(null);
  const artistPlayInflightRef = useRef<Promise<boolean> | null>(null);
  const artistPlayStartingSlugRef = useRef<string | null>(null);
  const [artistPlayStartingSlug, setArtistPlayStartingSlug] = useState<string | null>(null);
  artistPlayStartingSlugRef.current = artistPlayStartingSlug;
  const isPlayerPlaying = useAppSelector(playerSelectors.selectIsPlaying);
  const readArtistCardPlaySnapshot = useCallback(
    () => buildArtistCardPlayPlayerSnapshot(artistPlayStartingSlugRef.current),
    []
  );
  /** Read at interaction time so Universe3D init does not rerun on locale-only changes. */
  const langForUniverseRef = useRef(lang);
  const locationForUniverseRef = useRef(location);
  langForUniverseRef.current = lang;
  locationForUniverseRef.current = location;
  const [homeChromeNotifOpen, setHomeChromeNotifOpen] = useState(false);
  const [homeChromeProfileOpen, setHomeChromeProfileOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  /** Defer heavy artist-page mount until after Hero paint (LCP experiment). */
  const [shouldRevealFullPage, setShouldRevealFullPage] = useState(false);
  const [useMocks, setUseMocks] = useState(() => {
    try {
      return sessionStorage.getItem(HOME_USE_MOCKS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const prefersReducedMotion = usePrefersReducedMotion();
  const artistCardPlayLabels = useMemo(() => resolveHomeArtistCardPlayLabels(lang, ui), [lang, ui]);
  const toggleUseMocks = useCallback(() => {
    setUseMocks((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem(HOME_USE_MOCKS_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // sessionStorage may be unavailable
      }
      return next;
    });
  }, []);
  const [universeRefreshToken, setUniverseRefreshToken] = useState(0);
  const [isUniverseArtistCardOpen, setIsUniverseArtistCardOpen] = useState(false);
  const onArtistCardOpenChangeRef = useRef(setIsUniverseArtistCardOpen);
  onArtistCardOpenChangeRef.current = setIsUniverseArtistCardOpen;
  const [sceneArtists, setSceneArtists] = useState<SceneArtist[]>([]);
  const hasArtistParam = !!searchParams.get('artist');
  const artistSlug = searchParams.get('artist') || '';
  const hideArtistPageAfterOwnDelete = useRedirectHomeAfterOwnAccountDeleted(hasArtistParam);
  const artistPageAccess = useArtistPageBuilder(artistSlug);
  const showPublishedArtistHubHeadline = resolveShowPublishedHeroChrome({
    hasArtistParam,
    builderVisibility: artistPageAccess.builderVisibility,
    isOwner: artistPageAccess.isOwner,
    ownerContentLoaded: artistPageAccess.ownerContentLoaded,
    hasPublicReleases: artistPageAccess.hasPublicReleases,
    ownerHasPublicPageContent: artistPageAccess.ownerHasPublicPageContent,
    heroReleaseGatePending:
      artistPageAccess.albumDetailsReleaseGatePending || artistPageAccess.catalogReleaseGatePending,
  });
  const artistPageSeo = useArtistPageSeo({
    lang,
    artistSlug,
    enabled: hasArtistParam && !hideArtistPageAfterOwnDelete,
    forcePlatformFallback: artistPageAccess.showNotFound,
  });
  const artistPageHreflang = useMemo(
    () =>
      buildPublicPageHreflangUrls((routeLang) =>
        artistSlug.trim()
          ? buildArtistPagePath(routeLang, artistSlug.trim())
          : buildLocalizedPublicPath(routeLang, '/')
      ),
    [artistSlug]
  );

  /**
   * `artist:updated` — сигнал для Universe / профиля / about, не для каталога.
   * Публичный catalog / albumDetails / articles после правок обновляет
   * `notifyPublicSurfaceChanged` (`@shared/lib/publicSurfaceSync`).
   */
  useEffect(() => {
    const handler = () => {
      if (!hasArtistParam) {
        setUniverseRefreshToken((n) => n + 1);
      }
    };
    window.addEventListener('artist:updated', handler);
    return () => window.removeEventListener('artist:updated', handler);
  }, [hasArtistParam]);

  /**
   * Единственный источник первичной загрузки публичного каталога на `/?artist=`.
   * Thin catalog → Artist Page cards; Universe play → catalog + AlbumDetails (не fat `/api/albums`).
   * Loader на defer-маршрутах не диспатчит catalog/articles (см. shouldDeferPublicArtistCatalogToSurface).
   */
  useEffect(() => {
    if (!shouldUsePublicArtistCatalogInRedux()) return;
    if (!hasArtistParam) return;

    bootstrapPublicArtistPageSurfaces(dispatch, artistSlug, { revalidate: true });
  }, [artistSlug, dispatch, hasArtistParam]);

  /** Articles are not LCP-critical — defer until after the first paint opportunity. */
  useEffect(() => {
    if (!shouldUsePublicArtistCatalogInRedux()) return;
    if (!hasArtistParam) return;

    let cancelled = false;
    const cancelSchedule = scheduleAfterPostPaint(() => {
      if (cancelled) return;
      bootstrapPublicArtistArticlesCatalog(dispatch, artistSlug);
      bootstrapPublicArtistConcertsCatalog(dispatch, artistSlug);
    });

    return () => {
      cancelled = true;
      cancelSchedule();
    };
  }, [artistSlug, dispatch, hasArtistParam]);

  /**
   * Owner Dashboard fat-albums (`AlbumEditable`). Не зависит от thin CatalogAlbum fetch.
   */
  useEffect(() => {
    if (!shouldUsePublicArtistCatalogInRedux()) return;
    if (!hasArtistParam) return;
    if (!artistPageAccess.isOwner || !artistPageAccess.ownerResolved) return;

    void dispatch(fetchDashboardAlbums({ force: true, ownerDashboard: true }));
    void dispatch(fetchArticles({ force: true, ownerDashboard: true }));
  }, [
    artistPageAccess.isOwner,
    artistPageAccess.ownerResolved,
    artistSlug,
    dispatch,
    hasArtistParam,
  ]);

  useEffect(() => {
    setShouldRevealFullPage(false);

    if (!hasArtistParam || !artistPageAccess.pageReady) {
      return;
    }

    return scheduleAfterPostPaint(() => {
      setShouldRevealFullPage(true);
    });
  }, [artistPageAccess.pageReady, artistSlug, hasArtistParam]);

  useEffect(() => {
    const onboardingSurface =
      artistPageAccess.showOnboarding || artistPageAccess.showOnboardingSkeleton;
    document.body.classList.toggle('page--artist-onboarding', onboardingSurface);
    return () => document.body.classList.remove('page--artist-onboarding');
  }, [artistPageAccess.showOnboarding, artistPageAccess.showOnboardingSkeleton]);

  const handleSearchMatchesChange = useCallback((matchedSlugs: string[] | null) => {
    universeRef.current?.setSearchHighlight(matchedSlugs);
  }, []);

  const handleSearchSelectArtist = useCallback((publicSlug: string) => {
    universeRef.current?.navigateToArtistFromSearch(publicSlug);
  }, []);

  useEffect(() => {
    if (hasArtistParam) return;
    if (!sceneRef.current) return;

    setSceneArtists([]);

    let universe3d: InstanceType<
      Awaited<ReturnType<typeof loadUniverse3DModule>>['Universe3D']
    > | null = null;
    let cancelled = false;

    const init = async () => {
      let apiArtists: SceneArtist[] = [];

      const [publicArtistsResult, profileRow] = await Promise.all([
        (async () => {
          try {
            const response = await fetchWithAuthSession('/api/public-artists', {
              cache: 'no-store',
            });
            const payload = (await response.json()) as { success?: boolean; data?: SceneArtist[] };
            if (response.ok && payload.success && Array.isArray(payload.data)) {
              return payload.data;
            }
          } catch (error) {
            console.warn(
              '[HomePage] Failed to fetch /api/public-artists, using fallback data',
              error
            );
          }
          return [];
        })(),
        fetchPublicProfileForDisplay(langForUniverseRef.current),
      ]);

      apiArtists = publicArtistsResult;

      let artists = prepareUniverseData(useMocks ? generateMockArtists(50) : apiArtists);
      if (
        !useMocks &&
        profileRow.publicSlug &&
        profileRow.displayName.trim() &&
        apiArtists.some((a) => a.publicSlug === profileRow.publicSlug)
      ) {
        artists = artists.map((a) =>
          a.publicSlug === profileRow.publicSlug ? { ...a, name: profileRow.displayName } : a
        );
      }

      if (cancelled || !sceneRef.current) return;
      setSceneArtists(artists);

      if (prefersReducedMotion) return;

      const { Universe3D } = await loadUniverse3DModule();
      if (cancelled || !sceneRef.current) return;

      universe3d = new Universe3D(sceneRef.current, artists, {
        onNavigateToArtist: (publicSlug) => {
          sessionStorage.setItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY, publicSlug);
          navigate(buildArtistPagePath(langForUniverseRef.current, publicSlug), { replace: false });
        },
        buildArtistProfileHref: (publicSlug) =>
          buildArtistPagePath(langForUniverseRef.current, publicSlug),
        onArtistCardOpenChange: (open) => onArtistCardOpenChangeRef.current(open),
        artistCardPlayLabels,
        getArtistCardPlaySnapshot: readArtistCardPlaySnapshot,
        onPlayArtist: (artist) => {
          const slug = artist?.publicSlug;
          if (slug) {
            artistPlayTraceStart(slug);
            artistPlayTrace('click.playArtist', { slug });
          }
          return runArtistCardPlayAction({
            publicSlug: slug,
            readPlayerSnapshot: readArtistCardPlaySnapshot,
            getInflight: () => artistPlayInflightRef.current,
            setInflight: (promise) => {
              artistPlayInflightRef.current = promise;
            },
            setStartingSlug: setArtistPlayStartingSlug,
            pausePlayback: () => {
              dispatch(playerActions.pause());
            },
            resumePlayback: () => {
              dispatch(playerActions.play());
            },
            startArtistPlay: () =>
              startUniverseArtistPlayback({
                artistSlug: slug ?? '',
                lang: langForUniverseRef.current,
                dispatch,
                sourceLocation: {
                  pathname: locationForUniverseRef.current.pathname,
                  search: locationForUniverseRef.current.search || undefined,
                },
              }),
            onArtistPlaySuccess: () => {
              navigate(
                {
                  pathname: locationForUniverseRef.current.pathname,
                  search: locationForUniverseRef.current.search || undefined,
                  hash: '',
                },
                { replace: true }
              );
            },
          });
        },
      });

      universeRef.current = {
        destroy: () => universe3d?.destroy(),
        setSearchHighlight: (matchedSlugs) => universe3d?.setSearchHighlight(matchedSlugs),
        navigateToArtistFromSearch: (publicSlug) =>
          universe3d?.navigateToArtistFromSearch(publicSlug),
        focusOnArtist: (publicSlug) => universe3d?.focusOnArtist(publicSlug),
        navigateToGenreCluster: (genreCode) => universe3d?.navigateToGenreCluster(genreCode),
        syncArtistCardPlayButtonState: () => universe3d?.syncArtistCardPlayButtonState(),
      };

      const focusSlug = sessionStorage.getItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY);
      if (focusSlug) {
        setTimeout(() => {
          universe3d?.focusOnArtist(focusSlug);
        }, 300);
        sessionStorage.removeItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY);
      }

      const focusGenre = sessionStorage.getItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY);
      if (focusGenre?.trim()) {
        setTimeout(() => {
          universe3d?.navigateToGenreCluster(focusGenre);
          sessionStorage.removeItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY);
        }, 300);
      }
    };

    void init();

    return () => {
      cancelled = true;
      setSceneArtists([]);
      universeRef.current = null;
      universe3d?.destroy();
      if (sceneRef.current) {
        sceneRef.current.innerHTML = '';
      }
    };
  }, [dispatch, hasArtistParam, navigate, prefersReducedMotion, useMocks, universeRefreshToken]);

  useEffect(() => {
    setHomeArtistCardPlayButtonSync(() => {
      universeRef.current?.syncArtistCardPlayButtonState();
    });
    return () => setHomeArtistCardPlayButtonSync(null);
  }, []);

  useEffect(() => {
    const onArtistFocusRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ publicSlug?: string }>).detail;
      const slug =
        detail?.publicSlug?.trim() ||
        sessionStorage.getItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY)?.trim();
      if (!slug) return;

      const focus = universeRef.current?.focusOnArtist;
      if (!focus) return;

      focus(slug);
      sessionStorage.removeItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY);
    };

    window.addEventListener(UNIVERSE_ARTIST_FOCUS_REQUEST_EVENT, onArtistFocusRequest);
    return () => {
      window.removeEventListener(UNIVERSE_ARTIST_FOCUS_REQUEST_EVENT, onArtistFocusRequest);
    };
  }, []);

  useEffect(() => {
    const onGenreFocusRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ genreCode?: string }>).detail;
      const code =
        detail?.genreCode?.trim() ||
        sessionStorage.getItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY)?.trim();
      if (!code) return;

      const fly = universeRef.current?.navigateToGenreCluster;
      if (!fly) return;

      fly(code);
      sessionStorage.removeItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY);
    };

    window.addEventListener(UNIVERSE_GENRE_FOCUS_REQUEST_EVENT, onGenreFocusRequest);
    return () => {
      window.removeEventListener(UNIVERSE_GENRE_FOCUS_REQUEST_EVENT, onGenreFocusRequest);
    };
  }, []);

  useEffect(() => {
    universeRef.current?.syncArtistCardPlayButtonState();
  }, [artistPlayStartingSlug]);

  useEffect(() => {
    if (artistPlayStartingSlug && isPlayerPlaying) {
      setArtistPlayStartingSlug(null);
    }
  }, [artistPlayStartingSlug, isPlayerPlaying]);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return;
      if (event.code !== 'KeyM' && event.key.toLowerCase() !== 'm') return;
      if (isEditableTarget(event.target)) return;

      event.preventDefault();
      toggleUseMocks();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleUseMocks]);

  if (hasArtistParam) {
    if (hideArtistPageAfterOwnDelete) {
      return null;
    }

    const artistSeoHelmet = (
      <ArtistPageSeoHelmet
        seo={artistPageSeo}
        hreflang={artistPageHreflang}
        artistEntityName={artistPageSeo.artistEntityName}
        headerImageUrl={artistPageSeo.headerImageUrl}
      />
    );

    if (artistPageAccess.showNotFound) {
      return (
        <>
          {artistSeoHelmet}
          <ArtistNotFound />
        </>
      );
    }

    if (artistPageAccess.showOnboardingSkeleton) {
      return (
        <>
          {artistSeoHelmet}
          <ArtistOnboardingSkeleton />
        </>
      );
    }

    if (artistPageAccess.showOnboarding) {
      return (
        <>
          {artistSeoHelmet}
          <ArtistOnboarding />
        </>
      );
    }

    if (artistPageAccess.showVisitorUnderConstruction) {
      return <ArtistPageUnderConstruction />;
    }

    const fullPageReady = artistPageAccess.pageReady && shouldRevealFullPage;
    /** Albums grid owns the LCP cover — it must not wait for the remaining surfaces. */
    const showAlbums = fullPageReady || artistPageAccess.albumsSurfaceReady;
    // Slot order stays fixed so the albums grid is not remounted when the page completes.
    // The skeleton never coexists with the albums grid: mounting the grid ahead of a still
    // painted skeleton wrapper pushes that wrapper down the page and costs ~0.43 CLS.
    return (
      <>
        {artistSeoHelmet}
        <div className="artist-hub-content">
          {showPublishedArtistHubHeadline ? <ArtistHubHeadline /> : null}
          <AboutSection
            isAboutModalOpen={isAboutModalOpen}
            onOpen={() => setIsAboutModalOpen(true)}
            onClose={() => setIsAboutModalOpen(false)}
          />
          {fullPageReady ? <ConcertsSection /> : showAlbums ? <ArtistPageSkeletonConcerts /> : null}
          {showAlbums ? (
            <AlbumsSection isOwner={artistPageAccess.isOwner} />
          ) : (
            <ArtistPageSkeletonMain withAbout={false} withAlbums withArticles />
          )}
          {fullPageReady ? <ArticlesSection /> : showAlbums ? <ArtistPageSkeletonArticles /> : null}
          <ArtistSocialLinksSection />
        </div>
      </>
    );
  }

  return (
    <section
      aria-label="Cloud scene"
      className={['home-scene', isAuthenticated() ? 'home-scene--chrome-authenticated' : null]
        .filter(Boolean)
        .join(' ')}
      style={{ width: '100%', height: '100%', minHeight: 0, position: 'relative' }}
    >
      <UniverseFloatingSearch
        artists={sceneArtists}
        onSearchMatchesChange={handleSearchMatchesChange}
        onNavigateToArtist={handleSearchSelectArtist}
      />
      <div className="home-scene__actions" {...{ [UNIVERSE_SCENE_OVERLAY_ATTR]: '' }}>
        {isAuthenticated() ? (
          <>
            <HeaderNotificationsBell
              closeWhenSiblingMenuOpen={homeChromeProfileOpen}
              onOpenChange={(open) => {
                setHomeChromeNotifOpen(open);
                if (open) setHomeChromeProfileOpen(false);
              }}
            />
            <ProfileAvatarMenu
              closeWhenLangMenuOpen={homeChromeNotifOpen}
              onOpenChange={(open) => {
                setHomeChromeProfileOpen(open);
                if (open) setHomeChromeNotifOpen(false);
              }}
            />
          </>
        ) : (
          <button
            type="button"
            className="home-scene__sign-in"
            onClick={() => {
              clearPremiumCheckoutAuthIntent();
              const authParams = new URLSearchParams({ mode: 'login' });
              appendReturnTo(authParams, location);
              navigate(
                { pathname: '/auth', search: `?${authParams.toString()}` },
                { state: { backgroundLocation: location } }
              );
            }}
          >
            {ui?.header?.signIn ?? 'Sign in'}
          </button>
        )}
      </div>
      <div
        ref={sceneRef}
        style={{ width: '100%', height: '100%', minHeight: 0, position: 'relative' }}
      />
      <ScrollToExploreHint visible={!isUniverseArtistCardOpen} />
    </section>
  );
}

export default HomePage;
