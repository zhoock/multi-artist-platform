import { ImagePlus as ImagePlusIcon } from 'lucide-react';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import {
  ArtistPageBuilderBlock,
  artistPageBuilderHeroImageIconProps,
  useArtistPageBuilderNav,
} from '@shared/ui/artistPageBuilder';

import './ArtistHeroCoverBuilderFrame.scss';

/** Inset dashed band cover builder — same footprint as `HeroArtistHubCoverPlaceholder`. */
export function ArtistHeroCoverBuilderFrame() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const builderCopy = ui?.artistPageBuilder;
  const { openDashboard } = useArtistPageBuilderNav();

  return (
    <div className="hero__photo-picture hero__photo-picture--cover-builder artist-hero-cover-builder-frame">
      <ArtistPageBuilderBlock
        layout="section"
        className="hero__builder-block"
        icon={<ImagePlusIcon {...artistPageBuilderHeroImageIconProps()} />}
        title={builderCopy?.hero?.imageTitle ?? 'Band cover'}
        actionLabel={builderCopy?.hero?.uploadImage ?? 'Upload'}
        onAction={() => openDashboard('settings', { scrollToHeaderImages: true })}
      />
    </div>
  );
}
