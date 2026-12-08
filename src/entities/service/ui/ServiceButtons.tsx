import { useLang } from '@app/providers/lang';
import { Download as DownloadIcon, ShoppingBag as ShoppingBagIcon } from 'lucide-react';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import type { AlbumDetails } from '@entities/album/model/albumDetails';
import { useEffect, useMemo, useState } from 'react';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { downloadOwnedAlbumZipByAuth } from '@shared/api/purchases';
import { getAlbumKeyForPaymentApis } from '@shared/lib/payment/albumPaymentKey';
import { useAuthSessionUser } from '@shared/lib/hooks/useAuthSessionUser';
import { isAuthenticated } from '@shared/lib/auth';
import { consumePendingAlbumCheckoutForKey } from '@shared/lib/authIntent';
import { AlertModal } from '@shared/ui/alertModal';
import { useSiteArtistDisplayName } from '@shared/lib/hooks/useSiteArtistDisplayName';
import { useEffectiveLocation } from '@shared/lib/hooks/useEffectiveLocation';
import { GetButton } from './GetButton';
import { AlbumCheckoutModal } from './AlbumCheckoutModal';
import {
  hasAlbumPurchaseSectionContent,
  hasAlbumStreamSectionContent,
  hasTruthyButtonUrl,
  isAlbumPaidSaleEnabled,
  isAlbumViewerOwner,
} from '../lib/albumPurchaseUtils';
import { useYooKassaShopAvailableForAlbum } from '../lib/useYooKassaShopAvailableForAlbum';
import { useAlbumOwnedByViewer } from '../lib/useAlbumOwnedByViewer';
import { useArtistArchiveStatus } from '@features/artistArchive/lib/useArtistArchiveStatus';
import { getAlbumPrice } from '../lib/getAlbumPrice';
import { getAlbumArchiveSizeLabel } from '../lib/getAlbumArchiveSizeLabel';
import { getAlbumDownloadOfferLabel } from '../lib/getAlbumDownloadFormatsLabel';
import { showAlbumPurchaseSuccessToast } from '@shared/lib/albumPurchaseSuccessToast';
import { tryConsumePendingPurchaseSuccessToast } from '@shared/lib/toast/pendingPurchaseSuccessToast';
import './style.scss';

type ServiceButtonsProps = {
  album: AlbumDetails;
  section: string;
};

export {
  hasAlbumPurchaseSectionContent,
  hasAlbumStreamSectionContent,
  isAlbumPaidSaleEnabled,
  isAlbumViewerOwner,
} from '../lib/albumPurchaseUtils';

