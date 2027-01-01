import { describe, expect, test } from '@jest/globals';

import {
  comparePlanTiers,
  formatCollectionMenuSubtitle,
  formatPlanArtistLimitLine,
  formatPlanArtistLimitParts,
  formatPlanStatusLabel,
  formatPlanSupportDuration,
  getPlanAmountRub,
  isCollectionOverPlanLimit,
  PLAN_CATALOG,
  SUBSCRIPTION_SLOTS_LIMIT_FALLBACK,
  resolveActiveScheduledPlanChange,
  resolveCurrentPlanSlug,
  resolveEffectiveSubscriptionPlanSlug,
  resolvePlanCardAction,
  getPlanCardBadgeLabel,
  resolvePlanSlugFromSlotsLimit,
  resolvePlanChangeAction,
  resolveBillingCurrentPlanSlug,
  resolveRecommendedPlanSlug,
  resolveSubscriptionCheckoutIntent,
  shouldConfirmSubscriptionPlanChange,
  shouldShowCheckoutAutopaymentDisclosure,
} from '../subscriptionPlans';

describe('PLAN_CATALOG (client)', () => {
  test('uses catalog slot limits (shared with server)', () => {
    expect(PLAN_CATALOG.explorer.slotsLimit).toBe(1);
    expect(PLAN_CATALOG.collector.slotsLimit).toBe(2);
    expect(PLAN_CATALOG.archivist.slotsLimit).toBe(3);
    expect(SUBSCRIPTION_SLOTS_LIMIT_FALLBACK).toBe(PLAN_CATALOG.archivist.slotsLimit);
  });

  test('uses 30-day support period label in development', () => {
    expect(formatPlanSupportDuration('explorer', 'en')).toBe('30 days support period');
  });
});

describe('resolvePlanSlugFromSlotsLimit', () => {
  test('maps catalog slot limits to plan slugs', () => {
    expect(resolvePlanSlugFromSlotsLimit(PLAN_CATALOG.explorer.slotsLimit)).toBe('explorer');
    expect(resolvePlanSlugFromSlotsLimit(PLAN_CATALOG.collector.slotsLimit)).toBe('collector');
    expect(resolvePlanSlugFromSlotsLimit(PLAN_CATALOG.archivist.slotsLimit)).toBe('archivist');
    expect(resolvePlanSlugFromSlotsLimit(99)).toBeNull();
  });
});

describe('formatPlanArtistLimitParts', () => {
  test('formats Russian artist limits for testing tiers', () => {
    expect(formatPlanArtistLimitParts('explorer', 'ru')).toEqual({
      prefix: 'До',
      count: '1',
      suffix: 'артиста',
    });
    expect(formatPlanArtistLimitParts('collector', 'ru').suffix).toBe('артистов');
    expect(formatPlanArtistLimitParts('collector', 'ru').count).toBe('2');
    expect(formatPlanArtistLimitParts('archivist', 'ru').count).toBe('3');
  });
});

describe('formatPlanArtistLimitLine', () => {
  test('formats compact artist limits for plan picker cards', () => {
    expect(formatPlanArtistLimitLine('explorer', 'en')).toBe('1 artist');
    expect(formatPlanArtistLimitLine('collector', 'en')).toBe('2 artists');
    expect(formatPlanArtistLimitLine('explorer', 'ru')).toBe('1 артист');
    expect(formatPlanArtistLimitLine('collector', 'ru')).toBe('2 артиста');
    expect(formatPlanArtistLimitLine('archivist', 'ru')).toBe('3 артиста');
  });
});

describe('isCollectionOverPlanLimit', () => {
  test('allows at-limit collection and blocks one over', () => {
    const limit = PLAN_CATALOG.explorer.slotsLimit;
    expect(isCollectionOverPlanLimit(limit, limit)).toBe(false);
    expect(isCollectionOverPlanLimit(limit + 1, limit)).toBe(true);
  });
});

