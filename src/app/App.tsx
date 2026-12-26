// src/app/App.tsx
import { useEffect, useLayoutEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import {
  primeDashboardModalSessionFromLocation,
  readDashboardModalBackground,
  locationFromDashboardModalStored,
  syncDashboardAlbumsPublicCatalogOverlay,
  isPaymentReturnPathname,
  isValidDashboardModalBackground,
} from '@shared/lib/dashboardModalBackground';
import { DashboardModalShellContext } from '@shared/lib/dashboardModalShellContext';
import {
  createBrowserRouter,
  RouterProvider,
  useLocation,
  Routes,
  Route,
  Navigate,
  matchPath,
  type Location,
} from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { platformSeoForLang } from '@shared/constants/platformBranding';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang';
import { buildPublicSiteUrl, getPublicSiteOrigin } from '@shared/lib/publicSiteOrigin';
import { buildDefaultOgImageUrl } from '@shared/lib/seo/defaultOgImage';
import { buildPublicPageHreflangUrls } from '@shared/lib/seo/buildPublicPageHreflangUrls';
import { publicPageHreflangLinks } from '@shared/lib/seo/PublicPageHreflangLinks';
import { routeHasPageLevelHreflang } from '@shared/lib/seo/routeHasPageLevelHreflang';
import { routeShowsArtistHeroBanner } from '@shared/lib/seo/routeShowsArtistHeroBanner';
import { buildPlatformHomeJsonLd } from '@shared/lib/seo/jsonLd/buildPublicPageJsonLd';
import { jsonLdScriptText } from '@shared/lib/seo/jsonLd/JsonLdScript';
import { platformDisplayName } from '@shared/constants/platformBranding';
import { isHelpLoaderPath } from '@entities/help/lib/helpRouteMatch';
import { albumsLoader } from '@routes/loaders/albumsLoader';
import { ArtistHubDeferredContentSkeleton } from '@pages/Home/ui/ArtistHubDeferredContentSkeleton';
import { AlbumSkeleton } from '@shared/ui/skeleton';
import { useLang } from '@app/providers/lang';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { setPublicArtistSlug } from '@shared/model/currentArtist';
import { purgeInvalidAuthSessionFromStorage } from '@shared/lib/auth';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { fetchUiDictionary, UiDictionaryFailureBanner } from '@shared/model/uiDictionary';
import { closePopup, getIsPopupOpen, openPopup } from '@features/popupToggle';

import { Popup, PopupHamburgerToggle, usePopup } from '@shared/ui/popup';
import { Hero } from '@widgets/hero';
import { Header } from '@widgets/header';
import { Footer } from '@widgets/footer';
import { Navigation } from '@features/navigation';
import { PlayerShell } from '@features/player/ui/PlayerShell';
import { ErrorBoundary } from '@shared/ui/error-boundary';
import { ArchiveAccessModalProvider } from '@shared/lib/archiveAccessModal';
import {
  AlbumCheckoutIntentResumeController,
  ArtistOnboardingRedirectController,
  PremiumCheckoutIntentResumeController,
} from '@shared/lib/authIntent';
import { AnalyticsController } from '@shared/lib/analytics';
import { ConsentProvider } from '@shared/lib/consent';
import { SessionExpiredRedirectController } from '@shared/lib/sessionExpired';
import { ListenerWelcomeController } from '@features/listenerWelcome';
import {
  PremiumSubscriptionProvider,
  PremiumSuccessModalController,
  PremiumEntitlementRefreshController,
} from '@features/premiumSubscription';
import {
  EmailVerificationBanner,
  EmailVerificationRefreshController,
} from '@shared/lib/emailVerification';
import { ArtistPageAccessProvider } from '@shared/lib/hooks/ArtistPageAccessProvider';
import { useArtistPageAccess } from '@shared/lib/hooks/useArtistPageAccess';
import { LangLayout } from '@app/layouts/LangLayout';
import { MinimalLayout } from '@app/layouts/MinimalLayout';
import { isMinimalLayoutPathname } from '@app/layouts/minimalLayoutRoutes';
import { isServiceScreenBodyClassActive } from '@app/layouts/serviceScreenBodyClass';
/** Body class `page--service-screen` (payment returns, 404, auth) — styles live here, not only via ServicePageLayout mount. */
import '@shared/ui/serviceScreen/ServicePageLayout.scss';
import { UnprefixedRedirect } from '@app/layouts/UnprefixedRedirect';
import { InitialAppLoader, PageRouteLoader } from '@app/ui/InitialAppLoader';
import { DEFAULT_ROUTE_LANG, stripLangPrefix } from '@shared/lib/i18n/routeLang';
import { ToastProvider, NavigationToastHydrator } from '@shared/lib/toast';
import { applyForcedDarkTheme, resolveInitialTheme } from '@shared/lib/theme';

function isDashboardAppPathname(pathname: string): boolean {
  return pathname === '/dashboard' || pathname.startsWith('/dashboard/');
}

// Lazy loading для страниц - загружаются только при необходимости
const Album = lazy(() => import('@pages/Album/Album'));
const AllAlbums = lazy(() => import('@pages/AllAlbums'));
const AllArticles = lazy(() => import('@pages/AllArticles'));
const AllConcerts = lazy(() => import('@pages/AllConcerts'));
const StemsPlayground = lazy(() => import('@pages/StemsPlayground/StemsPlayground'));
const Home = lazy(() => import('@pages/Home'));
const ArticlePage = lazy(() => import('@pages/Article'));
const HelpLayout = lazy(() => import('@pages/Help').then((m) => ({ default: m.HelpLayout })));
const HelpHomePage = lazy(() => import('@pages/Help').then((m) => ({ default: m.HelpHomePage })));
const HelpCategoryPage = lazy(() =>
  import('@pages/Help').then((m) => ({ default: m.HelpCategoryPage }))
);
const HelpArticlePage = lazy(() =>
  import('@pages/Help').then((m) => ({ default: m.HelpArticlePage }))
);
const OfferPage = lazy(() => import('@pages/Offer'));
const PrivacyPage = lazy(() => import('@pages/Privacy'));
const UserAgreementPage = lazy(() => import('@pages/UserAgreement'));
const UserDashboard = lazy(() => import('@pages/UserDashboard/UserDashboard'));
const AuthPage = lazy(() => import('@features/auth/ui/AuthPage'));
const PaymentSuccess = lazy(() => import('@pages/PaymentSuccess/PaymentSuccess'));
const SubscriptionPaymentSuccess = lazy(
  () => import('@pages/SubscriptionPaymentSuccess/SubscriptionPaymentSuccess')
);
const EmailVerified = lazy(() => import('@pages/EmailVerified/EmailVerified'));
const EmailVerificationExpired = lazy(
  () => import('@pages/EmailVerificationExpired/EmailVerificationExpired')
);
const ResetPassword = lazy(() => import('@pages/ResetPassword/ResetPassword'));
const NotFoundPage = lazy(() =>
  import('@widgets/notFound').then((m) => ({ default: m.NotFoundPage }))
);

const AdminPanelGate = lazy(() => import('@pages/Admin/AdminPanelGate'));
const AdminDashboard = lazy(() => import('@pages/Admin/AdminDashboard'));
const AdminCopyrightPlaceholder = lazy(() => import('@pages/Admin/AdminCopyrightPlaceholder'));
const AdminCopyrightClaimsList = lazy(() => import('@pages/Admin/AdminCopyrightClaimsList'));
const AdminCopyrightClaimDetail = lazy(() => import('@pages/Admin/AdminCopyrightClaimDetail'));
const AdminNotificationsPage = lazy(() => import('@pages/Admin/AdminNotificationsPage'));
const CopyrightReportPage = lazy(() => import('@pages/CopyrightReport/CopyrightReportPage'));
const UserNotificationsPage = lazy(() => import('@pages/UserNotifications'));

/** Lazy-route fallback after chrome is on screen. First bootstrap uses InitialAppLoader. */
const PageLoader = PageRouteLoader;

function NotFoundRoute() {
  return (
    <Suspense fallback={<PageLoader />}>
      <NotFoundPage />
    </Suspense>
  );
}

/** Suspense для lazy Home: на artist hub — скелетон, пока thin catalog не готов в access. */
function HomeRouteSuspenseFallback() {
  const [searchParams] = useEffectiveSearchParams();
  const artist = searchParams.get('artist')?.trim() ?? '';
  const access = useArtistPageAccess(artist);

  if (!artist) {
    return <InitialAppLoader />;
  }

  if (access.albumsSurfaceReady) {
    return null;
  }

  return <ArtistHubDeferredContentSkeleton />;
}

const homePageElement = (
  <Suspense fallback={<HomeRouteSuspenseFallback />}>
    <Home />
  </Suspense>
);

const allAlbumsPageElement = (
  <Suspense fallback={<PageLoader />}>
    <AllAlbums />
  </Suspense>
);

const albumPageElement = (
  <Suspense fallback={<AlbumSkeleton />}>
    <Album />
  </Suspense>
);

const allArticlesPageElement = (
  <Suspense fallback={<PageLoader />}>
    <AllArticles />
  </Suspense>
);

const allConcertsPageElement = (
  <Suspense fallback={<PageLoader />}>
    <AllConcerts />
  </Suspense>
);

const articlePageElement = (
  <Suspense fallback={<PageLoader />}>
    <ArticlePage />
  </Suspense>
);

const offerPageElement = (
  <Suspense fallback={<PageLoader />}>
    <OfferPage />
  </Suspense>
);

const privacyPageElement = (
  <Suspense fallback={<PageLoader />}>
    <PrivacyPage />
  </Suspense>
);

const userAgreementPageElement = (
  <Suspense fallback={<PageLoader />}>
    <UserAgreementPage />
  </Suspense>
);

const helpLayoutElement = (
  <Suspense fallback={<PageLoader />}>
    <HelpLayout />
  </Suspense>
);

const helpHomePageElement = (
  <Suspense fallback={<PageLoader />}>
    <HelpHomePage />
  </Suspense>
);

const helpCategoryPageElement = (
  <Suspense fallback={<PageLoader />}>
    <HelpCategoryPage />
  </Suspense>
);

const helpArticlePageElement = (
  <Suspense fallback={<PageLoader />}>
    <HelpArticlePage />
  </Suspense>
);

const stemsPageElement = (
  <Suspense fallback={<PageLoader />}>
    <StemsPlayground />
  </Suspense>
);

// Упрощённый роутер: один корневой маршрут, всё остальное рисуем в Layout
const router = createBrowserRouter([
  {
    id: 'root',
    path: '/*',
    element: <Layout />,
    loader: albumsLoader, // загружаем данные для альбомов, статей и UI-словарик
    errorElement: <NotFoundRoute />,
  },
]);

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <NavigationToastHydrator />
        <RouterProvider
          router={router}
          future={{ v7_startTransition: true }}
          fallbackElement={<InitialAppLoader />}
        />
      </ToastProvider>
    </ErrorBoundary>
  );
}

