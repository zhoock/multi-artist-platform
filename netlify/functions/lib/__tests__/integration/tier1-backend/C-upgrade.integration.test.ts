/**
 * Group C — Upgrade (tier1-backend)
 */

import { describe, expect, test } from '@jest/globals';

import { query } from '../../../db';
import { attachDevSucceededSubscriptionCheckout } from '../../../complete-dev-payment';
import {
  activateArtistsInArchive,
  ArchiveSlotsLimitError,
  getMyArchiveForUser,
} from '../../../archive';
import {
  createPendingSubscriptionPayment,
  getPlanSlotsLimit,
  getSubscriptionPaymentByInternalId,
} from '../../../subscription-billing';
import { hasPremiumAccess } from '../../../subscription-access';
import { mapDevSubscriptionPaymentToProviderPayment } from '../../../subscription-provider-payment';
import { processSubscriptionProviderPaymentForRow } from '../../../subscription-payment-router';
import { setActiveE2eContext } from '../../helpers/subscription-e2e-context';
import {
  buildSnapshotFromSubscription,
  expectBillingSnapshot,
  expectInvariantSet,
  expectSubscriptionState,
} from '../../helpers/subscription-e2e-assertions';
import {
  createE2eContext,
  TEST_USER_ARTIST_A,
  TEST_USER_ARTIST_B,
  TEST_USER_ARTIST_C,
} from '../../helpers/subscription-e2e-fixtures';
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

registerTier1BackendHooks();

