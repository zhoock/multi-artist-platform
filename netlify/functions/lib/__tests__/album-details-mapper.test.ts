import { describe, expect, test } from '@jest/globals';
import {
  isAlbumDetailsVisibleToPublicViewer,
  mapLocalesToAlbumDetails,
  type AlbumDetailsLocaleSource,
} from '../album-details-mapper';

function locale(
  partial: Partial<AlbumDetailsLocaleSource> & Pick<AlbumDetailsLocaleSource, 'lang'>
): AlbumDetailsLocaleSource {
  return {
    lang: partial.lang,
    dbAlbumId: partial.dbAlbumId ?? 'uuid-1',
    userId: partial.userId ?? 'user-1',
    albumId: partial.albumId ?? '23-remastered',
    title: partial.title ?? '23',
    fullName: partial.fullName ?? 'Artist — 23',
    description: partial.description ?? 'Desc',
    cover: partial.cover ?? 'cover',
    release: partial.release ?? {
      date: '2020-01-01',
      allowDownloadSale: 'yes',
      regularPrice: '4.99',
      currency: 'RUB',
      photographer: 'legacy-in-release',
    },
    buttons: partial.buttons ?? { itunes: 'https://itunes.example' },
    details: partial.details ?? [{ id: 1, title: 'Genre', content: ['Rock'] }],
    photographer: partial.photographer ?? 'Ann',
    photographerURL: partial.photographerURL ?? '',
    designer: partial.designer ?? 'Dee',
    designerURL: partial.designerURL ?? '',
    acknowledgments: partial.acknowledgments ?? '',
    isPublic: partial.isPublic ?? true,
    isPublished: partial.isPublished ?? true,
    updatedAt: partial.updatedAt ?? '2024-01-01T00:00:00.000Z',
    tracks: partial.tracks ?? [
      {
        trackId: 't1',
        title: 'One',
        duration: 120,
        src: 'path/t1.mp3',
        orderIndex: 0,
        visibility: 'public',
        stemsVisibility: 'hidden',
        audioContainer: 'mp3',
        audioCodec: 'mp3',
        audioBitrate: 320000,
        audioSampleRate: 44100,
        audioBitDepth: null,
        audioChannels: 2,
        audioDuration: 120,
        audioFileSize: 1000,
      },
    ],
  };
}

