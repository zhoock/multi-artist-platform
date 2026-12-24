/**
 * Test/script-only helpers that persist a synthetic succeeded payment.
 * User checkout, renewals, and status polling must not import this module.
 */

import crypto from 'node:crypto';

import { query } from './db';
import { devPaymentRawMarker } from './dev-payment-marker';

export type CompleteDevAlbumPaymentInput = {
  orderId: string;
  amount: number;
};

export type AttachDevSucceededSubscriptionCheckoutInput = {
  subscriptionPaymentId: string;
};

function assertTestOrScriptRuntime(): void {
  if (process.env.NODE_ENV === 'production' && process.env.NETLIFY_DEV !== 'true') {
    throw new Error('Synthetic payment helpers are not available in production runtime');
  }
}

/**
 * Persist a succeeded album payment linked to the order (no fulfillment).
 * Isolated tests call get-payment-status / applyAlbumPaymentSuccess afterwards.
 */
export async function completeDevAlbumPayment(
  input: CompleteDevAlbumPaymentInput
): Promise<{ paymentId: string }> {
  assertTestOrScriptRuntime();

  const paymentId = crypto.randomUUID();
  const amountStr = input.amount.toFixed(2);
  const rawDevMarker = JSON.stringify(devPaymentRawMarker());

  await query(
    `INSERT INTO payments (
      order_id, provider, provider_payment_id, status, amount, currency, raw_last_event
    ) VALUES ($1, 'yookassa', $2, 'succeeded', $3, 'RUB', $4::jsonb)
    ON CONFLICT (provider, provider_payment_id)
    DO UPDATE SET
      status = EXCLUDED.status,
      raw_last_event = EXCLUDED.raw_last_event,
      updated_at = CURRENT_TIMESTAMP`,
    [input.orderId, paymentId, amountStr, rawDevMarker]
  );

  await query(
    `UPDATE orders
     SET payment_id = $1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $2`,
    [paymentId, input.orderId]
  );

  return { paymentId };
}

/**
 * Mark a subscription checkout payment succeeded (no fulfillment).
 * Isolated tests call fulfillment helpers afterwards.
 */
export async function attachDevSucceededSubscriptionCheckout(
  input: AttachDevSucceededSubscriptionCheckoutInput
): Promise<{ paymentId: string }> {
  assertTestOrScriptRuntime();

  const paymentId = crypto.randomUUID();
  const rawDevMarker = JSON.stringify(devPaymentRawMarker());

  const updated = await query<{ id: string }>(
    `UPDATE subscription_payments
     SET provider_payment_id = $2,
         status = 'succeeded',
         raw_last_event = COALESCE(raw_last_event, '{}'::jsonb) || $3::jsonb,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING id`,
    [input.subscriptionPaymentId, paymentId, rawDevMarker]
  );

  if (!updated.rows[0]?.id) {
    throw new Error('Subscription payment row not found');
  }

  return { paymentId };
}
