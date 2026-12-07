/**
 * QStash tick payload vs DB schedule alignment and lag repair (publish ahead of commit).
 */

import { createHash } from 'crypto';

import {
  renewalScheduleDueAtIso,
  renewalScheduleDueAtMatches,
} from './subscription-renewal-schedule-due';

export type RenewalScheduleIntent = 'charge' | 'period_end';

export type RenewalTickPayload = {
  subscriptionId: string;
  scheduleGeneration: number;
  intent: RenewalScheduleIntent;
  dueAt: string;
};

export type SubscriptionScheduleTickRow = {
  renewal_schedule_generation: number;
  renewal_schedule_due_at: Date | null;
  renewal_schedule_intent: RenewalScheduleIntent | null;
};

export function tickPayloadMatchesScheduleRow(
  payload: RenewalTickPayload,
  row: SubscriptionScheduleTickRow
): boolean {
  if ((row.renewal_schedule_generation ?? 0) !== payload.scheduleGeneration) {
    return false;
  }
  if (row.renewal_schedule_intent !== payload.intent) {
    return false;
  }
  if (!renewalScheduleDueAtMatches(row.renewal_schedule_due_at, payload.dueAt)) {
    return false;
  }
  return true;
}

export type ScheduleMetadataLagKind = 'generation' | 'due_at' | 'intent';

/** Payload is one generation ahead of DB with matching billing slot (orphan QStash publish). */
export function isAdoptableScheduleMetadataLag(
  payload: RenewalTickPayload,
  row: SubscriptionScheduleTickRow
): boolean {
  const rowGen = row.renewal_schedule_generation ?? 0;
  if (payload.scheduleGeneration !== rowGen + 1) {
    return false;
  }
  if (row.renewal_schedule_intent != null && row.renewal_schedule_intent !== payload.intent) {
    return false;
  }
  if (
    row.renewal_schedule_due_at != null &&
    !renewalScheduleDueAtMatches(row.renewal_schedule_due_at, payload.dueAt)
  ) {
    return false;
  }
  return true;
}

export function buildRenewalTickDeduplicationId(
  subscriptionId: string,
  scheduleGeneration: number,
  dueAt: Date | string,
  replacementOfMessageId?: string
): string {
  const base = `subscription-renewal-${subscriptionId}-g${scheduleGeneration}-${renewalScheduleDueAtIso(
    dueAt instanceof Date ? dueAt : new Date(dueAt)
  )}`;
  if (!replacementOfMessageId) return base;
  const suffix = createHash('sha256').update(replacementOfMessageId).digest('hex').slice(0, 16);
  return `${base}-r-${suffix}`;
}