describe('resolveCurrentPlanSlug', () => {
  test('returns plan for active subscription', () => {
    expect(
      resolveCurrentPlanSlug({
        isPremium: true,
        slotsLimit: PLAN_CATALOG.collector.slotsLimit,
        slotsUsed: 1,
      })
    ).toBe('collector');
  });

  test('returns plan for inactive subscription with collection', () => {
    expect(
      resolveCurrentPlanSlug({
        isPremium: false,
        slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        slotsUsed: 1,
      })
    ).toBe('explorer');
  });

  test('returns null for new user with default fallback limit', () => {
    expect(
      resolveCurrentPlanSlug({
        isPremium: false,
        slotsLimit: SUBSCRIPTION_SLOTS_LIMIT_FALLBACK,
        slotsUsed: 0,
      })
    ).toBeNull();
  });

  test('returns explorer for expired subscription without collection', () => {
    expect(
      resolveCurrentPlanSlug({
        isPremium: false,
        slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        slotsUsed: 0,
      })
    ).toBe('explorer');
  });
});

describe('resolveEffectiveSubscriptionPlanSlug', () => {
  test('prefers slotsLimit when billing.plan is stale after downgrade', () => {
    expect(
      resolveEffectiveSubscriptionPlanSlug({
        billing: { plan: 'collector' },
        slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        slotsUsed: 0,
        isPremium: true,
      })
    ).toBe('explorer');
  });

  test('uses billing.plan when it matches slotsLimit', () => {
    expect(
      resolveEffectiveSubscriptionPlanSlug({
        billing: { plan: 'explorer' },
        slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        slotsUsed: 0,
        isPremium: true,
      })
    ).toBe('explorer');
  });
});

describe('resolvePlanCardAction', () => {
  test('shows choose label for first purchase', () => {
    expect(
      resolvePlanCardAction({
        planSlug: 'collector',
        currentPlanSlug: null,
        isPremium: false,
        lang: 'en',
      }).label
    ).toBe('Choose Collector');
  });

  test('shows switch label for upgrade', () => {
    expect(
      resolvePlanCardAction({
        planSlug: 'archivist',
        currentPlanSlug: 'explorer',
        isPremium: true,
        lang: 'en',
      }).label
    ).toBe('Switch to Archivist');
  });

  test('shows current plan label for active subscription', () => {
    expect(
      resolvePlanCardAction({
        planSlug: 'explorer',
        currentPlanSlug: 'explorer',
        isPremium: true,
        lang: 'en',
      })
    ).toEqual({
      label: 'Current Plan',
      variant: 'outline',
      badge: 'current',
      disabled: true,
    });
  });

  test('shows renew label for expired current plan', () => {
    expect(
      resolvePlanCardAction({
        planSlug: 'collector',
        currentPlanSlug: 'collector',
        isPremium: false,
        lang: 'en',
      })
    ).toEqual({
      label: 'Renew Collector',
      variant: 'primary',
      badge: 'expired',
      disabled: false,
    });
  });

  test('returns badge labels for current and expired states', () => {
    expect(getPlanCardBadgeLabel('current', 'en')).toBe('Current Plan');
    expect(getPlanCardBadgeLabel('expired', 'ru')).toBe('Истёк');
    expect(getPlanCardBadgeLabel(null, 'en')).toBeNull();
  });

  test('shows cancel change for scheduled target plan', () => {
    expect(
      resolvePlanCardAction({
        planSlug: 'explorer',
        currentPlanSlug: 'collector',
        scheduledTargetPlanSlug: 'explorer',
        isPremium: true,
        lang: 'ru',
      })
    ).toEqual({
      label: 'Отменить смену',
      variant: 'outline',
      badge: null,
      disabled: false,
    });
  });
});