const SCENARIOS: E2eScenarioMeta[] = [
  {
    id: 'C-ON-001',
    title: 'upgrade from active',
    priority: 'P0',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'C-ON-002',
    title: 'upgrade from cancel_at_period_end',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'C-ON-003',
    title: 'upgrade from past_due in grace',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'C-ON-004',
    title: 'duplicate upgrade checkout',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'C-ON-005',
    title: 'webhook replay upgrade',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
  {
    id: 'C-OFF-006',
    title: 'flag OFF upgrade as initial checkout',
    priority: 'P2',
    flags: ['off'],
    tier: 'tier1-backend',
  },
  {
    id: 'C-ON-007',
    title: 'archive deactivated on upgrade so user rebuilds collection',
    priority: 'P1',
    flags: ['on'],
    tier: 'tier1-backend',
  },
];

const P0_IDS = new Set(['C-ON-001', 'C-ON-007']);
const flagOnDbTest =
  isE2eDatabaseConfigured() && process.env.SUBSCRIPTION_AUTO_RENEW_ENABLED === 'true'
    ? test
    : test.skip;

describe('Group C — Upgrade @tier1', () => {
  flagOnDbTest(buildTaggedTestName(SCENARIOS[0]!), async () => {
    await withFrozenTime(async () => {
      const ctx = createE2eContext('C-ON-001', { frozenNow: E2E_TIME_ANCHOR });
      setActiveE2eContext(ctx);

      await seedSubscription({
        userId: ctx.userId,
        status: 'active',
        plan: 'explorer',
        slotsLimit: getPlanSlotsLimit('explorer'),
        expiresAt: new Date('2026-09-03T00:00:00.000Z'),
        paymentMethodId: 'pm-upgrade-existing',
        nextChargeAt: new Date('2026-09-03T00:00:00.000Z'),
      });

      const subscriptionPaymentId = await createPendingSubscriptionPayment(
        ctx.userId,
        'collector',
        'upgrade'
      );
      const { paymentId } = await attachDevSucceededSubscriptionCheckout({ subscriptionPaymentId });
      const row = await getSubscriptionPaymentByInternalId(subscriptionPaymentId, ctx.userId);
      if (!row) throw new Error('payment row missing');

      const providerPayment = mapDevSubscriptionPaymentToProviderPayment(row, paymentId, {
        devMode: true,
      });
      if (!providerPayment) throw new Error('provider payment missing');

      const result = await processSubscriptionProviderPaymentForRow(
        providerPayment,
        ctx.userId,
        row.kind,
        { devMode: true }
      );
      expect(result.subscriptionActivated).toBe(true);

      const subscription = await loadSubscriptionForUser(ctx.userId);
      await expectSubscriptionState(
        subscription,
        {
          status: 'active',
          plan: 'collector',
          slotsLimit: getPlanSlotsLimit('collector'),
        },
        { context: ctx }
      );

      expect(hasPremiumAccess(subscription, E2E_TIME_ANCHOR)).toBe(true);

      const snapshot = buildSnapshotFromSubscription(subscription, E2E_TIME_ANCHOR);
      await expectBillingSnapshot(snapshot, {
        plan: 'collector',
        slotsLimit: getPlanSlotsLimit('collector'),
        hasPremiumAccess: true,
      });

      if (subscription) {
        await expectInvariantSet(
          subscription,
          { violations: [] },
          { context: ctx, now: E2E_TIME_ANCHOR }
        );
      }
    }, E2E_TIME_ANCHOR);
  });

  flagOnDbTest(buildTaggedTestName(SCENARIOS[6]!), async () => {
    await withFrozenTime(async () => {
      const ctx = createE2eContext('C-ON-007', { frozenNow: E2E_TIME_ANCHOR });
      setActiveE2eContext(ctx);

      await seedSubscription({
        userId: ctx.userId,
        status: 'active',
        plan: 'explorer',
        slotsLimit: getPlanSlotsLimit('explorer'),
        expiresAt: new Date('2026-09-03T00:00:00.000Z'),
        paymentMethodId: 'pm-upgrade-archive',
        nextChargeAt: new Date('2026-09-03T00:00:00.000Z'),
      });

      await seedTestUser(TEST_USER_ARTIST_B, 'artist-b@pr10-e2e.test');
      await seedArchiveArtists(ctx.userId, [
        {
          artistUserId: TEST_USER_ARTIST_A,
          isActive: true,
          lockedUntil: new Date('2026-09-03T00:00:00.000Z'),
        },
        {
          artistUserId: TEST_USER_ARTIST_B,
          isActive: false,
          lockedUntil: null,
        },
      ]);

      const giftArtistId = TEST_USER_ARTIST_C;
      const giftSenderId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
      await seedTestUser(giftArtistId, 'gift-artist@pr10-e2e.test');
      await seedTestUser(giftSenderId, 'gift-sender@pr10-e2e.test');
      await query(
        `INSERT INTO collection_card_gifts (
           sender_user_id, recipient_user_id, artist_user_id, idempotency_key
         ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
        [giftSenderId, ctx.userId, giftArtistId, '11111111-1111-4111-8111-111111111111']
      );

      const subscriptionPaymentId = await createPendingSubscriptionPayment(
        ctx.userId,
        'collector',
        'upgrade'
      );
      const { paymentId } = await attachDevSucceededSubscriptionCheckout({ subscriptionPaymentId });
      const row = await getSubscriptionPaymentByInternalId(subscriptionPaymentId, ctx.userId);
      if (!row) throw new Error('payment row missing');

      const providerPayment = mapDevSubscriptionPaymentToProviderPayment(row, paymentId, {
        devMode: true,
      });
      if (!providerPayment) throw new Error('provider payment missing');

      await processSubscriptionProviderPaymentForRow(providerPayment, ctx.userId, row.kind, {
        devMode: true,
      });

      const remaining = await query<{ artist_user_id: string; is_active: boolean }>(
        `SELECT artist_user_id, is_active
         FROM user_archive
         WHERE user_id = $1::uuid
         ORDER BY artist_user_id`,
        [ctx.userId]
      );
      expect(remaining.rows).toHaveLength(2);
      expect(remaining.rows.every((archiveRow) => archiveRow.is_active === false)).toBe(true);

      const gifts = await query<{ artist_user_id: string }>(
        `SELECT artist_user_id FROM collection_card_gifts WHERE recipient_user_id = $1::uuid`,
        [ctx.userId]
      );
      expect(gifts.rows).toEqual([{ artist_user_id: giftArtistId }]);

      const afterUpgrade = await getMyArchiveForUser(ctx.userId);
      expect(afterUpgrade.slotsUsed).toBe(0);
      expect(afterUpgrade.slotsLimit).toBe(getPlanSlotsLimit('collector'));
      expect(afterUpgrade.inactiveCount).toBe(2);

      await expect(activateArtistsInArchive(ctx.userId, [TEST_USER_ARTIST_A])).resolves.toBe(1);
      await expect(
        activateArtistsInArchive(ctx.userId, [TEST_USER_ARTIST_B, giftArtistId])
      ).resolves.toBe(1);

      const rebuilt = await getMyArchiveForUser(ctx.userId);
      expect(rebuilt.slotsUsed).toBe(getPlanSlotsLimit('collector'));
      expect(rebuilt.slotsLimit).toBe(getPlanSlotsLimit('collector'));

      await expect(activateArtistsInArchive(ctx.userId, [giftArtistId])).rejects.toBeInstanceOf(
        ArchiveSlotsLimitError
      );
    }, E2E_TIME_ANCHOR);
  });

  registerScenarioTodos(SCENARIOS.filter((s) => !P0_IDS.has(s.id)));
});
