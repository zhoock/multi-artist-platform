/**
 * Unit tests for per-artist archive lock and activation helpers.
 */

import { describe, expect, test, jest, beforeEach, afterEach } from '@jest/globals';
import type { QueryResult } from 'pg';

jest.mock('../db', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

jest.mock('../subscription-access', () => ({
  hasPremiumAccess: jest.fn(),
}));

jest.mock('../subscriptions', () => ({
  getViewerSubscription: jest.fn(),
}));

import { query, withTransaction } from '../db';
import { hasPremiumAccess } from '../subscription-access';
import { getViewerSubscription } from '../subscriptions';
import {
  activateArtistsInArchive,
  addArtistToArchive,
  ArchiveArtistAlreadyOwnedError,
  ArchiveArtistInExchangeError,
  ArchiveArtistLockedError,
  ArchiveSlotsLimitError,
  ArchiveSubscriptionRequiredError,
  canRemoveArchiveArtist,
  deactivateAllArchiveArtists,
  deactivateExcessArchiveArtists,
  extendActiveArchiveLockedUntil,
  isArchiveArtistLocked,
  removeArtistFromArchive,
  userHasActiveArtistInArchive,
} from '../archive';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedTx = withTransaction as jest.MockedFunction<typeof withTransaction>;
const mockedGetSubscription = getViewerSubscription as jest.MockedFunction<
  typeof getViewerSubscription
>;
const mockedHasPremiumAccess = hasPremiumAccess as jest.MockedFunction<typeof hasPremiumAccess>;

const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ARTIST_A = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const ARTIST_B = 'cccccccc-dddd-4eee-8fff-000000000000';

const PERIOD_END = new Date('2026-07-20T12:00:00.000Z');
const NOW = new Date('2026-06-20T12:00:00.000Z');

function fakeQueryResult(
  rows: Record<string, unknown>[] = [],
  rowCount = rows.length
): QueryResult<any> {
  return {
    rows,
    rowCount,
    command: '',
    oid: 0,
    fields: [],
  };
}

function activeSubscription(slotsLimit = 1) {
  return {
    id: 'sub-1',
    userId: USER_ID,
    status: 'active' as const,
    plan: 'explorer',
    slotsLimit,
    provider: 'yookassa',
    providerSubscriptionId: null,
    startedAt: new Date('2026-05-20T12:00:00.000Z'),
    expiresAt: PERIOD_END,
    createdAt: new Date('2026-05-20T12:00:00.000Z'),
    updatedAt: new Date('2026-05-20T12:00:00.000Z'),
  };
}

function archiveRow(isActive: boolean, lockedUntil: Date | null = PERIOD_END) {
  return {
    id: 'row-1',
    user_id: USER_ID,
    artist_user_id: ARTIST_A,
    created_at: NOW,
    updated_at: NOW,
    is_active: isActive,
    locked_until: lockedUntil,
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  mockedQuery.mockReset();
  mockedGetSubscription.mockReset();
  mockedHasPremiumAccess.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('isArchiveArtistLocked', () => {
  test('returns false when locked_until is null', () => {
    expect(isArchiveArtistLocked(null, NOW)).toBe(false);
  });

  test('returns true when locked_until is in the future', () => {
    expect(isArchiveArtistLocked(PERIOD_END, NOW)).toBe(true);
  });

  test('returns false when locked_until is in the past', () => {
    expect(isArchiveArtistLocked(new Date('2026-01-01T00:00:00.000Z'), NOW)).toBe(false);
  });
});

describe('canRemoveArchiveArtist', () => {
  test('allows removing inactive artists without subscription', () => {
    expect(canRemoveArchiveArtist(PERIOD_END, false, false, NOW)).toBe(true);
  });

  test('requires subscription to remove active artists', () => {
    expect(canRemoveArchiveArtist(null, false, true, NOW)).toBe(false);
    expect(canRemoveArchiveArtist(PERIOD_END, false, true, NOW)).toBe(false);
  });

  test('allows remove when subscription active and lock expired', () => {
    expect(canRemoveArchiveArtist(new Date('2026-01-01T00:00:00.000Z'), true, true, NOW)).toBe(
      true
    );
    expect(canRemoveArchiveArtist(null, true, true, NOW)).toBe(true);
  });

  test('blocks remove when artist is locked', () => {
    expect(canRemoveArchiveArtist(PERIOD_END, true, true, NOW)).toBe(false);
  });
});

describe('deactivateAllArchiveArtists', () => {
  test('deactivates regular collection rows without touching gifts', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([], 2));
    await expect(deactivateAllArchiveArtists(USER_ID)).resolves.toBe(2);

    const sql = String(mockedQuery.mock.calls[0]?.[0]);
    expect(sql).toContain('UPDATE user_archive');
    expect(sql).toContain('is_active = false');
    expect(sql).toContain('locked_until = NULL');
    expect(sql).not.toContain('DELETE FROM user_archive');
    expect(sql).not.toContain('collection_card_gifts');
    expect(mockedQuery.mock.calls[0]?.[1]).toEqual([USER_ID]);
  });
});

describe('deactivateExcessArchiveArtists', () => {
  test('deactivates rows above slotsLimit with deterministic order', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([], 1));
    await expect(deactivateExcessArchiveArtists(USER_ID, 1)).resolves.toBe(1);

    const sql = String(mockedQuery.mock.calls[0]?.[0]);
    expect(sql).toContain('locked_until DESC NULLS LAST');
    expect(sql).toContain('created_at DESC');
    expect(sql).toContain('rn > $2');
    expect(mockedQuery.mock.calls[0]?.[1]).toEqual([USER_ID, 1]);
  });

  test('returns 0 for negative slotsLimit without query', async () => {
    await expect(deactivateExcessArchiveArtists(USER_ID, -1)).resolves.toBe(0);
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('extendActiveArchiveLockedUntil', () => {
  test('updates active rows only', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([], 2));
    await expect(extendActiveArchiveLockedUntil(USER_ID, PERIOD_END)).resolves.toBe(2);
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('is_active = true');
  });
});

describe('activateArtistsInArchive', () => {
  test('activates inactive artists and sets locked_until', async () => {
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);
    mockedQuery
      .mockResolvedValueOnce(fakeQueryResult([{ count: '0' }]))
      .mockResolvedValueOnce(fakeQueryResult([], 1));

    await expect(activateArtistsInArchive(USER_ID, [ARTIST_A])).resolves.toBe(1);

    const updateCall = mockedQuery.mock.calls[1];
    expect(String(updateCall?.[0])).toContain('locked_until');
    expect(updateCall?.[1]?.[2]).toEqual(PERIOD_END);
  });

  test('after plan-change reset, user can reactivate only within the new slot limit', async () => {
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);
    mockedQuery
      .mockResolvedValueOnce(fakeQueryResult([{ count: '0' }]))
      .mockResolvedValueOnce(fakeQueryResult([], 1));

    await expect(activateArtistsInArchive(USER_ID, [ARTIST_A, ARTIST_B])).resolves.toBe(1);

    const updateCall = mockedQuery.mock.calls[1];
    expect(updateCall?.[1]?.[1]).toEqual([ARTIST_A]);
  });

  test('rejects reactivation when the new plan slots are already full', async () => {
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);
    mockedQuery.mockResolvedValueOnce(fakeQueryResult([{ count: '1' }]));

    await expect(activateArtistsInArchive(USER_ID, [ARTIST_B])).rejects.toMatchObject({
      code: 'ARCHIVE_SLOTS_LIMIT',
    });
  });
});

