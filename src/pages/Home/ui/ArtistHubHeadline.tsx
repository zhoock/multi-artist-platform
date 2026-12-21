import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import { ensurePublicArtistsLoaded } from '@shared/lib/publicArtistsCache';
import { useSiteArtistDisplayName } from '@shared/lib/hooks/useSiteArtistDisplayName';
import { selectArtistAlbumCatalogArtistMissing } from '@entities/album';
import { selectPublicArtistSlug } from '@shared/model/currentArtist';
import { ArtistArchiveButton } from '@features/artistArchive';
import { shouldShowArtistPageBuilderPaymentBlock } from '@shared/lib/artistPageBuilder';
import { ArtistPageBuilderPaymentCta } from './ArtistPageBuilderPaymentCta';
import { readStoredProfileDisplayName } from '@shared/lib/profileDisplayName';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { UNIVERSE_FOCUS_ARTIST_STORAGE_KEY } from '@/components/view/universe3dConstants';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang';
import '@shared/ui/skeleton/skeleton.scss';
import './ArtistHubHeadline.scss';

const defaultArtistName = '';

export function ArtistHubHeadline() {
  const navigate = useNavigate();
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const [searchParams] = useEffectiveSearchParams();
  const artistSlug = searchParams.get('artist')?.trim() ?? '';
  const publicArtistSlug = useAppSelector(selectPublicArtistSlug);
  const heroPublicArtistSlug = (artistSlug || publicArtistSlug || '').trim();
  const { monetizationEnabled, builderVisibility, paymentSurfaceReady } =
    useArtistPageBuilder(artistSlug);
  const showPaymentCta = shouldShowArtistPageBuilderPaymentBlock(builderVisibility, {
    resolved: paymentSurfaceReady,
    monetizationEnabled,
  });

  const [artistPageMeta, setArtistPageMeta] = useState<{
    userId: string;
  } | null>(null);

  useEffect(() => {
    if (!artistSlug) {
      setArtistPageMeta(null);
      return;
    }

    let cancelled = false;

    void ensurePublicArtistsLoaded().then((artists) => {
      if (cancelled) return;

      const match = artists.find((a) => a.publicSlug?.trim() === artistSlug) ?? null;
      if (match?.userId) {
        setArtistPageMeta({ userId: match.userId });
      } else {
        setArtistPageMeta(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [artistSlug]);

  const catalogArtistMissing = useAppSelector(selectArtistAlbumCatalogArtistMissing);
  const { displayName: profileDisplayName, isLoading: isProfileLoading } = useSiteArtistDisplayName(
    lang,
    {
      variant: 'public',
      artistSlug: heroPublicArtistSlug || undefined,
    }
  );

  const isTitlePending =
    artistSlug.length > 0 &&
    !catalogArtistMissing &&
    isProfileLoading &&
    !profileDisplayName.trim();
  const displayName = isTitlePending
    ? ''
    : catalogArtistMissing
      ? ''
      : profileDisplayName.trim() ||
        (artistSlug ? readStoredProfileDisplayName() : '') ||
        defaultArtistName;

  const handleNavigateHome = () => {
    if (artistSlug) {
      sessionStorage.setItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY, artistSlug);
    }
    navigate(buildLocalizedPublicPath(lang, '/'));
  };

  const handleTitleClick = (event: MouseEvent<HTMLButtonElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.artist-archive-button, .artist-hub-headline__archive-slot')) {
      return;
    }
    handleNavigateHome();
  };

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    handleNavigateHome();
  };

  if (!artistSlug) {
    return null;
  }

  return (
    <header className="artist-hub-headline" aria-busy={isTitlePending || undefined}>
      <div className="artist-hub-headline__headline">
        <div className="artist-hub-headline__headline-main">
          <h1 className="artist-hub-headline__title">
            {isTitlePending ? (
              <span className="skeleton artist-hub-headline__title-skeleton" aria-hidden="true" />
            ) : (
              <button
                type="button"
                className="artist-hub-headline__title-button"
                onClick={handleTitleClick}
                onKeyDown={handleTitleKeyDown}
              >
                {displayName}
              </button>
            )}
          </h1>
          <div className="artist-hub-headline__archive-slot">
            {showPaymentCta ? (
              <ArtistPageBuilderPaymentCta />
            ) : (
              <ArtistArchiveButton
                artistUserId={artistPageMeta?.userId ?? null}
                monetizationEnabled={monetizationEnabled}
              />
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

export default ArtistHubHeadline;
