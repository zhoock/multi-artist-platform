import { universe3dArtistCardTitleChevronMarkup } from '../universe3dArtistCardTitleChevron';

describe('universe3dArtistCardTitleChevronMarkup', () => {
  it('renders Lucide ChevronRight with the card title chevron class', () => {
    const html = universe3dArtistCardTitleChevronMarkup();
    expect(html).toMatch(/<svg[\s\S]*class="[^"]*universe3d-card__title-chevron-svg/);
    expect(html).toMatch(/lucide.*chevron-right|chevron-right/i);
  });
});
