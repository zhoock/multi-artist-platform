/**
 * Public-facing app origin for emails and browser redirects (server-side).
 * Re-exports shared resolver — never derive from request Host headers.
 */

export {
  LOCAL_DEV_FRONTEND_ORIGIN,
  FORBIDDEN_PUBLIC_DOMAIN,
  buildPublicAppPath,
  buildPublicSiteUrl,
  getPublicAppOrigin,
  getPublicSiteOrigin,
  isLocalBackendOrigin,
  isLocalPublicSiteOrigin,
  isLocalPublicSiteRuntime,
  normalizeOrigin,
  resolvePublicSiteOriginFromEnv,
} from '../../../src/shared/lib/publicSiteOrigin';

import {
  DEFAULT_ROUTE_LANG,
  isRouteLang,
  type RouteLang,
} from '../../../src/shared/lib/i18n/routeLang';
import { buildPublicAlbumPagePath } from '../../../src/shared/lib/seo/publicPagePaths';
import {
  getPublicAppOrigin,
  isLocalPublicSiteOrigin,
  isLocalPublicSiteRuntime,
  normalizeOrigin,
  resolvePublicSiteOriginFromEnv,
} from '../../../src/shared/lib/publicSiteOrigin';

const DEPLOYED_LOCAL_ORIGIN_EMAIL_ERROR =
  'Refusing to build transactional email links with a local origin on a deployed runtime. ' +
  'Set PUBLIC_APP_URL to the public site origin in Netlify (Production / Deploy Preview scope) ' +
  'and remove any All-context localhost override.';

/** Origin for links inside outbound email (verification, password reset). */
export function getPublicAppOriginForEmail(): string {
  const origin = getPublicAppOrigin();
  if (isLocalPublicSiteOrigin(origin) && !isLocalPublicSiteRuntime()) {
    throw new Error(DEPLOYED_LOCAL_ORIGIN_EMAIL_ERROR);
  }
  return origin;
}

/** Last-line guard before Resend sends mail — blocks localhost leaking on deployed runtimes. */
export function assertTransactionalEmailUrl(url: string): void {
  let origin: string;
  try {
    origin = normalizeOrigin(new URL(url).origin);
  } catch {
    throw new Error('Transactional email URL is not a valid absolute URL');
  }
  if (isLocalPublicSiteOrigin(origin) && !isLocalPublicSiteRuntime()) {
    throw new Error(DEPLOYED_LOCAL_ORIGIN_EMAIL_ERROR);
  }
}

/** Post-auth browser redirects (verify-email GET) — same origin rules as email links. */
export function buildPublicAppRedirectPath(pathname: string): string {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${getPublicAppOriginForEmail()}${path}`;
}

export function buildEmailVerificationUrl(token: string): string {
  return `${getPublicAppOriginForEmail()}/api/auth/verify-email?token=${encodeURIComponent(token)}`;
}

export function buildPasswordResetUrl(token: string): string {
  return `${getPublicAppOriginForEmail()}/auth/reset-password?token=${encodeURIComponent(token)}`;
}

function resolveAlbumRouteLang(albumLang: string): RouteLang {
  const normalized = albumLang.trim().toLowerCase();
  return isRouteLang(normalized) ? normalized : DEFAULT_ROUTE_LANG;
}

/** Absolute localized public album URL for purchase emails and server notifications. */
export function buildPublicAlbumEmailUrl(options: {
  origin?: string;
  albumLang: string;
  albumSlug: string;
  artistPublicSlug?: string | null;
}): string {
  const origin = normalizeOrigin(options.origin?.trim() || getPublicAppOriginForEmail());
  const path = buildPublicAlbumPagePath(
    resolveAlbumRouteLang(options.albumLang),
    options.albumSlug,
    options.artistPublicSlug?.trim() ?? ''
  );
  return `${origin}${path}`;
}