function ServiceButtonsContent({
  album,
  section,
  labels,
  ui,
}: {
  album: AlbumDetails;
  section: string;
  ui: ReturnType<typeof selectUiDictionaryFirst>;
  labels: {
    purchase: string;
    stream: string;
    buyAlbum: string;
    buyAlbumPurchased: string;
    buyAlbumViaSupport: string;
    downloadAlbum: string;
    downloadAlbumLoading: string;
    downloadAlbumPreparing: string;
    ownershipChecking: string;
    errorDownloadingAlbum: string;
    errorTitle: string;
  };
}) {
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [downloadErrorOpen, setDownloadErrorOpen] = useState(false);
  const [albumDownloadState, setAlbumDownloadState] = useState<{
    active: boolean;
    percent: number | null;
  }>({ active: false, percent: null });
  const isDownloadingAlbum = albumDownloadState.active;
  const downloadProgress = albumDownloadState.percent;
  const buttons = album.serviceButtons;
  const viewer = useAuthSessionUser();
  const { lang } = useLang();
  const location = useEffectiveLocation();
  const artistSlugFromUrl = useMemo(() => {
    const raw = new URLSearchParams(location.search).get('artist');
    return raw?.trim() || null;
  }, [location.search]);
  const { displayName: siteArtistName } = useSiteArtistDisplayName(lang, {
    artistSlug: artistSlugFromUrl,
  });
  const isAlbumOwnerView = isAlbumViewerOwner(album, viewer?.id);

  const isPaidSaleEnabled = isAlbumPaidSaleEnabled(album);
  const hasPurchaseLinks = hasTruthyButtonUrl(buttons, ['itunes', 'bandcamp', 'amazon']);

  const yookassaCheckEnabled = section === 'Купить' && isPaidSaleEnabled && !isAlbumOwnerView;
  const { loading: yookassaLoading, available: yookassaAvailable } =
    useYooKassaShopAvailableForAlbum(album, yookassaCheckEnabled);

  const downloadButtonEnabled =
    section === 'Купить' &&
    isPaidSaleEnabled &&
    !yookassaLoading &&
    yookassaAvailable &&
    !isAlbumOwnerView;
  const {
    isOwned,
    ownedPurchase,
    loading: ownershipLoading,
  } = useAlbumOwnedByViewer(album, downloadButtonEnabled);
  const returnPath = `${location.pathname}${location.search}${location.hash}`;
  const artistUserId = album?.userId?.trim() || null;
  const { buttonState: archiveButtonState } = useArtistArchiveStatus(
    downloadButtonEnabled ? artistUserId : null
  );
  /** Активная подписка + артист в коллекции (та же модель, что Hero «В коллекции»). */
  const hasPremiumAccess = archiveButtonState === 'in_collection_active';
  const canDownload = isOwned || hasPremiumAccess;

  const albumKey = getAlbumKeyForPaymentApis(album);

  // Resume after auth: если гость зашёл в auth-gate, залогинился и его вернули
  // на эту страницу, resume-контроллер положил pending-key с этим albumKey.
  // Открываем checkout-модал автоматически, чтобы пользователь не нажимал
  // Buy Album ещё раз. Эффект должен быть до early-return — иначе порядок
  // хуков сломается при F5 на странице без paid sale.
  useEffect(() => {
    if (!downloadButtonEnabled) return;
    if (!albumKey) return;
    if (!isAuthenticated()) return;
    if (consumePendingAlbumCheckoutForKey(albumKey)) {
      setIsCheckoutOpen(true);
    }
  }, [albumKey, downloadButtonEnabled]);

  useEffect(() => {
    if (!downloadButtonEnabled) return;
    if (ownershipLoading || !isOwned) return;
    if (!tryConsumePendingPurchaseSuccessToast(returnPath)) return;

    showAlbumPurchaseSuccessToast(ui, lang);
  }, [downloadButtonEnabled, isOwned, lang, ownershipLoading, returnPath, ui]);

  if (section === 'Купить' && !hasAlbumPurchaseSectionContent(album)) {
    return null;
  }
  if (section === 'Слушать' && !hasAlbumStreamSectionContent(album)) {
    return null;
  }

  if (section === 'Купить' && !hasPurchaseLinks && isPaidSaleEnabled && !isAlbumOwnerView) {
    if (yookassaLoading) {
      return null;
    }
    if (!yookassaAvailable) {
      return null;
    }
  }

  const showDownloadButton = downloadButtonEnabled;
  const albumPrice = showDownloadButton ? getAlbumPrice(album).formatted : '';

  const handlePurchaseButtonClick = () => {
    if (canDownload) {
      if (isDownloadingAlbum || !albumKey) {
        return;
      }

      const downloadTracks =
        album.tracks?.length > 0
          ? album.tracks.map((track) => ({
              trackId: String(track.id),
              title: track.title,
            }))
          : (ownedPurchase?.tracks ?? []);

      if (downloadTracks.length === 0) {
        setDownloadErrorOpen(true);
        return;
      }

      void (async () => {
        setAlbumDownloadState({ active: true, percent: null });

        try {
          await downloadOwnedAlbumZipByAuth(
            {
              albumId: albumKey,
              artist: siteArtistName.trim(),
              album: album.title,
              tracks: downloadTracks,
            },
            {
              onProgress: ({ percent }) => {
                setAlbumDownloadState({ active: true, percent });
              },
            }
          );
        } catch (error) {
          console.error('Error downloading album:', error);
          setDownloadErrorOpen(true);
        } finally {
          setAlbumDownloadState({ active: false, percent: null });
        }
      })();
      return;
    }

    setIsCheckoutOpen(true);
  };

  const purchaseTitle = isDownloadingAlbum
    ? labels.downloadAlbumLoading
    : canDownload
      ? labels.downloadAlbum
      : labels.buyAlbum;
  const downloadOfferLabel = getAlbumDownloadOfferLabel(album);
  const purchaseSubtitle = isDownloadingAlbum
    ? downloadProgress !== null
      ? `${downloadProgress}%`
      : labels.downloadAlbumPreparing
    : isOwned
      ? downloadOfferLabel || labels.buyAlbumPurchased
      : hasPremiumAccess
        ? downloadOfferLabel
          ? `${downloadOfferLabel} · ${labels.buyAlbumViaSupport}`
          : labels.buyAlbumViaSupport
        : downloadOfferLabel;
  // Size is already in the offer subtitle when known — right side is price (buy) or empty (download).
  const archiveSizeLabel = getAlbumArchiveSizeLabel(album);
  const purchaseRightLabel = canDownload || isDownloadingAlbum ? '' : albumPrice;
  const showRightMeta = Boolean(purchaseRightLabel);
  const progressBarValue = downloadProgress ?? 0;

  return (
    <div className="service-buttons">
      {section === 'Купить' && (
        <>
          <h2>{labels.purchase}</h2>
          <ul
            className="service-buttons__list service-buttons__list--purchase"
            aria-label="Блок со ссылками на платные музыкальные агрегаторы"
          >
            {showDownloadButton && ownershipLoading && (
              <li className="service-buttons__list-item service-buttons__list-item--buy-album">
                <div
                  className="service-buttons__link service-buttons__link--download service-buttons__link--ownership-loading"
                  role="status"
                  aria-busy="true"
                  aria-live="polite"
                  aria-label={labels.ownershipChecking}
                >
                  <span className="service-buttons__download-icon" aria-hidden="true">
                    <span className="service-buttons__skeleton-block" />
                  </span>
                  <span className="service-buttons__download-copy">
                    <span
                      className="service-buttons__skeleton-line service-buttons__skeleton-line--title"
                      aria-hidden="true"
                    />
                    <span
                      className="service-buttons__skeleton-line service-buttons__skeleton-line--subtitle"
                      aria-hidden="true"
                    />
                  </span>
                </div>
              </li>
            )}
            {showDownloadButton && !ownershipLoading && (
              <li className="service-buttons__list-item service-buttons__list-item--buy-album">
                <button
                  type="button"
                  className={`service-buttons__link service-buttons__link--download${
                    isDownloadingAlbum ? ' service-buttons__link--downloading' : ''
                  }${
                    isDownloadingAlbum && downloadProgress === null
                      ? ' service-buttons__link--download-preparing'
                      : ''
                  }`}
                  aria-label={
                    isDownloadingAlbum
                      ? [
                          labels.downloadAlbumLoading,
                          purchaseSubtitle,
                          archiveSizeLabel || undefined,
                        ]
                          .filter(Boolean)
                          .join(', ')
                      : canDownload
                        ? [labels.downloadAlbum, purchaseSubtitle].filter(Boolean).join(', ')
                        : [labels.buyAlbum, downloadOfferLabel || undefined, albumPrice]
                            .filter(Boolean)
                            .join(', ')
                  }
                  aria-busy={isDownloadingAlbum ? true : undefined}
                  disabled={isDownloadingAlbum}
                  onClick={handlePurchaseButtonClick}
                >
                  <span className="service-buttons__download-icon" aria-hidden="true">
                    {canDownload || isDownloadingAlbum ? (
                      <DownloadIcon {...dashboardActionIconProps({ size: 29 })} />
                    ) : (
                      <ShoppingBagIcon {...dashboardActionIconProps({ size: 29 })} />
                    )}
                  </span>
                  <span className="service-buttons__download-copy">
                    <span className="service-buttons__download-title">{purchaseTitle}</span>
                    {purchaseSubtitle ? (
                      <span className="service-buttons__download-subtitle">{purchaseSubtitle}</span>
                    ) : null}
                  </span>
                  {showRightMeta && (
                    <>
                      <span className="service-buttons__download-divider" aria-hidden="true" />
                      <span className="service-buttons__download-price">{purchaseRightLabel}</span>
                    </>
                  )}
                  {isDownloadingAlbum && (
                    <span
                      className="service-buttons__download-progress"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={downloadProgress ?? 0}
                      aria-label={purchaseSubtitle}
                    >
                      <span
                        className="service-buttons__download-progress-fill"
                        style={
                          downloadProgress !== null
                            ? {
                                inlineSize: `${progressBarValue}%`,
                                width: `${progressBarValue}%`,
                              }
                            : undefined
                        }
                      />
                    </span>
                  )}
                </button>
              </li>
            )}
            <GetButton
              buttonClass="icon-applemusic"
              buttonUrl={buttons?.itunes}
              buttonText="iTunes"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-bandcamp"
              buttonUrl={buttons?.bandcamp}
              buttonText="Bandcamp"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-amazon"
              buttonUrl={buttons?.amazon}
              buttonText="Amazon"
              showExternalLinkIcon
            />
          </ul>
        </>
      )}

      {section === 'Слушать' && (
        <>
          <h2>{labels.stream}</h2>
          <ul
            className="service-buttons__list service-buttons__list--stream"
            aria-label="Блок со ссылками на бесплатные музыкальные агрегаторы"
          >
            <GetButton
              buttonClass="icon-apple"
              buttonUrl={buttons?.apple}
              buttonText="Apple Music"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-vk"
              buttonUrl={buttons?.vk}
              buttonText="ВКонтакте"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-youtube1"
              buttonUrl={buttons?.youtube}
              buttonText="YouTube"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-spotify"
              buttonUrl={buttons?.spotify}
              buttonText="Spotify"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-yandex"
              buttonUrl={buttons?.yandex}
              buttonText="Yandex"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-deezer"
              buttonUrl={buttons?.deezer}
              buttonText="Deezer"
              showExternalLinkIcon
            />
            <GetButton
              buttonClass="icon-tidal"
              buttonUrl={buttons?.tidal}
              buttonText="Tidal"
              showExternalLinkIcon
            />
          </ul>
        </>
      )}

      {section === 'Купить' && showDownloadButton && (
        <AlbumCheckoutModal
          isOpen={isCheckoutOpen}
          album={album}
          onClose={() => setIsCheckoutOpen(false)}
        />
      )}

      <AlertModal
        isOpen={downloadErrorOpen}
        title={labels.errorTitle}
        message={labels.errorDownloadingAlbum}
        variant="error"
        onClose={() => setDownloadErrorOpen(false)}
      />
    </div>
  );
}

