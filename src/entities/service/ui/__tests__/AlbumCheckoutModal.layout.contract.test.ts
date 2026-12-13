import { readFileSync } from 'node:fs';

/** Album checkout uses the same compact dashboard card shell as Save mix / auth. */
describe('AlbumCheckoutModal layout contract', () => {
  test('shell uses dashboard-modal-panel card with scrollable body sections', () => {
    const styles = readFileSync('src/entities/service/ui/AlbumCheckoutModal.style.scss', 'utf8');

    expect(styles).toMatch(/dashboard-modal-shell/);
    expect(styles).toMatch(/dashboard-modal-panel/);
    expect(styles).toMatch(/&__auth-gate[\s\S]*overflow-y:\s*auto/);
    expect(styles).toMatch(/&__hero[\s\S]*flex-shrink:\s*0/);
  });

  test('popup dialog does not scroll the outer shell for album checkout', () => {
    const popupStyles = readFileSync('src/shared/ui/popup/style.scss', 'utf8');

    expect(popupStyles).toMatch(/popup\[open\]:has\(\.album-checkout-modal\)/);
    expect(popupStyles).toMatch(
      /popup\[open\]:has\(\.album-checkout-modal\)[\s\S]*overflow:\s*hidden/
    );
  });

  test('modal closes top-layer dialog before YooKassa redirect', () => {
    const modalSource = readFileSync('src/entities/service/ui/AlbumCheckoutModal.tsx', 'utf8');

    expect(modalSource).toMatch(/releaseUiBeforeNavigate:\s*releaseUiBeforePaymentRedirect/);
    expect(modalSource).toMatch(/releaseAlbumCheckoutTopLayerDialog/);
  });

  test('hero title and price use agreed typographic tokens', () => {
    const styles = readFileSync('src/entities/service/ui/AlbumCheckoutModal.style.scss', 'utf8');

    expect(styles).toMatch(
      /&__hero-artist[\s\S]*&__hero-album[\s\S]*font-size:\s*var\(--type-ui\)/
    );
    expect(styles).not.toMatch(/&__hero-album[\s\S]*text-overflow:\s*ellipsis/);
    expect(styles).toMatch(/&__hero-price[\s\S]*font-size:\s*var\(--ms-0\)/);
    expect(styles).toMatch(/&__hero-price[\s\S]*var\(--accent-color/);
  });
});