function isRecipientArtistLockSql(sql: string): boolean {
  return sql.includes('lock_timeout') || sql.includes('pg_advisory_xact_lock');
}

describe('addArtistToArchive', () => {
  beforeEach(() => {
    mockedTx.mockImplementation(async (fn) => fn({ query: mockedQuery } as never));
  });

  test('sets locked_until to subscription.expires_at on insert', async () => {
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM collection_card_gifts')) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive') && sql.includes('LIMIT 1')) {
        return fakeQueryResult([]);
      }
      if (sql.startsWith('SELECT COUNT(*)')) {
        return fakeQueryResult([{ count: '0' }]);
      }
      if (sql.startsWith('INSERT INTO user_archive')) {
        return fakeQueryResult([archiveRow(true, PERIOD_END)]);
      }
      return fakeQueryResult([]);
    });
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);

    const entry = await addArtistToArchive(USER_ID, ARTIST_A);

    expect(entry.lockedUntil).toEqual(PERIOD_END);
    const insertCall = mockedQuery.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO user_archive')
    );
    expect(insertCall?.[1]).toEqual([USER_ID, ARTIST_A, PERIOD_END]);
  });

  test('reactivates inactive row with new locked_until', async () => {
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM collection_card_gifts')) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive') && sql.includes('LIMIT 1')) {
        return fakeQueryResult([archiveRow(false, null)]);
      }
      if (sql.startsWith('SELECT COUNT(*)')) {
        return fakeQueryResult([{ count: '0' }]);
      }
      if (sql.startsWith('UPDATE user_archive SET is_active = true')) {
        return fakeQueryResult([archiveRow(true, PERIOD_END)]);
      }
      return fakeQueryResult([]);
    });
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);

    const entry = await addArtistToArchive(USER_ID, ARTIST_A);
    expect(entry.isActive).toBe(true);
    expect(entry.lockedUntil).toEqual(PERIOD_END);
  });

  test('rejects new artist when active slots are at plan limit', async () => {
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM collection_card_gifts')) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive') && sql.includes('LIMIT 1')) {
        return fakeQueryResult([]);
      }
      if (sql.startsWith('SELECT COUNT(*)')) {
        return fakeQueryResult([{ count: '1' }]);
      }
      return fakeQueryResult([]);
    });
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);

    await expect(addArtistToArchive(USER_ID, ARTIST_A)).rejects.toBeInstanceOf(
      ArchiveSlotsLimitError
    );
  });

  test('allows add when slotsUsed is one below limit', async () => {
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM collection_card_gifts')) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive') && sql.includes('LIMIT 1')) {
        return fakeQueryResult([]);
      }
      if (sql.startsWith('SELECT COUNT(*)')) {
        return fakeQueryResult([{ count: '0' }]);
      }
      if (sql.startsWith('INSERT INTO user_archive')) {
        return fakeQueryResult([archiveRow(true, PERIOD_END)]);
      }
      return fakeQueryResult([]);
    });
    mockedGetSubscription.mockResolvedValue(activeSubscription(1));
    mockedHasPremiumAccess.mockReturnValue(true);

    await expect(addArtistToArchive(USER_ID, ARTIST_A)).resolves.toMatchObject({
      isActive: true,
    });
  });

  test('does not update locked_until for idempotent add of active artist', async () => {
    const existing = archiveRow(true, PERIOD_END);
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM collection_card_gifts')) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive') && sql.includes('LIMIT 1')) {
        return fakeQueryResult([existing]);
      }
      return fakeQueryResult([]);
    });

    const entry = await addArtistToArchive(USER_ID, ARTIST_A);

    expect(entry.lockedUntil).toEqual(PERIOD_END);
    expect(
      mockedQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO user_archive'))
    ).toBe(false);
  });

  test('rejects add when user already has the artist as a gifted card', async () => {
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM collection_card_gifts')) {
        return fakeQueryResult([
          {
            id: 'gift-1',
            sender_user_id: ARTIST_B,
            recipient_user_id: USER_ID,
            artist_user_id: ARTIST_A,
            idempotency_key: 'dddddddd-eeee-4fff-8000-111111111111',
            created_at: NOW,
          },
        ]);
      }
      return fakeQueryResult([]);
    });

    await expect(addArtistToArchive(USER_ID, ARTIST_A)).rejects.toBeInstanceOf(
      ArchiveArtistAlreadyOwnedError
    );
    expect(
      mockedQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO user_archive'))
    ).toBe(false);
  });
});

