import { describe, expect, test } from '@jest/globals';

import {
  exchangeDaysRemaining,
  formatExchangeCalendarDate,
  formatExchangeValidFor,
} from '../collectionCardExchanges';

describe('collectionCardExchanges formatting', () => {
  test('counts remaining days and formats the calendar date', () => {
    const now = new Date('2026-12-26T12:00:00.000Z');
    expect(exchangeDaysRemaining('2026-12-27T10:00:00.000Z', now)).toBe(1);
    expect(exchangeDaysRemaining('2026-12-20T10:00:00.000Z', now)).toBe(0);
    expect(formatExchangeCalendarDate('2027-01-01T00:00:00.000Z', 'en')).toMatch(/January/);
  });

  test('builds the validity label from localized templates', () => {
    const label = formatExchangeValidFor(
      '2027-01-01T00:00:00.000Z',
      'en',
      { validForDays: 'Valid for {days} more {dayWord}', validUntil: 'until {date}' },
      new Date('2026-12-26T00:00:00.000Z')
    );
    expect(label).toContain('Valid for');
    expect(label).toContain('until');
  });
});
