import {
  shouldShowArtistPageBuilderBlock,
  type ArtistPageBuilderVisibility,
} from '@shared/lib/artistPageBuilder';
import { filterValidHeroHeaderImages } from '@shared/lib/artistHeroHeaderImages';

export function shouldShowPreReleaseCoverBuilder(input: {
  hasArtistParam: boolean;
  showPublishedArtistHubHeadline: boolean;
  builderVisibility: ArtistPageBuilderVisibility;
  headerImages: string[];
  isHeaderImagesReady: boolean;
}): boolean {
  if (!input.hasArtistParam || input.showPublishedArtistHubHeadline) {
    return false;
  }

  const hasDisplayableHeroCover = filterValidHeroHeaderImages(input.headerImages).length > 0;
  if (hasDisplayableHeroCover) {
    return false;
  }

  // Wait for the hero fetch only when we might still get a cover URL.
  if (!input.isHeaderImagesReady && input.headerImages.length > 0) {
    return false;
  }

  return shouldShowArtistPageBuilderBlock(input.builderVisibility, true);
}
