import { describe, expect, test, jest, beforeEach } from '@jest/globals';

const delegatedMock = jest.fn(() => false);
const scheduleEnabledMock = jest.fn(() => false);

jest.mock('../subscription-qstash-flags', () => ({
  isSubscriptionRenewalDelegatedToQStash: () => delegatedMock(),
  isSubscriptionQStashScheduleEnabled: () => scheduleEnabledMock(),
}));

jest.mock('../subscription-renewal-schedule', () => ({
  queueRenewalScheduleSync: jest.fn(),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

jest.mock('../subscription-renewal-scheduler-mode', () => ({
  resolveSchedulerRunMode: jest.fn(() => ({ mode: 'live' })),
}));

jest.mock('../subscriptions', () => ({
  getViewerSubscription: jest.fn(async () => ({ id: 'sub-1', userId: 'user-1' })),
}));

jest.mock('../subscription-renewal-engine', () => ({
  attemptRenewalChargeForSubscription: jest.fn(async () => 'attempted'),
  listChargeReadySubscriptionIds: jest.fn(async () => ['sub-1']),
  reconcileRenewalClaimBlockers: jest.fn(),
}));

import { attemptRenewalChargeForSubscription } from '../subscription-renewal-engine';
import { nudgeRenewalChargeIfDueForUser } from '../subscription-renewal-nudge';

const mockedCharge = attemptRenewalChargeForSubscription as jest.MockedFunction<
  typeof attemptRenewalChargeForSubscription
>;

beforeEach(() => {
  jest.clearAllMocks();
  delegatedMock.mockReturnValue(false);
});

describe('nudgeRenewalChargeIfDueForUser', () => {
  test('skips charge when QStash scheduling is enabled', async () => {
    scheduleEnabledMock.mockReturnValue(true);
    await nudgeRenewalChargeIfDueForUser('user-1');
    expect(mockedCharge).not.toHaveBeenCalled();
  });
});
