import { useState } from 'react';
import { Share2 as Share2Icon } from 'lucide-react';
import { EXTERNAL_LINK_TARGET_ATTRS } from '@shared/lib/externalLinkTarget';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import './style.scss';

const shareToggleIconProps = dashboardActionIconProps({ size: 18, strokeWidth: 1.75 });

type SharePlatform = 'facebook' | 'twitter';

const platformShareUrls: Record<SharePlatform, (pageUrl: string) => string> = {
  facebook: (pageUrl) =>
    `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl)}`,
  twitter: (pageUrl) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(pageUrl)}`,
};

type ShareProps = {
  /** Absolute public URL to share (built by the page via semantic path builders). */
  url: string;
};

export function Share({ url }: ShareProps) {
  const [isOpen, setIsOpen] = useState(false);

  const handleToggle = () => {
    setIsOpen((prev) => !prev);
  };

  return (
    <ul className="share-list js-share-item" aria-label="Поделиться">
      <li className="share-list__item">
        <button
          type="button"
          className={`share-list__link ${isOpen ? 'active' : ''}`}
          aria-label="Поделиться"
          aria-expanded={isOpen}
          aria-haspopup="menu"
          onClick={handleToggle}
        >
          <Share2Icon {...shareToggleIconProps} />
        </button>
      </li>
      <li className={`share-list__item ${isOpen ? 'show' : ''}`} role="none">
        <a
          className="share-list__link icon-facebook1"
          href={platformShareUrls.facebook(url)}
          aria-label="Поделиться на Facebook"
          {...EXTERNAL_LINK_TARGET_ATTRS}
          onClick={() => setIsOpen(false)}
        >
          <span className="visually-hidden">Facebook</span>
        </a>
      </li>
      <li className={`share-list__item ${isOpen ? 'show' : ''}`} role="none">
        <a
          className="share-list__link icon-twitter"
          href={platformShareUrls.twitter(url)}
          aria-label="Поделиться на Twitter"
          {...EXTERNAL_LINK_TARGET_ATTRS}
          onClick={() => setIsOpen(false)}
        >
          <span className="visually-hidden">Twitter</span>
        </a>
      </li>
    </ul>
  );
}

export default Share;