describe('resolveActiveScheduledPlanChange', () => {
  const futureDate = '2099-01-15T10:00:00.000Z';
  const pastDate = '2020-01-15T10:00:00.000Z';

  test('returns scheduled change when downgrade is pending', () => {
    expect(
      resolveActiveScheduledPlanChange({
        scheduledPlan: 'explorer',
        effectiveFrom: futureDate,
        hasPremiumAccess: true,
        currentPlanSlug: 'collector',
        now: Date.parse('2026-01-01T00:00:00.000Z'),
      })
    ).toEqual({
      targetPlanSlug: 'explorer',
      effectiveFrom: futureDate,
    });
  });

  test('returns null when scheduled plan matches current plan', () => {
    expect(
      resolveActiveScheduledPlanChange({
        scheduledPlan: 'collector',
        effectiveFrom: futureDate,
        hasPremiumAccess: true,
        currentPlanSlug: 'collector',
      })
    ).toBeNull();
  });

  test('returns null when effective date is in the past', () => {
    expect(
      resolveActiveScheduledPlanChange({
        scheduledPlan: 'explorer',
        effectiveFrom: pastDate,
        hasPremiumAccess: true,
        currentPlanSlug: 'collector',
        now: Date.parse('2026-01-01T00:00:00.000Z'),
      })
    ).toBeNull();
  });

  test('returns null without premium access', () => {
    expect(
      resolveActiveScheduledPlanChange({
        scheduledPlan: 'explorer',
        effectiveFrom: futureDate,
        hasPremiumAccess: false,
        currentPlanSlug: 'collector',
      })
    ).toBeNull();
  });
});

describe('comparePlanTiers', () => {
  test('orders explorer < collector < archivist', () => {
    expect(comparePlanTiers('explorer', 'collector')).toBe(-1);
    expect(comparePlanTiers('archivist', 'explorer')).toBe(1);
    expect(comparePlanTiers('collector', 'collector')).toBe(0);
  });
});

describe('shouldConfirmSubscriptionPlanChange', () => {
  test('requires confirmation when switching between existing plans', () => {
    expect(shouldConfirmSubscriptionPlanChange('explorer', 'collector')).toBe(true);
    expect(shouldConfirmSubscriptionPlanChange('collector', 'archivist')).toBe(true);
    expect(shouldConfirmSubscriptionPlanChange('archivist', 'explorer')).toBe(true);
  });

  test('skips confirmation for renew and first purchase', () => {
    expect(shouldConfirmSubscriptionPlanChange('explorer', 'explorer')).toBe(false);
    expect(shouldConfirmSubscriptionPlanChange(null, 'collector')).toBe(false);
  });
});

describe('resolveRecommendedPlanSlug', () => {
  test('returns the next tier after the current plan', () => {
    expect(resolveRecommendedPlanSlug('explorer')).toBe('collector');
    expect(resolveRecommendedPlanSlug('collector')).toBe('archivist');
  });

  test('returns null for the top tier or missing plan', () => {
    expect(resolveRecommendedPlanSlug('archivist')).toBeNull();
    expect(resolveRecommendedPlanSlug(null)).toBeNull();
  });
});

describe('resolvePlanChangeAction', () => {
  test('routes upgrade for higher tier on active subscription', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'explorer',
        targetPlanSlug: 'archivist',
        billingStatus: 'active',
        hasPremiumAccess: true,
      })
    ).toBe('upgrade');
  });

  test('routes downgrade for lower tier on active subscription', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'archivist',
        targetPlanSlug: 'explorer',
        billingStatus: 'active',
        hasPremiumAccess: true,
      })
    ).toBe('downgrade');
  });

  test('blocks downgrade during past_due', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'archivist',
        targetPlanSlug: 'explorer',
        billingStatus: 'past_due',
        hasPremiumAccess: true,
      })
    ).toBe('blocked_downgrade');
  });

  test('routes upgrade during past_due', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'explorer',
        targetPlanSlug: 'archivist',
        billingStatus: 'past_due',
        hasPremiumAccess: true,
      })
    ).toBe('upgrade');
  });

  test('uses checkout for expired resubscribe', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'explorer',
        targetPlanSlug: 'archivist',
        billingStatus: 'expired',
        hasPremiumAccess: false,
      })
    ).toBe('checkout');
  });

  test('uses checkout for downgrade when paid period ended but status still active', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'archivist',
        targetPlanSlug: 'explorer',
        billingStatus: 'active',
        hasPremiumAccess: false,
      })
    ).toBe('checkout');
  });

  test('routes upgrade without premium access while subscription row is mid-cycle', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'explorer',
        targetPlanSlug: 'collector',
        billingStatus: 'active',
        hasPremiumAccess: false,
      })
    ).toBe('upgrade');
  });

  test('routes upgrade when billing status is null but premium access is active', () => {
    expect(
      resolvePlanChangeAction({
        currentPlanSlug: 'explorer',
        targetPlanSlug: 'collector',
        billingStatus: null,
        hasPremiumAccess: true,
      })
    ).toBe('upgrade');
  });
});

