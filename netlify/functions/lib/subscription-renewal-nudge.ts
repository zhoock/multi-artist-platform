/**
 * Read-path nudge (e.g. GET /api/my-archive).
 * When QStash scheduling is on, this only queues a schedule sync — it does not charge.
 * Charging remains for local setups where QStash scheduling is off.
 */

import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import { resolveSchedulerRunMode } from './subscription-renewal-scheduler-mode';
import { isSubscriptionQStashScheduleEnabled } from './subscription-qstash-flags';
import {
  attemptRenewalChargeForSubscription,
  listChargeReadySubscriptionIds,
  reconcileRenewalClaimBlockers,
} from './subscription-renewal-engine';
import { getViewerSubscription, type Subscription } from './subscriptions';

export async function nudgeRenewalChargeIfDueForUser(
  userId: string,
  now: Date = new Date(),
  subscriptionPreloaded?: Subscription | null
): Promise<void> {
  if (!isSubscriptionAutoRenewEnabled()) return;

  const subscription =
    subscriptionPreloaded === undefined
      ? await getViewerSubscription(userId)
      : subscriptionPreloaded;
  if (!subscription?.id) return;

  if (isSubscriptionQStashScheduleEnabled()) {
    const { queueRenewalScheduleSync } = await import('./subscription-renewal-schedule');
    queueRenewalScheduleSync(subscription.id);
    return;
  }

  if (resolveSchedulerRunMode().mode !== 'live') return;

  const chargeReadyIds = await listChargeReadySubscriptionIds(now);
  if (!chargeReadyIds.includes(subscription.id)) return;

  await reconcileRenewalClaimBlockers(subscription.id);
  await attemptRenewalChargeForSubscription(subscription.id, now);
}
