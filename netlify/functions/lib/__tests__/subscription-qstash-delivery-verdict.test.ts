import { afterEach, describe, expect, jest, test } from '@jest/globals';

import {
  classifyQStashLogState,
  getRenewalTickDeliveryVerdict,
} from '../subscription-qstash-client';

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.QSTASH_TOKEN;
});

describe('classifyQStashLogState', () => {
  test('keeps retrying and delivered messages out of the failed bucket', () => {
    expect(classifyQStashLogState('CREATED')).toBe('in_progress');
    expect(classifyQStashLogState('ACTIVE')).toBe('in_progress');
    expect(classifyQStashLogState('RETRY')).toBe('in_progress');
    expect(classifyQStashLogState('ERROR')).toBe('in_progress');
    expect(classifyQStashLogState('DELIVERED')).toBe('delivered');
    expect(classifyQStashLogState('CANCELLED')).toBe('canceled');
    expect(classifyQStashLogState('FAILED')).toBe('failed');
    expect(classifyQStashLogState('')).toBe('unknown');
  });
});

function httpResult(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe('getRenewalTickDeliveryVerdict', () => {
  test('a 404 from the message store is unknown, not a terminal failure', async () => {
    process.env.QSTASH_TOKEN = 'test-token';
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v2/logs')) return httpResult(200, { logs: [] });
      return httpResult(404, { error: 'not found' });
    });
    global.fetch = fetchMock as typeof fetch;

    await expect(getRenewalTickDeliveryVerdict('msg-delivered')).resolves.toBe('unknown');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('the latest FAILED log is the only automatic replacement signal', async () => {
    process.env.QSTASH_TOKEN = 'test-token';
    global.fetch = jest.fn(async () =>
      httpResult(200, {
        logs: [
          { state: 'ERROR', time: 1 },
          { state: 'RETRY', time: 2 },
          { state: 'FAILED', time: 3 },
        ],
      })
    ) as typeof fetch;

    await expect(getRenewalTickDeliveryVerdict('msg-failed')).resolves.toBe('failed');
  });

  test('DELIVERED stays delivered even when a later lookup would 404', async () => {
    process.env.QSTASH_TOKEN = 'test-token';
    global.fetch = jest.fn(async () =>
      httpResult(200, { logs: [{ state: 'DELIVERED', time: 10 }] })
    ) as typeof fetch;

    await expect(getRenewalTickDeliveryVerdict('msg-ok')).resolves.toBe('delivered');
  });
});
