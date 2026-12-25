import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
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
  canRemoveCollectionArtist,
  formatCollectionArtistReplaceInLabel,
  isCollectionArtistActive,
  isCollectionArtistTimeLocked,
} from '@shared/lib/archive/collectionLock';
import { resolveCollectionArtistRemoveButtonMode } from '@shared/lib/archive/collectionArtistRemoveMode';
import { traceCollectionRemove } from '@shared/lib/archive/collectionArtistRemoveTrace';
import {
  registerRenewalCountdownTarget,
  syncRenewalCountdownClockNow,
  unregisterRenewalCountdownTarget,
} from '@shared/lib/subscription/renewalCountdownClock';
import { useRenewalCountdownClock } from '@shared/lib/subscription/useRenewalCountdown';
import type { AutoRenewCollectionHoldBilling } from '@shared/lib/subscription/autoRenewCollectionHold';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { DashboardButton } from '@shared/ui/dashboard';
import {
  DASHBOARD_ACCESS_MENU_WIDTH,
  DashboardAccessMenuPortal,
  resolveDashboardAccessMenuPortalFromElement,
  useDashboardAccessMenu,
} from '../../lib/useDashboardAccessMenu';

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
  menuCopy: MenuCopy;
  actionBusy: boolean;
  isSelectMode: boolean;
  isSelected: boolean;
  onToggleSelect?: () => void;
  onRemoveRequest: (artist: MyArchiveArtist) => void;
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
  menuCopy,
  actionBusy,
  isSelectMode,
  isSelected,
  onToggleSelect,
  onRemoveRequest,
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
  const showRenewalHold = isActive && !timeLocked && autorenewCollectionHold;
  const showLockUi = timeLocked || showRenewalHold;
  const showSubscriptionGate =
    isActive && !timeLocked && !hasPremiumAccess && !autorenewCollectionHold;
  const premiumBlocked = isActive && !hasPremiumAccess && !timeLocked;
  const removable =
    canRemoveCollectionArtist(artist, hasPremiumAccess, lockNow) && !autorenewCollectionHold;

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
      showSubscriptionGate,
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
    showSubscriptionGate,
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

  const artistHref = artist.slug ? `/?artist=${encodeURIComponent(artist.slug)}` : null;
  const genreLabel = artist.genreLabel[lang] || artist.genreLabel.en;
  const genreDotCssColor = useMemo(
    () =>
      universeClusterColorToCss(resolveArtistGenreClusterColor({ genreCode: artist.genreCode })),
    [artist.genreCode]
  );

  const isInactiveSelectable = isSelectMode && !artist.isActive;
  const profileHref = isActive && !isInactiveSelectable ? artistHref : null;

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

  const removeMenuTitle = useMemo(() => {
    if (showLockUi) {
      const replaceInLabel = timeLocked
        ? formatCollectionArtistReplaceInLabel(artist.lockedUntil, lang, lockNow)
        : (autoRenewPendingLabel?.trim() ?? null);
      return replaceInLabel ?? removeLockedPeriodHint;
    }
    if (showSubscriptionGate) {
      return removeSubscriptionTooltip;
    }
    return undefined;
  }, [
    artist.lockedUntil,
    autoRenewPendingLabel,
    lang,
    lockNow,
    removeLockedPeriodHint,
    removeSubscriptionTooltip,
    showLockUi,
    showSubscriptionGate,
    timeLocked,
  ]);

  const removeDisabled = actionBusy || !removable;
  const showInactiveActivate = !artist.isActive && !isSelectMode;
  const showCornerLock = (premiumBlocked || showLockUi) && !isInactiveSelectable;

  const activateAria =
    activateDisabled && menuCopy.activateDisabledSuffix
      ? `${menuCopy.activate}. ${menuCopy.activateDisabledSuffix}`
      : menuCopy.activate;

  return (
    <div
      ref={cardRef}
      className={clsx(
        'collection__artist-card-wrap',
        isInactiveSelectable && 'collection__artist-card-wrap--selectable',
        isSelected && 'collection__artist-card-wrap--selected'
      )}
      onClick={isInactiveSelectable ? onToggleSelect : undefined}
      onKeyDown={
        isInactiveSelectable
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onToggleSelect?.();
              }
            }
          : undefined
      }
      role={isInactiveSelectable ? 'button' : undefined}
      tabIndex={isInactiveSelectable ? 0 : undefined}
    >
      <Universe3dArtistCardView
        title={artist.name}
        genreLabel={genreLabel}
        genreDotCssColor={genreDotCssColor}
        coverUrl={artist.cover}
        profileHref={profileHref}
        className={clsx(
          premiumBlocked && 'universe3d-card--support-paused',
          isSelected && 'collection__artist-card--selected'
        )}
      >
        {isInactiveSelectable ? (
          <span className="collection__artist-card-select" aria-hidden>
            {isSelected ? <CheckSquare size={20} /> : <Square size={20} />}
          </span>
        ) : (
          <div className="collection__artist-card-toolbar">
            {showCornerLock ? (
              <span className="collection__artist-card-lock" aria-hidden>
                <LockIcon {...dashboardActionIconProps()} />
              </span>
            ) : null}
            {showInactiveActivate ? (
              <DashboardButton
                variant="icon"
                className="collection__artist-card-activate"
                disabled={activateDisabled}
                aria-label={activateAria}
                onClick={(event) => {
                  event.stopPropagation();
                  onActivate?.(artist);
                }}
              >
                <PlusIcon {...dashboardActionIconProps()} />
              </DashboardButton>
            ) : null}
            <button
              ref={triggerRef}
              type="button"
              className="collection__artist-card-more"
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
          className="user-dashboard__track-access-menu-item"
          onClick={() => closeMenu()}
        >
          <span className="user-dashboard__track-access-menu-item-icon" aria-hidden>
            <Gift {...dashboardActionIconProps()} />
          </span>
          <span className="user-dashboard__track-access-menu-item-title">{menuCopy.gift}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="user-dashboard__track-access-menu-item"
          onClick={() => closeMenu()}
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
            'collection__artist-card-menu-item--destructive'
          )}
          disabled={removeDisabled}
          title={removeMenuTitle}
          aria-label={removeLabel}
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
