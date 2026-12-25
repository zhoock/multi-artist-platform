import { useEffect, useLayoutEffect, useRef } from 'react';
import clsx from 'clsx';
import { Lock as LockIcon, Trash2 as Trash2Icon } from 'lucide-react';

import type { MyArchiveArtist } from '@shared/api/archive';
import {
  formatCollectionArtistReplaceInLabel,
  isCollectionArtistActive,
  isCollectionArtistTimeLocked,
} from '@shared/lib/archive/collectionLock';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { DashboardButton } from '@shared/ui/dashboard';
import { resolveCollectionArtistRemoveButtonMode } from '@shared/lib/archive/collectionArtistRemoveMode';
import { traceCollectionRemove } from '@shared/lib/archive/collectionArtistRemoveTrace';
import {
  registerRenewalCountdownTarget,
  syncRenewalCountdownClockNow,
  unregisterRenewalCountdownTarget,
} from '@shared/lib/subscription/renewalCountdownClock';
import { useRenewalCountdownClock } from '@shared/lib/subscription/useRenewalCountdown';
import type { AutoRenewCollectionHoldBilling } from '@shared/lib/subscription/autoRenewCollectionHold';
import { useCollectionActionTooltip } from './useCollectionActionTooltip';

type Props = {
  artist: MyArchiveArtist;
  hasPremiumAccess: boolean;
  lang: 'en' | 'ru';
  removeLabel: string;
  removeSubscriptionTooltip: string;
  removeLockedPeriodHint: string;
  actionBusy: boolean;
  onRemove: (artist: MyArchiveArtist) => void;
  /** Called once when the time lock (`lockedUntil`) expires locally — sync archive with server. */
  onTimeLockExpired?: () => void;
  /** @deprecated Lock UI follows `lockedUntil` only. */
  autorenewCollectionHold?: boolean;
  billing?: AutoRenewCollectionHoldBilling;
  /** @deprecated */
  autoRenewPendingLabel?: string;
};

/** Same wall clock as billing renewal countdown — avoids lock/billing timer skew. */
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

export function CollectionArtistRemoveAction({
  artist,
  hasPremiumAccess,
  lang,
  removeLabel,
  removeSubscriptionTooltip,
  removeLockedPeriodHint,
  actionBusy,
  onRemove,
  onTimeLockExpired,
  autorenewCollectionHold = false,
  billing,
  autoRenewPendingLabel,
}: Props) {
  const tooltip = useCollectionActionTooltip();
  const isActive = isCollectionArtistActive(artist);

  const shouldSyncLockClock = isActive && Boolean(artist.lockedUntil?.trim());
  const lockNow = useArtistLockClock(artist.lockedUntil, shouldSyncLockClock);

  const timeLocked = isActive && isCollectionArtistTimeLocked(artist, lockNow);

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
      source: 'CollectionArtistRemoveAction.render',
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
        source: 'CollectionArtistRemoveAction.onTimeLockExpired',
        artistUserId: artist.artistUserId,
      });
      onTimeLockExpired?.();
    }
    wasTimeLockedRef.current = timeLocked;
  }, [artist.artistUserId, isActive, onTimeLockExpired, timeLocked]);

  if (timeLocked) {
    const replaceInLabel = formatCollectionArtistReplaceInLabel(artist.lockedUntil, lang, lockNow);
    const showSubscriptionHint = !hasPremiumAccess && Boolean(replaceInLabel);

    const tooltipContent = (
      <>
        {replaceInLabel ? (
          <p className="collection__lock-tooltip-primary">{replaceInLabel}</p>
        ) : null}
        {replaceInLabel ? (
          <p className="collection__lock-tooltip-secondary">{removeLockedPeriodHint}</p>
        ) : null}
        {showSubscriptionHint ? (
          <p className="collection__lock-tooltip-secondary">{removeSubscriptionTooltip}</p>
        ) : null}
      </>
    );

    return (
      <span
        ref={tooltip.triggerRef}
        className={clsx(
          'collection__lock-action',
          tooltip.tooltipOpen && 'collection__lock-action--open'
        )}
        onMouseEnter={tooltip.showTooltip}
        onMouseLeave={tooltip.scheduleHideTooltip}
      >
        <DashboardButton
          variant="icon"
          className="collection__lock-action-btn"
          aria-label={removeLabel}
          aria-describedby={tooltip.tooltipId}
          onFocus={tooltip.showTooltip}
          onBlur={tooltip.scheduleHideTooltip}
          onClick={tooltip.togglePinnedTooltip}
        >
          <LockIcon {...dashboardActionIconProps()} />
        </DashboardButton>
        {tooltip.renderTooltipPortal(tooltipContent)}
      </span>
    );
  }

  const removeDisabled = actionBusy || mode === 'time-lock';

  return (
    <DashboardButton
      variant="icon"
      destructive
      className="collection__remove-action"
      disabled={removeDisabled}
      aria-label={removeLabel}
      onClick={(event) => {
        event.stopPropagation();
        void onRemove(artist);
      }}
    >
      <Trash2Icon {...dashboardActionIconProps()} />
    </DashboardButton>
  );
}
