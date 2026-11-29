import { describe, expect, jest, test, beforeEach } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '@shared/lib/test-utils';
import { buildProxyImageUrlFromStoragePath } from '@shared/lib/proxyImageUrl';

const deleteHeroImageMock = jest.fn<(imageUrl: string) => Promise<boolean>>();

jest.mock('@shared/api/storage', () => ({
  uploadFile: jest.fn(),
  deleteHeroImage: (imageUrl: string) => deleteHeroImageMock(imageUrl),
}));

jest.mock('@shared/lib/auth', () => ({
  getUser: () => ({ id: 'af97f741-1111-4222-8333-444444444444' }),
}));

jest.mock('../../modals/cover/CoverImageCropModal', () => ({
  CoverImageCropModal: () => null,
  DESKTOP_HEADER_CROP_PRESET: {},
  MOBILE_HEADER_CROP_PRESET: {},
}));

import { HeaderImagesUpload } from '../HeaderImagesUpload';

const OWNER = 'af97f741-1111-4222-8333-444444444444';
const CANONICAL = `users/${OWNER}/hero/hero-36924b53-1920.jpg`;
const MOBILE = `users/${OWNER}/hero/hero-mobile-36924b53-1920.jpg`;

type HeaderImageChangeHandler = (storagePath: string | null) => void | Promise<boolean>;

function renderUpload(
  desktopImage: string | null,
  onDesktopChange?: HeaderImageChangeHandler
): HTMLImageElement[] {
  const { container } = renderWithProviders(
    <HeaderImagesUpload desktopImage={desktopImage} onDesktopChange={onDesktopChange} />
  );
  return Array.from(
    container.querySelectorAll('.header-images-upload__preview-image')
  ) as HTMLImageElement[];
}

function srcOf(image: HTMLImageElement): string {
  return image.getAttribute('src') ?? '';
}

describe('HeaderImagesUpload — storage path is converted at the render boundary', () => {
  beforeEach(() => {
    deleteHeroImageMock.mockReset();
    deleteHeroImageMock.mockResolvedValue(true);
  });

  test('builds a proxy URL from a canonical storage path', () => {
    const [image] = renderUpload(CANONICAL);

    expect(srcOf(image)).toBe(buildProxyImageUrlFromStoragePath(CANONICAL));
    expect(srcOf(image)).not.toBe(CANONICAL);
    expect(srcOf(image)).toContain('proxy-image');
  });

  test('rewrites a legacy localhost URL onto the current origin', () => {
    const legacy = `http://localhost:8080/.netlify/functions/proxy-image?path=${encodeURIComponent(CANONICAL)}`;

    const [image] = renderUpload(legacy);

    expect(srcOf(image)).toBe(buildProxyImageUrlFromStoragePath(CANONICAL));
    expect(srcOf(image)).not.toContain(':8080');
  });

  test('leaves an already-usable /api/proxy-image URL alone', () => {
    const url = `/api/proxy-image?path=${encodeURIComponent(CANONICAL)}`;

    const [image] = renderUpload(url);

    expect(srcOf(image)).toBe(url);
  });

  test('resolves an image-set() value to a single preview URL', () => {
    const imageSet = `image-set(url('${CANONICAL}') 1x)`;

    const [image] = renderUpload(imageSet);

    expect(srcOf(image)).toBe(buildProxyImageUrlFromStoragePath(CANONICAL));
  });

  test('mobile slot preview uses proxy URL for storage path', () => {
    const { container } = renderWithProviders(
      <HeaderImagesUpload
        mobileImage={MOBILE}
        onMobileChange={jest.fn<HeaderImageChangeHandler>()}
      />
    );
    const images = Array.from(
      container.querySelectorAll('.header-images-upload__preview-image')
    ) as HTMLImageElement[];
    const mobilePreview = images.find((img) => srcOf(img).includes('hero-mobile'));
    expect(mobilePreview).toBeTruthy();
    expect(srcOf(mobilePreview!)).toBe(buildProxyImageUrlFromStoragePath(MOBILE));
  });
});

describe('HeaderImagesUpload — edits keep canonical values', () => {
  beforeEach(() => {
    deleteHeroImageMock.mockReset();
    deleteHeroImageMock.mockResolvedValue(true);
  });

  test('remove desktop emits null, not preview URLs', async () => {
    const onDesktopChange = jest.fn<HeaderImageChangeHandler>();
    renderUpload(CANONICAL, onDesktopChange);

    fireEvent.click(screen.getByRole('button', { name: /remove image|удалить изображение/i }));

    await waitFor(() => expect(onDesktopChange).toHaveBeenCalled());
    expect(onDesktopChange).toHaveBeenCalledWith(null);
  });

  test('remove sends the canonical storage path to delete-hero-image', async () => {
    renderUpload(CANONICAL, jest.fn<HeaderImageChangeHandler>());

    fireEvent.click(screen.getByRole('button', { name: /remove image|удалить изображение/i }));

    await waitFor(() => expect(deleteHeroImageMock).toHaveBeenCalled());
    expect(deleteHeroImageMock).toHaveBeenCalledWith(CANONICAL);
  });
});
