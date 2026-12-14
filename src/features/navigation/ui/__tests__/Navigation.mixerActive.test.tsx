/** @jest-environment jsdom */

import { describe, expect, jest, test, beforeEach } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { Navigation } from '../Navigation';

jest.mock('@app/providers/lang', () => ({
  useLang: jest.fn(),
}));

jest.mock('@shared/lib/hooks/useAppSelector', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({
      uiDictionary: {
        entries: [{ menu: { stems: 'Mixer' } }],
      },
      currentArtist: { publicArtistSlug: null },
    }),
}));

jest.mock('@shared/model/uiDictionary', () => ({
  selectUiDictionaryFirst: (state: {
    uiDictionary: { entries: Array<{ menu?: { stems?: string } }> };
  }) => state.uiDictionary.entries[0],
}));

jest.mock('@shared/model/currentArtist', () => ({
  selectPublicArtistSlug: (state: { currentArtist: { publicArtistSlug: string | null } }) =>
    state.currentArtist.publicArtistSlug,
}));

jest.mock('@shared/lib/hooks/useEffectiveLocation', () => ({
  useEffectiveSearchParams: () => [new URLSearchParams()],
}));

import { useLang } from '@app/providers/lang';

const mockUseLang = useLang as jest.MockedFunction<typeof useLang>;

function renderNavigation(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Navigation />
    </MemoryRouter>
  );
}

function mixerLink() {
  return screen.getByRole('link', { name: 'Mixer' });
}

describe('Navigation mixer link active state', () => {
  beforeEach(() => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });
  });

  test('marks mixer link active on /stems and nested mixer routes', () => {
    const stemsPaths = ['/en/stems?artist=demo', '/ru/stems/mix/abc-123', '/en/stems'];

    for (const path of stemsPaths) {
      const { unmount } = renderNavigation(path);
      expect(mixerLink()).toHaveClass('active');
      unmount();
    }
  });

  test('mixer link is neutral on non-mixer routes', () => {
    const { unmount: unmountHome } = renderNavigation('/en?artist=demo');
    expect(mixerLink()).not.toHaveClass('active');
    unmountHome();

    const { unmount: unmountAlbums } = renderNavigation('/en/albums?artist=demo');
    expect(mixerLink()).not.toHaveClass('active');
    unmountAlbums();
  });
});
