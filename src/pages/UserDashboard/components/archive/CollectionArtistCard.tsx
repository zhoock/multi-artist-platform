import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  ArrowLeftRight,
  CheckSquare,
  Gift,
  Lock as LockIcon,
  MoreHorizontal,
  Plus as PlusIcon,
  Square,
  Trash2,
} from 'lucide-react';

import { Universe3dArtistCardView } from '@/components/view/Universe3dArtistCardView';
import {
  resolveArtistGenreClusterColor,
  universeClusterColorToCss,
} from '@/components/view/universe3dClusterColors';
import type { MyArchiveArtist } from '@shared/api/archive';
import {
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
  activate: string;
  activateDisabledSuffix: string;
  giftBadge: string;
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
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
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
  menuOpen,
  onMenuOpenChange,
}: CollectionArtistCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const isActive = isCollectionArtistActive(artist);
  const shouldSyncLockClock = isActive && Boolean(artist.lockedUntil?.trim());
  const lockNow = useArtistLockClock(artist.lockedUntil, shouldSyncLockClock);

  const timeLocked = isActive && isCollectionArtistTimeLocked(artist, lockNow);
  const isGift = isCollectionGiftArtist(artist);
  const premiumPerksDisabled = isCollectionArtistPremiumPerkDisabled(hasPremiumAccess) || isGift;

  const mode = resolveCollectionArtistRemoveButtonMode({
    artist,
    hasPremiumAccess,
    billing,
    now: lockNow,
  });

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

  const isBulkSelectTarget = isBulkSelectable;
  const artistNavEnabled = isActive && !isBulkSelectTarget && Boolean(collectionArtistSlug);
  const artistNavigateHref =
    artistNavEnabled && collectionArtistSlug
      ? buildArtistPagePath(lang, collectionArtistSlug)
      : null;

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
  const showInactiveActivate = !artist.isActive && !isSelectMode;
  const showCornerLock = timeLocked && !isBulkSelectTarget;

  const activateAria =
    activateDisabled && menuCopy.activateDisabledSuffix
      ? `${menuCopy.activate}. ${menuCopy.activateDisabledSuffix}`
      : menuCopy.activate;

  const lockTooltip = useCollectionActionTooltip();

  const lockTooltipContent = useMemo((): ReactNode => {
    if (!timeLocked) return null;
    return <p className="collection__lock-tooltip-primary">{artistLockCardTooltip}</p>;
  }, [artistLockCardTooltip, timeLocked]);

  const lockHasTooltip = Boolean(lockTooltipContent);
  const lockAriaLabel = artistLockCardTooltip;

  return (
    <div
      ref={cardRef}
      className={clsx(
        'collection__artist-card-wrap',
        !artist.isActive && 'collection__artist-card-wrap--inactive',
        isBulkSelectTarget && 'collection__artist-card-wrap--selectable',
        isSelected && 'collection__artist-card-wrap--selected'
      )}
      onClick={isBulkSelectTarget ? onToggleSelect : undefined}
      onKeyDown={
        isBulkSelectTarget
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onToggleSelect?.();
              }
            }
          : undefined
      }
      role={isBulkSelectTarget ? 'button' : undefined}
      tabIndex={isBulkSelectTarget ? 0 : undefined}
    >
      <Universe3dArtistCardView
        title={artist.name}
        genreLabel={genreLabel}
        genreCode={artist.genreCode}
        onGenreNavigate={isBulkSelectTarget ? undefined : openGenreCluster}
        genreDotCssColor={genreDotCssColor}
        coverUrl={artist.cover}
        artistSlug={artistNavEnabled ? collectionArtistSlug : null}
        artistNavigateHref={artistNavigateHref}
        onArtistNavigate={artistNavEnabled ? openArtistOnUniverse : undefined}
        className={clsx(isSelected && 'collection__artist-card--selected')}
      >
        {isGift ? (
          <span
            className="collection__artist-card-gift-badge"
            role="img"
            aria-label={menuCopy.giftBadge}
          >
            <Gift {...dashboardActionIconProps({ size: 18 })} aria-hidden />
          </span>
        ) : null}
        {isBulkSelectTarget ? (
          <span className="collection__artist-card-select" aria-hidden>
            {isSelected ? <CheckSquare size={20} /> : <Square size={20} />}
          </span>
        ) : (
          <div className="collection__artist-card-toolbar">
            {showCornerLock ? (
              lockHasTooltip ? (
                <span
                  ref={lockTooltip.triggerRef}
                  className={clsx(
                    'collection__lock-action',
                    lockTooltip.tooltipOpen && 'collection__lock-action--open'
                  )}
                  onMouseEnter={lockTooltip.showTooltip}
                  onMouseLeave={lockTooltip.scheduleHideTooltip}
                >
                  <button
                    type="button"
                    className="universe3d-card__surface-icon-btn"
                    aria-label={lockAriaLabel}
                    aria-describedby={lockTooltip.tooltipId}
                    onFocus={lockTooltip.showTooltip}
                    onBlur={lockTooltip.scheduleHideTooltip}
                    onClick={lockTooltip.togglePinnedTooltip}
                    onMouseDown={(event) => event.stopPropagation()}
                  >
                    <LockIcon {...dashboardActionIconProps()} />
                  </button>
                  {lockTooltip.renderTooltipPortal(lockTooltipContent)}
                </span>
              ) : (
                <button
                  type="button"
                  className="universe3d-card__surface-icon-btn"
                  tabIndex={-1}
                  disabled
                  aria-hidden
                >
                  <LockIcon {...dashboardActionIconProps()} />
                </button>
              )
            ) : null}
            {showInactiveActivate ? (
              <button
                type="button"
                className="universe3d-card__surface-icon-btn collection__artist-card-toolbar-reveal"
                disabled={activateDisabled}
                aria-label={activateAria}
                onClick={(event) => {
                  event.stopPropagation();
                  onActivate?.(artist);
                }}
              >
                <PlusIcon {...dashboardActionIconProps()} />
              </button>
            ) : null}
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
        )}
      </Universe3dArtistCardView>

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
            premiumPerksDisabled && 'user-dashboard__track-access-menu-item--disabled'
          )}
          disabled={premiumPerksDisabled}
          aria-disabled={premiumPerksDisabled}
          title={premiumPerksDisabled ? removeSubscriptionTooltip : undefined}
          tabIndex={premiumPerksDisabled ? -1 : undefined}
          onClick={() => {
            if (premiumPerksDisabled) return;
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
            premiumPerksDisabled && 'user-dashboard__track-access-menu-item--disabled'
          )}
          disabled={premiumPerksDisabled}
          aria-disabled={premiumPerksDisabled}
          title={premiumPerksDisabled ? removeSubscriptionTooltip : undefined}
          tabIndex={premiumPerksDisabled ? -1 : undefined}
          onClick={() => {
            if (premiumPerksDisabled) return;
            closeMenu();
            onExchangeRequest?.(artist);
          }}
        >
          <span className="user-dashboard__track-access-menu-item-icon" aria-hidden>
            <ArrowLeftRight {...dashboardActionIconProps()} />
          </span>
          <span className="user-dashboard__track-access-menu-item-title">{menuCopy.exchange}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={clsx(
            'user-dashboard__track-access-menu-item',
            'collection__artist-card-menu-item--destructive',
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
    </div>
  );
}
