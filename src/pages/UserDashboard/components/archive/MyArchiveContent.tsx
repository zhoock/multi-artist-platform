import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';

import { useLang } from '@app/providers/lang';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { EMPTY_BILLING_SNAPSHOT, type BillingSnapshot } from '@shared/api/billing';
import { resolveCollectionBillingScreen } from '@features/premiumSubscription';
import { useArchiveAccessModal } from '@shared/lib/archiveAccessModal';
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
import { normalizeCollectionArchive } from '@shared/lib/archive/collectionLock';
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
import { CollectionArtistCard } from './CollectionArtistCard';
import {
  canTriggerCollectionArtistRemove,
  isCollectionArtistRemoveMenuDisabled,
  resolveCollectionArtistRemoveButtonMode,
} from '@shared/lib/archive/collectionArtistRemoveMode';
import { CollectionArtistSlotPlaceholder } from './CollectionArtistSlotPlaceholder';
import { CollectionEmptyState } from './CollectionEmptyState';
import { CollectionGiftFlow, type CollectionGiftFlowCopy } from './CollectionGiftFlow';
import { CollectionSlotsIndicator } from './CollectionSlotsIndicator';
import './CollectionBillingSummary.scss';
import './MyArchiveContent.scss';

type RemovalToastKind = 'single' | 'bulk' | 'cleared';

