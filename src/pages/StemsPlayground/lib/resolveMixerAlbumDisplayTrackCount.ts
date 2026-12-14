import type { MixerAlbum } from './types';

/** Треки со стемами в Mixer (после загрузки — фактический список; до загрузки — каталог как оценка). */
export function resolveMixerAlbumDisplayTrackCount(album: MixerAlbum): number {
  if (album.tracksStatus === 'loaded') {
    return album.tracks.length;
  }
  return album.listedTrackCount > 0 ? album.listedTrackCount : album.tracks.length;
}
