/**
 * Group D — Scheduled downgrade (tier1-backend)
 */

import { describe, expect, test } from '@jest/globals';

import { query } from '../../../db';
import {
  activateArtistsInArchive,
  ArchiveSlotsLimitError,
  getMyArchiveForUser,
} from '../../../archive';
import { getPlanSlotsLimit } from '../../../subscription-billing';
import { fulfillRenewalSubscriptionPayment } from '../../../subscription-renewal-fulfillment';
import { setActiveE2eContext } from '../../helpers/subscription-e2e-context';
import {
  expectBillingSnapshot,
  expectInvariantSet,
  expectSubscriptionState,
} from '../../helpers/subscription-e2e-assertions';
import { createE2eContext } from '../../helpers/subscription-e2e-fixtures';
import { registerScenarioTodos } from '../../helpers/subscription-e2e-scaffold';
import {
  isE2eDatabaseConfigured,
  registerTier1BackendHooks,
} from '../../helpers/subscription-e2e-setup';
import { buildTaggedTestName, type E2eScenarioMeta } from '../../helpers/subscription-e2e-tags';
import { E2E_TIME_ANCHOR, withFrozenTime } from '../../helpers/subscription-e2e-time';
import {
  loadSubscriptionForUser,
  seedArchiveArtists,
  seedSubscription,
  seedTestUser,
} from '../../helpers/subscription-e2e-seed';
import { buildBillingSnapshot } from '../../../subscription-billing-snapshot';

registerTier1BackendHooks();

const SCENARIOS: E2eScenarioMeta[] = [
  {
    id: 'D-ON-001',
    title: 'create scheduled downgrade',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-ON-002',
    title: 'replace scheduled downgrade',
    priority: 'P2',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-ON-003',
    title: 'cancel scheduled downgrade',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-ON-004',
    title: 'renewal applies scheduled downgrade',
    priority: 'P0',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-ON-005',
    title: 'all regular artists deactivated on downgrade',
    priority: 'P0',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-ON-006',
    title: 'schedule blocked when past_due',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-ON-007',
    title: 'scheduled plan survives auto-renew disable',
    priority: 'P2',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'D-OFF-008',
    title: 'schedule endpoint 503 when flag OFF',
    priority: 'P1',
    flags: ['off'],
    tier: 'tier1-backend',
  },
];

const P0_IDS = new Set(['D-ON-004', 'D-ON-005']);
const flagOnDbTest =
  isE2eDatabaseConfigured() && process.env.SUBSCRIPTION_AUTO_RENEW_ENABLED === 'true'
    ? test
    : test.skip;

async function fulfillDevRenewal(userId: string, providerPaymentId: string) {
  return fulfillRenewalSubscriptionPayment({
    userId,
    planSlug: 'explorer',
    providerPaymentId,
    now: E2E_TIME_ANCHOR,
  });
}

describe('Group D — Scheduled downgrade @tier1', () => {
  flagOnDbTest(buildTaggedTestName(SCENARIOS[3]!), async () => {
    await withFrozenTime(async () => {
      const ctx = createE2eContext('D-ON-004', { frozenNow: E2E_TIME_ANCHOR });
      setActiveE2eContext(ctx);

      const sub = await seedSubscription({
        userId: ctx.userId,
        status: 'active',
        plan: 'collector',
        slotsLimit: getPlanSlotsLimit('collector'),
        expiresAt: new Date('2026-08-05T00:00:00.000Z'),
        paymentMethodId: 'pm-d-renewal',
        nextChargeAt: new Date('2026-08-05T00:00:00.000Z'),
        scheduledPlan: 'explorer',
      });

      await fulfillDevRenewal(ctx.userId, 'pay-d-renewal');

      const subscription = await loadSubscriptionForUser(ctx.userId);
      await expectSubscriptionState(
        subscription,
        {
          status: 'active',
          plan: 'explorer',
          slotsLimit: getPlanSlotsLimit('explorer'),
          scheduledPlan: null,
        },
        { context: ctx }
      );

      const snapshot = buildBillingSnapshot(subscription, { now: E2E_TIME_ANCHOR });
      await expectBillingSnapshot(snapshot, {
        plan: 'explorer',
        slotsLimit: getPlanSlotsLimit('explorer'),
        scheduledPlan: null,
      });

      if (subscription) {
        await expectInvariantSet(
          subscription,
          { violations: [] },
          { context: ctx, now: E2E_TIME_ANCHOR }
        );
      }

      void sub;
    }, E2E_TIME_ANCHOR);
  });

  flagOnDbTest(
    buildTaggedTestName(SCENARIOS[4]!),
    async () => {
      await withFrozenTime(async () => {
        const ctx = createE2eContext('D-ON-005', { frozenNow: E2E_TIME_ANCHOR });
        setActiveE2eContext(ctx);

        const periodEnd = new Date('2026-08-05T00:00:00.000Z');
        await seedSubscription({
          userId: ctx.userId,
          status: 'active',
          plan: 'collector',
          slotsLimit: getPlanSlotsLimit('collector'),
          expiresAt: periodEnd,
          paymentMethodId: 'pm-d-excess',
          nextChargeAt: periodEnd,
          scheduledPlan: 'explorer',
        });

        const artistIds = [
          'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
          'cccccccc-dddd-4eee-8fff-000000000000',
        ];
        for (const [index, artistId] of artistIds.entries()) {
          await seedTestUser(artistId, `artist-${index}@pr10-e2e.test`);
        }

        await seedArchiveArtists(
          ctx.userId,
          artistIds.map((artistUserId) => ({
            artistUserId,
            isActive: true,
            lockedUntil: periodEnd,
          }))
        );

        await fulfillDevRenewal(ctx.userId, 'pay-d-excess');

        const remaining = await query<{ artist_user_id: string; is_active: boolean }>(
          `SELECT artist_user_id, is_active
         FROM user_archive
         WHERE user_id = $1::uuid
         ORDER BY artist_user_id`,
          [ctx.userId]
        );
        expect(remaining.rows).toHaveLength(2);
        expect(remaining.rows.every((row) => row.is_active === false)).toBe(true);

        const afterDowngrade = await getMyArchiveForUser(ctx.userId);
        expect(afterDowngrade.slotsUsed).toBe(0);
        expect(afterDowngrade.slotsLimit).toBe(getPlanSlotsLimit('explorer'));
        expect(afterDowngrade.inactiveCount).toBe(2);

        await expect(activateArtistsInArchive(ctx.userId, [artistIds[0]!])).resolves.toBe(1);
        const rebuilt = await getMyArchiveForUser(ctx.userId);
        expect(rebuilt.slotsUsed).toBe(getPlanSlotsLimit('explorer'));
        expect(rebuilt.slotsLimit).toBe(getPlanSlotsLimit('explorer'));

        await expect(activateArtistsInArchive(ctx.userId, [artistIds[1]!])).rejects.toBeInstanceOf(
          ArchiveSlotsLimitError
        );

        const subscription = await loadSubscriptionForUser(ctx.userId);
        await expectSubscriptionState(
          subscription,
          { plan: 'explorer', slotsLimit: getPlanSlotsLimit('explorer') },
          { context: ctx }
        );

        if (subscription) {
          await expectInvariantSet(
            subscription,
            { violations: [] },
            { context: ctx, now: E2E_TIME_ANCHOR }
          );
        }
      }, E2E_TIME_ANCHOR);
    },
    30_000
  );

  registerScenarioTodos(SCENARIOS.filter((s) => !P0_IDS.has(s.id)));
});
