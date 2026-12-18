import { SOCIAL_PLATFORMS } from '@shared/constants/socialLinks';
import '@entities/service/ui/style.scss';
import '@shared/ui/skeleton/skeleton.scss';

type ArtistSocialNetworkButtonsSkeletonProps = {
  listAriaLabel: string;
};

export function ArtistSocialNetworkButtonsSkeleton({
  listAriaLabel,
}: ArtistSocialNetworkButtonsSkeletonProps) {
  return (
    <div className="service-buttons">
      <ul
        className="service-buttons__list service-buttons__list--stream service-buttons__list--artist-social"
        aria-busy="true"
        aria-label={listAriaLabel}
      >
        {SOCIAL_PLATFORMS.map((platform) => (
          <li key={platform} className="service-buttons__list-item">
            <div className="service-buttons__link skeleton" aria-hidden="true" />
          </li>
        ))}
      </ul>
    </div>
  );
}
