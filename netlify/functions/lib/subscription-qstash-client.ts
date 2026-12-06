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

/** Public URL QStash POSTs to — must match Receiver.verify url. */
export function resolveSubscriptionRenewalTickUrl(): string | null {
  const explicit = process.env.SUBSCRIPTION_RENEWAL_TICK_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const base = process.env.PUBLIC_APP_URL?.trim() || process.env.URL?.trim();
  if (!base) return null;

  return `${base.replace(/\/$/, '')}/api/internal/subscription-renewal-tick`;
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