describe('resolveBillingCurrentPlanSlug', () => {
  test('prefers billing.plan over slots-derived plan', () => {
    expect(
      resolveBillingCurrentPlanSlug({
        billing: { plan: 'explorer', status: 'active' },
        resolvedPlanSlug: 'collector',
      })
    ).toBe('explorer');
  });

  test('falls back to slots limit when billing plan is missing on expired subscription', () => {
    expect(
      resolveBillingCurrentPlanSlug({
        billing: { plan: null, status: 'expired' },
        resolvedPlanSlug: null,
        slotsLimit: PLAN_CATALOG.collector.slotsLimit,
      })
    ).toBe('collector');
  });

  test('does not infer archivist from slots fallback when user has no subscription', () => {
    expect(
      resolveBillingCurrentPlanSlug({
        billing: { plan: null, status: null },
        resolvedPlanSlug: null,
        slotsLimit: SUBSCRIPTION_SLOTS_LIMIT_FALLBACK,
      })
    ).toBeNull();
  });
});

describe('resolveBillingCurrentPlanSlug — new user initial checkout', () => {
  const noSubscriptionBilling = {
    plan: null,
    status: null,
    hasPremiumAccess: false,
  } as const;

  test.each(['explorer', 'collector', 'archivist'] as const)(
    'new user choosing %s skips plan-change confirmation',
    (targetPlanSlug) => {
      expect(
        shouldConfirmSubscriptionPlanChange(
          resolveBillingCurrentPlanSlug({
            billing: noSubscriptionBilling,
            resolvedPlanSlug: null,
            slotsLimit: SUBSCRIPTION_SLOTS_LIMIT_FALLBACK,
          }),
          targetPlanSlug
        )
      ).toBe(false);
    }
  );

  test.each(['explorer', 'collector', 'archivist'] as const)(
    'new user choosing %s uses initial checkout intent',
    (targetPlanSlug) => {
      expect(
        resolveSubscriptionCheckoutIntent({
          currentPlanSlug: null,
          targetPlanSlug,
          billing: noSubscriptionBilling,
          slotsLimit: SUBSCRIPTION_SLOTS_LIMIT_FALLBACK,
        })
      ).toBeUndefined();
    }
  );
});

describe('resolveBillingCurrentPlanSlug — existing subscription plan change', () => {
  test('active Explorer → Collector requires confirmation', () => {
    expect(
      shouldConfirmSubscriptionPlanChange(
        resolveBillingCurrentPlanSlug({
          billing: { plan: 'explorer', status: 'active' },
          resolvedPlanSlug: 'explorer',
          slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        }),
        'collector'
      )
    ).toBe(true);
  });

  test('active Archivist → Explorer requires confirmation', () => {
    expect(
      shouldConfirmSubscriptionPlanChange(
        resolveBillingCurrentPlanSlug({
          billing: { plan: 'archivist', status: 'active' },
          resolvedPlanSlug: 'archivist',
          slotsLimit: PLAN_CATALOG.archivist.slotsLimit,
        }),
        'explorer'
      )
    ).toBe(true);
  });
});

describe('resolveSubscriptionCheckoutIntent', () => {
  test('returns upgrade for mid-cycle higher tier', () => {
    expect(
      resolveSubscriptionCheckoutIntent({
        currentPlanSlug: 'explorer',
        targetPlanSlug: 'archivist',
        billing: {
          plan: 'explorer',
          status: 'active',
          hasPremiumAccess: true,
        },
      })
    ).toBe('upgrade');
  });

  test('returns undefined for initial purchase', () => {
    expect(
      resolveSubscriptionCheckoutIntent({
        currentPlanSlug: null,
        targetPlanSlug: 'explorer',
        billing: {
          plan: null,
          status: null,
          hasPremiumAccess: false,
        },
      })
    ).toBeUndefined();
  });

  test('uses billing.plan when resolved plan slug is missing', () => {
    expect(
      resolveSubscriptionCheckoutIntent({
        currentPlanSlug: null,
        targetPlanSlug: 'collector',
        billing: {
          plan: 'explorer',
          status: 'active',
          hasPremiumAccess: true,
        },
      })
    ).toBe('upgrade');
  });

  test('returns upgrade when paid period ended on cancel_at_period_end row', () => {
    expect(
      resolveSubscriptionCheckoutIntent({
        currentPlanSlug: 'collector',
        targetPlanSlug: 'archivist',
        billing: {
          plan: 'collector',
          status: 'cancel_at_period_end',
          hasPremiumAccess: false,
        },
      })
    ).toBe('upgrade');
  });
});

