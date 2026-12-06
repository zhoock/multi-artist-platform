/**
 * Periodic QStash callback: repair unresolved renewal payments and QStash schedules.
 * Does not call the renewal charge engine (no new tick charges).
 */

import { resolveSubscriptionRenewalReconcileUrl } from './subscription-qstash-client';
import { isSubscriptionQStashEnabled } from './subscription-qstash-flags';
import type { RenewalReconcileCycleResult } from './subscription-renewal-reconcile';
import { runSubscriptionRenewalRecoveryCycle } from './subscription-renewal-recovery-engine';
import { verifyQStashSignature } from './subscription-qstash-receiver';
import type { RenewalScheduleReconcileResult } from './subscription-renewal-schedule-reconcile';

const DEFAULT_SCHEDULE_RECONCILE_LIMIT = 50;

export type RenewalReconcileHandlerResult = {
  ok: boolean;
  statusCode: number;
  outcome: 'unauthorized' | 'disabled' | 'reconciled';
  /** PR-3b unresolved renewal payment reconciliation. */
  payment: RenewalReconcileCycleResult | null;
  schedule: RenewalScheduleReconcileResult | null;
  orphanReconcileRan?: boolean;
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
    return { ok: false, statusCode: 503, outcome: 'disabled', payment: null, schedule: null };
  }

  if (!options.skipSignatureVerification) {
    const signature = readHeader(params.headers, 'upstash-signature');
    if (!signature) {
      return {
        ok: false,
        statusCode: 401,
        outcome: 'unauthorized',
        payment: null,
        schedule: null,
      };
    }
    const valid = await verifyQStashSignature({
      body: params.body,
      signature,
      url: resolveSubscriptionRenewalReconcileUrl(),
    });
    if (!valid) {
      return {
        ok: false,
        statusCode: 401,
        outcome: 'unauthorized',
        payment: null,
        schedule: null,
      };
    }
  }

  const recovery = await runSubscriptionRenewalRecoveryCycle(options.now ?? new Date(), {
    scheduleLimit: DEFAULT_SCHEDULE_RECONCILE_LIMIT,
  });

  return {
    ok: true,
    statusCode: 200,
    outcome: 'reconciled',
    payment: recovery.paymentReconcile,
    schedule: recovery.scheduleReconcile,
    orphanReconcileRan: recovery.orphanReconcileRan,
  };
}