describe('album-details-mapper', () => {
  test('maps optional backCover from cover JSONB backImg', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'en',
          cover: {
            img: 'album_cover_front',
            playerBackground: {
              primary: [1, 2, 3],
              secondary: [4, 5, 6],
            },
            backImg: 'album_cover_back',
          },
        }),
      ],
      {
        hasPremiumAccess: false,
        monetizationEnabled: false,
      }
    );

    expect(dto?.cover).toBe('album_cover_front');
    expect(dto?.backCover).toBe('album_cover_back');
  });

  test('maps per-locale acknowledgments', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({ lang: 'ru', acknowledgments: 'Спасибо друзьям' }),
        locale({ lang: 'en', acknowledgments: '' }),
      ],
      { hasPremiumAccess: false, monetizationEnabled: false }
    );
    expect(dto?.acknowledgments).toBe('Спасибо друзьям');
    expect(dto?.translations?.ru?.acknowledgments).toBe('Спасибо друзьям');
    expect(dto?.translations?.en?.acknowledgments).toBeUndefined();
  });

  test('merges locales and maps purchase / artwork / serviceButtons', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'ru',
          description: 'RU',
          title: '23',
          photographer: 'Анна',
          tracks: [
            {
              trackId: 't1',
              title: 'Один',
              duration: 120,
              src: 't1.mp3',
              orderIndex: 0,
              visibility: 'public',
              stemsVisibility: 'hidden',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
        locale({
          lang: 'en',
          description: 'EN',
          title: '23',
          photographer: 'Ann',
          tracks: [
            {
              trackId: 't1',
              title: 'One',
              duration: 120,
              src: 't1.mp3',
              orderIndex: 0,
              visibility: 'public',
              stemsVisibility: 'hidden',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
      ],
      { hasPremiumAccess: true, monetizationEnabled: true }
    );

    expect(dto).not.toBeNull();
    expect(dto!.title).toBe('23');
    expect(dto!.purchase.regularPrice).toBe('4.99');
    expect(dto!.serviceButtons.itunes).toBe('https://itunes.example');
    expect(dto!.release.photographer).toBeUndefined();
    expect(dto!.artwork.photographer).toBe('Анна');
    expect(dto!.translations?.en?.description).toBe('EN');
    expect(dto!.translations?.ru?.description).toBe('RU');
    expect(dto!.tracks[0]?.translations?.en?.title).toBe('One');
    expect(dto!.tracks[0]?.translations?.ru?.title).toBe('Один');
    expect(JSON.stringify(dto!.tracks[0])).not.toContain('lyrics');
    expect(JSON.stringify(dto!.tracks[0])).not.toContain('content');
  });

  test('locks subscribers_only tracks without premium', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'en',
          tracks: [
            {
              trackId: 'locked',
              title: 'Locked',
              duration: 60,
              src: 'secret.mp3',
              orderIndex: 0,
              visibility: 'subscribers_only',
              stemsVisibility: 'hidden',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
      ],
      { hasPremiumAccess: false, monetizationEnabled: true }
    );

    expect(dto!.tracks[0]?.playbackLocked).toBe(true);
    expect(dto!.tracks[0]?.src).toBe('');
    expect(dto!.tracks[0]?.visibility).toBe('subscribers_only');
  });

  test('filters fully hidden tracks from public album page', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'en',
          tracks: [
            {
              trackId: 'hidden',
              title: 'Hidden',
              duration: 60,
              src: 'h.mp3',
              orderIndex: 0,
              visibility: 'hidden',
              stemsVisibility: 'hidden',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
            {
              trackId: 'mixer-only',
              title: 'Mixer',
              duration: 60,
              src: 'm.mp3',
              orderIndex: 1,
              visibility: 'hidden',
              stemsVisibility: 'public',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
      ],
      { hasPremiumAccess: true, monetizationEnabled: true }
    );

    expect(dto!.tracks.map((t) => t.id)).toEqual(['mixer-only']);
  });

  test('lists track when ru locale is pending and en locale is ready', () => {
    const sharedTrack = {
      trackId: 't1',
      title: 'One',
      duration: 120,
      src: 'path/t1.mp3',
      orderIndex: 0,
      visibility: 'public' as const,
      stemsVisibility: 'hidden' as const,
      audioContainer: 'mp3',
      audioCodec: 'mp3',
      audioBitrate: 320000,
      audioSampleRate: 44100,
      audioBitDepth: null,
      audioChannels: 2,
      audioDuration: 120,
      audioFileSize: 1000,
    };
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'ru',
          tracks: [{ ...sharedTrack, title: 'Один', processingStatus: 'pending' }],
        }),
        locale({
          lang: 'en',
          tracks: [{ ...sharedTrack, processingStatus: 'ready' }],
        }),
      ],
      { hasPremiumAccess: true, monetizationEnabled: true, pipelineAvailable: true }
    );

    expect(dto!.tracks).toHaveLength(1);
    expect(dto!.tracks[0]?.id).toBe('t1');
    expect(dto!.tracks[0]?.processingStatus).toBe('ready');
  });

  test('excludes track when every locale is still pending', () => {
    const pendingTrack = {
      trackId: 't1',
      title: 'One',
      duration: 120,
      src: '',
      orderIndex: 0,
      visibility: 'public' as const,
      stemsVisibility: 'hidden' as const,
      processingStatus: 'pending' as const,
      audioContainer: null,
      audioCodec: null,
      audioBitrate: null,
      audioSampleRate: null,
      audioBitDepth: null,
      audioChannels: null,
      audioDuration: null,
      audioFileSize: null,
    };
    const dto = mapLocalesToAlbumDetails(
      [
        locale({ lang: 'ru', tracks: [pendingTrack] }),
        locale({ lang: 'en', tracks: [pendingTrack] }),
      ],
      { hasPremiumAccess: true, monetizationEnabled: true, pipelineAvailable: true }
    );

    expect(dto!.tracks).toEqual([]);
  });

  test('excludes public tracks with failed main audio from public tracklist', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'en',
          tracks: [
            {
              trackId: 'ghost',
              title: 'Ghost',
              duration: 60,
              src: '',
              orderIndex: 0,
              visibility: 'public',
              stemsVisibility: 'hidden',
              processingStatus: 'failed',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
            {
              trackId: 'mixer-only',
              title: 'Mixer',
              duration: 60,
              src: '',
              orderIndex: 1,
              visibility: 'hidden',
              stemsVisibility: 'public',
              processingStatus: 'failed',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
      ],
      { hasPremiumAccess: true, monetizationEnabled: true, pipelineAvailable: true }
    );

    expect(dto!.tracks.map((t) => t.id)).toEqual(['mixer-only']);
  });

  test('isAlbumDetailsVisibleToPublicViewer gates unpublished albums', () => {
    const dto = mapLocalesToAlbumDetails([locale({ lang: 'en', isPublished: false })], {
      hasPremiumAccess: true,
      monetizationEnabled: true,
    });
    expect(isAlbumDetailsVisibleToPublicViewer(dto!)).toBe(false);
  });

  test('exposes waveformUrl and waveformStatus from track_assets when pipeline available', () => {
    const assetsByTrackId = new Map([
      [
        't1',
        [
          {
            type: 'stream',
            format: 'opus',
            variant: '128k',
            status: 'ready',
            path: 'users/u1/audio/album/derived/stream/opus_128k/t1.opus',
          },
          {
            type: 'waveform',
            format: 'json',
            variant: 'default',
            status: 'ready',
            path: 'users/u1/audio/album/derived/waveform/json_default/t1.json',
          },
        ],
      ],
    ]);

    const dto = mapLocalesToAlbumDetails([locale({ lang: 'en' })], {
      hasPremiumAccess: true,
      monetizationEnabled: true,
      pipelineAvailable: true,
      assetsByTrackId,
    });

    expect(dto!.tracks[0]?.waveformStatus).toBe('ready');
    expect(dto!.tracks[0]?.waveformUrl).toContain('waveform/json_default/t1.json');
  });

  test('waveformUrl null when waveform pending but track playback-ready', () => {
    const assetsByTrackId = new Map([
      [
        't1',
        [
          {
            type: 'stream',
            format: 'opus',
            variant: '128k',
            status: 'ready',
            path: 'users/u1/audio/album/derived/stream/opus_128k/t1.opus',
          },
          {
            type: 'waveform',
            format: 'json',
            variant: 'default',
            status: 'pending',
            path: null,
          },
        ],
      ],
    ]);

    const dto = mapLocalesToAlbumDetails([locale({ lang: 'en' })], {
      hasPremiumAccess: true,
      monetizationEnabled: true,
      pipelineAvailable: true,
      assetsByTrackId,
    });

    expect(dto!.tracks[0]?.waveformStatus).toBe('pending');
    expect(dto!.tracks[0]?.waveformUrl).toBeNull();
    expect(dto!.tracks[0]?.processingStatus).toBe('ready');
  });

  test('omits waveform fields when pipeline unavailable', () => {
    const dto = mapLocalesToAlbumDetails([locale({ lang: 'en' })], {
      hasPremiumAccess: true,
      monetizationEnabled: true,
      pipelineAvailable: false,
    });

    expect(dto!.tracks[0]?.waveformUrl).toBeUndefined();
    expect(dto!.tracks[0]?.waveformStatus).toBeUndefined();
  });

  test('clears waveformUrl for locked subscribers_only tracks', () => {
    const assetsByTrackId = new Map([
      [
        'locked',
        [
          {
            type: 'waveform',
            format: 'json',
            variant: 'default',
            status: 'ready',
            path: 'users/u1/audio/album/derived/waveform/json_default/locked.json',
          },
        ],
      ],
    ]);

    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'en',
          tracks: [
            {
              trackId: 'locked',
              title: 'Locked',
              duration: 60,
              src: 'secret.mp3',
              orderIndex: 0,
              visibility: 'subscribers_only',
              stemsVisibility: 'hidden',
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
      ],
      {
        hasPremiumAccess: false,
        monetizationEnabled: true,
        pipelineAvailable: true,
        assetsByTrackId,
      }
    );

    expect(dto!.tracks[0]?.waveformUrl).toBeNull();
    expect(dto!.tracks[0]?.waveformStatus).toBe('ready');
  });

  test('sets hasStems from track flag and hides when stems are hidden', () => {
    const dto = mapLocalesToAlbumDetails(
      [
        locale({
          lang: 'en',
          tracks: [
            {
              trackId: 'stem-track',
              title: 'With stems',
              duration: 60,
              src: 'a.mp3',
              orderIndex: 0,
              visibility: 'public',
              stemsVisibility: 'public',
              hasStems: true,
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
            {
              trackId: 'hidden-stems',
              title: 'Hidden stems',
              duration: 60,
              src: 'b.mp3',
              orderIndex: 1,
              visibility: 'public',
              stemsVisibility: 'hidden',
              hasStems: true,
              audioContainer: null,
              audioCodec: null,
              audioBitrate: null,
              audioSampleRate: null,
              audioBitDepth: null,
              audioChannels: null,
              audioDuration: null,
              audioFileSize: null,
            },
          ],
        }),
      ],
      { hasPremiumAccess: true, monetizationEnabled: true }
    );

    expect(dto!.tracks.find((t) => t.id === 'stem-track')?.hasStems).toBe(true);
    expect(dto!.tracks.find((t) => t.id === 'hidden-stems')?.hasStems).toBe(false);
  });
});