describe('getPlanAmountRub', () => {
  test('returns billing QA test price for all plans', () => {
    expect(getPlanAmountRub('explorer')).toBe(1);
    expect(getPlanAmountRub('collector')).toBe(1);
    expect(getPlanAmountRub('archivist')).toBe(1);
  });
});

describe('formatPlanStatusLabel', () => {
  test('formats active plan label', () => {
    expect(formatPlanStatusLabel('collector', true, 'en')).toBe('Collector · Active support');
  });

  test('formats inactive plan label', () => {
    expect(formatPlanStatusLabel('explorer', false, 'ru')).toBe('Explorer · поддержка неактивна');
  });
});

describe('formatCollectionMenuSubtitle', () => {
  test('formats explorer with one artist', () => {
    expect(formatCollectionMenuSubtitle('explorer', 1, 'en')).toBe('Explorer • 1 artist');
  });

  test('formats collector with two artists', () => {
    expect(formatCollectionMenuSubtitle('collector', 2, 'en')).toBe('Collector • 2 artists');
  });

  test('formats archivist with three artists', () => {
    expect(formatCollectionMenuSubtitle('archivist', 3, 'en')).toBe('Archivist • 3 artists');
  });

  test('formats no active plan when plan slug is missing', () => {
    expect(formatCollectionMenuSubtitle(null, 0, 'en')).toBe('No active plan');
    expect(formatCollectionMenuSubtitle(null, 0, 'ru')).toBe('Нет активного плана');
  });

  test('formats Russian artist plural forms', () => {
    expect(formatCollectionMenuSubtitle('explorer', 1, 'ru')).toBe('Explorer • 1 артист');
    expect(formatCollectionMenuSubtitle('collector', 2, 'ru')).toBe('Collector • 2 артиста');
    expect(formatCollectionMenuSubtitle('archivist', 5, 'ru')).toBe('Archivist • 5 артистов');
  });
});

describe('isCollectionOverPlanLimit', () => {
  test('detects overage', () => {
    expect(isCollectionOverPlanLimit(3, 2)).toBe(true);
  });

  test('returns false when within limit', () => {
    expect(isCollectionOverPlanLimit(2, 3)).toBe(false);
  });
});

describe('shouldShowCheckoutAutopaymentDisclosure', () => {
  test('shows for new-user checkout path', () => {
    expect(
      shouldShowCheckoutAutopaymentDisclosure({
        planSlug: 'explorer',
        currentPlanSlug: null,
        isPremium: false,
      })
    ).toBe(true);
  });

  test('shows for expired renew path', () => {
    expect(
      shouldShowCheckoutAutopaymentDisclosure({
        planSlug: 'explorer',
        currentPlanSlug: 'explorer',
        isPremium: false,
      })
    ).toBe(true);
  });

  test('hides for current active plan', () => {
    expect(
      shouldShowCheckoutAutopaymentDisclosure({
        planSlug: 'explorer',
        currentPlanSlug: 'explorer',
        isPremium: true,
      })
    ).toBe(false);
  });

  test('hides for scheduled downgrade cancel action', () => {
    expect(
      shouldShowCheckoutAutopaymentDisclosure({
        planSlug: 'explorer',
        currentPlanSlug: 'collector',
        scheduledTargetPlanSlug: 'explorer',
        isPremium: true,
      })
    ).toBe(false);
  });

  test('hides for upgrade switch that opens confirm modal first', () => {
    expect(
      shouldShowCheckoutAutopaymentDisclosure({
        planSlug: 'archivist',
        currentPlanSlug: 'explorer',
        isPremium: true,
      })
    ).toBe(false);
  });
});
