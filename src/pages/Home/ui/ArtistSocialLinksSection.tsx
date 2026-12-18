import { useMemo } from 'react';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { shouldShowArtistPageBuilderBlock } from '@shared/lib/artistPageBuilder';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import {
  ArtistPageBuilderBlock,
  artistPageBuilderBarIconProps,
  useArtistPageBuilderNav,
} from '@shared/ui/artistPageBuilder';
import { useArtistSocialLinks } from '@shared/lib/hooks/useArtistSocialLinks';
import { ArtistSocialNetworkButtons } from '@entities/service/ui/ArtistSocialNetworkButtons';
import { ArtistSocialNetworkButtonsSkeleton } from '@entities/service/ui/ArtistSocialNetworkButtonsSkeleton';
import { Link2 as Link2Icon } from 'lucide-react';
import '@entities/service/ui/style.scss';

export function ArtistSocialLinksSection() {
  const { lang } = useLang();
  const [searchParams] = useEffectiveSearchParams();
  const artistSlug = searchParams.get('artist')?.trim() || null;
  const isArtistPage = Boolean(artistSlug);
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const { builderVisibility, isOwner, showArtistPageSkeleton } = useArtistPageBuilder(
    artistSlug ?? ''
  );
  const { openDashboard } = useArtistPageBuilderNav();
  const { socialItems, resolved } = useArtistSocialLinks(artistSlug);

  const showSocialBuilder = useMemo(
    () =>
      resolved &&
      isArtistPage &&
      isOwner &&
      !showArtistPageSkeleton &&
      shouldShowArtistPageBuilderBlock(builderVisibility, socialItems.length === 0),
    [builderVisibility, isArtistPage, isOwner, resolved, showArtistPageSkeleton, socialItems.length]
  );

  if (!isArtistPage) {
    return null;
  }

  const listAriaLabel =
    ui?.dashboard?.socialLinks?.title ??
    ui?.dashboard?.tabs?.socialLinks ??
    (lang === 'en' ? 'Social links' : 'Соцсети');

  if (!resolved) {
    return (
      <section
        id="artist-social-links"
        className="artist-social-links main-background"
        aria-label={listAriaLabel}
      >
        <div className="wrapper">
          <ArtistSocialNetworkButtonsSkeleton listAriaLabel={listAriaLabel} />
        </div>
      </section>
    );
  }

  if (socialItems.length === 0 && !showSocialBuilder) {
    return null;
  }

  return (
    <section
      id="artist-social-links"
      className="artist-social-links main-background"
      aria-label={listAriaLabel}
    >
      <div className="wrapper">
        {socialItems.length > 0 ? (
          <ArtistSocialNetworkButtons items={socialItems} listAriaLabel={listAriaLabel} />
        ) : (
          <ArtistPageBuilderBlock
            layout="bar"
            icon={<Link2Icon {...artistPageBuilderBarIconProps()} />}
            title={ui?.artistPageBuilder?.social?.title ?? 'Add social media'}
            actionLabel={ui?.artistPageBuilder?.social?.cta ?? 'Add social networks'}
            onAction={() => openDashboard('settings')}
          />
        )}
      </div>
    </section>
  );
}
