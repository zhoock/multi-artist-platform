/** Max desktop hero images persisted and exposed after the dual-slot refactor. */
export const MAX_DESKTOP_HEADER_IMAGES = 1;

/** Mobile artist-card header art — matches `Universe3D.isMobile()` / `$tablets` gate (`width < 768px`). */
export const ARTIST_CARD_HEADER_MOBILE_PICTURE_MQ = '(width < 768px)';

/** First non-empty stored desktop header path/url (legacy arrays may hold more in DB). */
export function desktopHeaderImagesFromStored(stored: string[] | undefined | null): string[] {
  if (!Array.isArray(stored) || stored.length === 0) return [];
  for (const raw of stored) {
    const trimmed = String(raw).trim();
    if (trimmed) return [trimmed];
  }
  return [];
}

/**
 * Mobile artist card tries dedicated mobile art first, then a single desktop fallback.
 * Desktop/tablet card uses desktop only.
 */
export function resolveArtistCardHeaderImageSources(
  mobileHeaderImage: string | null | undefined,
  desktopHeaderImages: string[] | undefined | null,
  isMobileViewport: boolean
): string[] {
  const desktop = desktopHeaderImagesFromStored(desktopHeaderImages);
  const mobile = typeof mobileHeaderImage === 'string' ? mobileHeaderImage.trim() : '';
  if (isMobileViewport) {
    if (mobile) return [mobile];
    return desktop;
  }
  return desktop;
}
