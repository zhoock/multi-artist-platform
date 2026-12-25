/** @jest-environment jsdom */

import { describe, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TrackDetails } from '@entities/album/model/albumDetails';
import { initialPlayerState } from '@features/player/model/types/playerSchema';
import type { AppStore, RootState } from '@shared/model/appStore/types';
import { TrackList } from '../TrackList';

jest.mock('@app/providers/lang', () => ({
  useLang: () => ({ lang: 'ru' }),
}));

const navigateMock = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

jest.mock('@shared/lib/hooks/useAppSelector', () => ({
  useAppSelector: () => null,
}));

function createMockStore(): AppStore {
  const state = {
    player: initialPlayerState,
  } as unknown as RootState;

  return {
    getState: () => state,
    subscribe: () => () => {},
    dispatch: jest.fn(),
  } as unknown as AppStore;
}

const baseTrack = (overrides: Partial<TrackDetails>): TrackDetails => ({
  id: '1',
  title: 'Track',
  duration: 120,
  src: 'track.mp3',
  orderIndex: 0,
  visibility: 'public',
  playbackLocked: false,
  stemsAvailability: 'public',
  hasStems: false,
  audioContainer: null,
  audioCodec: null,
  audioBitrate: null,
  audioSampleRate: null,
  audioBitDepth: null,
  audioChannels: null,
  audioDuration: null,
  audioFileSize: null,
  ...overrides,
});

function mockMatchMedia(matches: boolean) {
  const matchMedia = jest.fn(
    (query: string) =>
      ({
        matches,
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }) as MediaQueryList
  ) as typeof window.matchMedia;

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: matchMedia,
  });
}

describe('TrackList stems chip', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    mockMatchMedia(false);
  });

  test('shows Stems chip only when hasStems is true', () => {
    const { container } = render(
      <TrackList
        tracks={[
          baseTrack({ id: '1', title: 'With stems', hasStems: true }),
          baseTrack({ id: '2', title: 'No stems', hasStems: false }),
        ]}
        album={{ albumId: 'album-1', title: 'Album', publicSlug: 'my-band' }}
        store={createMockStore()}
        onSelectTrack={jest.fn()}
      />
    );

    const rows = container.querySelectorAll('.tracks__btn');
    expect(rows[0].querySelector('.universe3d-card__chip-label')?.textContent).toBe('Stems');
    expect(rows[0].querySelector('.universe3d-card__chip-dot--site-accent')).not.toBeNull();
    expect(rows[1].querySelector('.universe3d-card__chip')).toBeNull();
  });

  test('shows stems tooltip on chip hover and keyboard focus', async () => {
    const { container } = render(
      <TrackList
        tracks={[baseTrack({ id: 'track-a', title: 'With stems', hasStems: true })]}
        album={{ albumId: 'rubber-soul', title: 'Album', publicSlug: 'beatles' }}
        store={createMockStore()}
        onSelectTrack={jest.fn()}
      />
    );

    const trigger = container.querySelector('.tracks__stems-tooltip-trigger') as HTMLElement;
    fireEvent.mouseEnter(trigger);
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Stems');
      expect(screen.getByRole('tooltip')).toHaveTextContent('Микшируйте отдельные дорожки трека.');
    });

    fireEvent.mouseLeave(trigger);
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    const chip = container.querySelector('.universe3d-card__chip') as HTMLElement;
    fireEvent.focus(chip);
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });
  });

  test('coarse pointer shows tooltip before opening mixer', async () => {
    mockMatchMedia(true);

    const { container } = render(
      <TrackList
        tracks={[baseTrack({ id: 'track-a', title: 'With stems', hasStems: true })]}
        album={{ albumId: 'rubber-soul', title: 'Album', publicSlug: 'beatles' }}
        store={createMockStore()}
        onSelectTrack={jest.fn()}
      />
    );

    const chip = container.querySelector('.universe3d-card__chip') as HTMLElement;
    fireEvent.click(chip);

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });
    expect(navigateMock).not.toHaveBeenCalled();

    fireEvent.click(chip);
    expect(navigateMock).toHaveBeenCalledWith(
      '/ru/stems?artist=beatles&album=rubber-soul&track=track-a'
    );
  });

  test('chip click opens mixer for the row track without selecting track', () => {
    const onSelectTrack = jest.fn();
    const { container } = render(
      <TrackList
        tracks={[baseTrack({ id: 'track-a', title: 'With stems', hasStems: true })]}
        album={{ albumId: 'rubber-soul', title: 'Album', publicSlug: 'beatles' }}
        store={createMockStore()}
        onSelectTrack={onSelectTrack}
      />
    );

    const chip = container.querySelector('.universe3d-card__chip') as HTMLElement;
    fireEvent.click(chip);

    expect(onSelectTrack).not.toHaveBeenCalled();
    expect(navigateMock).toHaveBeenCalledWith(
      '/ru/stems?artist=beatles&album=rubber-soul&track=track-a'
    );
  });
});

describe('TrackList locked track row', () => {
  test('locked track keeps row layout with index and lock before duration', () => {
    const { container } = render(
      <TrackList
        tracks={[
          baseTrack({ id: '1', title: 'Open track', duration: 120 }),
          baseTrack({
            id: '2',
            title: 'Locked track',
            duration: 212,
            visibility: 'subscribers_only',
            src: '',
            playbackLocked: true,
          }),
        ]}
        album={{ albumId: 'album-1', title: 'Album' }}
        store={createMockStore()}
        onSelectTrack={jest.fn()}
      />
    );

    const rows = container.querySelectorAll('.tracks__btn');
    expect(rows).toHaveLength(2);

    const openRow = rows[0];
    const lockedRow = rows[1];

    expect(openRow.querySelector('.tracks__symbol-index')?.textContent).toBe('1');
    expect(openRow.querySelector('.tracks__duration-lock')).toBeNull();
    expect(openRow.querySelector('.tracks__title-text')?.textContent).toBe('Open track');
    expect(openRow.querySelector('.tracks__duration')?.textContent).toBe('2:00');

    expect(lockedRow.classList.contains('tracks__btn--locked')).toBe(true);
    expect(lockedRow.querySelector('.tracks__symbol-index')?.textContent).toBe('2');
    expect(lockedRow.querySelector('.tracks__meta')).toBeTruthy();
    expect(lockedRow.querySelector('.tracks__duration-lock')).toBeTruthy();
    expect(lockedRow.querySelector('.tracks__title-text')?.textContent).toBe('Locked track');
    expect(lockedRow.querySelector('.tracks__duration')?.textContent).toBe('3:32');
  });

  test('open track does not render lock icon', () => {
    const { container } = render(
      <TrackList
        tracks={[baseTrack({ id: '1', title: 'Only open track' })]}
        album={{ albumId: 'album-1', title: 'Album' }}
        store={createMockStore()}
        onSelectTrack={jest.fn()}
      />
    );

    expect(container.querySelector('.tracks__title-text')?.textContent).toBe('Only open track');
    expect(container.querySelector('.tracks__duration-lock')).toBeNull();
    expect(container.querySelector('.tracks__btn--locked')).toBeNull();
  });
});
