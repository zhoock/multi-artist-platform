import fs from 'fs';
import path from 'path';

/**
 * Regression: tablet/desktop `.universe3d-card` must reserve a fixed aspect ratio
 * before the hero `<img>` has intrinsic dimensions, or the card collapses and
 * jumps on load. Styles are asserted via the source file because Jest maps `.scss`
 * imports through identity-obj-proxy.
 */
describe('Universe3D artist card media header geometry', () => {
  it('reserves a fixed aspect ratio for the unified media card on tablet+ breakpoints', () => {
    const scssPath = path.join(__dirname, '../Universe3D.style.scss');
    const content = fs.readFileSync(scssPath, 'utf8');

    const tabletBlockStart = content.indexOf('@include breakpoint(tablet)');
    expect(tabletBlockStart).toBeGreaterThan(-1);

    const cardRuleIdx = content.indexOf('.universe3d-card {', tabletBlockStart);
    expect(cardRuleIdx).toBeGreaterThan(-1);

    const cardBlockEnd = content.indexOf('\n  }\n\n  .universe3d-card__media-image', cardRuleIdx);
    expect(cardBlockEnd).toBeGreaterThan(cardRuleIdx);

    const cardBlock = content.slice(cardRuleIdx, cardBlockEnd);
    expect(cardBlock).toMatch(/aspect-ratio:\s*16\s*\/\s*10/);
    expect(cardBlock).toMatch(/min-block-size:\s*calc\(10\s*\*\s*var\(--ms-0\)\)/);
    expect(cardBlock).not.toMatch(/block-size:\s*fit-content/);
    expect(cardBlock).not.toMatch(/aspect-ratio:\s*unset/);

    const fromImageRule = content.slice(
      content.indexOf('.universe3d-card__media-image {', tabletBlockStart)
    );
    const imageBlock = fromImageRule.slice(
      0,
      fromImageRule.indexOf('\n  }\n\n  .universe3d-card__media')
    );
    expect(imageBlock).toMatch(/height:\s*100%/);
    expect(imageBlock).toMatch(/object-fit:\s*cover/);
  });
});
