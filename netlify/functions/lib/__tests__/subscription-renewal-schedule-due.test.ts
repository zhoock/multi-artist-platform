import { describe, expect, test } from '@jest/globals';

import { renewalScheduleDueAtMatches } from '../subscription-renewal-schedule-due';

describe('renewalScheduleDueAtMatches', () => {
  test('accepts sub-second drift', () => {
    const base = new Date('2026-08-07T12:05:00.000Z');
    const drift = new Date('2026-08-07T12:05:00.500Z');
    expect(renewalScheduleDueAtMatches(base, drift)).toBe(true);
  });

  test('rejects materially different instants', () => {
    expect(
      renewalScheduleDueAtMatches(
        new Date('2026-08-07T12:05:00.000Z'),
        new Date('2026-08-07T12:05:02.000Z')
      )
    ).toBe(false);
  });
});
