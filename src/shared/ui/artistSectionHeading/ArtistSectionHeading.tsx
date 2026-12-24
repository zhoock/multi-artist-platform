import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

import './artistSectionHeading.scss';

export interface ArtistSectionHeadingProps {
  id: string;
  title: string;
  /** Whole heading navigates to catalog (albums / articles). */
  to?: string;
  /** Secondary catalog link on the right; `title` stays plain text (concerts layout). */
  linkTo?: string;
  linkLabel?: string;
}

export function ArtistSectionHeading({
  id,
  title,
  to,
  linkTo,
  linkLabel,
}: ArtistSectionHeadingProps) {
  if (linkTo && linkLabel) {
    return (
      <div className="artist-section-heading artist-section-heading--split">
        <h2 id={id} className="artist-section-heading__title">
          {title}
        </h2>
        <Link to={linkTo} className="artist-section-heading__link">
          <span className="artist-section-heading__label">{linkLabel}</span>
          <ChevronRight className="artist-section-heading__chevron" strokeWidth={2} aria-hidden />
        </Link>
      </div>
    );
  }

  return (
    <h2 id={id} className="artist-section-heading">
      {to ? (
        <Link to={to} className="artist-section-heading__link">
          <span className="artist-section-heading__label">{title}</span>
          <ChevronRight className="artist-section-heading__chevron" strokeWidth={2} aria-hidden />
        </Link>
      ) : (
        title
      )}
    </h2>
  );
}
