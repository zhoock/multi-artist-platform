/**
 * UI tests for subscription plan modal info footer.
 */

import React from 'react';
import { describe, expect, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { PLAN_CATALOG } from '@shared/lib/payment/subscriptionPlans';

import { SubscriptionPlanModalInfoFooter } from '../SubscriptionPlanModalInfoFooter';

describe('SubscriptionPlanModalInfoFooter', () => {
  test('renders two-column info copy in English', () => {
    render(<SubscriptionPlanModalInfoFooter lang="en" ui={null} />);

    expect(
      screen.getByText(
        /Unlock tracks, articles, stems and downloads from artists in your collection\./
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        new RegExp(
          `Subscriptions renew automatically every ${PLAN_CATALOG.explorer.durationDays} days`
        )
      )
    ).toBeTruthy();
    expect(document.querySelector('.subscription-plan-modal__info-footer')).toBeTruthy();
  });

  test('renders Russian copy from defaults', () => {
    render(<SubscriptionPlanModalInfoFooter lang="ru" ui={null} />);

    expect(
      screen.getByText(
        /Открывайте треки, статьи, стемы и скачивание альбомов артистов из вашей коллекции/
      )
    ).toBeTruthy();
    expect(screen.getByText(/Кабинете → Коллекция/)).toBeTruthy();
  });
});
