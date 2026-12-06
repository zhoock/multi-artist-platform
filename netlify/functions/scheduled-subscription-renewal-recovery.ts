/**
 * Rare recovery cron (phase 2A): payment reconcile + QStash schedule repair — no mass renewal charges.
 * Gated by SUBSCRIPTION_RENEWAL_RECOVERY_ENABLED (default off in production until explicitly enabled).
 */

import type { Handler } from '@netlify/functions';
import crypto from 'node:crypto';

import {
  authorizeScheduledRenewalInvocation,
  describeSchedulerInvocation,
} from './lib/subscription-renewal-scheduler-auth';
import { runSubscriptionRenewalRecoveryCycle } from './lib/subscription-renewal-recovery-engine';
import {
  logSubscriptionEvent,
  runWithSubscriptionObservability,
  SUBSCRIPTION_LOG_EVENTS,
} from './lib/subscription-observability';

function isRenewalRecoveryEnabled(): boolean {
  const raw = process.env.SUBSCRIPTION_RENEWAL_RECOVERY_ENABLED?.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export const handler: Handler = async (event) => {
  if (!authorizeScheduledRenewalInvocation(event)) {
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_UNAUTHORIZED,
      { source: 'renewal_recovery', ...describeSchedulerInvocation(event) },
      'error'
    );
    return {
      statusCode: 401,
      body: JSON.stringify({ success: false, message: 'Unauthorized' }),
    };
  }

  if (!isRenewalRecoveryEnabled()) {
    return {
      statusCode: 200,
      body: JSON.stringify({ success: true, mode: 'disabled', reason: 'recovery_flag_off' }),
    };
  }

  const correlationId = crypto.randomUUID();

  try {
    const result = await runWithSubscriptionObservability(
      { source: 'scheduler', kind: 'renewal', correlationId },
      () => runSubscriptionRenewalRecoveryCycle(new Date())
    );

    logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CYCLE, {
      source: 'renewal_recovery',
      correlationId,
      ...result,
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ success: true, mode: 'recovery', ...result }),
    };
  } catch (error) {
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      {
        source: 'renewal_recovery',
        error: error instanceof Error ? error.message : String(error),
      },
      'error'
    );
    return {
      statusCode: 500,
      body: JSON.stringify({ success: false, message: 'Recovery cycle failed' }),
    };
  }
};
