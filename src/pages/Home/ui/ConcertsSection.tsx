import { useMemo } from 'react';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { ErrorI18n } from '@shared/ui/error-message';
import { ArtistSectionHeading } from '@shared/ui/artistSectionHeading';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { useLang } from '@app/providers/lang';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { buildArtistConcertsCatalogPath } from '@shared/lib/seo/publicPagePaths';
import {
  ConcertRow,
  selectConcertsData,
  selectConcertsError,
  selectConcertsStatus,
} from '@entities/concert';
import { normalizeConcertTicketsUrl } from '@entities/concert/lib/normalizeConcertTicketsUrl';
import { DashboardCard } from '@shared/ui/dashboard';
import { ConcertsSkeleton } from '@shared/ui/skeleton/ConcertsSkeleton';
import '@entities/concert/ui/concerts.scss';

const HUB_CONCERT_LIMIT = 2;

export function ConcertsSection() {
  const { lang } = useLang();
  const [searchParams] = useEffectiveSearchParams();
  const artistSlug = searchParams.get('artist')?.trim() ?? '';
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const status = useAppSelector(selectConcertsStatus);
  const error = useAppSelector(selectConcertsError);
  const concerts = useAppSelector(selectConcertsData);

  const allConcertsPath = buildArtistConcertsCatalogPath(lang, artistSlug);
  const publicConcerts = useMemo(
    () => concerts.filter((c) => Boolean(normalizeConcertTicketsUrl(c.ticketsUrl))),
    [concerts]
  );
  const displayed = useMemo(() => publicConcerts.slice(0, HUB_CONCERT_LIMIT), [publicConcerts]);

  if (status === 'idle' || status === 'loading') {
    return (
      <section
        id="concerts"
        className="concerts main-background"
        aria-labelledby="home-concerts-heading"
        aria-busy="true"
      >
        <div className="wrapper concerts__wrapper">
          <ArtistSectionHeading id="home-concerts-heading" title={ui?.titles?.concerts ?? '…'} />
          <ConcertsSkeleton count={HUB_CONCERT_LIMIT} />
        </div>
      </section>
    );
  }

  if (status === 'failed') {
    return (
      <section
        id="concerts"
        className="concerts main-background"
        aria-labelledby="home-concerts-heading"
      >
        <div className="wrapper concerts__wrapper">
          <ArtistSectionHeading id="home-concerts-heading" title={ui?.titles?.concerts ?? '…'} />
          <ErrorI18n code="concertsLoadFailed" fallback={error ?? undefined} />
        </div>
      </section>
    );
  }

  if (publicConcerts.length === 0) {
    return null;
  }

  return (
    <section
      id="concerts"
      className="concerts main-background"
      aria-labelledby="home-concerts-heading"
    >
      <div className="wrapper concerts__wrapper">
        <ArtistSectionHeading
          id="home-concerts-heading"
          title={ui?.titles?.concerts ?? '…'}
          to={allConcertsPath}
        />

        <ul className="concerts__list">
          {displayed.map((concert) => (
            <li key={concert.id || concert.concertId}>
              <DashboardCard className="concerts__card">
                <ConcertRow concert={concert} />
              </DashboardCard>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
