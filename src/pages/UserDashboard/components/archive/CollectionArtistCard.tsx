import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type ReactNode,
} from 'react';
import clsx from 'clsx';
import {
  ArrowLeftRight,
  Check,
  CheckSquare,
  Gift,
  Lock as LockIcon,
  MoreHorizontal,
  Square,
  UserRoundPlus,
  Trash2,
} from 'lucide-react';

import { Universe3dArtistCardView } from '@/components/view/Universe3dArtistCardView';
import {
  resolveArtistGenreClusterColor,
  universeClusterColorToCss,
} from '@/components/view/universe3dClusterColors';
import type { MyArchiveArtist } from '@shared/api/archive';
import {
  formatCollectionArtistReplaceInLabel,
  isCollectionArtistActive,
  isCollectionArtistTimeLocked,
  isCollectionGiftArtist,
} from '@shared/lib/archive/collectionLock';
import {
  isCollectionArtistPremiumPerkDisabled,
  isCollectionArtistRemoveMenuDisabled,
  resolveCollectionArtistRemoveButtonMode,
} from '@shared/lib/archive/collectionArtistRemoveMode';
import { traceCollectionRemove } from '@shared/lib/archive/collectionArtistRemoveTrace';
import { useOpenUniverseArtistFocus } from '@/features/universe/lib/useOpenUniverseArtistFocus';
import { buildArtistPagePath } from '@shared/lib/seo/publicPagePaths';
import { useOpenUniverseGenreCluster } from '@/features/universe/lib/useOpenUniverseGenreCluster';
import {
  registerRenewalCountdownTarget,
  syncRenewalCountdownClockNow,
  unregisterRenewalCountdownTarget,
} from '@shared/lib/subscription/renewalCountdownClock';
import { useRenewalCountdownClock } from '@shared/lib/subscription/useRenewalCountdown';
import type { AutoRenewCollectionHoldBilling } from '@shared/lib/subscription/autoRenewCollectionHold';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import {
  DASHBOARD_ACCESS_MENU_WIDTH,
  DashboardAccessMenuPortal,
  resolveDashboardAccessMenuPortalFromElement,
  useDashboardAccessMenu,
} from '../../lib/useDashboardAccessMenu';
import { useCollectionActionTooltip } from './useCollectionActionTooltip';

function useArtistLockClock(lockedUntil: string | null | undefined, trackExpiry: boolean) {
  const now = useRenewalCountdownClock();

  useEffect(() => {
    if (!trackExpiry || !lockedUntil?.trim()) return undefined;
    const id = registerRenewalCountdownTarget(lockedUntil);
    return () => unregisterRenewalCountdownTarget(id);
  }, [lockedUntil, trackExpiry]);

  useEffect(() => {
    if (!trackExpiry) return undefined;

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      syncRenewalCountdownClockNow();
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
    };
  }, [trackExpiry]);

  return now;
}

type MenuCopy = {
  gift: string;
  exchange: string;
  remove: string;
  moreActions: string;
  giftBadge: string;
  giftBadgeInfoTooltip: string;
};

export type CollectionArtistCardProps = {
  artist: MyArchiveArtist;
  lang: 'en' | 'ru';
  hasPremiumAccess: boolean;
  autorenewCollectionHold: boolean;
  billing?: AutoRenewCollectionHoldBilling;
  autoRenewPendingLabel?: string;
  removeLabel: string;
  removeSubscriptionTooltip: string;
  removeLockedPeriodHint: string;
  /** Tooltip on the lock icon while `lockedUntil` applies (defaults to collection copy). */
  artistLockCardTooltip?: string;
  heldByPendingExchange?: boolean;
  removeExchangeHoldHint?: string;
  menuCopy: MenuCopy;
  actionBusy: boolean;
  isSelectMode: boolean;
  /** Bulk select target in collection management (inactive rebuild or over-limit removal). */
  isBulkSelectable?: boolean;
  isSelected: boolean;
  onToggleSelect?: () => void;
  onRemoveRequest: (artist: MyArchiveArtist) => void;
  onGiftRequest?: (artist: MyArchiveArtist) => void;
  onExchangeRequest?: (artist: MyArchiveArtist) => void;
  onActivate?: (artist: MyArchiveArtist) => void;
  onTimeLockExpired?: () => void;
  activateDisabled: boolean;
  activateDisabledTooltip?: string | null;
  /** Post–plan-change recovery on this inactive card: reactivate UI only (no ⋯ menu). */
  inactiveRecoveryMode?: boolean;
  /** Inactive card in recovery: centered activate control only. */
  inactiveReactivateLayout?: boolean;
  reactivateLabel: string;
  activateLoading?: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  /** Exchange pick step: collection card as a selectable tile (no menus or navigation). */
  exchangeCardPick?: boolean;
  /** Exchange summary: static card preview without actions. */
  exchangeCardPreview?: boolean;
  /** Exchange recipient row: scaled-down static preview (same card, compact layout). */
  exchangeCardPreviewCompact?: boolean;
  /** Exchange preview: link to artist hub in a new tab (`buildArtistPagePath`). */
  exchangeCardPreviewOpenArtistPageInNewTab?: boolean;
};

