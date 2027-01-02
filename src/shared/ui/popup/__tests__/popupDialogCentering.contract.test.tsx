/** @jest-environment jsdom */

import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';
import { render } from '@testing-library/react';

import { Popup } from '@shared/ui/popup';

/**
 * Dashboard popups are `display: flex` and size every direct child.
 * The focus sentinel must stay out of that flex row. If it becomes an
 * in-flow column, the visible card is pushed to the right half of the viewport.
 */
describe('popup dialog centering contract', () => {
  test('public backdrop dialog keeps the focus sentinel as a direct child', () => {
    render(
      <Popup isActive publicBackdrop onClose={() => undefined}>
        <div className="billing-modal">
          <div className="billing-modal__card">Plan</div>
        </div>
      </Popup>
    );

    const dialog = document.querySelector('dialog.popup.local-modal');
    const sentinel = dialog?.querySelector(':scope > .popup__focus-sentinel');
    const shell = dialog?.querySelector(':scope > .billing-modal');

    expect(dialog).not.toBeNull();
    expect(sentinel).not.toBeNull();
    expect(shell).not.toBeNull();
    expect(dialog?.childElementCount).toBe(2);
  });

  test('local-modal does not pull the focus sentinel back into flow', () => {
    const localModal = readFileSync('src/shared/ui/localModal/localModal.scss', 'utf8');
    const inFlowRule = localModal.match(/>\s*:not\(\s*([^)]+)\s*\)\s*\{[^}]*position:\s*relative/s);

    expect(inFlowRule).not.toBeNull();
    expect(inFlowRule?.[1]).toContain('.popup__focus-sentinel');
    expect(inFlowRule?.[1]).toContain('.popup__gradient');
  });

  test('fullscreen player uses dashboard modal close control in legacy hamburger slot', () => {
    const shellStyles = readFileSync('src/features/player/ui/PlayerShell/style.scss', 'utf8');
    const playerShell = readFileSync('src/features/player/ui/PlayerShell/PlayerShell.tsx', 'utf8');

    expect(playerShell).toMatch(/ModalCloseButton/);
    expect(playerShell).not.toMatch(/PopupHamburgerToggle/);
    expect(shellStyles).toMatch(/player-fullscreen__close/);
    expect(shellStyles).toMatch(/dashboard-settings-modal-close/);
    expect(shellStyles).not.toMatch(/>\s*\.player-fullscreen__close[\s\S]*?border-radius:\s*50%/);
    expect(shellStyles).toMatch(/inset-block-start: 9px/);
    expect(shellStyles).toMatch(/inset-inline-end: 29px/);
  });

  test('full player dialog stretches on mobile viewport', () => {
    const popupStyles = readFileSync('src/shared/ui/popup/style.scss', 'utf8');

    expect(popupStyles).toMatch(/popup\[open\]:has\(\.player\)/);
    expect(popupStyles).toMatch(/popup\[open\]:has\(\.player\)[\s\S]*overflow:\s*hidden/);
    expect(popupStyles).toMatch(/overscroll-behavior:\s*none/);
    expect(popupStyles).toMatch(/@media \(width < 768px\)[\s\S]*margin:\s*0/);
    expect(popupStyles).toMatch(/>\s*\.player[\s\S]*inline-size:\s*100%/);
  });

  test('Popup clears dialog scroll offsets when opening', () => {
    const popupSource = readFileSync('src/shared/ui/popup/Popup.tsx', 'utf8');

    expect(popupSource).toMatch(/dialog\.showModal\(\);\s*\n\s*dialog\.scrollTop = 0;/);
    expect(popupSource).toMatch(/dialog\.scrollLeft = 0;/);
  });

  test('public local-modal dialog does not override UA modal positioning', () => {
    const localModal = readFileSync('src/shared/ui/localModal/localModal.scss', 'utf8');

    const block = localModal.match(/dialog\.popup\.local-modal\s*\{([^}]+)\}/s)?.[1] ?? '';

    expect(block).not.toMatch(/^\s*position:\s*(relative|fixed)\s*;/m);
  });

  test('album checkout dialog uses non-scrolling centered shell', () => {
    const popupStyles = readFileSync('src/shared/ui/popup/style.scss', 'utf8');

    expect(popupStyles).toMatch(/popup\[open\]:has\(\.album-checkout-modal\)/);
    expect(popupStyles).toMatch(/align-items:\s*center/);
  });

  test('dashboard popup child sizing does not stretch the focus sentinel', () => {
    const popupStyles = readFileSync('src/shared/ui/popup/style.scss', 'utf8');
    const childSizing = popupStyles.match(/>\s*\*:not\(\s*([\s\S]*?)\)\s*\{/);

    expect(childSizing).not.toBeNull();
    expect(childSizing?.[1]).toContain('.popup__focus-sentinel');
    expect(childSizing?.[1]).toContain('.edit-concert-modal');
    expect(childSizing?.[1]).toContain('.edit-album-modal');
    expect(childSizing?.[1]).toContain('.billing-modal');
  });

  test('public modals use shared mobile fullscreen dialog host', () => {
    const mobileStyles = readFileSync('src/shared/ui/popup/popupMobileFullscreen.scss', 'utf8');
    const mixinSource = readFileSync('src/scss/components/_popup-mobile-fullscreen.scss', 'utf8');
    const popupSource = readFileSync('src/shared/ui/popup/Popup.tsx', 'utf8');

    expect(mobileStyles).toMatch(/save-mix-modal/);
    expect(mobileStyles).toMatch(/auth-page/);
    expect(mobileStyles).toMatch(/album-checkout-modal/);
    expect(mixinSource).toMatch(/--popup-visual-viewport-height/);
    expect(mixinSource).toMatch(/safe-area-inset-top/);
    expect(popupSource).toMatch(/useDialogVisualViewportHeight\(dialogRef, isActive\)/);
  });

  test('toast top-layer dialog shell does not show focus ring', () => {
    const toastTopLayerStyles = readFileSync('src/shared/ui/toastTopLayer/style.scss', 'utf8');

    expect(toastTopLayerStyles).toMatch(
      /toast-top-layer[\s\S]*:focus-visible[\s\S]*outline:\s*none/
    );
  });
});
