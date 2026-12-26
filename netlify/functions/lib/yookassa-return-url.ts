import { buildPublicAppPath } from './public-app-url';
import {
  appendCheckoutStatusTokenToSearchParams,
  type CheckoutStatusToken,
} from './checkout-status-token';

/** Neutral landing after YooKassa; client redirects to success/fail once status is known. */
export const ALBUM_PAY_STATUS_PATH = '/pay/status';
export const ALBUM_PAY_SUCCESS_PATH = '/pay/success';
export const ALBUM_PAY_FAIL_PATH = '/pay/fail';
export const SUBSCRIPTION_PAY_SUCCESS_PATH = '/pay/subscription-success';

export interface ResolveYooKassaReturnUrlOptions {
  /** From request body (`returnUrl`). */
  requestedUrl?: string | null;
  /** `YOOKASSA_RETURN_URL` or `YOOKASSA_SUBSCRIPTION_RETURN_URL`. */
  envReturnUrl?: string | null;
  /** Parsed Referer origin when available. */
  refererOrigin?: string | null;
  /** e.g. `/pay/success`. */
  successPath: string;
  queryParams: Record<string, string>;
}

/**
 * Builds YooKassa `confirmation.return_url` without hardcoded production domains.
 * Priority: body returnUrl → env → Referer origin + path → getPublicAppOrigin() + path.
 */
export function resolveYooKassaReturnUrl(options: ResolveYooKassaReturnUrlOptions): string {
  const { requestedUrl, envReturnUrl, refererOrigin, successPath, queryParams } = options;

  const path = successPath.startsWith('/') ? successPath : `/${successPath}`;
  const platformFallback = () => buildPublicAppPath(path);

  const baseReturnUrl =
    requestedUrl?.trim() ||
    envReturnUrl?.trim() ||
    (refererOrigin ? `${refererOrigin.replace(/\/+$/, '')}${path}` : '') ||
    platformFallback();

  try {
    const urlObject = new URL(baseReturnUrl, refererOrigin || undefined);
    for (const [key, value] of Object.entries(queryParams)) {
      urlObject.searchParams.set(key, value);
    }
    return alignReturnUrlToRefererOrigin(urlObject, refererOrigin).toString();
  } catch {
    const fallbackUrl = new URL(platformFallback());
    for (const [key, value] of Object.entries(queryParams)) {
      fallbackUrl.searchParams.set(key, value);
    }
    return alignReturnUrlToRefererOrigin(fallbackUrl, refererOrigin).toString();
  }
}

/** Keep YooKassa return on the origin that started checkout so auth storage survives. */
function alignReturnUrlToRefererOrigin(urlObject: URL, refererOrigin?: string | null): URL {
  const referer = refererOrigin?.trim();
  if (!referer) {
    return urlObject;
  }
  try {
    const refererUrl = new URL(referer);
    urlObject.protocol = refererUrl.protocol;
    urlObject.host = refererUrl.host;
    return urlObject;
  } catch {
    return urlObject;
  }
}

export function resolveAlbumPaymentReturnUrl(options: {
  requestedUrl?: string | null;
  refererOrigin?: string | null;
  orderId: string;
  checkoutStatusToken?: CheckoutStatusToken;
}): string {
  const queryParams = new URLSearchParams({ orderId: options.orderId });
  if (options.checkoutStatusToken) {
    appendCheckoutStatusTokenToSearchParams(queryParams, options.checkoutStatusToken);
  }

  return resolveYooKassaReturnUrl({
    requestedUrl: options.requestedUrl,
    envReturnUrl: process.env.YOOKASSA_RETURN_URL,
    refererOrigin: options.refererOrigin,
    successPath: ALBUM_PAY_STATUS_PATH,
    queryParams: Object.fromEntries(queryParams.entries()),
  });
}

export function resolveSubscriptionPaymentReturnUrl(options: {
  requestedUrl?: string | null;
  refererOrigin?: string | null;
  subscriptionPaymentId: string;
}): string {
  const envReturnUrl =
    process.env.YOOKASSA_SUBSCRIPTION_RETURN_URL?.trim() ||
    process.env.YOOKASSA_RETURN_URL?.trim() ||
    undefined;

  return resolveYooKassaReturnUrl({
    requestedUrl: options.requestedUrl,
    envReturnUrl,
    refererOrigin: options.refererOrigin,
    successPath: SUBSCRIPTION_PAY_SUCCESS_PATH,
    queryParams: { subscriptionPaymentId: options.subscriptionPaymentId },
  });
}
