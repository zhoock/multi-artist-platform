/** @jest-environment jsdom */

import { describe, expect, jest, test } from '@jest/globals';

import { renderWithProviders } from '@shared/lib/test-utils';

jest.mock('@shared/api/storage', () => ({
  uploadFile: jest.fn(),
  deleteHeroImage: jest.fn(async () => true),
}));

jest.mock('@shared/lib/auth', () => ({
  getUser: () => ({ id: 'user-1' }),
}));

jest.mock('../../modals/cover/CoverImageCropModal', () => ({
  CoverImageCropModal: () => null,
  DESKTOP_HEADER_CROP_PRESET: {},
  MOBILE_HEADER_CROP_PRESET: {},
}));

import { HeaderImagesUpload } from '../HeaderImagesUpload';

describe('HeaderImagesUpload accessibility', () => {
  test('desktop and mobile slots each expose a hidden file input', () => {
    renderWithProviders(<HeaderImagesUpload />, {
      preloadedState: { lang: { current: 'en' } },
    });

    const inputs = document.querySelectorAll('.header-images-upload__input');
    expect(inputs.length).toBe(2);
    inputs.forEach((node) => {
      expect(node).toHaveAttribute('type', 'file');
      expect((node as HTMLInputElement).id.length).toBeGreaterThan(0);
    });
  });
});
