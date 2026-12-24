import { useEffect, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';

import { useLang } from '@app/providers/lang';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { ErrorI18n } from '@shared/ui/error-message';
import { ContextNav } from '@shared/ui/contextNav';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import {
  buildArtistConcertsCatalogPath,
  buildArtistPagePath,
} from '@shared/lib/seo/publicPagePaths';
import { buildPublicSiteUrl } from '@shared/lib/publicSiteOrigin';
import { buildPublicPageHreflangUrls } from '@shared/lib/seo/buildPublicPageHreflangUrls';
import { publicPageHreflangLinks } from '@shared/lib/seo/PublicPageHreflangLinks';
import { useSiteArtistDisplayName } from '@shared/lib/hooks/useSiteArtistDisplayName';
import {
  ConcertRow,
  fetchConcerts,
  selectConcertsData,
  selectConcertsError,
  selectConcertsStatus,
} from '@entities/concert';
import { normalizeConcertTicketsUrl } from '@entities/concert/lib/normalizeConcertTicketsUrl';
import { DashboardCard } from '@shared/ui/dashboard';
import { ConcertsSkeleton } from '@shared/ui/skeleton/ConcertsSkeleton';
import '@entities/concert/ui/concerts.scss';

export function AllConcertsPage() {
  const dispatch = useAppDispatch();
  const { lang } = useLang();
  const [searchParams] = useEffectiveSearchParams();
  const artistSlug = searchParams.get('artist')?.trim() ?? '';

  useEffect(() => {
    if (!artistSlug) return;
    void dispatch(fetchConcerts({ publicArtistSlug: artistSlug, force: true }));
  }, [artistSlug, dispatch]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const status = useAppSelector(selectConcertsStatus);
  const loadError = useAppSelector(selectConcertsError);
  const concerts = useAppSelector(selectConcertsData);
  const publicConcerts = useMemo(
    () => concerts.filter((c) => Boolean(normalizeConcertTicketsUrl(c.ticketsUrl))),
    [concerts]
  );
  const { displayName: siteArtistName } = useSiteArtistDisplayName(lang, { artistSlug });
  const artistHubPath = buildArtistPagePath(lang, artistSlug);
  const canonical = buildPublicSiteUrl(buildArtistConcertsCatalogPath(lang, artistSlug));
  const hreflang = buildPublicPageHreflangUrls((routeLang) =>
    buildArtistConcertsCatalogPath(routeLang, artistSlug)
  );
  const seoTitle = ui?.titles?.allConcertsPageTitle ?? 'All concerts';
  const seoDesc = ui?.titles?.allConcertsPageDesc ?? 'Upcoming concerts';
  const listTitle = ui?.titles?.concerts ?? seoTitle;

  return (
    <section className="all-concerts main-background" aria-label={seoTitle}>
      <Helmet>
        <title>{seoTitle}</title>
        <meta name="description" content={seoDesc} />
        <link rel="canonical" href={canonical} />
        {publicPageHreflangLinks(hreflang)}
        <meta property="og:url" content={canonical} />
        <meta name="twitter:url" content={canonical} />
      </Helmet>

      <div className="wrapper">
        <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />

        <h2>{listTitle}</h2>

        {status === 'failed' ? (
          <ErrorI18n code="concertsLoadFailed" fallback={loadError ?? undefined} />
        ) : status === 'loading' || status === 'idle' ? (
          <ConcertsSkeleton count={4} />
        ) : publicConcerts.length === 0 ? (
          <p>
            {ui?.titles?.concertsEmpty ??
              (lang === 'en' ? 'No upcoming concerts.' : 'Нет предстоящих концертов.')}
          </p>
        ) : (
          <ul className="concerts__list">
            {publicConcerts.map((concert) => (
              <li key={concert.id || concert.concertId}>
                <DashboardCard className="concerts__card">
                  <ConcertRow concert={concert} />
                </DashboardCard>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default AllConcertsPage;
