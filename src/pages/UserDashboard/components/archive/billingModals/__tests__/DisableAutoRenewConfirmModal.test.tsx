/** @jest-environment jsdom */

import { describe, expect, test, jest, beforeEach, afterEach } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { DisableAutoRenewConfirmModal } from '../DisableAutoRenewConfirmModal';

jest.mock('@app/providers/lang', () => ({
  useLang: () => ({ lang: 'ru' }),
}));

jest.mock('@shared/lib/hooks/useAppSelector', () => ({
  useAppSelector: () => null,
}));

describe('DisableAutoRenewConfirmModal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-08-07T18:17:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('renders simplified copy without header warning icon', () => {
    render(
      <DisableAutoRenewConfirmModal
        isOpen
        nextChargeAt="2026-08-07T18:21:00.000Z"
        expiresAt="2026-08-07T18:21:00.000Z"
        onCancel={() => undefined}
        onConfirm={() => undefined}
      />
    );

    expect(screen.getByRole('heading', { name: 'Отключить автопродление?' })).toBeTruthy();
    expect(screen.getByText('Новые списания больше не будут выполняться.')).toBeTruthy();
    expect(screen.getByText('Доступ сохранится до конца периода')).toBeTruthy();
    expect(document.querySelector('.billing-modal__header-icon')).toBeNull();
    expect(
      document.querySelector(
        '.dashboard-compact-modal__header .dashboard-compact-modal__title-row .dashboard-compact-modal__title'
      )
    ).toBeTruthy();
    expect(document.querySelector('.billing-modal__note')).toBeNull();
  });

  test('shows absolute period end date in info card without relative countdown', () => {
    render(
      <DisableAutoRenewConfirmModal
        isOpen
        nextChargeAt="2026-08-07T18:21:00.000Z"
        expiresAt="2026-08-07T18:21:00.000Z"
        onCancel={() => undefined}
        onConfirm={() => undefined}
      />
    );

    const infoText = document.querySelector('.billing-modal__info-text');
    expect(infoText?.textContent).toMatch(/^До /i);
    expect(infoText?.textContent).not.toMatch(/ещё|минут|ожидается/i);
    expect(infoText?.getAttribute('title')).toBeNull();
  });

  test('shows absolute access date for long periods', () => {
    render(
      <DisableAutoRenewConfirmModal
        isOpen
        nextChargeAt="2026-09-12T12:00:00.000Z"
        expiresAt="2026-09-12T12:00:00.000Z"
        onCancel={() => undefined}
        onConfirm={() => undefined}
      />
    );

    const infoText = document.querySelector('.billing-modal__info-text');
    expect(infoText?.textContent).toMatch(/До /i);
    expect(infoText?.textContent).toMatch(/12/i);
    expect(infoText?.textContent).toMatch(/2026/i);
    expect(infoText?.textContent).not.toMatch(/ещё/i);
  });
});