export function CollectionArtistCard({
  artist,
  lang,
  hasPremiumAccess,
  autorenewCollectionHold,
  billing,
  autoRenewPendingLabel,
  removeLabel,
  removeSubscriptionTooltip,
  removeLockedPeriodHint,
  artistLockCardTooltip = 'You can remove this artist from your collection only after the paid subscription period ends.',
  heldByPendingExchange = false,
  removeExchangeHoldHint = 'This card is reserved by an active exchange offer.',
  menuCopy,
  actionBusy,
  isSelectMode,
  isBulkSelectable = false,
  isSelected,
  onToggleSelect,
  onRemoveRequest,
  onGiftRequest,
  onExchangeRequest,
  onActivate,
  onTimeLockExpired,
  activateDisabled,
  activateDisabledTooltip = null,
  inactiveRecoveryMode = false,
  inactiveReactivateLayout = false,
  reactivateLabel,
  activateLoading = false,
  menuOpen,
  onMenuOpenChange,
  exchangeCardPick = false,
  exchangeCardPreview = false,
  exchangeCardPreviewCompact = false,
  exchangeCardPreviewOpenArtistPageInNewTab = false,
}: CollectionArtistCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const isActive = isCollectionArtistActive(artist);
  const shouldSyncLockClock = isActive && Boolean(artist.lockedUntil?.trim());
  const lockNow = useArtistLockClock(artist.lockedUntil, shouldSyncLockClock);

  const timeLocked = isActive && isCollectionArtistTimeLocked(artist, lockNow);
  const isGift = isCollectionGiftArtist(artist);
  const premiumPerksDisabled = isCollectionArtistPremiumPerkDisabled(hasPremiumAccess) || isGift;
  const inactiveOwnedCard = !isActive && !isGift;
  const transferMenuDisabled = premiumPerksDisabled;
  const transferMenuDisabledTooltip = premiumPerksDisabled ? removeSubscriptionTooltip : undefined;

  const mode = resolveCollectionArtistRemoveButtonMode({
    artist,
    hasPremiumAccess,
    billing,
    now: lockNow,
    heldByPendingExchange,
  });
  const exchangeHoldBlocksRemove = mode === 'exchange-hold';

  const lastModeRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (lastModeRef.current === mode) return;
    lastModeRef.current = mode;
    traceCollectionRemove({
      source: 'CollectionArtistCard.render',
      artistUserId: artist.artistUserId,
      billingStatus: billing?.status,
      hasPremiumAccess,
      autoRenewEnabled: billing?.autoRenewEnabled,
      hasSavedPaymentMethod: billing?.hasSavedPaymentMethod,
      nextChargeAt: billing?.nextChargeAt,
      expiresAt: billing?.expiresAt,
      autorenewCollectionHold,
      lockedUntil: artist.lockedUntil,
      timeLocked,
      mode,
    });
  }, [
    artist.artistUserId,
    artist.lockedUntil,
    autorenewCollectionHold,
    billing?.autoRenewEnabled,
    billing?.expiresAt,
    billing?.hasSavedPaymentMethod,
    billing?.nextChargeAt,
    billing?.status,
    hasPremiumAccess,
    mode,
    timeLocked,
  ]);

  const wasTimeLockedRef = useRef(timeLocked);
  useEffect(() => {
    if (wasTimeLockedRef.current && !timeLocked && isActive) {
      traceCollectionRemove({
        source: 'CollectionArtistCard.onTimeLockExpired',
        artistUserId: artist.artistUserId,
      });
      onTimeLockExpired?.();
    }
    wasTimeLockedRef.current = timeLocked;
  }, [artist.artistUserId, isActive, onTimeLockExpired, timeLocked]);

  const openArtistOnUniverse = useOpenUniverseArtistFocus(lang);
  const openGenreCluster = useOpenUniverseGenreCluster(lang);
  const collectionArtistSlug = artist.slug?.trim() || null;
  const genreLabel = artist.genreLabel[lang] || artist.genreLabel.en;
  const genreDotCssColor = useMemo(
    () =>
      universeClusterColorToCss(resolveArtistGenreClusterColor({ genreCode: artist.genreCode })),
    [artist.genreCode]
  );

  const exchangeStaticPreview = exchangeCardPreview || exchangeCardPreviewCompact;
  const exchangePreviewArtistPageInNewTab =
    exchangeCardPreviewOpenArtistPageInNewTab &&
    exchangeStaticPreview &&
    Boolean(collectionArtistSlug);
  const exchangePickTarget = exchangeCardPick && !exchangeStaticPreview;
  const exchangeChromeHidden = exchangePickTarget || exchangeStaticPreview;
  const isBulkSelectTarget = isBulkSelectable && !inactiveReactivateLayout && !exchangePickTarget;
  const isCardPickTarget = isBulkSelectTarget || exchangePickTarget;
  const showDirectRemoveToolbar =
    (inactiveOwnedCard || isGift) &&
    !exchangeHoldBlocksRemove &&
    !inactiveRecoveryMode &&
    !inactiveReactivateLayout &&
    !isBulkSelectTarget &&
    !exchangeChromeHidden;
  const showDirectToolbarLock =
    exchangeHoldBlocksRemove &&
    (inactiveOwnedCard || isGift) &&
    !inactiveReactivateLayout &&
    !isBulkSelectTarget &&
    !exchangeChromeHidden;
  const showAccessMenuToolbar =
    !inactiveRecoveryMode &&
    !isBulkSelectTarget &&
    !inactiveOwnedCard &&
    !isGift &&
    !exchangeChromeHidden;
  const artistPagePath = collectionArtistSlug
    ? buildArtistPagePath(lang, collectionArtistSlug)
    : null;
  const artistNavEnabled =
    isActive && !isCardPickTarget && !exchangeStaticPreview && Boolean(collectionArtistSlug);
  const artistNavigateHref = artistNavEnabled ? artistPagePath : null;

  const getPortalRoot = useCallback(
    (_trigger: HTMLElement | null) => resolveDashboardAccessMenuPortalFromElement(cardRef.current),
    []
  );

  const { triggerRef, menuRef, menuStyle, portalMount, toggleMenu, closeMenu } =
    useDashboardAccessMenu({
      open: menuOpen,
      onOpenChange: onMenuOpenChange,
      repositionKey: artist.artistUserId,
      getPortalRoot,
      menuWidth: DASHBOARD_ACCESS_MENU_WIDTH,
    });

  const removeDisabled = isCollectionArtistRemoveMenuDisabled({
    artist,
    mode,
    now: lockNow,
    actionBusy,
  });
  const showAccessToolbarLock =
    (timeLocked || exchangeHoldBlocksRemove) &&
    showAccessMenuToolbar &&
    !isBulkSelectTarget &&
    !exchangeChromeHidden;
  const activateTooltipText =
    activateDisabled && activateDisabledTooltip?.trim() ? activateDisabledTooltip.trim() : null;

  const lockTooltip = useCollectionActionTooltip<HTMLButtonElement>();
  const reactivateTooltip = useCollectionActionTooltip<HTMLSpanElement>();
  const giftBadgeTooltip = useCollectionActionTooltip<HTMLButtonElement>();

  const lockTooltipContent = useMemo((): ReactNode => {
    if (exchangeHoldBlocksRemove) {
      return <p className="collection__lock-tooltip-primary">{removeExchangeHoldHint}</p>;
    }
    if (!timeLocked) return null;
    const replaceInLabel = formatCollectionArtistReplaceInLabel(artist.lockedUntil, lang, lockNow);
    const showSubscriptionHint = !hasPremiumAccess && Boolean(replaceInLabel);
    return (
      <>
        {replaceInLabel ? (
          <p className="collection__lock-tooltip-primary">{replaceInLabel}</p>
        ) : (
          <p className="collection__lock-tooltip-primary">{artistLockCardTooltip}</p>
        )}
        {replaceInLabel ? (
          <p className="collection__lock-tooltip-secondary">{removeLockedPeriodHint}</p>
        ) : null}
        {showSubscriptionHint ? (
          <p className="collection__lock-tooltip-secondary">{removeSubscriptionTooltip}</p>
        ) : null}
      </>
    );
  }, [
    artist.lockedUntil,
    artistLockCardTooltip,
    exchangeHoldBlocksRemove,
    hasPremiumAccess,
    lang,
    lockNow,
    removeExchangeHoldHint,
    removeLockedPeriodHint,
    removeSubscriptionTooltip,
    timeLocked,
  ]);

  const lockAriaLabel = exchangeHoldBlocksRemove ? removeExchangeHoldHint : artistLockCardTooltip;

  const lockHintControl = lockTooltipContent ? (
    <span
      className={clsx(
        'collection__lock-action',
        'collection__artist-card-lock-hint',
        lockTooltip.tooltipOpen && 'collection__lock-action--open'
      )}
      onMouseEnter={lockTooltip.showTooltip}
      onMouseLeave={lockTooltip.scheduleHideTooltip}
    >
      <button
        type="button"
        ref={lockTooltip.triggerRef}
        className="universe3d-card__surface-icon-btn collection__artist-card-lock-icon"
        aria-label={lockAriaLabel}
        aria-describedby={lockTooltip.tooltipOpen ? lockTooltip.tooltipId : undefined}
        onFocus={lockTooltip.showTooltip}
        onBlur={lockTooltip.scheduleHideTooltip}
        onClick={lockTooltip.togglePinnedTooltip}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <LockIcon {...dashboardActionIconProps()} aria-hidden />
      </button>
      {lockTooltip.renderTooltipPortal(lockTooltipContent)}
    </span>
  ) : null;

  return (
    <div
      ref={cardRef}
      className={clsx(
        'collection__artist-card-wrap',
        inactiveOwnedCard && 'collection__artist-card-wrap--inactive-owned',
        inactiveReactivateLayout && 'collection__artist-card-wrap--reactivate',
        isBulkSelectTarget && 'collection__artist-card-wrap--selectable',
        exchangePickTarget && 'collection__artist-card-wrap--exchange-pick',
        exchangeCardPreviewCompact && 'collection__artist-card-wrap--exchange-preview-compact',
        isSelected && 'collection__artist-card-wrap--selected'
      )}
      onClick={isCardPickTarget ? onToggleSelect : undefined}
      onKeyDown={
        isCardPickTarget
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onToggleSelect?.();
              }
            }
          : undefined
      }
      role={isCardPickTarget ? 'button' : undefined}
      aria-label={exchangePickTarget ? artist.name : undefined}
      aria-pressed={exchangePickTarget ? isSelected : undefined}
      tabIndex={isCardPickTarget ? 0 : undefined}
    >
      <div
        className={clsx(exchangeCardPreviewCompact && 'collection__artist-card-compact-scale')}
        style={exchangeCardPreviewCompact ? undefined : { display: 'contents' }}
      >
        <Universe3dArtistCardView
          title={artist.name}
          genreLabel={genreLabel}
          genreCode={artist.genreCode}
          onGenreNavigate={
            isCardPickTarget || (exchangeStaticPreview && !exchangePreviewArtistPageInNewTab)
              ? undefined
              : openGenreCluster
          }
          genreDotCssColor={genreDotCssColor}
          coverUrl={artist.cover}
          artistSlug={artistNavEnabled ? collectionArtistSlug : null}
          artistNavigateHref={artistNavigateHref}
          onArtistNavigate={artistNavEnabled ? openArtistOnUniverse : undefined}
          profileHref={exchangePreviewArtistPageInNewTab ? artistPagePath : null}
          profileLinkTarget={exchangePreviewArtistPageInNewTab ? '_blank' : undefined}
          className={clsx(isSelected && 'collection__artist-card--selected')}
        >
          {isGift && !inactiveReactivateLayout ? (
            <button
              type="button"
              ref={giftBadgeTooltip.triggerRef}
              className={clsx(
                'collection__artist-card-gift-badge',
                giftBadgeTooltip.tooltipOpen && 'collection__artist-card-gift-badge--tooltip-open'
              )}
              aria-label={menuCopy.giftBadge}
              aria-describedby={
                giftBadgeTooltip.tooltipOpen ? giftBadgeTooltip.tooltipId : undefined
              }
              onMouseEnter={giftBadgeTooltip.showTooltip}
              onMouseLeave={giftBadgeTooltip.scheduleHideTooltip}
              onFocus={giftBadgeTooltip.showTooltip}
              onBlur={giftBadgeTooltip.scheduleHideTooltip}
              onClick={giftBadgeTooltip.togglePinnedTooltip}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <Gift {...dashboardActionIconProps({ size: 18 })} aria-hidden />
              {giftBadgeTooltip.renderTooltipPortal(
                <p className="collection__lock-tooltip-primary">{menuCopy.giftBadgeInfoTooltip}</p>
              )}
            </button>
          ) : null}
          {inactiveReactivateLayout ? (
            <div className="collection__artist-card-reactivate" aria-hidden={false}>
              {activateTooltipText ? (
                <span
                  ref={reactivateTooltip.triggerRef}
                  className={clsx(
                    'collection__artist-card-reactivate-tooltip-wrap',
                    reactivateTooltip.tooltipOpen &&
                      'collection__artist-card-reactivate-tooltip-wrap--open'
                  )}
                  onMouseEnter={reactivateTooltip.showTooltip}
                  onMouseLeave={reactivateTooltip.scheduleHideTooltip}
                  onFocus={reactivateTooltip.showTooltip}
                  onBlur={reactivateTooltip.scheduleHideTooltip}
                >
                  <ReactivateControl
                    label={reactivateLabel}
                    disabled={activateDisabled || activateLoading}
                    loading={activateLoading}
                    describedBy={reactivateTooltip.tooltipId}
                    onClick={(event) => {
                      if (activateDisabled || activateLoading) {
                        reactivateTooltip.togglePinnedTooltip(event);
                        return;
                      }
                      onActivate?.(artist);
                    }}
                  />
                  {reactivateTooltip.renderTooltipPortal(
                    <p className="collection__lock-tooltip-primary">{activateTooltipText}</p>
                  )}
                </span>
              ) : (
                <ReactivateControl
                  label={reactivateLabel}
                  disabled={activateDisabled || activateLoading}
                  loading={activateLoading}
                  onClick={() => {
                    if (activateDisabled || activateLoading) return;
                    onActivate?.(artist);
                  }}
                />
              )}
            </div>
          ) : null}
          {isBulkSelectTarget ? (
            <span className="collection__artist-card-select" aria-hidden>
              {isSelected ? <CheckSquare size={20} /> : <Square size={20} />}
            </span>
          ) : null}
          {exchangePickTarget && isSelected ? (
            <span className="collection__artist-card-exchange-pick-check" aria-hidden>
              <Check {...dashboardActionIconProps({ size: 14 })} />
            </span>
          ) : null}
          {showDirectRemoveToolbar ? (
            <div className="collection__artist-card-toolbar">
              <button
                type="button"
                className="universe3d-card__surface-icon-btn collection__artist-card-toolbar-reveal"
                disabled={removeDisabled}
                aria-disabled={removeDisabled}
                aria-label={removeLabel}
                onClick={() => {
                  if (removeDisabled) return;
                  onRemoveRequest(artist);
                }}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <Trash2 {...dashboardActionIconProps()} />
              </button>
            </div>
          ) : null}
          {showDirectToolbarLock ? (
            <div className="collection__artist-card-toolbar">{lockHintControl}</div>
          ) : null}
          {showAccessMenuToolbar ? (
            <div className="collection__artist-card-toolbar">
              {showAccessToolbarLock ? lockHintControl : null}
              <button
                ref={triggerRef}
                type="button"
                className="universe3d-card__surface-icon-btn collection__artist-card-toolbar-reveal"
                onClick={toggleMenu}
                onMouseDown={(event) => event.stopPropagation()}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label={menuCopy.moreActions}
              >
                <MoreHorizontal {...dashboardActionIconProps()} />
              </button>
            </div>
          ) : null}
        </Universe3dArtistCardView>
      </div>

      {showAccessMenuToolbar ? (
        <DashboardAccessMenuPortal
          menuRef={menuRef}
          open={menuOpen}
          portalMount={portalMount}
          menuStyle={menuStyle}
        >
          <button
            type="button"
            role="menuitem"
            className={clsx(
              'user-dashboard__track-access-menu-item',
              transferMenuDisabled && 'user-dashboard__track-access-menu-item--disabled'
            )}
            disabled={transferMenuDisabled}
            aria-disabled={transferMenuDisabled}
            title={transferMenuDisabledTooltip}
            tabIndex={transferMenuDisabled ? -1 : undefined}
            onClick={() => {
              if (transferMenuDisabled) return;
              closeMenu();
              onGiftRequest?.(artist);
            }}
          >
            <span className="user-dashboard__track-access-menu-item-icon" aria-hidden>
              <Gift {...dashboardActionIconProps()} />
            </span>
            <span className="user-dashboard__track-access-menu-item-title">{menuCopy.gift}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={clsx(
              'user-dashboard__track-access-menu-item',
              transferMenuDisabled && 'user-dashboard__track-access-menu-item--disabled'
            )}
            disabled={transferMenuDisabled}
            aria-disabled={transferMenuDisabled}
            title={transferMenuDisabledTooltip}
            tabIndex={transferMenuDisabled ? -1 : undefined}
            onClick={() => {
              if (transferMenuDisabled) return;
              closeMenu();
              onExchangeRequest?.(artist);
            }}
          >
            <span className="user-dashboard__track-access-menu-item-icon" aria-hidden>
              <ArrowLeftRight {...dashboardActionIconProps()} />
            </span>
            <span className="user-dashboard__track-access-menu-item-title">
              {menuCopy.exchange}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={clsx(
              'user-dashboard__track-access-menu-item',
              'user-dashboard__track-access-menu-item--destructive',
              removeDisabled && 'user-dashboard__track-access-menu-item--disabled'
            )}
            disabled={removeDisabled}
            aria-disabled={removeDisabled}
            title={undefined}
            aria-label={removeLabel}
            tabIndex={removeDisabled ? -1 : undefined}
            onClick={() => {
              closeMenu();
              if (removeDisabled) return;
              onRemoveRequest(artist);
            }}
          >
            <span className="user-dashboard__track-access-menu-item-icon" aria-hidden>
              <Trash2 {...dashboardActionIconProps()} />
            </span>
            <span className="user-dashboard__track-access-menu-item-title">{menuCopy.remove}</span>
          </button>
        </DashboardAccessMenuPortal>
      ) : null}
    </div>
  );
}

function ReactivateControl({
  label,
  disabled,
  loading,
  describedBy,
  onClick,
}: {
  label: string;
  disabled: boolean;
  loading?: boolean;
  describedBy?: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      className="collection__artist-card-reactivate-action"
      disabled={disabled}
      aria-busy={loading || undefined}
      aria-label={label}
      aria-describedby={describedBy}
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
    >
      <UserRoundPlus
        {...dashboardActionIconProps({ size: 22 })}
        className="collection__artist-card-reactivate-action-icon"
        aria-hidden
      />
      <span className="collection__artist-card-reactivate-action-title">{label}</span>
    </button>
  );
}
