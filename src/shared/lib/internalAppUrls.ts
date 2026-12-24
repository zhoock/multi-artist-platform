/**
 * Absolute URLs for internal app routes (`/auth`, `/pay/*`, …).
 * Internal paths never receive a locale prefix; origin comes from `buildPublicSiteUrl`.
 *
 * Callers must pass an already sanitized `returnTo` (see `sanitizeReturnPath`).
 */
import {
  ALBUM_PAY_STATUS_PATH,
  ALBUM_PAY_SUCCESS_PATH,
  SUBSCRIPTION_PAY_SUCCESS_PATH,
} from './paymentRoutes';
import {
  appendCheckoutStatusTokenParams,
  type CheckoutStatusTokenParams,
} from './payment/checkoutStatusTokenParams';
import { buildPublicSiteUrl } from './publicSiteOrigin';

/**
 * Payment return URLs must stay on the browsing origin so localStorage auth survives
 * YooKassa redirect. Do not rewrite localhost:8888 → :8080 here.
 */
export function buildPaymentReturnSiteUrl(relativePath: string): string {
  const path = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${path}`;
  }
  return buildPublicSiteUrl(path);
}

/** Same-site absolute URL for an internal relative path (e.g. `/pay/status?…`). */
export function buildInternalAppSiteUrl(relativePath: string): string {
  const path = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return buildPublicSiteUrl(path);
}

/** YooKassa return URL after album checkout — `/pay/status?returnTo=…`. */
export function buildAlbumPaymentStatusReturnUrl(returnTo: string): string {
  const params = new URLSearchParams();
  params.set('returnTo', returnTo);
  return buildPaymentReturnSiteUrl(`${ALBUM_PAY_STATUS_PATH}?${params.toString()}`);
}

/** Direct success URL when payment completes without YooKassa redirect. */
export function buildAlbumPaymentSuccessUrl(
  orderId: string,
  checkoutStatusToken?: CheckoutStatusTokenParams
): string {
  const params = new URLSearchParams();
  params.set('orderId', orderId.trim());
  if (checkoutStatusToken) {
    appendCheckoutStatusTokenParams(params, checkoutStatusToken);
  }
  return buildPaymentReturnSiteUrl(`${ALBUM_PAY_SUCCESS_PATH}?${params.toString()}`);
}

/** YooKassa return URL after subscription checkout. */
export function buildSubscriptionPaymentStatusReturnUrl(returnTo: string): string {
  const params = new URLSearchParams();
  params.set('returnTo', returnTo);
  return buildPaymentReturnSiteUrl(`${SUBSCRIPTION_PAY_SUCCESS_PATH}?${params.toString()}`);
}

/** Subscription payment status URL after a recovered succeeded checkout. */
export function buildSubscriptionPaymentStatusUrl(input: {
  subscriptionPaymentId: string;
  returnTo: string;
}): string {
  const params = new URLSearchParams();
  params.set('subscriptionPaymentId', input.subscriptionPaymentId.trim());
  params.set('returnTo', input.returnTo);
  return buildPaymentReturnSiteUrl(`${SUBSCRIPTION_PAY_SUCCESS_PATH}?${params.toString()}`);
}

/** Internal auth overlay path — never locale-prefixed. */
export function buildAuthPath(searchParams: URLSearchParams): string {
  const q = searchParams.toString();
  return q ? `/auth?${q}` : '/auth';
}
