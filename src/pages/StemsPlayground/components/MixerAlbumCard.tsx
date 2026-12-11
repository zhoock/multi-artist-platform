// src/pages/StemsPlayground/components/MixerAlbumCard.tsx
import { ArrowRight as ArrowRightIcon } from 'lucide-react';
import { AlbumCoverImage } from '@entities/album/ui/AlbumCoverImage';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import type { MixerAlbum } from '../lib/types';

type MixerAlbumCardProps = {
  album: MixerAlbum;
  trackCountLabel: string;
  onSelect: (albumId: string) => void;
};

/** Горизонтальная карточка альбома: обложка, название, год, кол-во треков, стрелка. */
export function MixerAlbumCard({ album, trackCountLabel, onSelect }: MixerAlbumCardProps) {
  return (
    <button
      type="button"
      className="mixer-album-card"
      onClick={() => onSelect(album.albumId)}
      aria-label={album.title}
    >
      <span className="mixer-album-card__thumb">
        {album.cover ? (
          <AlbumCoverImage
            cover={album.cover}
            userId={album.userId}
            alt={album.title}
            contextAlbumId={album.albumId}
            logContext="mixer"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <img src="/images/album-placeholder.png" alt={album.title} loading="lazy" />
        )}
      </span>
      <span className="mixer-album-card__info">
        <span className="mixer-album-card__title">{album.title}</span>
        <span className="mixer-album-card__meta">
          {album.year ? <span className="mixer-album-card__year">{album.year}</span> : null}
          {album.year ? (
            <span className="mixer-album-card__meta-sep" aria-hidden="true">
              •
            </span>
          ) : null}
          <span className="mixer-album-card__count">{trackCountLabel}</span>
        </span>
      </span>
      <ArrowRightIcon {...dashboardActionIconProps({ className: 'mixer-album-card__arrow' })} />
    </button>
  );
}
