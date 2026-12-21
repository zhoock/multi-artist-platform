import '@shared/ui/skeleton/skeleton.scss';

/** Matches `HeroCoverImage` intrinsic dimensions (upload pipeline default). */
export const HERO_ARTIST_HUB_COVER_WIDTH = 1920;
export const HERO_ARTIST_HUB_COVER_HEIGHT = 1280;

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
