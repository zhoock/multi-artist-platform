import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';

import { useLang } from '@app/providers/lang';
import { SUBSCRIPTION_DASHBOARD_PATH } from '@shared/lib/accountType';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { EMPTY_BILLING_SNAPSHOT, type BillingSnapshot } from '@shared/api/billing';
import { resolveCollectionBillingScreen } from '@features/premiumSubscription';
import { traceCollectionExpiredBanner } from '@shared/lib/archive/collectionExpiredBannerTrace';
import { traceCollectionRemove } from '@shared/lib/archive/collectionArtistRemoveTrace';
import {
  beginMyArchiveCollectionFetch,
  isMyArchiveCollectionFetchStale,
} from '@shared/lib/archive/myArchiveFetchGeneration';
import { isAutoRenewCollectionRemoveHold } from '@shared/lib/subscription/autoRenewCollectionHold';
import { resolveBillingEvaluationNow } from '@shared/lib/subscription/billingEvaluationNow';
import { RENEWAL_COUNTDOWN_OVERDUE_IN_PROGRESS } from '@shared/lib/subscription/renewalCountdown';
import { useRenewalCountdownClock } from '@shared/lib/subscription/useRenewalCountdown';
import {
  ArchiveApiError,
  activateArchiveArtistsApi,
  getMyArchive,
  removeArtistFromArchiveApi,
  type MyArchiveArtist,
  type MyArchiveData,
} from '@shared/api/archive';
import { peekMyArchiveCache } from '@shared/api/archive/myArchiveCache';
import {
  isCollectionGiftArtist,
  normalizeCollectionArchive,
} from '@shared/lib/archive/collectionLock';
import { isCollectionOverPlanLimit } from '@shared/lib/payment/subscriptionPlans';
import { usePremiumSubscription } from '@features/premiumSubscription';
import {
  dispatchArchiveArtistRemoved,
  refreshPremiumContentForArchiveChange,
  ARCHIVE_CHANGED_EVENT,
} from '@features/artistArchive';
import { DashboardButton } from '@shared/ui/dashboard';
import { AlertModal } from '@shared/ui/alertModal';
import { collectionArchiveEntitlementFingerprint } from '@shared/lib/subscription/billingSnapshotFingerprint';
import { toast } from '@shared/lib/toast';
import { ARCHIVE_ARTIST_REMOVED_TOAST_DURATION_MS } from '@shared/lib/toast/toastDurations';

import { BillingAlertBanner } from './billingOverlays/BillingAlertBanner';
import { CollectionActionBarActivateButton } from './CollectionActionBarActivateButton';
import { CollectionArtistCard } from './CollectionArtistCard';
import {
  canTriggerCollectionArtistRemove,
  isCollectionArtistHeldByPendingExchange,
  isCollectionArtistRemoveMenuDisabled,
  resolveCollectionArtistRemoveButtonMode,
} from '@shared/lib/archive/collectionArtistRemoveMode';
import { CollectionArtistSlotPlaceholder } from './CollectionArtistSlotPlaceholder';
import { CollectionEmptyState } from './CollectionEmptyState';
import { CollectionGiftFlow, type CollectionGiftFlowCopy } from './CollectionGiftFlow';
import { CollectionExchangeFlow, type CollectionExchangeFlowCopy } from './CollectionExchangeFlow';
import { CollectionExchangesEntry } from './CollectionExchangesEntry';
import {
  CollectionExchangesPanel,
  type CollectionExchangesPanelCopy,
} from './CollectionExchangesPanel';
import { CollectionSlotsIndicator } from './CollectionSlotsIndicator';
import {
  EMPTY_COLLECTION_EXCHANGES,
  collectPendingExchangeHeldArtistUserIds,
  listCollectionExchanges,
  type CollectionExchangesList,
} from './lib/collectionCardExchanges';
import './CollectionBillingSummary.scss';
import './MyArchiveContent.scss';

type RemovalToastKind = 'single' | 'bulk';

function canRemoveArtist(
  artist: MyArchiveArtist,
  hasPremiumAccess: boolean,
  billing: BillingSnapshot | undefined,
  heldArtistUserIds: ReadonlySet<string>
): boolean {
  const heldByPendingExchange = isCollectionArtistHeldByPendingExchange(
    artist.artistUserId,
    heldArtistUserIds
  );
  const mode = resolveCollectionArtistRemoveButtonMode({
    artist,
    hasPremiumAccess,
    billing,
    now: new Date(),
    heldByPendingExchange,
  });
  return canTriggerCollectionArtistRemove(mode);
}

type LoadArchiveOptions = {
  /** Keep collection visible — no dashboard tab loading shell (renewal / billing sync). */
  silent?: boolean;
  traceSource?: string;
};

type Props = {
  active: boolean;
  onContentReady?: () => void;
  onContentBusy?: () => void;
  onMountPinChange?: (pinned: boolean) => void;
};

