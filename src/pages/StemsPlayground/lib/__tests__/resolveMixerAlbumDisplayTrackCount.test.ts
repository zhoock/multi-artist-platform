import { describe, expect, test } from '@jest/globals';

import type { MixerAlbum } from '../types';
import { resolveMixerAlbumDisplayTrackCount } from '../resolveMixerAlbumDisplayTrackCount';
import { buildMixerAlbumBackMeta } from '../buildMixerAlbumBackMeta';

const baseAlbum: MixerAlbum = {
  albumId: 'a1',
  title: 'Album',
  year: '2020',
  listedTrackCount: 2,
  tracks: [{ id: 't1', title: 'One', duration: 60, stems: [] }],
  tracksStatus: 'loaded',
};

describe('resolveMixerAlbumDisplayTrackCount', () => {
  test('uses loaded mixer track list length (stems only), not catalog trackCount', () => {
    expect(resolveMixerAlbumDisplayTrackCount(baseAlbum)).toBe(1);
  });

  test('before load, uses catalog stems track count on listedTrackCount', () => {
    expect(
      resolveMixerAlbumDisplayTrackCount({
        ...baseAlbum,
        listedTrackCount: 1,
        tracks: [],
        tracksStatus: 'idle',
      })
    ).toBe(1);
  });

  test('back meta matches stem track count when loaded', () => {
    expect(
      buildMixerAlbumBackMeta(baseAlbum, 'en', {
        one: '{count} track',
        few: '{count} tracks',
        many: '{count} tracks',
      })
    ).toBe('2020 · 1 track');
  });
});
