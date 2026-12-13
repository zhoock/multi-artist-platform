/** @jest-environment jsdom */

import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import {
  POPUP_VISUAL_VIEWPORT_HEIGHT_VAR,
  useDialogVisualViewportHeight,
} from '../useDialogVisualViewportHeight';

describe('useDialogVisualViewportHeight', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        height: 520,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('syncs CSS variable on show and clears on close', () => {
    const dialog = document.createElement('dialog');
    document.body.appendChild(dialog);

    const dialogRef = { current: dialog };

    renderHook(() => useDialogVisualViewportHeight(dialogRef, true));

    dialog.showModal();
    dialog.dispatchEvent(new Event('show'));

    expect(dialog.style.getPropertyValue(POPUP_VISUAL_VIEWPORT_HEIGHT_VAR)).toBe('520px');

    dialog.dispatchEvent(new Event('close'));
    expect(dialog.style.getPropertyValue(POPUP_VISUAL_VIEWPORT_HEIGHT_VAR)).toBe('');
  });
});