export function MyArchiveContent({
  active,
  onContentReady,
  onContentBusy,
  onMountPinChange,
}: Props) {
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const dispatch = useAppDispatch();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const premium = usePremiumSubscription();
  const navigate = useNavigate();
  const billingNow = useRenewalCountdownClock();

  const [data, setData] = useState<MyArchiveData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [alertModal, setAlertModal] = useState<{ message: string } | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [openMenuArtistId, setOpenMenuArtistId] = useState<string | null>(null);
  const [removeConfirmArtist, setRemoveConfirmArtist] = useState<MyArchiveArtist | null>(null);
  const [giftArtist, setGiftArtist] = useState<MyArchiveArtist | null>(null);
  const [exchangeArtist, setExchangeArtist] = useState<MyArchiveArtist | null>(null);
  const [exchangesOpen, setExchangesOpen] = useState(false);
  const [exchanges, setExchanges] = useState<CollectionExchangesList>(EMPTY_COLLECTION_EXCHANGES);
  const [exchangesLoading, setExchangesLoading] = useState(false);
  const [exchangesHasLoadedOnce, setExchangesHasLoadedOnce] = useState(false);
  const [exchangesError, setExchangesError] = useState(false);
  const skipNextArchiveReloadRef = useRef(false);
  const archiveEntitlementFingerprintRef = useRef<string | null>(null);
  const loadErrorTextRef = useRef<string | null>(null);
  const onContentReadyRef = useRef(onContentReady);
  const onContentBusyRef = useRef(onContentBusy);

  const t = ui?.dashboard?.collection;
  const alertModalTitle = ui?.dashboard?.error ?? (lang === 'en' ? 'Error' : 'Ошибка');
  const alertModalCloseLabel =
    ui?.buttons?.articleLockedDialogClose ?? (lang === 'en' ? 'Close' : 'Закрыть');
  loadErrorTextRef.current = t?.loadError ?? null;
  onContentReadyRef.current = onContentReady;
  onContentBusyRef.current = onContentBusy;

  const showErrorAlert = useCallback((message: string) => {
    setAlertModal({ message });
  }, []);

  const showRemovalToast = useCallback(
    (kind: RemovalToastKind, count = 1) => {
      let message: string;
      if (kind === 'single') {
        message = t?.artistRemovedToast ?? 'Artist removed from collection';
      } else {
        message = (t?.artistsRemovedToast ?? '{count} artists removed from collection').replace(
          '{count}',
          String(count)
        );
      }
      toast.show({
        variant: 'success',
        title: message,
        duration: ARCHIVE_ARTIST_REMOVED_TOAST_DURATION_MS,
      });
    },
    [t?.artistRemovedToast, t?.artistsRemovedToast, t?.collectionClearedToast]
  );

  const { applyArchiveSnapshot } = premium;

  const publishArchiveEntitlementIfChanged = useCallback((next: MyArchiveData) => {
    const fingerprint = collectionArchiveEntitlementFingerprint(next);
    const previous = archiveEntitlementFingerprintRef.current;
    archiveEntitlementFingerprintRef.current = fingerprint;
    if (previous !== null && previous !== fingerprint) {
      window.dispatchEvent(new CustomEvent(ARCHIVE_CHANGED_EVENT));
    }
  }, []);

  const loadArchive = useCallback(
    async (options?: LoadArchiveOptions) => {
      const silent = options?.silent === true;
      const traceSource =
        options?.traceSource ?? (silent ? 'loadArchive(silent)' : 'loadArchive(initial)');
      if (!silent) {
        setLoading(true);
        onContentBusyRef.current?.();
        setLoadError(null);
        setAlertModal(null);
      }
      const generation = beginMyArchiveCollectionFetch();
      try {
        const next = normalizeCollectionArchive(await getMyArchive({ fresh: silent }));
        if (isMyArchiveCollectionFetchStale(generation)) {
          traceCollectionRemove({
            source: `${traceSource}(stale-skip)`,
            fetchGeneration: generation,
          });
          return;
        }
        setData(next);
        applyArchiveSnapshot(next);
        publishArchiveEntitlementIfChanged(next);
        traceCollectionRemove({
          source: `${traceSource}(apply)`,
          fetchGeneration: generation,
          billingStatus: next.billing?.status,
          hasPremiumAccess: next.billing?.hasPremiumAccess,
          autoRenewEnabled: next.billing?.autoRenewEnabled,
          hasSavedPaymentMethod: next.billing?.hasSavedPaymentMethod,
          nextChargeAt: next.billing?.nextChargeAt,
          expiresAt: next.billing?.expiresAt,
        });
      } catch (err) {
        console.error('[MyArchiveContent] load failed', err);
        if (!silent) {
          setLoadError(
            err instanceof Error
              ? err.message
              : (loadErrorTextRef.current ?? 'Failed to load collection')
          );
          showErrorAlert(
            err instanceof Error
              ? err.message
              : (loadErrorTextRef.current ?? 'Failed to load collection')
          );
        }
      } finally {
        if (!isMyArchiveCollectionFetchStale(generation)) {
          if (!silent) {
            setLoading(false);
          }
          setHasLoadedOnce(true);
        }
      }
    },
    [applyArchiveSnapshot, publishArchiveEntitlementIfChanged, showErrorAlert]
  );

  const loadArchiveRef = useRef(loadArchive);
  loadArchiveRef.current = loadArchive;

  useEffect(() => {
    if (!active) return;
    const cached = peekMyArchiveCache();
    if (cached) {
      const next = normalizeCollectionArchive(cached);
      setData(next);
      applyArchiveSnapshot(next);
      publishArchiveEntitlementIfChanged(next);
      setLoading(false);
      setHasLoadedOnce(true);
      void loadArchiveRef.current({ silent: true, traceSource: 'cache-revalidate' });
      return;
    }
    void loadArchiveRef.current();
  }, [active]);

  const loadExchanges = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setExchangesLoading(true);
      setExchangesError(false);
    }
    try {
      const next = await listCollectionExchanges();
      setExchanges(next);
      setExchangesHasLoadedOnce(true);
      setExchangesError(false);
    } catch {
      if (!options?.silent) setExchangesError(true);
    } finally {
      if (!options?.silent) setExchangesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadExchanges({ silent: true });
  }, [active, loadExchanges]);

  useEffect(() => {
    if (!onMountPinChange) return;
    onMountPinChange(bulkLoading || Boolean(removingId) || Boolean(activatingId));
  }, [bulkLoading, removingId, activatingId, onMountPinChange]);

  useLayoutEffect(() => {
    const contentSettled = data !== null || loadError !== null;
    if (hasLoadedOnce && !loading && contentSettled) {
      onContentReadyRef.current?.();
    }
  }, [hasLoadedOnce, loading, data, loadError]);

  useEffect(() => {
    if (!active) return;
    const onChanged = () => {
      if (skipNextArchiveReloadRef.current) {
        skipNextArchiveReloadRef.current = false;
        return;
      }
      void loadArchive({ silent: true, traceSource: 'archive:changed' });
    };
    window.addEventListener('archive:changed', onChanged);
    return () => window.removeEventListener('archive:changed', onChanged);
  }, [active, loadArchive]);

  const billingPeriodFingerprintRef = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !hasLoadedOnce) return;
    const fingerprint = `${premium.billing.expiresAt ?? ''}|${premium.billing.nextChargeAt ?? ''}|${premium.billing.hasPremiumAccess}`;
    if (
      billingPeriodFingerprintRef.current !== null &&
      billingPeriodFingerprintRef.current !== fingerprint
    ) {
      void loadArchive({ silent: true, traceSource: 'billing-fingerprint' });
    }
    billingPeriodFingerprintRef.current = fingerprint;
  }, [
    active,
    hasLoadedOnce,
    loadArchive,
    premium.billing.expiresAt,
    premium.billing.hasPremiumAccess,
    premium.billing.nextChargeAt,
  ]);

  const slotsUsed = data?.slotsUsed ?? premium.slotsUsed;
  const slotsLimit = premium.billing.slotsLimit ?? data?.slotsLimit ?? premium.slotsLimit ?? 3;
  const inactiveCount = data?.inactiveCount ?? data?.artists.filter((a) => !a.isActive).length ?? 0;
  const { activeCollectionArtists, inactiveCollectionArtists } = useMemo(() => {
    const artists = data?.artists ?? [];
    const active: MyArchiveArtist[] = [];
    const inactive: MyArchiveArtist[] = [];
    for (const artist of artists) {
      if (artist.isActive) active.push(artist);
      else inactive.push(artist);
    }
    return { activeCollectionArtists: active, inactiveCollectionArtists: inactive };
  }, [data?.artists]);
  const pendingExchangeHeldArtistUserIds = useMemo(
    () => collectPendingExchangeHeldArtistUserIds(exchanges),
    [exchanges]
  );
  const hasPremiumAccess = premium.billing.hasPremiumAccess;
  const billingEvaluationNow = useMemo(() => resolveBillingEvaluationNow(billingNow), [billingNow]);
  const autorenewCollectionHold = useMemo(
    () => isAutoRenewCollectionRemoveHold(premium.billing, billingEvaluationNow),
    [billingEvaluationNow, premium.billing]
  );
  const autoRenewPendingLabel = RENEWAL_COUNTDOWN_OVERDUE_IN_PROGRESS[lang];
  const slotsRemaining = Math.max(0, slotsLimit - slotsUsed);
  const isOverPlanLimit = isCollectionOverPlanLimit(slotsUsed, slotsLimit);
  const collectionSelectMode = useMemo((): 'inactive' | 'overage' | null => {
    if (isOverPlanLimit) return 'overage';
    if (inactiveCount > 0 && slotsRemaining > 0) return 'inactive';
    return null;
  }, [inactiveCount, isOverPlanLimit, slotsRemaining]);
  const isInactiveRecoveryMode = collectionSelectMode === 'inactive';
  const isOverageSelectMode = collectionSelectMode === 'overage';
  const showInactiveRecoveryCount = isInactiveRecoveryMode;
  const showOverageManageToolbar = isOverageSelectMode;

  const slotsIndicatorCopy = useMemo(
    () => ({
      sectionLabel: t?.billingCollectionUsageSection ?? 'Использование коллекции',
      usageCount: t?.billingCollectionUsageCount ?? '{used} из {limit}',
      activeSlotsLabel: t?.activeSlotsLabel ?? 'артистов активно',
      overageHint:
        t?.collectionOverageHint ??
        'Your collection has more artists than your current plan allows. Remove extra artists or choose a plan with more slots',
      inactiveAfterPlanChangeHint:
        t?.collectionInactiveAfterPlanChangeHint ??
        (lang === 'en'
          ? 'After your plan changed, artists were deactivated. Choose which artists you want to activate again.'
          : 'После смены тарифа артисты были деактивированы. Выберите артистов, которых хотите снова активировать.'),
    }),
    [
      lang,
      t?.activeSlotsLabel,
      t?.billingCollectionUsageCount,
      t?.billingCollectionUsageSection,
      t?.collectionInactiveAfterPlanChangeHint,
      t?.collectionOverageHint,
    ]
  );

  const billingScreen = useMemo(
    () =>
      resolveCollectionBillingScreen(
        premium.billing ?? EMPTY_BILLING_SNAPSHOT,
        billingEvaluationNow
      ),
    [billingEvaluationNow, premium.billing]
  );

  const showExpiredChoosePlanBanner =
    billingScreen === 'EXPIRED' && !autorenewCollectionHold && (data?.artists.length ?? 0) > 0;

  const lastBannerTraceRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const wallMs = typeof window !== 'undefined' ? Date.now() : billingNow.getTime();
    const sharedMs = billingNow.getTime();
    const fingerprint = [
      billingScreen,
      autorenewCollectionHold,
      showExpiredChoosePlanBanner,
      premium.billing.status,
      premium.billing.hasPremiumAccess,
      premium.billing.nextChargeAt,
      sharedMs,
      wallMs,
    ].join('|');
    if (lastBannerTraceRef.current === fingerprint) return;
    lastBannerTraceRef.current = fingerprint;

    traceCollectionExpiredBanner({
      source: 'MyArchiveContent.billing-ui',
      billingScreen,
      autorenewCollectionHold,
      showExpiredBanner: showExpiredChoosePlanBanner,
      hasPremiumAccess: premium.billing.hasPremiumAccess,
      status: premium.billing.status,
      autoRenewEnabled: premium.billing.autoRenewEnabled,
      hasSavedPaymentMethod: premium.billing.hasSavedPaymentMethod,
      nextChargeAt: premium.billing.nextChargeAt,
      expiresAt: premium.billing.expiresAt,
      sharedClockMs: sharedMs,
      wallClockMs: wallMs,
      clockSkewMs: wallMs - sharedMs,
      premiumLoading: premium.loading,
      artistCount: data?.artists.length ?? 0,
    });
  }, [
    autorenewCollectionHold,
    billingNow,
    billingScreen,
    data?.artists.length,
    premium.billing.autoRenewEnabled,
    premium.billing.expiresAt,
    premium.billing.hasPremiumAccess,
    premium.billing.hasSavedPaymentMethod,
    premium.billing.nextChargeAt,
    premium.billing.status,
    premium.loading,
    showExpiredChoosePlanBanner,
  ]);

  const expiredBannerCopy = useMemo(
    () => ({
      title: t?.billingExpiredBannerTitle ?? 'Поддержка завершена',
      body:
        t?.collectionExpiredBannerBody ??
        'Срок оплаченного периода закончился. Артисты останутся в вашей коллекции, но доступ к премиум-функциям приостановлен. Чтобы снова поддерживать любимых артистов, выберите тариф.',
      cta: t?.billingExpiredBannerCta ?? 'Выбрать тариф',
    }),
    [t?.billingExpiredBannerCta, t?.billingExpiredBannerTitle, t?.collectionExpiredBannerBody]
  );

  const expiredBanner = useMemo(() => {
    if (!showExpiredChoosePlanBanner) return null;

    return (
      <div className="collection-billing collection-billing--expired collection__expired-banner-wrap">
        <BillingAlertBanner
          title={expiredBannerCopy.title}
          body={expiredBannerCopy.body}
          ctaLabel={expiredBannerCopy.cta}
          tone="error"
          onAction={() => navigate(SUBSCRIPTION_DASHBOARD_PATH)}
        />
      </div>
    );
  }, [expiredBannerCopy, navigate, showExpiredChoosePlanBanner]);

  const exitSelectMode = useCallback(() => {
    setIsSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  useEffect(() => {
    if (isSelectMode && (isInactiveRecoveryMode || !collectionSelectMode)) {
      exitSelectMode();
    }
  }, [collectionSelectMode, exitSelectMode, isInactiveRecoveryMode, isSelectMode]);

  const toggleSelectMode = useCallback(() => {
    setIsSelectMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
      }
      return !prev;
    });
  }, []);

  const toggleSelected = useCallback(
    (artistUserId: string) => {
      const artist = data?.artists.find((entry) => entry.artistUserId === artistUserId);
      if (!artist || isCollectionGiftArtist(artist) || !collectionSelectMode) return;

      if (!artist.isActive) {
        return;
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(artistUserId)) {
          next.delete(artistUserId);
        } else {
          next.add(artistUserId);
        }
        return next;
      });
    },
    [collectionSelectMode, data?.artists]
  );

  const isArtistBulkSelectable = useCallback(
    (artist: MyArchiveArtist) => {
      if (!isSelectMode || !collectionSelectMode || isCollectionGiftArtist(artist)) {
        return false;
      }
      return artist.isActive;
    },
    [collectionSelectMode, isSelectMode]
  );

  const removeArtistsList = useCallback(
    async (toRemove: MyArchiveArtist[], removalToast?: 'bulk', heldSkipMessage?: string) => {
      if (!data || bulkLoading || toRemove.length === 0) return;

      setBulkLoading(true);
      setLoadError(null);
      setAlertModal(null);

      try {
        let latest = data;
        for (const artist of toRemove) {
          const { archive } = await removeArtistFromArchiveApi(artist.artistUserId);
          latest = archive;
          skipNextArchiveReloadRef.current = true;
          dispatchArchiveArtistRemoved(artist.artistUserId, artist.slug || undefined);
          refreshPremiumContentForArchiveChange(dispatch, artist.slug || undefined);
        }
        setData(latest ? normalizeCollectionArchive(latest) : latest);
        exitSelectMode();
        if (removalToast === 'bulk') {
          showRemovalToast(toRemove.length === 1 ? 'single' : 'bulk', toRemove.length);
        }
        if (heldSkipMessage) {
          showErrorAlert(heldSkipMessage);
        }
      } catch (err) {
        void loadArchive({ silent: true, traceSource: 'remove-error-recovery' });
        showErrorAlert(
          err instanceof Error ? err.message : (t?.removeError ?? 'Failed to remove artists')
        );
      } finally {
        setBulkLoading(false);
      }
    },
    [
      bulkLoading,
      data,
      dispatch,
      exitSelectMode,
      loadArchive,
      showRemovalToast,
      showErrorAlert,
      t?.removeError,
    ]
  );

  const handleRemove = async (artist: MyArchiveArtist) => {
    if (
      removingId ||
      bulkLoading ||
      !canRemoveArtist(artist, hasPremiumAccess, premium.billing, pendingExchangeHeldArtistUserIds)
    ) {
      return;
    }

    const previous = data;
    if (previous) {
      setData({
        ...previous,
        artists: previous.artists.filter((a) => a.artistUserId !== artist.artistUserId),
        slotsUsed: artist.isActive ? Math.max(0, previous.slotsUsed - 1) : previous.slotsUsed,
        inactiveCount: !artist.isActive
          ? Math.max(0, (previous.inactiveCount ?? 0) - 1)
          : previous.inactiveCount,
      });
    }

    setRemovingId(artist.artistUserId);
    setLoadError(null);
    setAlertModal(null);

    try {
      const { archive } = await removeArtistFromArchiveApi(artist.artistUserId);
      setData(normalizeCollectionArchive(archive));
      skipNextArchiveReloadRef.current = true;
      dispatchArchiveArtistRemoved(artist.artistUserId, artist.slug || undefined);
      refreshPremiumContentForArchiveChange(dispatch, artist.slug || undefined);
      setSelectedIds((prev) => {
        if (!prev.has(artist.artistUserId)) return prev;
        const next = new Set(prev);
        next.delete(artist.artistUserId);
        return next;
      });
      showRemovalToast('single');
    } catch (err) {
      setData(previous);
      const message =
        err instanceof ArchiveApiError
          ? err.code === 'ARCHIVE_ARTIST_LOCKED'
            ? (t?.artistLockedError ??
              'This artist is locked until the end of your billing period.')
            : err.code === 'ARCHIVE_ARTIST_IN_EXCHANGE'
              ? (t?.removeExchangeHoldError ??
                (lang === 'en'
                  ? 'This card is reserved by an active exchange offer. Respond to the offer in Exchanges first.'
                  : 'Карточка зарезервирована активным обменом. Сначала ответьте на предложение в разделе «Обмены».'))
              : err.code === 'ARCHIVE_SUBSCRIPTION_REQUIRED'
                ? (t?.removeRequiresSubscriptionError ??
                  'Active support is required to remove artists.')
                : err.message
          : err instanceof Error
            ? err.message
            : (t?.removeError ?? 'Failed to remove artist');
      showErrorAlert(message);
    } finally {
      setRemovingId(null);
    }
  };

  const handleBulkRemove = async () => {
    if (!data || bulkLoading || selectedIds.size === 0) return;

    const toRemove = data.artists.filter(
      (artist) =>
        selectedIds.has(artist.artistUserId) &&
        canRemoveArtist(artist, hasPremiumAccess, premium.billing, pendingExchangeHeldArtistUserIds)
    );
    await removeArtistsList(toRemove, 'bulk');
  };

  const handleActivateSelected = async () => {
    if (!data || bulkLoading || selectedIds.size === 0 || !hasPremiumAccess) return;

    const inactiveSelected = data.artists.filter(
      (artist) => selectedIds.has(artist.artistUserId) && !artist.isActive
    );
    if (inactiveSelected.length === 0) return;

    const toActivate = inactiveSelected
      .slice(0, slotsRemaining)
      .map((artist) => artist.artistUserId);

    await activateArtists(toActivate, { exitSelectOnSuccess: true });
  };

  const activateArtists = useCallback(
    async (artistUserIds: string[], options?: { exitSelectOnSuccess?: boolean }) => {
      if (!data || bulkLoading || activatingId || artistUserIds.length === 0 || !hasPremiumAccess) {
        return;
      }

      const isBulkActivate = artistUserIds.length > 1 || options?.exitSelectOnSuccess;
      if (isBulkActivate) {
        setBulkLoading(true);
      } else {
        setActivatingId(artistUserIds[0] ?? null);
      }
      setLoadError(null);
      setAlertModal(null);

      try {
        const { archive } = await activateArchiveArtistsApi(artistUserIds);
        setData(normalizeCollectionArchive(archive));
        for (const artistUserId of artistUserIds) {
          const artist = data.artists.find((entry) => entry.artistUserId === artistUserId);
          refreshPremiumContentForArchiveChange(dispatch, artist?.slug || undefined);
        }
        skipNextArchiveReloadRef.current = true;
        window.dispatchEvent(new Event('archive:changed'));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const artistUserId of artistUserIds) {
            next.delete(artistUserId);
          }
          return next;
        });
        if (options?.exitSelectOnSuccess) {
          exitSelectMode();
        }
      } catch (err) {
        const message =
          err instanceof ArchiveApiError
            ? err.code === 'ARCHIVE_SLOTS_LIMIT' || err.code === 'ARCHIVE_ACTIVATION_LIMIT'
              ? (t?.activateLimitError ?? 'You can activate up to {count} artists.').replace(
                  '{count}',
                  String(slotsRemaining)
                )
              : err.message
            : err instanceof Error
              ? err.message
              : (t?.activateError ?? 'Failed to activate artists');
        showErrorAlert(message);
      } finally {
        if (isBulkActivate) {
          setBulkLoading(false);
        } else {
          setActivatingId(null);
        }
      }
    },
    [
      activatingId,
      bulkLoading,
      data,
      dispatch,
      exitSelectMode,
      slotsRemaining,
      t?.activateError,
      t?.activateLimitError,
      hasPremiumAccess,
      showErrorAlert,
    ]
  );

  const handleActivateArtist = async (artist: MyArchiveArtist) => {
    if (!artist.isActive) {
      await activateArtists([artist.artistUserId]);
    }
  };

  const requestArtistRemove = useCallback(
    (artist: MyArchiveArtist) => {
      const now = billingEvaluationNow;
      const heldByPendingExchange = isCollectionArtistHeldByPendingExchange(
        artist.artistUserId,
        pendingExchangeHeldArtistUserIds
      );
      const mode = resolveCollectionArtistRemoveButtonMode({
        artist,
        hasPremiumAccess,
        billing: premium.billing,
        now,
        heldByPendingExchange,
      });
      if (isCollectionArtistRemoveMenuDisabled({ artist, mode, now })) {
        return;
      }
      setRemoveConfirmArtist(artist);
    },
    [
      autorenewCollectionHold,
      billingEvaluationNow,
      hasPremiumAccess,
      pendingExchangeHeldArtistUserIds,
      premium.billing,
    ]
  );

  const removeLabel = t?.remove ?? 'Remove';
  const removeLockedPeriodHint =
    t?.removeLockedPeriodHint ??
    'This artist is locked until the end of your current paid subscription period.';
  const artistLockCardTooltip =
    t?.artistLockCardTooltip ??
    'You can remove this artist from your collection only after the paid subscription period ends.';
  const removeSubscriptionTooltip =
    t?.removeSubscriptionTooltip ?? 'Active support is required to remove active artists.';
  const removeExchangeHoldHint =
    t?.removeExchangeHoldHint ??
    (lang === 'en'
      ? 'This card is reserved by an active exchange offer.'
      : 'Карточка зарезервирована активным предложением обмена.');
  const selectModeLabel = t?.selectMode ?? 'Manage collection';
  const cancelSelectLabel = t?.cancelSelect ?? 'Done';
  const selectedCountLabel = t?.selectedCount ?? '{count} selected';
  const removeSelectedLabel = t?.removeSelected ?? 'Remove from collection';
  const activateSelectedTemplate = t?.activateSelected ?? 'Activate ({count})';
  const activateArtistLabel = t?.activateArtist ?? 'Activate';
  const activateLimitTemplate = t?.activateLimitError ?? 'You can activate up to {count} artists.';
  const activateRequiresSubscriptionTooltip =
    t?.activateRequiresSubscriptionTooltip ??
    (lang === 'en'
      ? 'Renew your subscription to activate this artist'
      : 'Возобновите подписку, чтобы активировать артиста');
  const inactiveArtistsLabel = t?.inactiveArtistsCount ?? '{count} inactive artists';
  const activeArtistsSectionTitle =
    t?.activeArtistsSectionTitle ?? (lang === 'en' ? 'Active artists' : 'Активные артисты');
  const inactiveArtistsSectionTitle =
    t?.inactiveArtistsSectionTitle ?? (lang === 'en' ? 'Inactive artists' : 'Неактивные артисты');
  const removeConfirmTitle = t?.removeConfirmTitle ?? 'Remove from collection?';
  const removeConfirmMessage =
    t?.removeConfirmMessage ??
    'This artist will be removed from your collection. You can add them again later.';
  const removeConfirmCancel = ui?.buttons?.cancel ?? (lang === 'en' ? 'Cancel' : 'Отмена');
  const removeConfirmAction = t?.removeSelected ?? 'Remove from collection';
  const addArtistSlotLabel =
    t?.addArtistSlot ?? (lang === 'en' ? 'Add artist' : 'Добавить артиста');
  const addArtistSlotAria =
    t?.addArtistSlotAria ??
    (lang === 'en'
      ? 'Add artist — find artists on the home page'
      : 'Добавить артиста — найти артистов на главной');

  const activateCardDisabledTooltip = useMemo(() => {
    if (hasPremiumAccess && slotsRemaining > 0) return null;
    if (!hasPremiumAccess) return activateRequiresSubscriptionTooltip;
    return activateLimitTemplate.replace('{count}', String(slotsRemaining));
  }, [
    activateLimitTemplate,
    activateRequiresSubscriptionTooltip,
    hasPremiumAccess,
    slotsRemaining,
  ]);

  const cardMenuCopy = useMemo(
    () => ({
      gift: t?.cardMenuGift ?? (lang === 'en' ? 'Gift card' : 'Подарить карточку'),
      exchange: t?.cardMenuExchange ?? (lang === 'en' ? 'Exchange card' : 'Обменять карточку'),
      remove: t?.cardMenuRemove ?? removeConfirmAction,
      moreActions:
        t?.cardMoreActions ?? (lang === 'en' ? 'Artist actions' : 'Действия с карточкой'),
      giftBadge: t?.cardGiftBadge ?? (lang === 'en' ? 'Gift' : 'Подарок'),
      giftBadgeInfoTooltip:
        t?.cardGiftBadgeInfoTooltip ??
        (lang === 'en'
          ? 'A gifted artist does not use a collection slot and does not need to be activated.'
          : 'Подаренный артист не занимает место в коллекции и не требует активации.'),
    }),
    [
      lang,
      removeConfirmAction,
      t?.cardMenuExchange,
      t?.cardMenuGift,
      t?.cardGiftBadge,
      t?.cardGiftBadgeInfoTooltip,
      t?.cardMenuRemove,
      t?.cardMoreActions,
    ]
  );

  const giftCopy = useMemo<CollectionGiftFlowCopy>(
    () => ({
      title: t?.giftTitle ?? (lang === 'en' ? 'Gift card' : 'Подарить карточку'),
      offeredCaption:
        t?.giftOfferedCaption ??
        (lang === 'en' ? 'You are gifting this card' : 'Вы дарите карточку'),
      recipientTitle:
        t?.giftRecipientTitle ??
        (lang === 'en' ? 'Who should receive the gift?' : 'Кому подарить карточку?'),
      recipientSubtitle:
        t?.giftRecipientSubtitle ??
        t?.exchangeRecipientSubtitle ??
        (lang === 'en'
          ? 'Choose a user with an active subscription.'
          : 'Выберите пользователя с активной подпиской.'),
      searchPlaceholder:
        t?.giftSearchPlaceholder ??
        (lang === 'en' ? 'Search by name or nickname' : 'Поиск по имени или нику'),
      searchAria:
        t?.giftSearchAria ??
        (lang === 'en'
          ? 'Search recipient by name or nickname'
          : 'Поиск получателя по имени или нику'),
      searchClearAria:
        t?.giftSearchClearAria ?? (lang === 'en' ? 'Clear search' : 'Очистить поиск'),
      searchNoResultsTitle:
        t?.giftSearchNoResultsTitle ??
        (lang === 'en' ? 'No users found' : 'Пользователи не найдены'),
      searchNoResultsDescription:
        t?.giftSearchNoResultsDescription ??
        (lang === 'en'
          ? 'Try another name or nickname. Only users with an active subscription are shown.'
          : 'Попробуйте другое имя или ник. Показываются только пользователи с активной подпиской.'),
      back: t?.giftBack ?? (lang === 'en' ? 'Back' : 'Назад'),
      send: t?.giftSend ?? (lang === 'en' ? 'Send gift' : 'Отправить подарок'),
      successTitle: t?.giftSuccessTitle ?? (lang === 'en' ? 'Gift sent' : 'Подарок отправлен'),
      successBody:
        t?.giftSuccessBody ??
        (lang === 'en'
          ? 'The “{artist}” card was sent to {name} ({nickname}).'
          : 'Карточка «{artist}» отправлена пользователю {name} ({nickname}).'),
      backToCollection:
        t?.giftBackToCollection ?? (lang === 'en' ? 'Back to collection' : 'Вернуться в коллекцию'),
      recipientListAria:
        t?.giftRecipientListAria ??
        (lang === 'en' ? 'Recipient search results' : 'Результаты поиска получателя'),
      searchErrorTitle:
        t?.giftSearchErrorTitle ?? (lang === 'en' ? 'Search failed' : 'Не удалось выполнить поиск'),
      searchErrorDescription:
        t?.giftSearchErrorDescription ??
        (lang === 'en'
          ? 'Try again. Only users with an active subscription are shown.'
          : 'Попробуйте ещё раз. Показываются только пользователи с активной подпиской.'),
      searchLoadMore: t?.giftSearchLoadMore ?? (lang === 'en' ? 'Show more' : 'Показать ещё'),
      sendError:
        t?.giftSendError ??
        (lang === 'en'
          ? 'Could not send the gift. Try again.'
          : 'Не удалось отправить подарок. Попробуйте ещё раз.'),
      sendErrorRecipientSubscription:
        t?.giftSendErrorRecipientSubscription ??
        (lang === 'en'
          ? 'The recipient must have an active subscription.'
          : 'Получатель должен иметь активную подписку.'),
      sendErrorArtistOwner:
        t?.giftSendErrorArtistOwner ??
        (lang === 'en'
          ? 'You cannot gift this artist card to the artist owner.'
          : 'Нельзя подарить карточку владельцу этого артиста.'),
      sending: t?.giftSending ?? (lang === 'en' ? 'Sending…' : 'Отправка…'),
      recipientHasCardLabel:
        t?.giftRecipientHasCardLabel ??
        (lang === 'en' ? 'Already has the card' : 'Карточка уже есть'),
      recipientHasCardTooltip:
        t?.giftRecipientHasCardTooltip ??
        (lang === 'en'
          ? 'This user already has a card for this artist'
          : 'У этого пользователя уже есть карточка данного артиста'),
    }),
    [lang, t]
  );

  const exchangeFlowCopy = useMemo<CollectionExchangeFlowCopy>(
    () => ({
      title: t?.exchangeTitle ?? (lang === 'en' ? 'Exchange card' : 'Обмен карточкой'),
      back: t?.giftBack ?? (lang === 'en' ? 'Back' : 'Назад'),
      next: t?.exchangeNext ?? (lang === 'en' ? 'Next' : 'Далее'),
      send: t?.exchangeSend ?? (lang === 'en' ? 'Send offer' : 'Отправить предложение'),
      sending: t?.giftSending ?? (lang === 'en' ? 'Sending…' : 'Отправка…'),
      backToCollection:
        t?.giftBackToCollection ?? (lang === 'en' ? 'Back to collection' : 'Вернуться в коллекцию'),
      offeredCaption:
        t?.exchangeOfferedCaption ??
        (lang === 'en' ? 'You are offering this card' : 'Вы предлагаете в обмен карточку'),
      recipientTitle:
        t?.exchangeRecipientTitle ??
        (lang === 'en' ? 'Who should receive the offer?' : 'Кому предложить обмен?'),
      recipientSubtitle:
        t?.exchangeRecipientSubtitle ??
        (lang === 'en'
          ? 'Choose a user with an active subscription.'
          : 'Выберите пользователя с активной подпиской.'),
      searchPlaceholder:
        t?.giftSearchPlaceholder ??
        (lang === 'en' ? 'Search by name or nickname' : 'Поиск по имени или нику'),
      searchAria:
        t?.giftSearchAria ??
        (lang === 'en'
          ? 'Search recipient by name or nickname'
          : 'Поиск получателя по имени или нику'),
      searchClearAria:
        t?.giftSearchClearAria ?? (lang === 'en' ? 'Clear search' : 'Очистить поиск'),
      searchNoResultsTitle:
        t?.giftSearchNoResultsTitle ??
        (lang === 'en' ? 'No users found' : 'Пользователи не найдены'),
      searchNoResultsDescription:
        t?.giftSearchNoResultsDescription ??
        (lang === 'en'
          ? 'Try another name or nickname. Only users with an active subscription are shown.'
          : 'Попробуйте другое имя или ник. Показываются только пользователи с активной подпиской.'),
      searchErrorTitle:
        t?.giftSearchErrorTitle ?? (lang === 'en' ? 'Search failed' : 'Не удалось выполнить поиск'),
      searchErrorDescription:
        t?.giftSearchErrorDescription ??
        (lang === 'en'
          ? 'Try again. Only users with an active subscription are shown.'
          : 'Попробуйте ещё раз. Показываются только пользователи с активной подпиской.'),
      searchLoadMore: t?.giftSearchLoadMore ?? (lang === 'en' ? 'Show more' : 'Показать ещё'),
      recipientListAria:
        t?.giftRecipientListAria ??
        (lang === 'en' ? 'Recipient search results' : 'Результаты поиска получателя'),
      premium: t?.exchangePremium ?? (lang === 'en' ? 'Premium' : 'Премиум'),
      alreadyHasCard:
        t?.giftRecipientHasCardLabel ??
        (lang === 'en' ? 'Already has the card' : 'Карточка уже есть'),
      alreadyHasCardTooltip:
        t?.giftRecipientHasCardTooltip ??
        (lang === 'en'
          ? 'This user already has a card for this artist'
          : 'У этого пользователя уже есть карточка данного артиста'),
      pickCardTitle:
        t?.exchangePickCardTitle ??
        (lang === 'en' ? 'Choose a card for the exchange' : 'Выберите карточку для обмена'),
      pickCardSubtitle:
        t?.exchangePickCardSubtitle ??
        (lang === 'en'
          ? 'Choose one of {name}’s cards that you want to receive.'
          : 'Выберите одну из карточек пользователя {name}, которую хотите получить.'),
      youGive: t?.exchangeYouGive ?? (lang === 'en' ? 'You give' : 'Вы отдаёте'),
      recipientLabel: t?.exchangeRecipientLabel ?? (lang === 'en' ? 'Recipient' : 'Получатель'),
      cardsEmptyTitle:
        t?.exchangeCardsEmptyTitle ??
        (lang === 'en' ? 'No cards available' : 'Нет доступных карточек'),
      cardsEmptyDescription:
        t?.exchangeCardsEmptyDescription ??
        (lang === 'en'
          ? 'This user has no cards that can be exchanged.'
          : 'У этого пользователя нет карточек, которые можно обменять.'),
      cardsErrorTitle:
        t?.exchangeCardsErrorTitle ??
        (lang === 'en' ? 'Could not load cards' : 'Не удалось загрузить карточки'),
      cardsErrorDescription:
        t?.exchangeCardsErrorDescription ?? (lang === 'en' ? 'Try again.' : 'Попробуйте ещё раз.'),
      confirmTitle:
        t?.exchangeConfirmTitle ??
        (lang === 'en' ? 'Confirm the exchange offer' : 'Подтвердите предложение обмена'),
      confirmSubtitle:
        t?.exchangeConfirmSubtitle ??
        (lang === 'en'
          ? 'Check the details and send the offer to {name}.'
          : 'Проверьте детали и отправьте предложение пользователю {name}.'),
      youReceive: t?.exchangeYouReceive ?? (lang === 'en' ? 'You receive' : 'Вы получаете'),
      validForDays:
        t?.exchangeValidForDays ??
        (lang === 'en' ? 'Valid for {days} more {dayWord}' : 'Действует ещё {days} {dayWord}'),
      validUntil: t?.exchangeValidUntil ?? (lang === 'en' ? 'until {date}' : 'до {date}'),
      irreversible:
        t?.exchangeIrreversible ??
        (lang === 'en'
          ? 'After acceptance the cards will be exchanged. This action cannot be undone.'
          : 'После принятия карточки будут обменяны, действие необратимо.'),
      sendError:
        t?.exchangeSendError ??
        (lang === 'en'
          ? 'Could not send the offer. Try again.'
          : 'Не удалось отправить предложение. Попробуйте ещё раз.'),
      sendErrorSubscription:
        t?.exchangeSendErrorSubscription ??
        (lang === 'en'
          ? 'Both participants must have an active subscription.'
          : 'У обоих участников должна быть активная подписка.'),
      sendErrorAlreadyOffered:
        t?.exchangeSendErrorAlreadyOffered ??
        (lang === 'en'
          ? 'This card already has an active exchange offer.'
          : 'На эту карточку уже есть активное предложение обмена.'),
      sendErrorAlreadyHasCard:
        t?.exchangeSendErrorAlreadyHasCard ??
        (lang === 'en'
          ? 'One of the participants already has this artist card.'
          : 'У одного из участников уже есть карточка этого артиста.'),
      sendErrorGift:
        t?.exchangeSendErrorGift ??
        (lang === 'en'
          ? 'Gifted cards cannot be exchanged.'
          : 'Подаренные карточки нельзя обменивать.'),
      sendErrorRequestedCardMissing:
        t?.exchangeSendErrorRequestedCardMissing ??
        (lang === 'en'
          ? 'The recipient no longer has this card in their collection.'
          : 'У получателя больше нет этой карточки в коллекции.'),
      sendErrorOfferedCardMissing:
        t?.exchangeSendErrorOfferedCardMissing ??
        (lang === 'en'
          ? 'This card is no longer in your collection.'
          : 'Этой карточки больше нет в вашей коллекции.'),
      sendErrorBusy:
        t?.exchangeSendErrorBusy ??
        (lang === 'en'
          ? 'The service is busy. Wait a moment and try again.'
          : 'Сервис занят. Подождите немного и попробуйте ещё раз.'),
      sendErrorUnavailable:
        t?.exchangeSendErrorUnavailable ??
        (lang === 'en'
          ? 'Exchanges are temporarily unavailable. Try again later.'
          : 'Обмен временно недоступен. Попробуйте позже.'),
      successTitle:
        t?.exchangeSuccessTitle ?? (lang === 'en' ? 'Offer sent' : 'Предложение отправлено'),
      successBody:
        t?.exchangeSuccessBody ??
        (lang === 'en'
          ? 'You offered “{offered}” in exchange for “{requested}” to {name}.'
          : 'Вы предложили карточку «{offered}» в обмен на «{requested}» пользователю {name}.'),
    }),
    [lang, t]
  );

  const renderCollectionArtistCard = useCallback(
    (artist: MyArchiveArtist) => {
      const actionBusy = Boolean(removingId) || bulkLoading || Boolean(activatingId);
      const isSelected = selectedIds.has(artist.artistUserId);
      const activateRowDisabled =
        Boolean(activatingId) ||
        bulkLoading ||
        Boolean(removingId) ||
        !hasPremiumAccess ||
        slotsRemaining <= 0;
      const inactiveReactivateLayout = isInactiveRecoveryMode && !artist.isActive;

      return (
        <CollectionArtistCard
          key={artist.id}
          artist={artist}
          lang={lang}
          hasPremiumAccess={hasPremiumAccess}
          autorenewCollectionHold={autorenewCollectionHold}
          billing={premium.billing}
          autoRenewPendingLabel={autoRenewPendingLabel}
          removeLabel={removeLabel}
          removeSubscriptionTooltip={removeSubscriptionTooltip}
          removeLockedPeriodHint={removeLockedPeriodHint}
          artistLockCardTooltip={artistLockCardTooltip}
          heldByPendingExchange={pendingExchangeHeldArtistUserIds.has(artist.artistUserId)}
          removeExchangeHoldHint={removeExchangeHoldHint}
          menuCopy={cardMenuCopy}
          actionBusy={actionBusy}
          isSelectMode={isSelectMode}
          isBulkSelectable={inactiveReactivateLayout ? false : isArtistBulkSelectable(artist)}
          inactiveRecoveryMode={inactiveReactivateLayout}
          inactiveReactivateLayout={inactiveReactivateLayout}
          reactivateLabel={activateArtistLabel}
          activateLoading={activatingId === artist.artistUserId}
          isSelected={isSelected}
          onToggleSelect={() => toggleSelected(artist.artistUserId)}
          onRemoveRequest={requestArtistRemove}
          onGiftRequest={(entry) => {
            if (entry.isGift) return;
            setOpenMenuArtistId(null);
            setGiftArtist(entry);
          }}
          onExchangeRequest={(entry) => {
            if (entry.isGift) return;
            setOpenMenuArtistId(null);
            if (exchanges.pendingOfferedArtistUserIds.includes(entry.artistUserId)) {
              setExchangesOpen(true);
              showErrorAlert(exchangeFlowCopy.sendErrorAlreadyOffered);
              return;
            }
            setExchangeArtist(entry);
          }}
          onActivate={(entry) => void handleActivateArtist(entry)}
          onTimeLockExpired={() =>
            void loadArchive({
              silent: true,
              traceSource: 'time-lock-expired',
            })
          }
          activateDisabled={activateRowDisabled}
          activateDisabledTooltip={activateCardDisabledTooltip}
          menuOpen={openMenuArtistId === artist.artistUserId}
          onMenuOpenChange={(open) => setOpenMenuArtistId(open ? artist.artistUserId : null)}
        />
      );
    },
    [
      activateArtistLabel,
      activateCardDisabledTooltip,
      activatingId,
      artistLockCardTooltip,
      autorenewCollectionHold,
      autoRenewPendingLabel,
      bulkLoading,
      cardMenuCopy,
      exchangeFlowCopy.sendErrorAlreadyOffered,
      exchanges.pendingOfferedArtistUserIds,
      handleActivateArtist,
      hasPremiumAccess,
      isArtistBulkSelectable,
      isInactiveRecoveryMode,
      isSelectMode,
      lang,
      loadArchive,
      openMenuArtistId,
      pendingExchangeHeldArtistUserIds,
      premium.billing,
      removingId,
      removeExchangeHoldHint,
      removeLabel,
      removeLockedPeriodHint,
      removeSubscriptionTooltip,
      requestArtistRemove,
      selectedIds,
      showErrorAlert,
      slotsRemaining,
      toggleSelected,
    ]
  );

  const showActiveCollectionSection = activeCollectionArtists.length > 0 || slotsRemaining > 0;
  const showActiveCollectionSectionTitle = activeCollectionArtists.length > 0;
  const showInactiveCollectionSection = inactiveCollectionArtists.length > 0;

  const exchangesPanelCopy = useMemo<CollectionExchangesPanelCopy>(
    () => ({
      title: t?.exchangesTitle ?? (lang === 'en' ? 'Exchanges' : 'Обмены'),
      backToCollection:
        t?.giftBackToCollection ?? (lang === 'en' ? 'Back to collection' : 'Вернуться в коллекцию'),
      incoming: t?.exchangesIncoming ?? (lang === 'en' ? 'Incoming' : 'Входящие'),
      outgoing: t?.exchangesOutgoing ?? (lang === 'en' ? 'Outgoing' : 'Исходящие'),
      offerTitle:
        t?.exchangesOfferTitle ?? (lang === 'en' ? 'Exchange offer' : 'Предложение обмена'),
      fromUser: t?.exchangesFromUser ?? (lang === 'en' ? 'From {name}' : 'От {name}'),
      toUser: t?.exchangesToUser ?? (lang === 'en' ? 'To {name}' : 'Для {name}'),
      accept: t?.exchangesAccept ?? (lang === 'en' ? 'Accept' : 'Принять'),
      decline: t?.exchangesDecline ?? (lang === 'en' ? 'Decline' : 'Отклонить'),
      view: t?.exchangesView ?? (lang === 'en' ? 'View' : 'Посмотреть'),
      completed: t?.exchangesCompleted ?? (lang === 'en' ? 'Exchange completed' : 'Обмен завершён'),
      declined: t?.exchangesDeclined ?? (lang === 'en' ? 'Declined' : 'Отклонено'),
      expired: t?.exchangesExpired ?? (lang === 'en' ? 'Expired' : 'Истекло'),
      pending:
        t?.exchangesPending ?? (lang === 'en' ? 'Waiting for a response' : 'Ожидание ответа'),
      validForDays:
        t?.exchangeValidForDays ??
        (lang === 'en' ? 'Valid for {days} more {dayWord}' : 'Действует ещё {days} {dayWord}'),
      validUntil: t?.exchangeValidUntil ?? (lang === 'en' ? 'until {date}' : 'до {date}'),
      emptyIncomingTitle:
        t?.exchangesEmptyIncomingTitle ??
        (lang === 'en' ? 'No incoming offers' : 'Нет входящих предложений'),
      emptyIncomingDescription:
        t?.exchangesEmptyIncomingDescription ??
        (lang === 'en'
          ? 'Incoming exchange offers will appear here.'
          : 'Входящие предложения обмена появятся здесь.'),
      emptyOutgoingTitle:
        t?.exchangesEmptyOutgoingTitle ??
        (lang === 'en' ? 'No outgoing offers' : 'Нет исходящих предложений'),
      emptyOutgoingDescription:
        t?.exchangesEmptyOutgoingDescription ??
        (lang === 'en'
          ? 'Offers you send will appear here until they are answered or expire.'
          : 'Отправленные предложения появятся здесь, пока на них не ответят или не истечёт срок.'),
      loadErrorTitle:
        t?.exchangesLoadErrorTitle ??
        (lang === 'en' ? 'Could not load exchanges' : 'Не удалось загрузить обмены'),
      loadErrorDescription:
        t?.exchangesLoadErrorDescription ?? (lang === 'en' ? 'Try again.' : 'Попробуйте ещё раз.'),
      actionError:
        t?.exchangesActionError ??
        (lang === 'en'
          ? 'Could not update the offer. Try again.'
          : 'Не удалось обновить предложение. Попробуйте ещё раз.'),
      expiredError:
        t?.exchangesExpiredError ??
        (lang === 'en' ? 'This offer has expired.' : 'Срок действия предложения истёк.'),
    }),
    [lang, t]
  );

  const selectedCount = selectedIds.size;
  const selectedInactiveCount =
    data?.artists.filter((a) => selectedIds.has(a.artistUserId) && !a.isActive).length ?? 0;
  const activateCount = Math.min(selectedInactiveCount, slotsRemaining);
  const activateDisabled =
    bulkLoading || activateCount === 0 || selectedInactiveCount === 0 || !hasPremiumAccess;
  const removeSelectedDisabled =
    bulkLoading ||
    selectedCount === 0 ||
    !data?.artists.some(
      (a) =>
        selectedIds.has(a.artistUserId) &&
        canRemoveArtist(a, hasPremiumAccess, premium.billing, pendingExchangeHeldArtistUserIds)
    );

  const isCollectionEmpty = (data?.artists.length ?? 0) === 0;
  const showFullTabEmptyState = Boolean(data && !loading && !loadError && isCollectionEmpty);
  const hasPendingExchanges = exchanges.incoming.length > 0 || exchanges.outgoing.length > 0;
  const showExchangesEntry = !isCollectionEmpty || hasPendingExchanges;
  const exchangesEntryDisabled = slotsUsed < 1;
  const exchangesRequireActiveArtistTooltip =
    t?.exchangesRequireActiveArtistTooltip ??
    (lang === 'en'
      ? 'Activate at least one artist on your new plan first.'
      : 'Сначала активируйте хотя бы одного артиста в рамках нового тарифа.');
  const shouldBlockShell = !hasLoadedOnce || loading || (!data && !loadError);

  const errorAlertModal = alertModal ? (
    <AlertModal
      isOpen
      title={alertModalTitle}
      message={alertModal.message}
      variant="error"
      closeLabel={alertModalCloseLabel}
      onClose={() => setAlertModal(null)}
    />
  ) : null;

  const removeConfirmModal = removeConfirmArtist ? (
    <AlertModal
      isOpen
      title={removeConfirmTitle}
      message={removeConfirmMessage.replace('{name}', removeConfirmArtist.name)}
      variant="warning"
      buttonText={removeConfirmAction}
      closeLabel={alertModalCloseLabel}
      secondaryButton={{
        text: removeConfirmCancel,
        onClick: () => setRemoveConfirmArtist(null),
      }}
      onClose={() => setRemoveConfirmArtist(null)}
      onAction={() => {
        const artist = removeConfirmArtist;
        setRemoveConfirmArtist(null);
        void handleRemove(artist);
      }}
    />
  ) : null;

  if (shouldBlockShell) {
    return (
      <>
        {errorAlertModal}
        {removeConfirmModal}
      </>
    );
  }

  if (showFullTabEmptyState) {
    return (
      <>
        <section className="collection__tab collection__tab--empty">
          {showExchangesEntry ? (
            <CollectionExchangesEntry
              label={exchangesPanelCopy.title}
              count={exchanges.incomingCount}
              disabled={exchangesEntryDisabled}
              disabledTooltip={
                exchangesEntryDisabled ? exchangesRequireActiveArtistTooltip : undefined
              }
              onOpen={() => {
                setExchangesOpen(true);
                void loadExchanges({ silent: exchangesHasLoadedOnce });
              }}
            />
          ) : null}
          {exchangesOpen ? (
            <CollectionExchangesPanel
              lang={lang}
              copy={exchangesPanelCopy}
              data={exchanges}
              loading={exchangesLoading && !exchangesHasLoadedOnce}
              error={exchangesError}
              onExit={() => setExchangesOpen(false)}
              onChanged={() => {
                void loadExchanges({ silent: true });
                void loadArchive({ silent: true, traceSource: 'exchange-changed' });
              }}
            />
          ) : (
            <CollectionEmptyState ui={ui} embedded={showExchangesEntry} />
          )}
        </section>
        {errorAlertModal}
        {removeConfirmModal}
      </>
    );
  }

  if (exchangeArtist) {
    return (
      <>
        <section className="collection__tab collection__tab--gift">
          <div className="user-dashboard__section">
            <div className="user-dashboard__albums-list">
              <CollectionExchangeFlow
                artist={exchangeArtist}
                lang={lang}
                copy={exchangeFlowCopy}
                onExit={() => setExchangeArtist(null)}
                onSent={() => void loadExchanges({ silent: true })}
              />
            </div>
          </div>
        </section>
        {errorAlertModal}
        {removeConfirmModal}
      </>
    );
  }

  if (exchangesOpen) {
    return (
      <>
        <section className="collection__tab collection__tab--gift">
          <div className="user-dashboard__section">
            <div className="user-dashboard__albums-list">
              <CollectionExchangesPanel
                lang={lang}
                copy={exchangesPanelCopy}
                data={exchanges}
                loading={exchangesLoading && !exchangesHasLoadedOnce}
                error={exchangesError}
                onExit={() => setExchangesOpen(false)}
                onChanged={() => {
                  void loadExchanges({ silent: true });
                  void loadArchive({ silent: true, traceSource: 'exchange-changed' });
                }}
              />
            </div>
          </div>
        </section>
        {errorAlertModal}
        {removeConfirmModal}
      </>
    );
  }

  if (giftArtist) {
    return (
      <>
        <section className="collection__tab collection__tab--gift">
          <div className="user-dashboard__section">
            <div className="user-dashboard__albums-list">
              <CollectionGiftFlow
                artist={giftArtist}
                lang={lang}
                copy={giftCopy}
                onExit={() => setGiftArtist(null)}
              />
            </div>
          </div>
        </section>
        {errorAlertModal}
        {removeConfirmModal}
      </>
    );
  }

  return (
    <>
      <section className="collection__tab">
        <div className="user-dashboard__section">
          <div className="user-dashboard__albums-list">
            {expiredBanner}
            <div className="collection-billing collection__slots-wrap">
              <div className="collection__summary-row">
                <CollectionSlotsIndicator
                  slotsUsed={slotsUsed}
                  slotsLimit={slotsLimit}
                  isOverPlanLimit={isOverPlanLimit}
                  showInactiveAfterPlanChangeHint={isInactiveRecoveryMode}
                  copy={slotsIndicatorCopy}
                />
                <CollectionExchangesEntry
                  label={exchangesPanelCopy.title}
                  count={exchanges.incomingCount}
                  disabled={exchangesEntryDisabled}
                  disabledTooltip={
                    exchangesEntryDisabled ? exchangesRequireActiveArtistTooltip : undefined
                  }
                  onOpen={() => {
                    setExchangesOpen(true);
                    void loadExchanges({ silent: exchangesHasLoadedOnce });
                  }}
                />
              </div>
            </div>

            {data ? (
              <div
                className={clsx(
                  'collection__list-card',
                  isSelectMode && 'collection__list-card--select-mode'
                )}
              >
                {showOverageManageToolbar ? (
                  <div className="collection__inactive-toolbar collection__inactive-toolbar--actions-only">
                    <div className="collection__inactive-toolbar-actions">
                      <DashboardButton variant="outline" onClick={toggleSelectMode}>
                        {isSelectMode ? cancelSelectLabel : selectModeLabel}
                      </DashboardButton>
                    </div>
                  </div>
                ) : null}

                <div
                  className={clsx(
                    'collection__inactive-recovery-panel',
                    showInactiveRecoveryCount && 'collection__inactive-recovery-panel--labeled'
                  )}
                >
                  {showInactiveRecoveryCount ? (
                    <div className="collection__inactive-recovery-meta">
                      <span className="collection__inactive-toolbar-count">
                        {inactiveArtistsLabel.replace('{count}', String(inactiveCount))}
                      </span>
                    </div>
                  ) : null}

                  {showActiveCollectionSection ? (
                    <section
                      className="collection__artist-group"
                      aria-label={activeArtistsSectionTitle}
                    >
                      {showActiveCollectionSectionTitle ? (
                        <h3 className="collection__artist-group-title">
                          {activeArtistsSectionTitle}
                        </h3>
                      ) : null}
                      <div className="collection__gallery">
                        {activeCollectionArtists.map(renderCollectionArtistCard)}
                        {slotsRemaining > 0 ? (
                          <CollectionArtistSlotPlaceholder
                            label={addArtistSlotLabel}
                            ariaLabel={addArtistSlotAria}
                          />
                        ) : null}
                      </div>
                    </section>
                  ) : null}

                  {showInactiveCollectionSection ? (
                    <section
                      className="collection__artist-group"
                      aria-label={inactiveArtistsSectionTitle}
                    >
                      <h3 className="collection__artist-group-title">
                        {inactiveArtistsSectionTitle}
                      </h3>
                      <div className="collection__gallery">
                        {inactiveCollectionArtists.map(renderCollectionArtistCard)}
                      </div>
                    </section>
                  ) : null}
                </div>

                {isSelectMode && isOverageSelectMode ? (
                  <footer className="collection__action-bar">
                    <div className="collection__action-bar-meta">
                      <p className="collection__action-bar-count">
                        {selectedCountLabel.replace('{count}', String(selectedCount))}
                      </p>
                    </div>
                    <div className="collection__action-bar-buttons">
                      <DashboardButton
                        variant="outline"
                        destructive
                        disabled={removeSelectedDisabled}
                        onClick={() => void handleBulkRemove()}
                      >
                        {removeSelectedLabel}
                      </DashboardButton>
                      <CollectionActionBarActivateButton
                        label={activateSelectedTemplate.replace('{count}', String(activateCount))}
                        disabled={activateDisabled}
                        showSubscriptionTooltip={!hasPremiumAccess}
                        subscriptionTooltip={activateRequiresSubscriptionTooltip}
                        onClick={() => void handleActivateSelected()}
                      />
                    </div>
                  </footer>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>
      {errorAlertModal}
      {removeConfirmModal}
    </>
  );
}
