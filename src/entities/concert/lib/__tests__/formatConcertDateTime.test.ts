import { describe, expect, test } from '@jest/globals';

import {
  formatConcertShortDate,
  formatConcertTime,
  formatConcertWeekday,
} from '../formatConcertDateTime';

describe('formatConcertDateTime', () => {
  const iso = '2026-12-11T17:00:00.000Z';

  test('formats English short date, weekday, and time', () => {
    expect(formatConcertShortDate(iso, 'en').length).toBeGreaterThan(2);
    expect(formatConcertWeekday(iso, 'en').length).toBeGreaterThan(1);
    expect(formatConcertTime(iso, 'en')).toMatch(/^\d{1,2}:\d{2}$/);
  });

  test('formats Russian locale strings', () => {
    expect(formatConcertShortDate(iso, 'ru').length).toBeGreaterThan(2);
    expect(formatConcertWeekday(iso, 'ru').length).toBeGreaterThan(1);
  });
});
