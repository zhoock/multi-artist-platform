import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';

import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { getToken } from '@shared/lib/auth';
import { addArtistToArchiveApi, ArchiveApiError, getMyArchive } from '@shared/api/archive';
import { dispatchArchiveArtistAdded, SUBSCRIPTION_ACTIVATED_EVENT } from '@features/artistArchive';
import { COLLECTION_DASHBOARD_PATH } from '@shared/lib/accountType';

import { usePremiumSubscription } from '../lib/PremiumSubscriptionContext';
import { SubscriptionPlanBadge } from '@shared/ui/subscriptionPlan';
import {
  isPremiumCheckoutPending,
  isPremiumSuccessModalShown,
  markPremiumSuccessModalShown,
} from '../lib/premiumSuccessModalStorage';
import { resolveCheckoutArtistCard, type CheckoutArtistCard } from '../lib/resolveCheckoutArtist';
import { LocalModal } from '@shared/ui/localModal';
import { DashboardButton } from '@shared/ui/dashboard';
import { ModalCloseButton } from '@shared/ui/modal';

import '@shared/ui/alertModal/style.scss';

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  open: boolean;
  onClose: () => void;
};

export function PremiumSuccessModalView({ dialogRef, open, onClose }: Props) {
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const navigate = useNavigate();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const { isPremium, slotsLimit, planSlug } = usePremiumSubscription();

  const [artist, setArtist] = useState<CheckoutArtistCard | null>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [artistInArchive, setArtistInArchive] = useState(false);

  const title =
    ui?.titles?.premiumSuccessTitle ??
    (lang === 'en' ? 'Support is active!' : 'Поддержка активна!');
  const subtitle =
    ui?.titles?.premiumSuccessSubtitle ??
    (lang === 'en'
      ? 'Add this artist to your collection and unlock exclusive content.'
      : 'Добавьте артиста в коллекцию и откройте эксклюзивный контент.');
  const planLabel = planSlug ? (
    lang === 'en' ? (
      <>
        Current plan: <SubscriptionPlanBadge planSlug={planSlug} />
      </>
    ) : (
      <>
        Текущий план: <SubscriptionPlanBadge planSlug={planSlug} />
      </>
    )
  ) : null;
  const slotsHint = ui?.titles?.premiumSuccessSlotsHint?.includes('{count}')
    ? ui.titles.premiumSuccessSlotsHint.replace('{count}', String(slotsLimit))
    : lang === 'en'
      ? `You can now add up to ${slotsLimit} artists to your collection.`
      : `Теперь вы можете добавить до ${slotsLimit} артистов в коллекцию.`;
  const addLabel = ui?.buttons?.premiumSuccessAdd ?? (lang === 'en' ? 'Add' : 'Добавить');
  const goArchiveLabel =
    ui?.buttons?.premiumSuccessGoToArchive ??
    (lang === 'en' ? 'Open Collection' : 'Открыть коллекцию');
  const closeLabel = ui?.buttons?.articleLockedDialogClose ?? (lang === 'en' ? 'Close' : 'Закрыть');

  const dismiss = useCallback(() => {
    markPremiumSuccessModalShown();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void resolveCheckoutArtistCard(lang).then((card) => {
      if (!cancelled) setArtist(card);
    });
    return () => {
      cancelled = true;
    };
  }, [lang, open]);

  const handleAdd = useCallback(async () => {
    if (!artist?.artistUserId || adding || artistInArchive) return;

    setAdding(true);
    setAddError(null);
    try {
      const { status } = await addArtistToArchiveApi(artist.artistUserId);
      if (status.artistInArchive) {
        setArtistInArchive(true);
        dispatchArchiveArtistAdded(artist.artistUserId, artist.slug);
        markPremiumSuccessModalShown();
        onClose();
      }
    } catch (err) {
      if (err instanceof ArchiveApiError && err.code === 'ARCHIVE_SLOTS_LIMIT') {
        setAddError(
          ui?.titles?.premiumSuccessArchiveFull ??
            (lang === 'en' ? 'Collection is full' : 'Коллекция заполнена')
        );
      } else {
        setAddError(
          err instanceof Error
            ? err.message
            : (ui?.titles?.premiumSuccessAddError ??
                (lang === 'en' ? 'Could not add artist' : 'Не удалось добавить'))
        );
      }
    } finally {
      setAdding(false);
    }
  }, [adding, artist, artistInArchive, lang, onClose, ui?.titles]);

  const handleGoArchive = useCallback(() => {
    dismiss();
    navigate(COLLECTION_DASHBOARD_PATH);
  }, [dismiss, navigate]);

  return (
    <LocalModal
      dialogRef={dialogRef}
      isOpen={open}
      aria-labelledby="premium-success-modal-title"
      onClose={dismiss}
    >
      <div className="dashboard-compact-modal">
        <div className="dashboard-compact-modal__card">
          <header className="dashboard-compact-modal__header">
            <div className="dashboard-compact-modal__title-row">
              <h2 id="premium-success-modal-title" className="dashboard-compact-modal__title">
                {title}
              </h2>
            </div>
            <ModalCloseButton
              className="dashboard-compact-modal__close"
              aria-label={closeLabel}
              onClick={dismiss}
            />
          </header>

          <div className="dashboard-compact-modal__body">
            {planLabel ? (
              <p className="dashboard-compact-modal__message--secondary">{planLabel}</p>
            ) : null}
            <p className="dashboard-compact-modal__message">{subtitle}</p>

            {artist ? (
              <div className="dashboard-compact-modal__title-row">
                {artist.cover ? (
                  <img
                    src={artist.cover}
                    alt=""
                    width={40}
                    height={40}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span aria-hidden>{artist.name.charAt(0).toUpperCase()}</span>
                )}
                <p className="dashboard-compact-modal__message">
                  {artist.name}
                  {artist.genreLabel ? ` · ${artist.genreLabel}` : ''}
                </p>
                {artistInArchive ? (
                  <span aria-live="polite">✓</span>
                ) : (
                  <DashboardButton
                    type="button"
                    variant="outline"
                    disabled={adding || !isPremium}
                    loading={adding}
                    onClick={() => void handleAdd()}
                  >
                    + {addLabel}
                  </DashboardButton>
                )}
              </div>
            ) : null}

            {addError ? (
              <p className="dashboard-compact-modal__message" role="alert">
                {addError}
              </p>
            ) : null}

            <p className="dashboard-compact-modal__message--secondary">{slotsHint}</p>
          </div>

          <footer className="dashboard-modal-footer dashboard-compact-modal__footer">
            <DashboardButton type="button" variant="outline" onClick={dismiss}>
              {closeLabel}
            </DashboardButton>
            <DashboardButton type="button" variant="primary" onClick={handleGoArchive}>
              {goArchiveLabel}
            </DashboardButton>
          </footer>
        </div>
      </div>
    </LocalModal>
  );
}

export function PremiumSuccessModalController() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const { refetch } = usePremiumSubscription();
  const openedRef = useRef(false);

  const tryOpen = useCallback(async () => {
    if (openedRef.current) return;
    if (isPremiumSuccessModalShown()) return;
    if (!isPremiumCheckoutPending()) return;
    if (!getToken()) return;

    try {
      const data = await getMyArchive();
      if (!data.isPremium) return;
      if (isPremiumSuccessModalShown()) return;
      if (!isPremiumCheckoutPending()) return;

      openedRef.current = true;
      setOpen(true);
      void refetch();
    } catch {
      /* ignore */
    }
  }, [refetch]);

  useEffect(() => {
    void tryOpen();
  }, [tryOpen]);

  useEffect(() => {
    const onActivated = () => {
      void tryOpen();
    };
    window.addEventListener(SUBSCRIPTION_ACTIVATED_EVENT, onActivated);
    return () => window.removeEventListener(SUBSCRIPTION_ACTIVATED_EVENT, onActivated);
  }, [tryOpen]);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  return <PremiumSuccessModalView dialogRef={dialogRef} open={open} onClose={close} />;
}
