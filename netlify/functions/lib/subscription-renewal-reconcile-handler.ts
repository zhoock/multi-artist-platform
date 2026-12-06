/**
 * Periodic QStash callback: repair renewal schedules only.
 * Does not create payments or call the renewal charge engine.
 */

import { resolveSubscriptionRenewalReconcileUrl } from './subscription-qstash-client';
import { isSubscriptionQStashEnabled } from './subscription-qstash-flags';
import { verifyQStashSignature } from './subscription-qstash-receiver';
import {
  reconcileSubscriptionRenewalSchedules,
  type RenewalScheduleReconcileResult,
} from './subscription-renewal-schedule-reconcile';

export type RenewalReconcileHandlerResult = {
  ok: boolean;
  statusCode: number;
  outcome: 'unauthorized' | 'disabled' | 'reconciled';
  schedule: RenewalScheduleReconcileResult | null;
};

function readHeader(headers: Record<string, string | undefined>, name: string): string {
  const direct = headers[name];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const lower = headers[name.toLowerCase()];
  if (typeof lower === 'string' && lower.trim()) return lower.trim();
  return '';
}

export async function processSubscriptionRenewalReconcile(
  params: {
    body: string;
    headers: Record<string, string | undefined>;
  },
  options: { skipSignatureVerification?: boolean; now?: Date } = {}
): Promise<RenewalReconcileHandlerResult> {
  if (!isSubscriptionQStashEnabled()) {
    return { ok: false, statusCode: 503, outcome: 'disabled', schedule: null };
  }

  if (!options.skipSignatureVerification) {
    const signature = readHeader(params.headers, 'upstash-signature');
    if (!signature) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized', schedule: null };
    }
    const valid = await verifyQStashSignature({
      body: params.body,
      signature,
      url: resolveSubscriptionRenewalReconcileUrl(),
    });
    if (!valid) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized', schedule: null };
    }
  }

  const schedule = await reconcileSubscriptionRenewalSchedules(50, options.now ?? new Date());
  return { ok: true, statusCode: 200, outcome: 'reconciled', schedule };
}