function canRemoveArtist(
  artist: MyArchiveArtist,
  hasPremiumAccess: boolean,
  billing?: BillingSnapshot
): boolean {
  const mode = resolveCollectionArtistRemoveButtonMode({
    artist,
    hasPremiumAccess,
    billing,
    now: new Date(),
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
  const { open: openSupportModal } = useArchiveAccessModal();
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
      if (kind === 'cleared') {
        message = t?.collectionClearedToast ?? 'Collection cleared';
      } else if (kind === 'single') {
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
        const next = normalizeCollectionArchive(await getMyArchive());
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
        if (!silent) {
          setLoading(false);
        }
        setHasLoadedOnce(true);
      }
    },
    [applyArchiveSnapshot, publishArchiveEntitlementIfChanged, showErrorAlert]
  );

  useEffect(() => {
    if (!active) return;
    void loadArchive();
  }, [active, loadArchive]);

  useEffect(() => {
    if (!onMountPinChange) return;
    onMountPinChange(bulkLoading || Boolean(removingId) || Boolean(activatingId));
  }, [bulkLoading, removingId, activatingId, onMountPinChange]);

  useLayoutEffect(() => {
    if (hasLoadedOnce && !loading) {
      onContentReadyRef.current?.();
    }
  }, [hasLoadedOnce, loading]);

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
  const hasPremiumAccess = premium.billing.hasPremiumAccess;
  const billingEvaluationNow = useMemo(() => resolveBillingEvaluationNow(billingNow), [billingNow]);
  const autorenewCollectionHold = useMemo(
    () => isAutoRenewCollectionRemoveHold(premium.billing, billingEvaluationNow),
    [billingEvaluationNow, premium.billing]
  );
  const autoRenewPendingLabel = RENEWAL_COUNTDOWN_OVERDUE_IN_PROGRESS[lang];
  const slotsRemaining = Math.max(0, slotsLimit - slotsUsed);

  const slotsIndicatorCopy = useMemo(
    () => ({
      sectionLabel: t?.billingCollectionUsageSection ?? 'Использование коллекции',
      usageCount: t?.billingCollectionUsageCount ?? '{used} из {limit}',
      activeSlotsLabel: t?.activeSlotsLabel ?? 'артистов в коллекции',
    }),
    [t?.activeSlotsLabel, t?.billingCollectionUsageCount, t?.billingCollectionUsageSection]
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
          onAction={() => openSupportModal()}
        />
      </div>
    );
  }, [expiredBannerCopy, openSupportModal, showExpiredChoosePlanBanner]);

  const exitSelectMode = useCallback(() => {
    setIsSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  useEffect(() => {
    if (inactiveCount === 0 && isSelectMode) {
      exitSelectMode();
    }
  }, [inactiveCount, isSelectMode, exitSelectMode]);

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
      if (!artist || artist.isActive) return;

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
    [data?.artists]
  );

  const removeArtistsList = useCallback(
    async (toRemove: MyArchiveArtist[], removalToast?: 'bulk' | 'cleared') => {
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
        if (removalToast === 'cleared') {
          showRemovalToast('cleared');
        } else if (removalToast === 'bulk') {
          showRemovalToast(toRemove.length === 1 ? 'single' : 'bulk', toRemove.length);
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
    if (removingId || bulkLoading || !canRemoveArtist(artist, hasPremiumAccess, premium.billing)) {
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
        canRemoveArtist(artist, hasPremiumAccess, premium.billing)
    );
    await removeArtistsList(toRemove, 'bulk');
  };

  const handleClearInactiveCollection = async () => {
    if (!data || bulkLoading || removingId) return;

    const toRemove = data.artists.filter(
      (artist) => !artist.isActive && canRemoveArtist(artist, hasPremiumAccess, premium.billing)
    );
    await removeArtistsList(toRemove, 'cleared');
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
      const mode = resolveCollectionArtistRemoveButtonMode({
        artist,
        hasPremiumAccess,
        billing: premium.billing,
        now,
      });
      if (isCollectionArtistRemoveMenuDisabled({ artist, mode, now })) {
        return;
      }
      setRemoveConfirmArtist(artist);
    },
    [autorenewCollectionHold, billingEvaluationNow, hasPremiumAccess, premium.billing]
  );

  const removeLabel = t?.remove ?? 'Remove';
  const removeLockedPeriodHint =
    t?.removeLockedPeriodHint ??
    'This artist is locked until the end of your current paid subscription period. Active support is required to remove active artists.';
  const artistLockCardTooltip =
    t?.artistLockCardTooltip ??
    'You can remove this artist from your collection only after the paid subscription period ends.';
  const removeSubscriptionTooltip =
    t?.removeSubscriptionTooltip ?? 'Active support is required to remove active artists.';
  const selectModeLabel = t?.selectMode ?? 'Select';
  const cancelSelectLabel = t?.cancelSelect ?? 'Done';
  const selectedCountLabel = t?.selectedCount ?? '{count} selected';
  const removeSelectedLabel = t?.removeSelected ?? 'Remove from collection';
  const activateSelectedTemplate = t?.activateSelected ?? 'Activate ({count})';
  const activateArtistLabel = t?.activateArtist ?? 'Activate';
  const activateLimitTemplate = t?.activateLimitError ?? 'You can activate up to {count} artists.';
  const selectHintTemplate = t?.selectActivateHint ?? 'You can select up to {count} artists';
  const inactiveArtistsLabel = t?.inactiveArtistsCount ?? '{count} inactive artists';
  const clearCollectionLabel = t?.clearCollection ?? 'Clear collection';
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

  const cardMenuCopy = useMemo(
    () => ({
      gift: t?.cardMenuGift ?? (lang === 'en' ? 'Gift card' : 'Подарить карточку'),
      exchange: t?.cardMenuExchange ?? (lang === 'en' ? 'Exchange card' : 'Обменять карточку'),
      remove: t?.cardMenuRemove ?? removeConfirmAction,
      moreActions:
        t?.cardMoreActions ?? (lang === 'en' ? 'Artist actions' : 'Действия с карточкой'),
      activate: activateArtistLabel,
      activateDisabledSuffix: activateLimitTemplate.replace('{count}', String(slotsRemaining)),
      giftBadge: t?.cardGiftBadge ?? (lang === 'en' ? 'Gift' : 'Подарок'),
    }),
    [
      activateArtistLabel,
      activateLimitTemplate,
      lang,
      removeConfirmAction,
      slotsRemaining,
      t?.cardMenuExchange,
      t?.cardMenuGift,
      t?.cardGiftBadge,
      t?.cardMenuRemove,
      t?.cardMoreActions,
    ]
  );

  const giftCopy = useMemo<CollectionGiftFlowCopy>(
    () => ({
      title: t?.giftTitle ?? (lang === 'en' ? 'Gift card' : 'Подарить карточку'),
      searchSubtitle:
        t?.giftSearchSubtitle ??
        (lang === 'en'
          ? 'Find the user you want to gift the “{artist}” card to.'
          : 'Найдите пользователя, которому хотите подарить карточку «{artist}».'),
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
      searchIdleTitle:
        t?.giftSearchIdleTitle ?? (lang === 'en' ? 'Find a user' : 'Найдите пользователя'),
      searchIdleDescription:
        t?.giftSearchIdleDescription ??
        (lang === 'en'
          ? 'Enter a user name or nickname. Only users with an active subscription are shown.'
          : 'Введите имя или ник пользователя. Показываются только пользователи с активной подпиской.'),
      searchNoResultsTitle:
        t?.giftSearchNoResultsTitle ??
        (lang === 'en' ? 'No users found' : 'Пользователи не найдены'),
      searchNoResultsDescription:
        t?.giftSearchNoResultsDescription ??
        (lang === 'en'
          ? 'Try another name or nickname. Only users with an active subscription are shown.'
          : 'Попробуйте другое имя или ник. Показываются только пользователи с активной подпиской.'),
      continue: t?.giftContinue ?? (lang === 'en' ? 'Continue' : 'Продолжить'),
      back: t?.giftBack ?? (lang === 'en' ? 'Back' : 'Назад'),
      confirmSubtitle:
        t?.giftConfirmSubtitle ??
        (lang === 'en'
          ? 'Review the details and send the gift.'
          : 'Проверьте данные и отправьте подарок.'),
      recipientLabel: t?.giftRecipientLabel ?? (lang === 'en' ? 'Recipient' : 'Получатель'),
      artistLabel: t?.giftArtistLabel ?? (lang === 'en' ? 'Artist' : 'Артист'),
      confirmNote:
        t?.giftConfirmNote ??
        (lang === 'en'
          ? 'The card will stay in your collection and will also appear for the recipient.'
          : 'Карточка останется в вашей коллекции и также появится у получателя.'),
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
        selectedIds.has(a.artistUserId) && canRemoveArtist(a, hasPremiumAccess, premium.billing)
    );

  const isCollectionEmpty = (data?.artists.length ?? 0) === 0;
  const showFullTabEmptyState = Boolean(data && !loading && !loadError && isCollectionEmpty);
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
          <CollectionEmptyState ui={ui} embedded />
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
      <section className={clsx('collection__tab', isSelectMode && 'collection__tab--select-mode')}>
        <div className="user-dashboard__section">
          <div className="user-dashboard__albums-list">
            {expiredBanner}
            <div className="collection-billing collection__slots-wrap">
              <CollectionSlotsIndicator
                slotsUsed={slotsUsed}
                slotsLimit={slotsLimit}
                copy={slotsIndicatorCopy}
              />
            </div>

            {data ? (
              <div className="collection__list-card">
                {inactiveCount > 0 ? (
                  <div className="collection__inactive-toolbar">
                    <span className="collection__inactive-toolbar-count">
                      {inactiveArtistsLabel.replace('{count}', String(inactiveCount))}
                    </span>
                    <div className="collection__inactive-toolbar-actions">
                      <DashboardButton
                        variant="outline"
                        destructive
                        disabled={Boolean(removingId) || bulkLoading}
                        onClick={() => void handleClearInactiveCollection()}
                      >
                        {clearCollectionLabel}
                      </DashboardButton>
                      <DashboardButton variant="outline" onClick={toggleSelectMode}>
                        {isSelectMode ? cancelSelectLabel : selectModeLabel}
                      </DashboardButton>
                    </div>
                  </div>
                ) : null}

                <div className="collection__gallery">
                  {(data?.artists ?? []).map((artist) => {
                    const actionBusy = Boolean(removingId) || bulkLoading || Boolean(activatingId);
                    const isSelected = selectedIds.has(artist.artistUserId);
                    const activateRowDisabled =
                      Boolean(activatingId) ||
                      bulkLoading ||
                      Boolean(removingId) ||
                      !hasPremiumAccess ||
                      slotsRemaining <= 0;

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
                        menuCopy={cardMenuCopy}
                        actionBusy={actionBusy}
                        isSelectMode={isSelectMode}
                        isSelected={isSelected}
                        onToggleSelect={() => toggleSelected(artist.artistUserId)}
                        onRemoveRequest={requestArtistRemove}
                        onGiftRequest={(entry) => {
                          if (entry.isGift) return;
                          setOpenMenuArtistId(null);
                          setGiftArtist(entry);
                        }}
                        onActivate={(entry) => void handleActivateArtist(entry)}
                        onTimeLockExpired={() =>
                          void loadArchive({
                            silent: true,
                            traceSource: 'time-lock-expired',
                          })
                        }
                        activateDisabled={activateRowDisabled}
                        menuOpen={openMenuArtistId === artist.artistUserId}
                        onMenuOpenChange={(open) =>
                          setOpenMenuArtistId(open ? artist.artistUserId : null)
                        }
                      />
                    );
                  })}
                  {slotsRemaining > 0 ? (
                    <CollectionArtistSlotPlaceholder
                      label={addArtistSlotLabel}
                      ariaLabel={addArtistSlotAria}
                    />
                  ) : null}
                </div>

                {isSelectMode ? (
                  <footer className="collection__action-bar">
                    <div className="collection__action-bar-meta">
                      <p className="collection__action-bar-count">
                        {selectedCountLabel.replace('{count}', String(selectedCount))}
                      </p>
                      {slotsRemaining > 0 ? (
                        <p className="collection__action-bar-hint">
                          {selectHintTemplate.replace('{count}', String(slotsRemaining))}
                        </p>
                      ) : null}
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
                      <DashboardButton
                        variant="primary"
                        disabled={activateDisabled}
                        onClick={() => void handleActivateSelected()}
                      >
                        {activateSelectedTemplate.replace('{count}', String(activateCount))}
                      </DashboardButton>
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
