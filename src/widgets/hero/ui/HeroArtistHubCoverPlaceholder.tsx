import '@shared/ui/skeleton/skeleton.scss';
import { HERO_ARTIST_HUB_DESKTOP_COVER } from '@shared/lib/heroClientImageIntegrity';

/** Matches `HeroCoverImage` intrinsic dimensions (upload crop output). */
export const HERO_ARTIST_HUB_COVER_WIDTH = HERO_ARTIST_HUB_DESKTOP_COVER.width;
export const HERO_ARTIST_HUB_COVER_HEIGHT = HERO_ARTIST_HUB_DESKTOP_COVER.height;

type HeroArtistHubCoverPlaceholderProps = {
  className?: string;
};

/**
 * Reserves the same layout box as a full-bleed artist hub cover before the image paints.
 */
export function HeroArtistHubCoverPlaceholder({ className }: HeroArtistHubCoverPlaceholderProps) {
  const placeholderClassName = ['hero__photo-placeholder', 'skeleton', className]
    .filter(Boolean)
    .join(' ');

  return (
    <picture className="hero__photo-picture">
      <span
        className={placeholderClassName}
        aria-hidden="true"
        style={{
          aspectRatio: `${HERO_ARTIST_HUB_COVER_WIDTH} / ${HERO_ARTIST_HUB_COVER_HEIGHT}`,
        }}
      />
    </picture>
  );
}
