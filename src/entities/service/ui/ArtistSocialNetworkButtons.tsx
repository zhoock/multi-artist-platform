import { SOCIAL_PLATFORM_ICON_CLASS, type SocialPlatform } from '@shared/constants/socialLinks';
import { GetButton } from './GetButton';

type ArtistSocialNetworkButtonsProps = {
  items: Array<{ platform: SocialPlatform; href: string }>;
  listAriaLabel: string;
};

export function ArtistSocialNetworkButtons({
  items,
  listAriaLabel,
}: ArtistSocialNetworkButtonsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="service-buttons">
      <ul
        className="service-buttons__list service-buttons__list--stream service-buttons__list--artist-social"
        aria-label={listAriaLabel}
      >
        {items.map((item) => (
          <GetButton
            key={item.platform}
            buttonClass={SOCIAL_PLATFORM_ICON_CLASS[item.platform]}
            buttonUrl={item.href}
            buttonText={item.platform}
            showExternalLinkIcon
          />
        ))}
      </ul>
    </div>
  );
}
