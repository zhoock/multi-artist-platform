import { universe3dArtistCardCornerArrowMarkup } from '../universe3dArtistCardCornerArrow';

describe('universe3dArtistCardCornerArrowMarkup', () => {
  it('renders Lucide ArrowRight with aggregator external-link icon class', () => {
    const html = universe3dArtistCardCornerArrowMarkup();
    expect(html).toMatch(/class="[^"]*service-buttons__external-link-icon/);
    expect(html).toMatch(/lucide.*arrow-right|arrow-right/i);
  });
});
