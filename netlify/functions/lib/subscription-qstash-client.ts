/**
 * Upstash QStash publish/cancel helpers for subscription renewal ticks.
 */

import type { Client } from '@upstash/qstash';

import type { RenewalTickPayload } from './subscription-renewal-schedule';

/**
 * Current QStash publish API keeps a deduplication id for 10 minutes
 * (OpenAPI Upstash-Deduplication-Id). The SDK 2.13 comment still says 90 days.
 */
export const QSTASH_DEDUPLICATION_WINDOW_MS = 10 * 60 * 1000;

/**
 * Republish an unknown message only while the attempt is this much younger than
 * the documented window. 30s covers clock skew and the delay until QStash
 * records the id. Nine minutes is still inside. Nine minutes 30 seconds is not.
 */
export const QSTASH_DEDUPLICATION_SAFETY_MARGIN_MS = 30 * 1000;

export const QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS =
  QSTASH_DEDUPLICATION_WINDOW_MS - QSTASH_DEDUPLICATION_SAFETY_MARGIN_MS;

export function unknownPublishMayRepublish(attemptedAt: Date, now: Date): boolean {
  return now.getTime() - attemptedAt.getTime() < QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS;
}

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

/** Public URL for addressed renewal recovery (payment attempt or schedule). */
export function resolveSubscriptionRenewalRecoverUrl(): string | null {
  const explicit = process.env.SUBSCRIPTION_RENEWAL_RECOVER_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const base = resolvePublicAppBase();
  if (!base) return null;

  return `${base}/api/internal/subscription-renewal-recover`;
}

export type RenewalRecoveryKind = 'payment' | 'schedule';

export type RenewalRecoveryBody = {
  kind: RenewalRecoveryKind;
  reason: string;
  subscriptionPaymentId?: string;
  subscriptionId?: string;
  /** 1-based payment recovery delivery index (persists in raw_last_event). */
  recoveryAttempt?: number;
};

type QStashMessageRecord = {
  messageId?: string;
  state?: string;
};

/**
 * GET /v2/messages/{id}. A 404 means the message left the in-flight store, which
 * also happens shortly after DELIVERED. Do not treat that as FAILED.
 * Replacement decisions use getRenewalTickDeliveryVerdict.
 */
