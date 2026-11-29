import { ARTIST_CARD_HEADER_MOBILE_PICTURE_MQ } from '@shared/lib/headerImagesProfile';

export const ARTIST_MEDIA_PLACEHOLDER_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="universe3d-card__media-icon"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>';

export type PopulateUniverse3dArtistCardMediaInput = {
  title: string;
  /** Desktop/header slot URLs (tried in order on `<img>` / desktop viewport). */
  rawHeaderImages: string[];
  /** Dedicated mobile card art; omitted uses desktop only. */
  mobileHeaderImage?: string | null;
  resolveUrl: (raw: string) => string;
  onImageLoaded?: () => void;
  shouldApplyCallbacks?: () => boolean;
};

export type Universe3dArtistCardMediaSources = {
  rawHeaderImages: string[];
  mobileHeaderImage?: string | null;
};

export type Universe3dArtistCardMediaHandle = {
  /** Replace header image sources (e.g. after profile refresh) and retry from the first URL. */
  setHeaderImageSources: (sources: Universe3dArtistCardMediaSources) => void;
  dispose: () => void;
};

function normalizeHeaderImageList(raw: string[]): string[] {
  return raw.map((value) => String(value).trim()).filter(Boolean);
}

function normalizeMobileHeaderImage(raw: string | null | undefined): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

function clearArtistCardMediaContent(mediaEl: HTMLElement): void {
  mediaEl
    .querySelectorAll(
      '.universe3d-card__media-picture, .universe3d-card__media-image, .universe3d-card__media-placeholder'
    )
    .forEach((node) => node.remove());
  mediaEl.classList.remove('universe3d-card__media--empty');
  if (mediaEl instanceof HTMLAnchorElement) {
    mediaEl.removeAttribute('aria-label');
  }
}

function appendArtistCardMediaPlaceholder(mediaEl: HTMLElement, title: string): void {
  if (mediaEl.querySelector('.universe3d-card__media-placeholder')) return;
  mediaEl.classList.add('universe3d-card__media--empty');
  if (mediaEl instanceof HTMLAnchorElement) {
    mediaEl.setAttribute('aria-label', title);
  }
  const placeholder = document.createElement('div');
  placeholder.className = 'universe3d-card__media-placeholder';
  placeholder.innerHTML = ARTIST_MEDIA_PLACEHOLDER_ICON_SVG;
  mediaEl.appendChild(placeholder);
}

function prefersReducedCardMediaMotion(): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hidePlaceholderWithFade(mediaEl: HTMLElement): void {
  const placeholder = mediaEl.querySelector('.universe3d-card__media-placeholder');
  if (!(placeholder instanceof HTMLElement)) {
    mediaEl.classList.remove('universe3d-card__media--empty');
    return;
  }

  let removed = false;
  const removePlaceholder = () => {
    if (removed) return;
    removed = true;
    placeholder.remove();
  };

  if (prefersReducedCardMediaMotion()) {
    removePlaceholder();
  } else {
    placeholder.classList.add('universe3d-card__media-placeholder--hiding');
    placeholder.addEventListener('transitionend', removePlaceholder, { once: true });
    window.setTimeout(removePlaceholder, 500);
  }

  mediaEl.classList.remove('universe3d-card__media--empty');
}

function revealLoadedHeaderImage(mediaEl: HTMLElement, img: HTMLImageElement): void {
  img.classList.remove('universe3d-card__media-image--pending');
  img.classList.add('universe3d-card__media-image--loaded');
  hidePlaceholderWithFade(mediaEl);
}

function createResponsiveHeaderPicture(
  mediaEl: HTMLElement,
  mobileResolved: string | null
): { picture: HTMLPictureElement | null; img: HTMLImageElement } {
  const img = document.createElement('img');
  img.className = 'universe3d-card__media-image universe3d-card__media-image--pending';
  img.loading = 'eager';
  img.decoding = 'async';

  if (!mobileResolved) {
    mediaEl.appendChild(img);
    return { picture: null, img };
  }

  const picture = document.createElement('picture');
  picture.className = 'universe3d-card__media-picture';

  const source = document.createElement('source');
  source.media = ARTIST_CARD_HEADER_MOBILE_PICTURE_MQ;
  source.setAttribute('srcset', mobileResolved);

  picture.appendChild(source);
  picture.appendChild(img);
  mediaEl.appendChild(picture);

  return { picture, img };
}

export function populateUniverse3dArtistCardMedia(
  mediaEl: HTMLElement,
  input: PopulateUniverse3dArtistCardMediaInput
): Universe3dArtistCardMediaHandle {
  let disposed = false;
  let activeImg: HTMLImageElement | null = null;
  let desktopSources: string[] = [];
  let mobileRaw = '';
  let mobileResolved: string | null = null;
  let nextDesktopIndex = 0;

  const detachActiveImg = () => {
    if (!activeImg) return;
    activeImg.removeEventListener('load', onLoad);
    activeImg.removeEventListener('error', onError);
    const host = activeImg.parentElement;
    if (host?.classList.contains('universe3d-card__media-picture')) {
      host.remove();
    } else {
      activeImg.remove();
    }
    activeImg = null;
  };

  const tryNextDesktopSource = () => {
    if (disposed) return;

    detachActiveImg();

    const resolvedMobile = mobileRaw ? input.resolveUrl(mobileRaw) : '';
    mobileResolved = resolvedMobile || null;

    while (nextDesktopIndex < desktopSources.length) {
      const resolvedDesktop = input.resolveUrl(desktopSources[nextDesktopIndex] ?? '');
      nextDesktopIndex += 1;
      if (!resolvedDesktop) continue;

      appendArtistCardMediaPlaceholder(mediaEl, input.title);

      const created = createResponsiveHeaderPicture(mediaEl, mobileResolved);
      activeImg = created.img;
      activeImg.alt = input.title;
      activeImg.addEventListener('load', onLoad);
      activeImg.addEventListener('error', onError);
      activeImg.src = resolvedDesktop;

      if (activeImg.complete && activeImg.naturalWidth > 0) {
        onLoad();
      }
      return;
    }

    appendArtistCardMediaPlaceholder(mediaEl, input.title);
  };

  const onLoad = () => {
    if (disposed || !activeImg) return;
    revealLoadedHeaderImage(mediaEl, activeImg);
    if (input.shouldApplyCallbacks && !input.shouldApplyCallbacks()) return;
    input.onImageLoaded?.();
  };

  const onError = () => {
    if (disposed) return;
    tryNextDesktopSource();
  };

  const startWithSources = (sources: Universe3dArtistCardMediaSources) => {
    clearArtistCardMediaContent(mediaEl);
    desktopSources = normalizeHeaderImageList(sources.rawHeaderImages);
    mobileRaw = normalizeMobileHeaderImage(sources.mobileHeaderImage);
    nextDesktopIndex = 0;

    if (desktopSources.length === 0 && !mobileRaw) {
      appendArtistCardMediaPlaceholder(mediaEl, input.title);
      return;
    }

    if (desktopSources.length === 0 && mobileRaw) {
      desktopSources = [mobileRaw];
      mobileRaw = '';
    }

    appendArtistCardMediaPlaceholder(mediaEl, input.title);
    tryNextDesktopSource();
  };

  startWithSources({
    rawHeaderImages: input.rawHeaderImages,
    mobileHeaderImage: input.mobileHeaderImage,
  });

  return {
    setHeaderImageSources: (sources) => {
      if (disposed) return;
      startWithSources(sources);
    },
    dispose: () => {
      disposed = true;
      detachActiveImg();
    },
  };
}