export function ServiceButtons({ album, section }: ServiceButtonsProps) {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

  const fallbackLabels =
    lang === 'en'
      ? {
          purchase: 'Purchase',
          stream: 'Stream',
          buyAlbum: 'Buy Album',
          buyAlbumPurchased: 'Purchased',
          buyAlbumViaSupport: 'Included with support',
          downloadAlbum: 'Download Album',
          downloadAlbumLoading: 'Downloading...',
          downloadAlbumPreparing: 'Preparing download...',
          ownershipChecking: 'Checking My Purchases...',
          errorDownloadingAlbum: 'Error downloading album. Please try again.',
          errorTitle: 'Error',
        }
      : {
          purchase: 'Купить',
          stream: 'Слушать',
          buyAlbum: 'Купить альбом',
          buyAlbumPurchased: 'Куплено',
          buyAlbumViaSupport: 'Входит в поддержку',
          downloadAlbum: 'Скачать альбом',
          downloadAlbumLoading: 'Скачивание...',
          downloadAlbumPreparing: 'Подготовка загрузки...',
          ownershipChecking: 'Проверяем «Мои покупки»...',
          errorDownloadingAlbum: 'Ошибка при скачивании альбома. Попробуйте ещё раз.',
          errorTitle: 'Ошибка',
        };
  const buttons = ui?.buttons ?? {};
  const labels = {
    purchase: buttons.purchase ?? fallbackLabels.purchase,
    stream: buttons.stream ?? fallbackLabels.stream,
    buyAlbum: buttons.buyAlbum ?? fallbackLabels.buyAlbum,
    buyAlbumPurchased: buttons.buyAlbumPurchased ?? fallbackLabels.buyAlbumPurchased,
    buyAlbumViaSupport: buttons.buyAlbumViaSupport ?? fallbackLabels.buyAlbumViaSupport,
    downloadAlbum: buttons.downloadAlbum ?? fallbackLabels.downloadAlbum,
    downloadAlbumLoading: buttons.downloadAlbumLoading ?? fallbackLabels.downloadAlbumLoading,
    downloadAlbumPreparing: buttons.downloadAlbumPreparing ?? fallbackLabels.downloadAlbumPreparing,
    ownershipChecking: buttons.ownershipChecking ?? fallbackLabels.ownershipChecking,
    errorDownloadingAlbum: buttons.errorDownloadingAlbum ?? fallbackLabels.errorDownloadingAlbum,
    errorTitle: ui?.titles?.error ?? ui?.dashboard?.error ?? fallbackLabels.errorTitle,
  };

  return <ServiceButtonsContent album={album} section={section} labels={labels} ui={ui} />;
}

export default ServiceButtons;
