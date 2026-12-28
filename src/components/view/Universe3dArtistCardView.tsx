import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { EXTERNAL_LINK_TARGET_ATTRS } from '@shared/lib/externalLinkTarget';

import { Universe3dCardChip } from './Universe3dCardChip';
import { requestUniverseGenreFocus } from './stageUniverseGenreFocus';
import { ARTIST_MEDIA_PLACEHOLDER_ICON_SVG } from './universe3dArtistCardMedia';

import './Universe3D.style.scss';

export type Universe3dArtistCardViewProps = {
  title: string;
  genreLabel: string;
  genreCode?: string | null;
  genreDotCssColor: string;
  /** Localized universe home (`/{lang}`); fallback link when `onGenreNavigate` is not set. */
  universeHomeHref?: string | null;
  /** Fly to genre cluster (closes dashboard modal when needed). */
  onGenreNavigate?: (genreCode: string) => void;
  coverUrl: string | null;
  /** When set with `onArtistNavigate`, focuses artist on universe home (not artist hub). */
  artistSlug?: string | null;
  /** Fallback href for the title/media links (matches home universe cards). */
  artistNavigateHref?: string | null;
  onArtistNavigate?: (publicSlug: string) => void;
  /** Fallback: media/title link when `onArtistNavigate` is not used. */
  profileHref?: string | null;
  /** Opens `profileHref` in a new tab (SPA `Link` when omitted). */
  profileLinkTarget?: '_blank';
  className?: string;
  /** Overlays: toolbar, select marker, etc. */
  children?: ReactNode;
};

export function Universe3dArtistCardView({
  title,
  genreLabel,
  genreCode,
  genreDotCssColor,
  universeHomeHref,
  onGenreNavigate,
  coverUrl,
  artistSlug,
  artistNavigateHref,
  onArtistNavigate,
  profileHref,
  profileLinkTarget,
  className,
  children,
}: Universe3dArtistCardViewProps) {
  const href = profileHref?.trim() || null;
  const slugTrimmed = artistSlug?.trim() || '';
  const artistUniverseNavigate = Boolean(slugTrimmed) && typeof onArtistNavigate === 'function';
  const artistNavHref = artistNavigateHref?.trim() || '#';
  const hasCover = Boolean(coverUrl?.trim());
  const mediaClass = clsx('universe3d-card__media', !hasCover && 'universe3d-card__media--empty');

  const handleArtistActivate = () => {
    if (!artistUniverseNavigate) return;
    onArtistNavigate(slugTrimmed);
  };
  const genreHomeHref = universeHomeHref?.trim() || null;
  const genreCodeTrimmed = genreCode?.trim() || '';
  const genreChipInteractive =
    Boolean(genreLabel?.trim()) &&
    Boolean(genreCodeTrimmed) &&
    (typeof onGenreNavigate === 'function' || Boolean(genreHomeHref));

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

  const profileLink =
    href && profileLinkTarget === '_blank' ? (
      <a href={href} className={mediaClass} aria-label={title} {...EXTERNAL_LINK_TARGET_ATTRS}>
        {mediaInner}
      </a>
    ) : href ? (
      <Link to={href} className={mediaClass} aria-label={title}>
        {mediaInner}
      </Link>
    ) : null;

  const profileTitleLink =
    href && profileLinkTarget === '_blank' ? (
      <a href={href} className="universe3d-card__title" {...EXTERNAL_LINK_TARGET_ATTRS}>
        {titleContent}
      </a>
    ) : href ? (
      <Link to={href} className="universe3d-card__title">
        {titleContent}
      </Link>
    ) : null;

  return (
    <div className={clsx('universe3d-card', 'universe3d-card--in-flow', className)}>
      {artistUniverseNavigate ? (
        <a
          href={artistNavHref}
          className={mediaClass}
          aria-label={title}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            handleArtistActivate();
          }}
        >
          {mediaInner}
        </a>
      ) : profileLink ? (
        profileLink
      ) : (
        <div className={mediaClass} aria-hidden={!hasCover}>
          {mediaInner}
        </div>
      )}

      <div className="universe3d-card__body universe3d-card__body--no-play">
        <div className="universe3d-card__chips">
          {genreLabel ? (
            <Universe3dCardChip
              label={genreLabel}
              dot={{ type: 'inlineColor', cssColor: genreDotCssColor }}
              linkTo={
                genreChipInteractive && !onGenreNavigate ? (genreHomeHref ?? undefined) : undefined
              }
              onLinkClick={
                genreChipInteractive && !onGenreNavigate
                  ? () => {
                      requestUniverseGenreFocus(genreCodeTrimmed);
                    }
                  : undefined
              }
              onClick={
                onGenreNavigate && genreChipInteractive
                  ? (event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onGenreNavigate(genreCodeTrimmed);
                    }
                  : undefined
              }
            />
          ) : null}
        </div>
        {artistUniverseNavigate ? (
          <a
            href={artistNavHref}
            className="universe3d-card__title"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              handleArtistActivate();
            }}
          >
            {titleContent}
          </a>
        ) : profileTitleLink ? (
          profileTitleLink
        ) : (
          <div className="universe3d-card__title">{titleContent}</div>
        )}
      </div>

      {children}
    </div>
  );
}
