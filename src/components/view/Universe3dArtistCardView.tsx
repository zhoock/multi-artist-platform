import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Universe3dCardChip } from './Universe3dCardChip';
import { ARTIST_MEDIA_PLACEHOLDER_ICON_SVG } from './universe3dArtistCardMedia';

import './Universe3D.style.scss';

export type Universe3dArtistCardViewProps = {
  title: string;
  genreLabel: string;
  genreDotCssColor: string;
  coverUrl: string | null;
  /** When set, media and title link to the artist profile. */
  profileHref?: string | null;
  className?: string;
  /** Overlays: toolbar, select marker, etc. */
  children?: ReactNode;
};

export function Universe3dArtistCardView({
  title,
  genreLabel,
  genreDotCssColor,
  coverUrl,
  profileHref,
  className,
  children,
}: Universe3dArtistCardViewProps) {
  const href = profileHref?.trim() || null;
  const hasCover = Boolean(coverUrl?.trim());

  const mediaInner = hasCover ? (
    <img
      className="universe3d-card__media-image universe3d-card__media-image--loaded"
      src={coverUrl!}
      alt=""
      loading="lazy"
      decoding="async"
    />
  ) : (
    <div
      className="universe3d-card__media-placeholder"
      dangerouslySetInnerHTML={{ __html: ARTIST_MEDIA_PLACEHOLDER_ICON_SVG }}
    />
  );

  const titleContent = (
    <span className="universe3d-card__title-text">
      <span className="universe3d-card__title-label">{title}</span>
    </span>
  );

  return (
    <div className={clsx('universe3d-card', 'universe3d-card--in-flow', className)}>
      {href ? (
        <Link
          to={href}
          className={clsx('universe3d-card__media', !hasCover && 'universe3d-card__media--empty')}
          aria-label={title}
        >
          {mediaInner}
        </Link>
      ) : (
        <div
          className={clsx('universe3d-card__media', !hasCover && 'universe3d-card__media--empty')}
          aria-hidden={!hasCover}
        >
          {mediaInner}
        </div>
      )}

      <div className="universe3d-card__body universe3d-card__body--no-play">
        <div className="universe3d-card__chips">
          {genreLabel ? (
            <Universe3dCardChip
              label={genreLabel}
              dot={{ type: 'inlineColor', cssColor: genreDotCssColor }}
            />
          ) : null}
        </div>
        {href ? (
          <Link to={href} className="universe3d-card__title">
            {titleContent}
          </Link>
        ) : (
          <div className="universe3d-card__title">{titleContent}</div>
        )}
      </div>

      {children}
    </div>
  );
}
