/** @jest-environment jsdom */

import { describe, test, expect, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import { useSubscriptionPlanModalPresentation } from '../useSubscriptionPlanModalPresentation';

describe('useSubscriptionPlanModalPresentation', () => {
  test('on show resets dialog scroll and body scroll offsets', () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'popup local-modal subscription-plan-modal';
    dialog.innerHTML =
      '<div class="subscription-plan-modal__card"><div class="subscription-plan-modal__body"></div></div>';
    document.body.appendChild(dialog);

    const body = dialog.querySelector('.subscription-plan-modal__body') as HTMLElement;
    dialog.scrollTop = 120;
    body.scrollTop = 80;

    const dialogRef = { current: dialog };
    const onShow = jest.fn();

    renderHook(() => useSubscriptionPlanModalPresentation(dialogRef, onShow));

    dialog.dispatchEvent(new Event('show'));

    expect(dialog.scrollTop).toBe(0);
    expect(body.scrollTop).toBe(0);
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});
