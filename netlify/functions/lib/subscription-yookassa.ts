/**
 * YooKassa payload helpers for Premium subscription checkout (PR-3).
 */

import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import { SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE } from '../../../src/shared/lib/payment/subscriptionPlanCatalog';

/** Must match PREMIUM_SUBSCRIPTION_PRODUCT_TYPE in subscription-billing.ts */
const PREMIUM_SUBSCRIPTION_PRODUCT_TYPE = 'premium_subscription';

export const SUBSCRIPTION_PAYMENT_KIND_INITIAL = 'initial';
export const SUBSCRIPTION_PAYMENT_KIND_UPGRADE = 'upgrade';
export const SUBSCRIPTION_PAYMENT_KIND_RENEWAL = 'renewal';

/** YooKassa metadata key — internal subscription_payments.id (PR-4 renewal correlation). */
export const RENEWAL_SUBSCRIPTION_PAYMENT_ID_METADATA_KEY = 'subscriptionPaymentId';
export const SUBSCRIPTION_PAYMENT_KIND_REBIND = 'rebind';
export const SUBSCRIPTION_REBIND_INTENT_RESUME_AUTO_RENEW = 'resume-auto-renew';
export const SUBSCRIPTION_REBIND_RESUME_AUTO_RENEW_METADATA_KEY = 'resumeAutoRenew';

export interface BuildInitialSubscriptionPaymentPayloadParams {
  amountValue: string;
  description: string;
  returnUrl: string;
  userId: string;
  planSlug: string;
  customerEmail: string;
}

export interface YooKassaPaymentMethodShape {
  id?: string;
  saved?: boolean;
  type?: string;
}

export interface YooKassaPaymentWithMethod {
  id: string;
  payment_method?: YooKassaPaymentMethodShape | null;
}

/** Builds POST /v3/payments body for first Premium checkout. */
export function buildInitialSubscriptionPaymentPayload(
  params: BuildInitialSubscriptionPaymentPayloadParams
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
    capture: true,
    confirmation: {
      type: 'redirect',
      return_url: params.returnUrl,
    },
    description: params.description,
    metadata: {
      productType: PREMIUM_SUBSCRIPTION_PRODUCT_TYPE,
      userId: params.userId,
      plan: params.planSlug,
      kind: SUBSCRIPTION_PAYMENT_KIND_INITIAL,
    },
    receipt: {
      customer: { email: params.customerEmail },
      items: [
        {
          description: params.description,
          quantity: '1',
          amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
          vat_code: 1,
          payment_subject: 'service',
          payment_mode: 'full_prepayment',
        },
      ],
    },
  };

  if (isSubscriptionAutoRenewEnabled()) {
    payload.save_payment_method = true;
  }

  return payload;
}

export interface BuildUpgradeSubscriptionPaymentPayloadParams {
  amountValue: string;
  description: string;
  returnUrl: string;
  userId: string;
  planSlug: string;
  customerEmail: string;
}

/** Builds POST /v3/payments body for Premium plan upgrade checkout (PR-6). */
export function buildUpgradeSubscriptionPaymentPayload(
  params: BuildUpgradeSubscriptionPaymentPayloadParams
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
    capture: true,
    confirmation: {
      type: 'redirect',
      return_url: params.returnUrl,
    },
    description: params.description,
    metadata: {
      productType: PREMIUM_SUBSCRIPTION_PRODUCT_TYPE,
      userId: params.userId,
      plan: params.planSlug,
      kind: SUBSCRIPTION_PAYMENT_KIND_UPGRADE,
    },
    receipt: {
      customer: { email: params.customerEmail },
      items: [
        {
          description: params.description,
          quantity: '1',
          amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
          vat_code: 1,
          payment_subject: 'service',
          payment_mode: 'full_prepayment',
        },
      ],
    },
  };

  if (isSubscriptionAutoRenewEnabled()) {
    payload.save_payment_method = true;
  }

  return payload;
}

export interface BuildRebindSubscriptionPaymentPayloadParams {
  amountValue: string;
  description: string;
  returnUrl: string;
  userId: string;
  planSlug: string;
  customerEmail: string;
  resumeAutoRenew?: boolean;
}

/** Builds POST /v3/payments body for payment-method rebind (PR-9). */
export function buildRebindSubscriptionPaymentPayload(
  params: BuildRebindSubscriptionPaymentPayloadParams
): Record<string, unknown> {
  return {
    amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
    capture: true,
    confirmation: {
      type: 'redirect',
      return_url: params.returnUrl,
    },
    description: params.description,
    save_payment_method: true,
    metadata: {
      productType: PREMIUM_SUBSCRIPTION_PRODUCT_TYPE,
      userId: params.userId,
      plan: params.planSlug,
      kind: SUBSCRIPTION_PAYMENT_KIND_REBIND,
      ...(params.resumeAutoRenew
        ? { [SUBSCRIPTION_REBIND_RESUME_AUTO_RENEW_METADATA_KEY]: 'true' }
        : {}),
    },
    receipt: {
      customer: { email: params.customerEmail },
      items: [
        {
          description: params.description,
          quantity: '1',
          amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
          vat_code: 1,
          payment_subject: 'service',
          payment_mode: 'full_prepayment',
        },
      ],
    },
  };
}

export interface BuildRenewalSubscriptionPaymentPayloadParams {
  amountValue: string;
  description: string;
  userId: string;
  planSlug: string;
  customerEmail: string;
  paymentMethodId: string;
  /** Set when known before POST (frozen at attempt creation — PR-4). */
  subscriptionPaymentId?: string;
}

/** Builds POST /v3/payments body for merchant-initiated Premium renewal (PR-7). */
export function buildRenewalSubscriptionPaymentPayload(
  params: BuildRenewalSubscriptionPaymentPayloadParams
): Record<string, unknown> {
  return {
    amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
    capture: true,
    payment_method_id: params.paymentMethodId,
    description: params.description,
    metadata: {
      productType: PREMIUM_SUBSCRIPTION_PRODUCT_TYPE,
      userId: params.userId,
      plan: params.planSlug,
      kind: SUBSCRIPTION_PAYMENT_KIND_RENEWAL,
      ...(params.subscriptionPaymentId?.trim()
        ? { [RENEWAL_SUBSCRIPTION_PAYMENT_ID_METADATA_KEY]: params.subscriptionPaymentId.trim() }
        : {}),
    },
    receipt: {
      customer: { email: params.customerEmail },
      items: [
        {
          description: params.description,
          quantity: '1',
          amount: { value: params.amountValue, currency: SUBSCRIPTION_PLAN_PRICE_CURRENCY_CODE },
          vat_code: 1,
          payment_subject: 'service',
          payment_mode: 'full_prepayment',
        },
      ],
    },
  };
}

/** Returns YooKassa payment_method.id when the method was saved for autopayments. */
export function extractSavedPaymentMethodId(payment: YooKassaPaymentWithMethod): string | null {
  const paymentMethod = payment.payment_method;
  if (!paymentMethod?.id?.trim()) return null;
  if (paymentMethod.saved !== true) return null;
  return paymentMethod.id.trim();
}

/** Stable mock PM id for isolated tests that persist a synthetic succeeded payment. */
export function devMockPaymentMethodId(providerPaymentId: string): string {
  return `dev-pm-${providerPaymentId}`;
}
