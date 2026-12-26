/**
 * Single source of truth for public platform URLs (SEO, canonical, og:url, sitemap).
 * In the browser prefers `window.location.origin`; on the server/build uses env chain.
 */

export const LOCAL_DEV_FRONTEND_ORIGIN = 'http://localhost:8080';

/** @internal Regression guard — old band site domain must not appear in production URLs. */
export const FORBIDDEN_PUBLIC_DOMAIN = 'smolyanoechuchelko.ru';

export function normalizeOrigin(url: string): string {
  return url.replace(/\/+$/, '');
}

function readProcessEnv(name: string): string | undefined {
  if (typeof process === 'undefined') return undefined;
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : undefined;
}

export function isLocalBackendOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return false;
    }
    return parsed.port === '8888';
  } catch {
    return false;
  }
}

/** True for localhost / loopback on any port (e.g. dev webpack :8080 or Netlify Dev :8888). */
export function isLocalPublicSiteOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Whether server-side code is running in local Netlify/webpack dev (not production or deploy-preview).
 * Mirrors `local-billing-runtime` without importing Netlify-only modules into shared code.
 */
export function isLocalPublicSiteRuntime(): boolean {
  if (typeof process === 'undefined') return false;
  if (process.env.CONTEXT === 'production') return false;
  if (process.env.NODE_ENV === 'production' && process.env.NETLIFY_DEV !== 'true') {
    return false;
  }
  if (process.env.NETLIFY_DEV === 'true') return true;
  if (process.env.CONTEXT === 'dev') return true;
  return false;
}

function isOriginCandidateAccepted(origin: string): boolean {
  if (isLocalBackendOrigin(origin)) return false;
  if (isLocalPublicSiteOrigin(origin) && !isLocalPublicSiteRuntime()) return false;
  return true;
}

/**
 * Server / build-time origin (Netlify functions, sitemap generation).
 * Priority: PUBLIC_APP_URL → NETLIFY_SITE_URL → URL → DEPLOY_PRIME_URL → localhost:8080 (local dev only).
 *
 * Local `PUBLIC_APP_URL` values are ignored on deployed runtimes so an All-scoped
 * `http://localhost:8080` override in Netlify cannot leak into production emails.
 */
export function resolvePublicSiteOriginFromEnv(): string {
  const candidates = [
    readProcessEnv('PUBLIC_APP_URL'),
    readProcessEnv('NETLIFY_SITE_URL'),
    readProcessEnv('URL'),
    readProcessEnv('DEPLOY_PRIME_URL'),
  ].filter((value): value is string => Boolean(value));

  for (const raw of candidates) {
    const origin = normalizeOrigin(raw);
    if (isOriginCandidateAccepted(origin)) {
      return origin;
    }
  }

  if (isLocalPublicSiteRuntime()) {
    return LOCAL_DEV_FRONTEND_ORIGIN;
  }

  throw new Error(
    'Cannot resolve public site origin for deployed environment. Set PUBLIC_APP_URL (or NETLIFY_SITE_URL) to the public HTTPS origin; do not use localhost in Production scope.'
  );
}

/**
 * Public site origin for UI and SEO tags.
 * Uses the live browser origin when available; otherwise falls back to env resolution.
 */
export function getPublicSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = normalizeOrigin(window.location.origin);
    if (!isLocalBackendOrigin(origin)) {
      return origin;
    }

    // Netlify Dev serves the UI on :8888 — use canonical local frontend origin in browser
    // (process.env is not available client-side without webpack DefinePlugin shims).
    return LOCAL_DEV_FRONTEND_ORIGIN;
  }

  return resolvePublicSiteOriginFromEnv();
}

export function buildPublicSiteUrl(pathname: string): string {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${getPublicSiteOrigin()}${path}`;
}

/** Alias for server-side callers that must not read `window`. */
export const getPublicAppOrigin = resolvePublicSiteOriginFromEnv;

/** Alias used by payment/email helpers on the server. */
export function buildPublicAppPath(pathname: string): string {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${resolvePublicSiteOriginFromEnv()}${path}`;
}
