import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('AuthPage dialog scroll styles', () => {
  test('auth dialog uses shared popup mobile fullscreen scroll host', () => {
    const scss = readFileSync(
      resolve(__dirname, '../../../../shared/ui/popup/popupMobileFullscreen.scss'),
      'utf8'
    );
    const mixinSource = readFileSync(
      resolve(__dirname, '../../../../scss/components/_popup-mobile-fullscreen.scss'),
      'utf8'
    );

    expect(scss).toMatch(/auth-page/);
    expect(scss).toMatch(/popup-local-modal-dialog-scroll-host/);
    expect(mixinSource).toMatch(/overflow:\s*hidden\s+auto/);
  });
});