describe('removeArtistFromArchive', () => {
  beforeEach(() => {
    mockedTx.mockImplementation(async (fn) => fn({ query: mockedQuery } as never));
  });

  function mockRemoveQueries(options: {
    row?: Record<string, unknown> | null;
    heldByExchange?: boolean;
    deleted?: number;
  }) {
    mockedQuery.mockImplementation(async (text: string) => {
      const sql = text.replace(/\s+/g, ' ').trim();
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (sql.startsWith('UPDATE collection_card_exchanges')) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive') && sql.includes('LIMIT 1')) {
        return fakeQueryResult(options.row ? [options.row] : []);
      }
      if (sql.includes('FROM collection_card_exchanges')) {
        return fakeQueryResult(options.heldByExchange ? [{ id: 'exchange-1' }] : []);
      }
      if (sql.startsWith('DELETE FROM user_archive')) {
        return fakeQueryResult([], options.deleted ?? 1);
      }
      return fakeQueryResult([]);
    });
  }

  test('allows removing inactive artist without subscription', async () => {
    mockRemoveQueries({ row: archiveRow(false, null) });
    await expect(removeArtistFromArchive(USER_ID, ARTIST_A)).resolves.toBe(true);
  });

  test('allows removing active artist without subscription when lock expired', async () => {
    mockedGetSubscription.mockResolvedValue(activeSubscription());
    mockedHasPremiumAccess.mockReturnValue(false);
    mockRemoveQueries({ row: archiveRow(true, new Date('2026-01-01T00:00:00.000Z')) });
    await expect(removeArtistFromArchive(USER_ID, ARTIST_A)).resolves.toBe(true);
  });

  test('throws when active artist is locked', async () => {
    mockedGetSubscription.mockResolvedValue(activeSubscription());
    mockedHasPremiumAccess.mockReturnValue(true);
    mockRemoveQueries({ row: archiveRow(true, PERIOD_END) });

    await expect(removeArtistFromArchive(USER_ID, ARTIST_A)).rejects.toBeInstanceOf(
      ArchiveArtistLockedError
    );
  });

  test('allows remove when lock expired', async () => {
    mockedGetSubscription.mockResolvedValue(activeSubscription());
    mockedHasPremiumAccess.mockReturnValue(true);
    mockRemoveQueries({ row: archiveRow(true, new Date('2026-01-01T00:00:00.000Z')) });
    await expect(removeArtistFromArchive(USER_ID, ARTIST_A)).resolves.toBe(true);
  });

  test('returns false when artist not in archive', async () => {
    mockRemoveQueries({ row: null });
    await expect(removeArtistFromArchive(USER_ID, ARTIST_B)).resolves.toBe(false);
  });

  test('rejects remove when the card is held by a pending exchange', async () => {
    mockRemoveQueries({
      row: archiveRow(true, new Date('2026-01-01T00:00:00.000Z')),
      heldByExchange: true,
    });
    await expect(removeArtistFromArchive(USER_ID, ARTIST_A)).rejects.toBeInstanceOf(
      ArchiveArtistInExchangeError
    );
  });
});

describe('userHasActiveArtistInArchive', () => {
  test('checks is_active flag', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([{ one: 1 }]));
    await expect(userHasActiveArtistInArchive(USER_ID, ARTIST_A)).resolves.toBe(true);
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('is_active = true');
  });
});
