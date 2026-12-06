/**
 * Upstash QStash publish/cancel helpers for subscription renewal ticks.
 */

import type { Client } from '@upstash/qstash';

import type { RenewalTickPayload } from './subscription-renewal-schedule';

export type QStashPublishResult = {
  messageId: string;
  deduplicated: boolean;
};

let clientInstance: Client | null = null;
let clientPromise: Promise<Client | null> | null = null;

export function resetQStashClientForTests(): void {
  clientInstance = null;
  clientPromise = null;
}

function getToken(): string | null {
  const token = process.env.QSTASH_TOKEN?.trim();
  return token || null;
}

/** Lazy load — keeps Jest from parsing @upstash/qstash (ESM) unless publishing. */
export async function getQStashClient(): Promise<Client | null> {
  const token = getToken();
  if (!token) return null;
  if (clientInstance) return clientInstance;
  if (!clientPromise) {
    clientPromise = import('@upstash/qstash').then(({ Client: QStashClient }) => {
      clientInstance = new QStashClient({ token });
      return clientInstance;
    });
  }
  return clientPromise;
}

function resolvePublicAppBase(): string | null {
  const base = process.env.PUBLIC_APP_URL?.trim() || process.env.URL?.trim();
  return base ? base.replace(/\/$/, '') : null;
}

/** Public URL QStash POSTs to — must match Receiver.verify url. */
export function resolveSubscriptionRenewalTickUrl(): string | null {
  const explicit = process.env.SUBSCRIPTION_RENEWAL_TICK_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const base = resolvePublicAppBase();
  if (!base) return null;

  return `${base}/api/internal/subscription-renewal-tick`;
}

/**
 * Schedule repair only. Every 15 minutes = 96 messages/day, leaving headroom
 * under the QStash free daily cap for per-subscription renewal messages.
 */
export const SUBSCRIPTION_RENEWAL_RECONCILE_CRON = '*/15 * * * *';

/** Public URL for the periodic schedule-repair callback. */
export function resolveSubscriptionRenewalReconcileUrl(): string | null {
  const explicit = process.env.SUBSCRIPTION_RENEWAL_RECONCILE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const base = resolvePublicAppBase();
  if (!base) return null;

  return `${base}/api/internal/subscription-renewal-reconcile`;
}

function qstashApiBase(): string {
  return (process.env.QSTASH_URL?.trim() || 'https://qstash.upstash.io').replace(/\/$/, '');
}

type QStashScheduleRecord = {
  scheduleId?: string;
  destination?: string;
  cron?: string;
};

/**
 * Creates or reuses one QStash schedule that POSTs to the reconcile endpoint.
 * Does not publish renewal charges. Call only during an approved cutover.
 */
export async function ensureSubscriptionRenewalReconcileSchedule(): Promise<{
  scheduleId: string;
  created: boolean;
} | null> {
  const token = getToken();
  const destination = resolveSubscriptionRenewalReconcileUrl();
  if (!token || !destination) return null;

  const headers = { Authorization: `Bearer ${token}` };
  const listResponse = await fetch(`${qstashApiBase()}/v2/schedules`, { headers });
  if (!listResponse.ok) {
    throw new Error(`qstash_list_schedules_${listResponse.status}`);
  }

  const listed = (await listResponse.json()) as
    | QStashScheduleRecord[]
    | { schedules?: QStashScheduleRecord[] };
  const schedules = Array.isArray(listed) ? listed : (listed.schedules ?? []);
  const existing = schedules.find((item) => item.destination === destination && item.scheduleId);
  if (existing?.scheduleId) {
    return { scheduleId: existing.scheduleId, created: false };
  }

  const createResponse = await fetch(
    `${qstashApiBase()}/v2/schedules/${encodeURIComponent(destination)}`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'Upstash-Cron': SUBSCRIPTION_RENEWAL_RECONCILE_CRON,
        'Upstash-Retries': '3',
        'Upstash-Label': 'subscription-renewal-reconcile',
      },
      body: '{}',
    }
  );
  if (!createResponse.ok) {
    throw new Error(`qstash_create_schedule_${createResponse.status}`);
  }
  const created = (await createResponse.json()) as { scheduleId?: string };
  if (!created.scheduleId) {
    throw new Error('qstash_create_schedule_missing_id');
  }
  return { scheduleId: created.scheduleId, created: true };
}

export async function publishRenewalTickMessage(params: {
  url: string;
  body: RenewalTickPayload;
  /** Unix timestamp in seconds (absolute). */
  notBefore: number;
  deduplicationId: string;
}): Promise<QStashPublishResult | null> {
  const client = await getQStashClient();
  if (!client) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const notBefore = Math.max(params.notBefore, nowSec);

  const result = await client.publishJSON({
    url: params.url,
    body: params.body,
    notBefore,
    deduplicationId: params.deduplicationId,
    retries: 3,
    label: 'subscription-renewal',
  });

  return {
    messageId: result.messageId,
    deduplicated: Boolean(result.deduplicated),
  };
}

export async function cancelQStashMessage(messageId: string): Promise<boolean> {
  const id = messageId?.trim();
  if (!id) return false;

  const client = await getQStashClient();
  if (!client) return false;

  try {
    await client.messages.cancel(id);
    return true;
  } catch {
    return false;
  }
}
