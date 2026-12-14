import type { SupportedLang } from '@shared/model/lang';

import { buildMixerAlbumBackMeta } from './buildMixerAlbumBackMeta';
import type { TrackCountLabels } from './pluralizeTracks';
import type { MixerAlbum, MixerTrack, MixerView } from './types';

export type MixerBackCrumb = {
  title: string;
  meta: string;
};

/**
 * Текст Back-блока: объект списка, к которому ведёт возврат на текущем уровне Mixer.
 */
export function resolveMixerBackCrumb(input: {
  view: MixerView;
  siteArtistName: string;
  backArtistPageLabel: string;
  selectedAlbum: MixerAlbum | null;
  selectedTrack: MixerTrack | null;
  lang: SupportedLang;
  trackCountLabels: TrackCountLabels;
}): MixerBackCrumb | null {
  const {
    view,
    siteArtistName,
    backArtistPageLabel,
    selectedAlbum,
    selectedTrack,
    lang,
    trackCountLabels,
  } = input;

  if (view === 'albums') {
    return {
      title: siteArtistName,
      meta: backArtistPageLabel,
    };
  }

  if (view === 'tracks' && selectedAlbum) {
    return {
      title: selectedAlbum.title,
      meta: buildMixerAlbumBackMeta(selectedAlbum, lang, trackCountLabels),
    };
  }

  if (view === 'mixer' && selectedAlbum && selectedTrack) {
    return {
      title: selectedTrack.title,
      meta: selectedAlbum.title,
    };
  }

  return null;
}
