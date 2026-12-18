import { describe, expect, test } from '@jest/globals';

import type { MixerAlbum, MixerTrack } from '../types';
import { resolveMixerBackCrumb } from '../resolveMixerBackCrumb';

const trackCountLabels = {
  one: '{count} track',
  few: '{count} tracks',
  many: '{count} tracks',
};

const album: MixerAlbum = {
  albumId: 'album-1',
  title: 'Album One',
  year: '2020',
  userId: 'user-1',
  cover: undefined,
  tracksStatus: 'loaded',
  listedTrackCount: 0,
  tracks: [
    {
      id: 't1',
      title: 'Track One',
      duration: 120,
      stems: [],
      locked: false,
    },
  ],
};

const track: MixerTrack = album.tracks[0]!;

describe('resolveMixerBackCrumb', () => {
  test('albums level: artist name and artist page label', () => {
    expect(
      resolveMixerBackCrumb({
        view: 'albums',
        siteArtistName: 'Test Artist',
        backArtistPageLabel: 'Artist page',
        selectedAlbum: null,
        selectedTrack: null,
        lang: 'en',
        trackCountLabels,
      })
    ).toEqual({ title: 'Test Artist', meta: 'Artist page' });
  });

  test('tracks level: album title and year · track count', () => {
    expect(
      resolveMixerBackCrumb({
        view: 'tracks',
        siteArtistName: 'Test Artist',
        backArtistPageLabel: 'Artist page',
        selectedAlbum: album,
        selectedTrack: null,
        lang: 'en',
        trackCountLabels,
      })
    ).toEqual({
      title: 'Album One',
      meta: '2020 · 1 track',
    });
  });

  test('tracks level uses Russian track count form', () => {
    expect(
      resolveMixerBackCrumb({
        view: 'tracks',
        siteArtistName: 'Артист',
        backArtistPageLabel: 'Страница артиста',
        selectedAlbum: {
          ...album,
          tracks: [track, { ...track, id: 't2' }, { ...track, id: 't3' }],
        },
        selectedTrack: null,
        lang: 'ru',
        trackCountLabels: {
          one: '{count} трек',
          few: '{count} трека',
          many: '{count} треков',
        },
      })?.meta
    ).toBe('2020 · 3 трека');
  });

  test('mixer level: track title and album title without duration', () => {
    expect(
      resolveMixerBackCrumb({
        view: 'mixer',
        siteArtistName: 'Test Artist',
        backArtistPageLabel: 'Artist page',
        selectedAlbum: album,
        selectedTrack: track,
        lang: 'en',
        trackCountLabels,
      })
    ).toEqual({ title: 'Track One', meta: 'Album One' });
  });
});
