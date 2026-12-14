import type { SupportedLang } from '@shared/model/lang';

import type { MixerAlbum } from './types';
import { pluralizeTracks, type TrackCountLabels } from './pluralizeTracks';
import { resolveMixerAlbumDisplayTrackCount } from './resolveMixerAlbumDisplayTrackCount';

/** Год и количество треков альбома для Back-блока списка треков. */
export function buildMixerAlbumBackMeta(
  album: MixerAlbum,
  lang: SupportedLang,
  trackCountLabels: TrackCountLabels
): string {
  const trackCount = resolveMixerAlbumDisplayTrackCount(album);

  return [album.year, pluralizeTracks(trackCount, lang, trackCountLabels)]
    .filter(Boolean)
    .join(' · ');
}