export async function getQStashMessageLifecycleState(
  messageId: string
): Promise<'active' | 'terminal' | 'missing' | 'unknown'> {
  const id = messageId?.trim();
  if (!id) return 'unknown';

  const token = getToken();
  if (!token) return 'unknown';

  try {
    const response = await fetch(`${qstashApiBase()}/v2/messages/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 404) return 'missing';
    if (!response.ok) return 'unknown';
    const data = (await response.json()) as QStashMessageRecord;
    const state = (data.state ?? '').toUpperCase();
    if (['DELIVERED', 'FAILED', 'CANCELED', 'CANCELLED', 'ERROR'].includes(state)) {
      return 'terminal';
    }
    if (['CREATED', 'ACTIVE', 'SCHEDULED', 'RETRY', 'IN_PROGRESS'].includes(state)) {
      return 'active';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export type RenewalScheduleTickHealth = 'active' | 'inactive' | 'unknown';

/**
 * Latest log state for one message.
 * `failed` is the only state that may be replaced. `unknown` includes a 404
 * from GET /v2/messages, which also happens after a successful delivery.
 */
export type QStashTickVerdict = 'in_progress' | 'delivered' | 'failed' | 'canceled' | 'unknown';

export function classifyQStashLogState(state: string | null | undefined): QStashTickVerdict {
  switch ((state ?? '').toUpperCase()) {
    case 'CREATED':
    case 'ACTIVE':
    case 'RETRY':
    case 'ERROR':
    case 'IN_PROGRESS':
    case 'CANCEL_REQUESTED':
      return 'in_progress';
    case 'DELIVERED':
      return 'delivered';
    case 'FAILED':
      return 'failed';
    case 'CANCELLED':
    case 'CANCELED':
      return 'canceled';
    default:
      return 'unknown';
  }
}

type QStashLogEntry = { state?: string; time?: number };

/** Latest log for messageId. Empty logs plus a live GET mean the message is still stored. */
export async function getRenewalTickDeliveryVerdict(
  messageId: string | null | undefined
): Promise<QStashTickVerdict> {
  const id = messageId?.trim();
  if (!id) return 'unknown';
  const token = getToken();
  if (!token) return 'unknown';

  try {
    const logsResponse = await fetch(
      `${qstashApiBase()}/v2/logs?messageId=${encodeURIComponent(id)}&count=100`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!logsResponse.ok) return 'unknown';
    const body = (await logsResponse.json()) as {
      logs?: QStashLogEntry[];
      events?: QStashLogEntry[];
    };
    const logs = body.logs ?? body.events ?? [];
    if (logs.length > 0) {
      const latest = logs.reduce((best, entry) =>
        (entry.time ?? 0) >= (best.time ?? 0) ? entry : best
      );
      return classifyQStashLogState(latest.state);
    }

    const live = await fetch(`${qstashApiBase()}/v2/messages/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (live.status === 200) return 'in_progress';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Classifies stored renewal tick message for schedule sync decisions (fail closed on unknown). */
export async function evaluateRenewalScheduleTickHealth(
  messageId: string | null | undefined
): Promise<RenewalScheduleTickHealth> {
  const verdict = await getRenewalTickDeliveryVerdict(messageId);
  if (verdict === 'in_progress') return 'active';
  if (verdict === 'failed') return 'inactive';
  return 'unknown';
}

/** True only when logs show FAILED after retries are exhausted. */
export async function isRenewalScheduleMessageInactive(
  messageId: string | null | undefined
): Promise<boolean> {
  return (await evaluateRenewalScheduleTickHealth(messageId)) === 'inactive';
}

export type RenewalRecoveryPublishOutcome =
  | { status: 'published'; messageId: string; deduplicated: boolean }
  | {
      status: 'confirmed_failure';
      reason: 'missing_config' | 'publish_rejected';
      detail?: string;
    }
  | { status: 'ambiguous_failure'; error: string };

function qstashPublishErrorStatus(error: unknown): number | null {
  if (error == null || typeof error !== 'object') return null;
  const record = error as { status?: unknown; statusCode?: unknown };
  const code = record.status ?? record.statusCode;
  return typeof code === 'number' && Number.isFinite(code) ? code : null;
}

/** Confirmed = request rejected before durable accept; ambiguous = may have reached QStash. */
export function classifyQStashRecoveryPublishError(
  error: unknown
): 'confirmed_failure' | 'ambiguous_failure' {
  const status = qstashPublishErrorStatus(error);
  if (status != null) {
    if (status === 408 || status === 429 || status >= 500) return 'ambiguous_failure';
    if (status >= 400 && status < 500) return 'confirmed_failure';
    return 'ambiguous_failure';
  }
  const message = error instanceof Error ? error.message : String(error);
  if (
    /timeout|timed out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|network|fetch failed|EAI_AGAIN/i.test(
      message
    )
  ) {
    return 'ambiguous_failure';
  }
  return 'ambiguous_failure';
}

export async function publishRenewalRecoveryMessage(params: {
  body: RenewalRecoveryBody;
  deduplicationId: string;
  /** Seconds from now before delivery (bounded backoff). */
  notBeforeOffsetSec?: number;
}): Promise<RenewalRecoveryPublishOutcome> {
  const client = await getQStashClient();
  const url = resolveSubscriptionRenewalRecoverUrl();
  if (!client || !url) {
    return { status: 'confirmed_failure', reason: 'missing_config' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const offset = Math.max(0, Math.min(params.notBeforeOffsetSec ?? 0, 900));
  const notBefore = nowSec + offset;

  try {
    const result = await client.publishJSON({
      url,
      body: params.body,
      notBefore,
      deduplicationId: params.deduplicationId,
      retries: 3,
      label: 'subscription-renewal-recover',
    });

    if (!result?.messageId?.trim()) {
      return {
        status: 'confirmed_failure',
        reason: 'publish_rejected',
        detail: 'missing_message_id',
      };
    }

    return {
      status: 'published',
      messageId: result.messageId,
      deduplicated: Boolean(result.deduplicated),
    };
  } catch (error) {
    if (classifyQStashRecoveryPublishError(error) === 'confirmed_failure') {
      return {
        status: 'confirmed_failure',
        reason: 'publish_rejected',
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    return {
      status: 'ambiguous_failure',
      error: error instanceof Error ? error.message : String(error),
    };
  }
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
