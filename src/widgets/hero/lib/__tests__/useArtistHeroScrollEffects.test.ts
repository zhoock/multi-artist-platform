import { describe, expect, it, beforeEach, afterEach, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react';
import { computeHeroScrollBlurPx, useArtistHeroScrollEffects } from '../useArtistHeroScrollEffects';

describe('useArtistHeroScrollEffects', () => {
  let heroEl: HTMLDivElement;
  let plateEl: HTMLDivElement;

  beforeEach(() => {
    class ResizeObserverMock {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

    heroEl = document.createElement('div');
    plateEl = document.createElement('div');
    heroEl.style.height = '400px';
    document.body.appendChild(heroEl);
    heroEl.appendChild(plateEl);
    Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
    jest.spyOn(heroEl, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      height: 400,
      left: 0,
      right: 0,
      bottom: 500,
      width: 800,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
  });

  afterEach(() => {
    heroEl.remove();
    jest.restoreAllMocks();
  });

  it('sets parallax and blur CSS variables from scroll progress', () => {
    const heroRef = { current: heroEl };
    const photoPlateRef = { current: plateEl };

    renderHook(() =>
      useArtistHeroScrollEffects({
        enabled: true,
        heroRef,
        photoPlateRef,
        parallaxRate: 0.45,
        blurMaxPx: 28,
      })
    );

    Object.defineProperty(window, 'scrollY', { value: 200, writable: true, configurable: true });
    window.dispatchEvent(new Event('scroll'));

    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        const local = 100;
        const expectedParallax = local * (1 - 0.45);
        const expectedBlur = computeHeroScrollBlurPx(local / 400, 28);
        expect(plateEl.style.getPropertyValue('--hero-parallax-y')).toBe(`${expectedParallax}px`);
        expect(parseFloat(plateEl.style.getPropertyValue('--hero-blur'))).toBeCloseTo(
          expectedBlur,
          5
        );
        resolve();
      });
    });
  });

  it('clamps progress when scroll passes hero height', () => {
    const heroRef = { current: heroEl };
    const photoPlateRef = { current: plateEl };

    renderHook(() =>
      useArtistHeroScrollEffects({
        enabled: true,
        heroRef,
        photoPlateRef,
        parallaxRate: 0.5,
        blurMaxPx: 10,
      })
    );

    Object.defineProperty(window, 'scrollY', { value: 900, writable: true, configurable: true });
    window.dispatchEvent(new Event('scroll'));

    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        expect(plateEl.style.getPropertyValue('--hero-parallax-y')).toBe('200px');
        expect(plateEl.style.getPropertyValue('--hero-blur')).toBe('10px');
        resolve();
      });
    });
  });

  it('eases blur toward max in the second half of hero progress', () => {
    expect(computeHeroScrollBlurPx(0, 28)).toBe(0);
    expect(computeHeroScrollBlurPx(0.25, 28)).toBeCloseTo(3, 0);
    expect(computeHeroScrollBlurPx(0.5, 28)).toBeCloseTo(9, 0);
    expect(computeHeroScrollBlurPx(0.75, 28)).toBeCloseTo(19.5, 0);
    expect(computeHeroScrollBlurPx(1, 28)).toBe(28);
  });
});
