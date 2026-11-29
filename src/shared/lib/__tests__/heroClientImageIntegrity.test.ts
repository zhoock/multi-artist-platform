import { afterEach, describe, expect, jest, test } from '@jest/globals';
import {
  assertHeroCroppedDimensions,
  assertHeroUploadBlobHasContent,
  HeroClientImageError,
} from '../heroClientImageIntegrity';

describe('heroClientImageIntegrity — slot minimum dimensions', () => {
  test('mobile 1600×2000 passes', () => {
    expect(() => assertHeroCroppedDimensions(1600, 2000, 'mobile')).not.toThrow();
  });

  test('mobile below 800×1000 is rejected', () => {
    expect(() => assertHeroCroppedDimensions(799, 1000, 'mobile')).toThrow(HeroClientImageError);
    expect(() => assertHeroCroppedDimensions(800, 999, 'mobile')).toThrow(
      expect.objectContaining({ code: 'HERO_CLIENT_TOO_SMALL' })
    );
  });

  test('desktop 1600×2000 is rejected with desktop minimum in message', () => {
    try {
      assertHeroCroppedDimensions(1600, 2000, 'desktop');
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(HeroClientImageError);
      expect((err as HeroClientImageError).code).toBe('HERO_CLIENT_TOO_SMALL');
      expect((err as HeroClientImageError).message).toContain('1920×1140');
    }
  });

  test('desktop 1920×1140 passes', () => {
    expect(() => assertHeroCroppedDimensions(1920, 1140, 'desktop')).not.toThrow();
  });
});

describe('assertHeroUploadBlobHasContent — uses slot', () => {
  const origImage = global.Image;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    global.Image = origImage;
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  function mockImageNaturalSize(
    width: number,
    height: number,
    rgba: [number, number, number, number]
  ) {
    URL.createObjectURL = jest.fn(() => 'blob:mock');
    URL.revokeObjectURL = jest.fn();

    global.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = width;
      naturalHeight = height;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    const getImageData = jest.fn(() => ({
      data: new Uint8ClampedArray([rgba[0], rgba[1], rgba[2], rgba[3]]),
    }));
    const ctx = {
      drawImage: jest.fn(),
      getImageData,
    };
    const realCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ctx,
        } as unknown as HTMLCanvasElement;
      }
      return realCreateElement(tag);
    });
  }

  test('mobile cropped blob 1600×2000 passes integrity check', async () => {
    mockImageNaturalSize(1600, 2000, [40, 40, 40, 255]);
    await expect(
      assertHeroUploadBlobHasContent(new Blob(['x'], { type: 'image/jpeg' }), 'mobile')
    ).resolves.toBeUndefined();
  });
});