/** Синхронизирует `?artist=` из effective URL в Redux (F5, навигация, auth/dashboard overlay). */
function CurrentArtistSync() {
  const [searchParams] = useEffectiveSearchParams();
  const dispatch = useAppDispatch();
  const artist = searchParams.get('artist')?.trim() ?? '';

  useEffect(() => {
    dispatch(setPublicArtistSlug(artist || null));
  }, [artist, dispatch]);

  return null;
}

function NavPopupMenu({ isActive }: { isActive: boolean }) {
  const { requestClose } = usePopup();
  return (
    <>
      <PopupHamburgerToggle isActive={isActive} zIndex="1500" />
      <Navigation onToggle={requestClose} />
    </>
  );
}

function Layout() {
  const dispatch = useAppDispatch();
  const popup = useAppSelector(getIsPopupOpen);
  const location = useLocation();

  const { lang } = useLang() as { lang: 'ru' | 'en' };

  useEffect(() => {
    purgeInvalidAuthSessionFromStorage();
  }, []);

  // Отслеживаем предыдущий путь для контекстной навигации
  // Сохраняем текущий путь в sessionStorage при клике на ссылку (до навигации)
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Ищем ближайший элемент <a> или родителя, который является ссылкой
      const link = target.closest('a[href]');
      if (link && link.getAttribute('href')?.startsWith('/')) {
        // Сохраняем текущий путь перед навигацией
        sessionStorage.setItem('previousPath', location.pathname);
      }
    };

    document.addEventListener('click', handleClick, true); // Используем capture phase для раннего перехвата

    return () => {
      document.removeEventListener('click', handleClick, true);
    };
  }, [location.pathname]);

  // Также сохраняем путь при изменении location (fallback для программной навигации)
  useLayoutEffect(() => {
    const previousPath = sessionStorage.getItem('previousPath');
    // Если previousPath не установлен, сохраняем текущий путь
    // Это нужно для случаев, когда навигация происходит программно (не через клик)
    if (!previousPath && location.pathname !== '/') {
      sessionStorage.setItem('previousPath', location.pathname);
    }
  }, [location.pathname]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') {
      return 'dark';
    }

    return resolveInitialTheme(localStorage.getItem('theme'));
  });

  const previousLangRef = useRef(lang);

  useEffect(() => {
    if (previousLangRef.current === lang) return;
    previousLangRef.current = lang;
    void dispatch(fetchUiDictionary({ lang }));
  }, [dispatch, lang]);

  useEffect(() => {
    applyForcedDarkTheme();
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const siteOrigin = getPublicSiteOrigin();
  const seo = useMemo(() => {
    const defaultOgImage = buildDefaultOgImageUrl(siteOrigin);
    const hreflang = buildPublicPageHreflangUrls((routeLang) =>
      buildLocalizedPublicPath(routeLang, '/')
    );
    return {
      hreflang,
      ru: {
        title: platformSeoForLang('ru').title,
        desc: platformSeoForLang('ru').description,
        url: hreflang.ru,
        ogImage: defaultOgImage,
      },
      en: {
        title: platformSeoForLang('en').title,
        desc: platformSeoForLang('en').description,
        url: hreflang.en,
        ogImage: defaultOgImage,
      },
    };
  }, [siteOrigin]);

  // меняем <html lang="...">
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const knownRoutes = [
    '/',
    '/albums',
    '/albums/:albumId',
    '/articles',
    '/articles/:articleId',
    '/concerts',
    '/help',
    '/help/:categorySlug',
    '/help/:categorySlug/:articleSlug',
    '/offer',
    '/privacy',
    '/user-agreement',
    '/stems',
    '/stems/mix/:mixId',
    '/dashboard',
    '/dashboard/:tab',
    '/notifications',
    '/admin',
    '/admin/copyright',
    '/admin/copyright/claims',
    '/admin/notifications',
    '/auth',
    '/auth/reset-password',
    '/email-verified',
    '/email-verification-expired',
    '/copyright/report',
    '/admin/copyright/claims/:id',
  ];

  const pathnameWithoutLang = stripLangPrefix(location.pathname);

  const isKnownRoute = knownRoutes.some((pattern) =>
    matchPath({ path: pattern, end: true }, pathnameWithoutLang)
  );

  const isPaymentRoute = [
    '/pay/status',
    '/pay/success',
    '/pay/fail',
    '/pay/subscription-success',
  ].some((pattern) => matchPath({ path: pattern, end: true }, location.pathname));

  const shouldHideChrome = !isKnownRoute;

  const backgroundFromStateRaw = (
    location.state as { backgroundLocation?: Location } | null | undefined
  )?.backgroundLocation;
  const backgroundFromState =
    backgroundFromStateRaw && isValidDashboardModalBackground(backgroundFromStateRaw)
      ? backgroundFromStateRaw
      : undefined;

  /** Последняя страница не-дашборд: fallback, если при открытии модалки потеряли `location.state`. */
  const lastNonDashboardLocationRef = useRef<Location | null>(null);
  useLayoutEffect(() => {
    primeDashboardModalSessionFromLocation(location);
    if (!isDashboardAppPathname(location.pathname) && !isPaymentReturnPathname(location.pathname)) {
      lastNonDashboardLocationRef.current = location;
    }
  }, [location]);

  const storedBg = readDashboardModalBackground();
  const backgroundFromSession =
    isDashboardAppPathname(location.pathname) &&
    storedBg &&
    isValidDashboardModalBackground(storedBg)
      ? locationFromDashboardModalStored(storedBg)
      : null;

  const backgroundFromLastSurface =
    isDashboardAppPathname(location.pathname) &&
    lastNonDashboardLocationRef.current &&
    isValidDashboardModalBackground(lastNonDashboardLocationRef.current)
      ? lastNonDashboardLocationRef.current
      : null;

  const backgroundLocation =
    backgroundFromState ?? backgroundFromLastSurface ?? backgroundFromSession;

  const isOnAuthRoute = Boolean(matchPath({ path: '/auth', end: true }, location.pathname));

  const showAuthModal = Boolean(backgroundFromState) && isOnAuthRoute;

  /** Session-expired auth overlay opened from dashboard — keep dashboard modal layer alive. */
  const authOverlayDashboardBackground =
    showAuthModal && backgroundFromState && isDashboardAppPathname(backgroundFromState.pathname)
      ? backgroundFromState
      : null;

  const authOverlayPublicSurface = authOverlayDashboardBackground
    ? ((authOverlayDashboardBackground.state as { backgroundLocation?: Location } | null)
        ?.backgroundLocation ??
      (storedBg && !storedBg.pathname.startsWith('/dashboard')
        ? locationFromDashboardModalStored(storedBg)
        : null) ??
      backgroundFromLastSurface)
    : null;

  const activeLocation = authOverlayPublicSurface ?? backgroundLocation ?? location;

  const activePathnameWithoutLang = stripLangPrefix(activeLocation.pathname);

  const isHomeRoute = activePathnameWithoutLang === '/';
  const hasArtistParam = new URLSearchParams(activeLocation.search).has('artist');
  const isHomeSceneRoute = isHomeRoute && !hasArtistParam;
  const isMinimalLayoutRoute = isMinimalLayoutPathname(location.pathname);
  const isOfferRoute = matchPath({ path: '/offer', end: true }, pathnameWithoutLang);
  const isPrivacyRoute = matchPath({ path: '/privacy', end: true }, pathnameWithoutLang);
  const isUserAgreementRoute = matchPath(
    { path: '/user-agreement', end: true },
    pathnameWithoutLang
  );
  const isLegalDocumentRoute = isOfferRoute || isPrivacyRoute || isUserAgreementRoute;
  const isHelpRoute = isHelpLoaderPath(location.pathname);
  const pageOwnsHreflang = routeHasPageLevelHreflang(activePathnameWithoutLang, hasArtistParam);
  const showArtistHeroBanner = routeShowsArtistHeroBanner(activePathnameWithoutLang);

  const platformHomeJsonLd = useMemo(() => {
    if (!isHomeSceneRoute) return null;
    return buildPlatformHomeJsonLd({
      lang,
      siteUrl: seo[lang].url,
      siteName: platformDisplayName(lang),
      description: seo[lang].desc,
    });
  }, [isHomeSceneRoute, lang, seo]);

  useEffect(() => {
    if (isHelpRoute && popup) {
      dispatch(closePopup());
    }
  }, [dispatch, isHelpRoute, popup]);

  const isServiceScreenRoute = isServiceScreenBodyClassActive({
    isPaymentRoute,
    shouldHideChrome,
    isMinimalLayoutRoute,
  });

  useLayoutEffect(() => {
    if (isHomeSceneRoute) {
      document.body.classList.add('page--home-scene');
    } else {
      document.body.classList.remove('page--home-scene');
    }
    return () => {
      document.body.classList.remove('page--home-scene');
    };
  }, [isHomeSceneRoute]);

  useLayoutEffect(() => {
    if (!isServiceScreenRoute) return;
    document.body.classList.add('page--service-screen');
    return () => {
      document.body.classList.remove('page--service-screen');
    };
  }, [isServiceScreenRoute]);

  const mainRoutes = (
    <Routes location={activeLocation}>
      <Route path="/" element={<Navigate to={`/${DEFAULT_ROUTE_LANG}`} replace />} />
      <Route path="/help" element={<Navigate to={`/${DEFAULT_ROUTE_LANG}/help`} replace />} />
      <Route
        path="/dashboard/:tab?"
        element={
          <Suspense fallback={<PageLoader />}>
            <UserDashboard />
          </Suspense>
        }
      />
      <Route
        path="/notifications"
        element={
          <Suspense fallback={<PageLoader />}>
            <UserNotificationsPage />
          </Suspense>
        }
      />
      <Route
        path="/auth"
        element={
          <Suspense fallback={<PageLoader />}>
            <AuthPage />
          </Suspense>
        }
      />
      <Route
        path="/auth/reset-password"
        element={
          <Suspense fallback={<PageLoader />}>
            <ResetPassword />
          </Suspense>
        }
      />
      <Route
        path="/email-verified"
        element={
          <Suspense fallback={<PageLoader />}>
            <EmailVerified />
          </Suspense>
        }
      />
      <Route
        path="/email-verification-expired"
        element={
          <Suspense fallback={<PageLoader />}>
            <EmailVerificationExpired />
          </Suspense>
        }
      />
      <Route
        path="/copyright/report"
        element={
          <Suspense fallback={<PageLoader />}>
            <CopyrightReportPage />
          </Suspense>
        }
      />
      <Route
        path="/admin/*"
        element={
          <Suspense fallback={<PageLoader />}>
            <AdminPanelGate />
          </Suspense>
        }
      >
        <Route index element={<AdminDashboard />} />
        <Route path="copyright" element={<AdminCopyrightPlaceholder />} />
        <Route path="copyright/claims/:id" element={<AdminCopyrightClaimDetail />} />
        <Route path="copyright/claims" element={<AdminCopyrightClaimsList />} />
        <Route path="notifications" element={<AdminNotificationsPage />} />
      </Route>
      <Route path="/:lang" element={<LangLayout />}>
        <Route index element={homePageElement} />
        <Route path="albums" element={allAlbumsPageElement} />
        <Route path="albums/:albumId" element={albumPageElement} />
        <Route path="articles" element={allArticlesPageElement} />
        <Route path="articles/:articleId" element={articlePageElement} />
        <Route path="concerts" element={allConcertsPageElement} />
        <Route path="offer" element={offerPageElement} />
        <Route path="privacy" element={privacyPageElement} />
        <Route path="user-agreement" element={userAgreementPageElement} />
        <Route path="help" element={helpLayoutElement}>
          <Route index element={helpHomePageElement} />
          <Route path=":categorySlug/:articleSlug" element={helpArticlePageElement} />
          <Route path=":categorySlug" element={helpCategoryPageElement} />
        </Route>
        <Route path="stems" element={stemsPageElement} />
        <Route path="stems/mix/:mixId" element={stemsPageElement} />
        <Route path="dashboard/*" element={<UnprefixedRedirect />} />
        <Route path="notifications" element={<UnprefixedRedirect />} />
        <Route path="auth/*" element={<UnprefixedRedirect />} />
        <Route path="pay/*" element={<UnprefixedRedirect />} />
        <Route path="email-verified" element={<UnprefixedRedirect />} />
        <Route path="email-verification-expired" element={<UnprefixedRedirect />} />
        <Route path="copyright/*" element={<UnprefixedRedirect />} />
        <Route path="*" element={<NotFoundRoute />} />
      </Route>
      <Route path="*" element={<NotFoundRoute />} />
    </Routes>
  );

  const showDashboardModal =
    (Boolean(backgroundLocation) && isDashboardAppPathname(location.pathname)) ||
    Boolean(authOverlayDashboardBackground);

  const dashboardRoutesLocation = authOverlayDashboardBackground ?? location;

  if (typeof window !== 'undefined') {
    syncDashboardAlbumsPublicCatalogOverlay(showDashboardModal);
  }

  const dashboardModalShell = useMemo(
    () => ({
      overlayOpen: showDashboardModal,
      surfaceLocation: showDashboardModal
        ? authOverlayDashboardBackground
          ? authOverlayPublicSurface
          : backgroundLocation
        : null,
    }),
    [
      showDashboardModal,
      authOverlayDashboardBackground,
      authOverlayPublicSurface,
      backgroundLocation,
    ]
  );

  const authModalRoutes = showAuthModal ? (
    <Routes>
      <Route
        path="/auth"
        element={
          <Suspense fallback={<PageLoader />}>
            <AuthPage />
          </Suspense>
        }
      />
    </Routes>
  ) : null;

  const dashboardModalRoutes = showDashboardModal ? (
    <Routes location={dashboardRoutesLocation}>
      <Route
        path="/dashboard/:tab?"
        element={
          <Suspense fallback={null}>
            <UserDashboard />
          </Suspense>
        }
      />
    </Routes>
  ) : null;

  const publicAndOverlayRoutes = (
    <>
      <ErrorBoundary>{mainRoutes}</ErrorBoundary>
      {authModalRoutes}
      {dashboardModalRoutes}
    </>
  );

  const notFoundRoutes = (
    <Routes>
      <Route path="*" element={<NotFoundRoute />} />
    </Routes>
  );

  const paymentRoutes = (
    <Routes>
      <Route
        path="/pay/status"
        element={
          <Suspense fallback={<PageLoader />}>
            <PaymentSuccess />
          </Suspense>
        }
      />
      <Route
        path="/pay/success"
        element={
          <Suspense fallback={<PageLoader />}>
            <PaymentSuccess />
          </Suspense>
        }
      />
      <Route
        path="/pay/fail"
        element={
          <Suspense fallback={<PageLoader />}>
            <PaymentSuccess />
          </Suspense>
        }
      />
      <Route
        path="/pay/subscription-success"
        element={
          <Suspense fallback={<PageLoader />}>
            <SubscriptionPaymentSuccess />
          </Suspense>
        }
      />
      <Route path="*" element={<NotFoundRoute />} />
    </Routes>
  );

  return (
    <ConsentProvider>
      <PremiumSubscriptionProvider>
        <ArchiveAccessModalProvider>
          <DashboardModalShellContext.Provider value={dashboardModalShell}>
            <CurrentArtistSync />
            <UiDictionaryFailureBanner />
            {/* БАЗОВЫЙ Helmet для всех страниц без собственного */}
            <Helmet>
              {/* динамический заголовок и описание */}
              <title>{seo[lang].title}</title>
              <meta name="description" content={seo[lang].desc} />
              <meta name="color-scheme" content="dark light" />
              <link rel="canonical" href={seo[lang].url} />

              {!pageOwnsHreflang ? publicPageHreflangLinks(seo.hreflang) : null}

              {/* Open Graph / Twitter — platform title/description only on Home (page Helmets own deep routes) */}
              <meta property="og:type" content="website" />
              {!pageOwnsHreflang ? <meta property="og:title" content={seo[lang].title} /> : null}
              {!pageOwnsHreflang ? (
                <meta property="og:description" content={seo[lang].desc} />
              ) : null}
              {!pageOwnsHreflang ? <meta name="twitter:title" content={seo[lang].title} /> : null}
              {!pageOwnsHreflang ? (
                <meta name="twitter:description" content={seo[lang].desc} />
              ) : null}
              <meta property="og:url" content={seo[lang].url} />
              <meta property="og:image" content={seo[lang].ogImage} />
              <meta name="twitter:card" content="summary_large_image" />
              <meta name="twitter:image" content={seo[lang].ogImage} />
              <meta name="twitter:url" content={seo[lang].url} />
              {platformHomeJsonLd ? (
                <script type="application/ld+json">{jsonLdScriptText(platformHomeJsonLd)}</script>
              ) : null}
            </Helmet>

            {isPaymentRoute ? (
              <ErrorBoundary>
                <main>{paymentRoutes}</main>
              </ErrorBoundary>
            ) : isMinimalLayoutRoute ? (
              <MinimalLayout>{mainRoutes}</MinimalLayout>
            ) : shouldHideChrome ? (
              <ErrorBoundary>
                <main>{notFoundRoutes}</main>
              </ErrorBoundary>
            ) : isHomeSceneRoute ? (
              <>
                <EmailVerificationBanner />
                <main>{publicAndOverlayRoutes}</main>
                <PlayerShell />
              </>
            ) : (
              <ArtistPageAccessProvider>
                <Header
                  theme={theme}
                  onToggleTheme={toggleTheme}
                  navMenuOpen={popup}
                  onNavMenuToggle={
                    isHelpRoute
                      ? undefined
                      : () => {
                          if (popup) dispatch(closePopup());
                          else dispatch(openPopup());
                        }
                  }
                />
                <main>
                  <EmailVerificationBanner />
                  {!isHomeSceneRoute &&
                    !isLegalDocumentRoute &&
                    !isHelpRoute &&
                    showArtistHeroBanner && <Hero />}

                  {/* если поместим popup внурь header, то popup будет обрезаться из-за css-фильтра (filter) внури header */}

                  {!isHelpRoute ? (
                    <Popup isActive={popup} onClose={() => dispatch(closePopup())}>
                      <NavPopupMenu isActive={popup} />
                    </Popup>
                  ) : null}

                  {publicAndOverlayRoutes}
                </main>
                <Footer />
                <PlayerShell />
              </ArtistPageAccessProvider>
            )}
            <AnalyticsController />
            <EmailVerificationRefreshController />
            <SessionExpiredRedirectController />
            <PremiumEntitlementRefreshController />
            <PremiumCheckoutIntentResumeController />
            <AlbumCheckoutIntentResumeController />
            <ArtistOnboardingRedirectController />
            <ListenerWelcomeController />
            <PremiumSuccessModalController />
          </DashboardModalShellContext.Provider>
        </ArchiveAccessModalProvider>
      </PremiumSubscriptionProvider>
    </ConsentProvider>
  );
}
