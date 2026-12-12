import { useEffect, type RefObject } from 'react';
import { getPrefersReducedMotion } from '@shared/lib/motion/prefersReducedMotion';

export type UseArtistHeroScrollEffectsOptions = {
  enabled: boolean;
  heroRef: RefObject<HTMLElement | null>;
  photoPlateRef: RefObject<HTMLElement | null>;
  /** Visual scroll speed of photo relative to content (0–1). Default 0.45. */
  parallaxRate?: number;
  blurMaxPx?: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readDocumentScrollY(): number {
  if (typeof window === 'undefined') return 0;
  return window.scrollY || document.documentElement.scrollTop || 0;
}

function measureHeroGeometry(heroEl: HTMLElement): { heroTop: number; heroHeight: number } {
  const rect = heroEl.getBoundingClientRect();
  const scrollY = readDocumentScrollY();
  return {
    heroTop: rect.top + scrollY,
    heroHeight: rect.height,
  };
}

function applyScrollEffects(
  photoPlate: HTMLElement,
  scrollY: number,
  geometry: { heroTop: number; heroHeight: number },
  parallaxRate: number,
  blurMaxPx: number
): void {
  const { heroTop, heroHeight } = geometry;
  if (heroHeight <= 0) {
    photoPlate.style.setProperty('--hero-parallax-y', '0px');
    photoPlate.style.setProperty('--hero-blur', '0px');
    return;
  }

  const local = clamp(scrollY - heroTop, 0, heroHeight);
  const parallaxTranslateY = local * (1 - parallaxRate);
  const blurProgress = local / heroHeight;
  const blurPx = blurProgress * blurMaxPx;

  photoPlate.style.setProperty('--hero-parallax-y', `${parallaxTranslateY}px`);
  photoPlate.style.setProperty('--hero-blur', `${blurPx}px`);
}

function resetScrollEffects(photoPlate: HTMLElement): void {
  photoPlate.style.setProperty('--hero-parallax-y', '0px');
  photoPlate.style.setProperty('--hero-blur', '0px');
}

/**
 * Scroll-driven parallax + blur for artist hub hero. Updates CSS variables on photo-plate
 * via rAF — no React state on scroll.
 */
export function useArtistHeroScrollEffects({
  enabled,
  heroRef,
  photoPlateRef,
  parallaxRate = 0.45,
  blurMaxPx = 8,
}: UseArtistHeroScrollEffectsOptions): void {
  useEffect(() => {
    if (!enabled || getPrefersReducedMotion()) {
      const plate = photoPlateRef.current;
      if (plate) resetScrollEffects(plate);
      return undefined;
    }

    const heroEl = heroRef.current;
    const plateEl = photoPlateRef.current;
    if (!heroEl || !plateEl) return undefined;

    let geometry = measureHeroGeometry(heroEl);
    let rafId: number | null = null;

    const remeasure = () => {
      const hero = heroRef.current;
      if (!hero) return;
      geometry = measureHeroGeometry(hero);
      tick();
    };

    const tick = () => {
      rafId = null;
      const hero = heroRef.current;
      const plate = photoPlateRef.current;
      if (!hero || !plate) return;
      applyScrollEffects(plate, readDocumentScrollY(), geometry, parallaxRate, blurMaxPx);
    };

    const scheduleTick = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(tick);
    };

    const onScroll = () => {
      scheduleTick();
    };

    const resizeObserver = new ResizeObserver(() => {
      remeasure();
    });
    resizeObserver.observe(heroEl);
    const heroImg = heroEl.querySelector('.hero__photo');
    if (heroImg) {
      resizeObserver.observe(heroImg);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    tick();

    return () => {
      window.removeEventListener('scroll', onScroll);
      resizeObserver.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      resetScrollEffects(plateEl);
    };
  }, [blurMaxPx, enabled, heroRef, parallaxRate, photoPlateRef]);
}
