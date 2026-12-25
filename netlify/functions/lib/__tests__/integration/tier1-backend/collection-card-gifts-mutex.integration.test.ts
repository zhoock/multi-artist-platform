/**
 * Collection card gift mutex — real PostgreSQL sessions (DATABASE_URL_TEST).
 */

import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, test } from '@jest/globals';
import type { Client } from 'pg';
import { Client as PgClient } from 'pg';

import { addArtistToArchive } from '../../../archive';
import { sendCollectionCardGift } from '../../../collection-card-gifts';
import { query } from '../../../db';
import {
  recipientArtistCollectionLockKeys,
  RecipientArtistCollectionLockBusyError,
} from '../../../recipient-artist-collection-lock';
import { E2E_TIME_ANCHOR, withFrozenTime } from '../../helpers/subscription-e2e-time';
import {
  TEST_USER_ARTIST_A,
  TEST_USER_ARTIST_B,
  TEST_USER_ARTIST_C,
  TEST_USER_SUBSCRIBER,
} from '../../helpers/subscription-e2e-fixtures';
import {
  isE2eDatabaseConfigured,
  registerTier1BackendHooks,
} from '../../helpers/subscription-e2e-setup';
import {
  resolveE2eDatabaseUrl,
  seedArchiveArtists,
  seedSubscription,
  seedTestUser,
} from '../../helpers/subscription-e2e-seed';

registerTier1BackendHooks();

const dbTest = isE2eDatabaseConfigured() ? test : test.skip;

const GIFT_RECIPIENT = TEST_USER_SUBSCRIBER;
const CARD_ARTIST = TEST_USER_ARTIST_A;
const GIFT_SENDER_A = TEST_USER_ARTIST_B;
const GIFT_SENDER_B = TEST_USER_ARTIST_C;

const EXPIRES = new Date('2026-09-03T00:00:00.000Z');

async function seedGiftScenario(): Promise<void> {
  await seedTestUser(GIFT_RECIPIENT, `gift-recipient@pr10-e2e.test`);
  await seedTestUser(GIFT_SENDER_A, `gift-sender-a@pr10-e2e.test`);
  await seedTestUser(GIFT_SENDER_B, `gift-sender-b@pr10-e2e.test`);
  await seedTestUser(CARD_ARTIST, `gift-card-artist@pr10-e2e.test`, { name: 'Gift Card Artist' });

  for (const userId of [GIFT_RECIPIENT, GIFT_SENDER_A, GIFT_SENDER_B]) {
    await seedSubscription({ userId, expiresAt: EXPIRES });
  }

  await seedArchiveArtists(GIFT_SENDER_A, [
    { artistUserId: CARD_ARTIST, isActive: true, lockedUntil: EXPIRES },
  ]);
  await seedArchiveArtists(GIFT_SENDER_B, [
    { artistUserId: CARD_ARTIST, isActive: true, lockedUntil: EXPIRES },
  ]);
}

async function countRecipientOwnership(
  recipientUserId: string,
  artistUserId: string
): Promise<{ archiveRows: number; giftRows: number }> {
  const archive = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM user_archive
     WHERE user_id = $1::uuid AND artist_user_id = $2::uuid`,
    [recipientUserId, artistUserId]
  );
  const gifts = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM collection_card_gifts
     WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid`,
    [recipientUserId, artistUserId]
  );
  return {
    archiveRows: Number.parseInt(archive.rows[0]?.count ?? '0', 10) || 0,
    giftRows: Number.parseInt(gifts.rows[0]?.count ?? '0', 10) || 0,
  };
}

function connectE2eClient(): Client {
  return new PgClient({ connectionString: resolveE2eDatabaseUrl() });
}

describe('Collection card gift mutex @tier1', () => {
  dbTest(
    'two concurrent gifts to one recipient from different senders leave a single gift row',
    async () => {
      await withFrozenTime(async () => {
        await seedGiftScenario();

        const outcomes = await Promise.allSettled([
          sendCollectionCardGift({
            senderUserId: GIFT_SENDER_A,
            recipientUserId: GIFT_RECIPIENT,
            artistUserId: CARD_ARTIST,
            idempotencyKey: randomUUID(),
          }),
          sendCollectionCardGift({
            senderUserId: GIFT_SENDER_B,
            recipientUserId: GIFT_RECIPIENT,
            artistUserId: CARD_ARTIST,
            idempotencyKey: randomUUID(),
          }),
        ]);

        const successes = outcomes.filter((outcome) => outcome.status === 'fulfilled');
        const failures = outcomes.filter((outcome) => outcome.status === 'rejected');
        expect(successes).toHaveLength(1);
        expect(failures).toHaveLength(1);
        expect((failures[0] as PromiseRejectedResult).reason).toMatchObject({
          code: 'GIFT_RECIPIENT_ALREADY_HAS_CARD',
          statusCode: 409,
        });

        const ownership = await countRecipientOwnership(GIFT_RECIPIENT, CARD_ARTIST);
        expect(ownership.giftRows).toBe(1);
        expect(ownership.archiveRows).toBe(0);
      }, E2E_TIME_ANCHOR);
    },
    30_000
  );

  dbTest(
    'concurrent add-to-archive and gift grant at most one ownership channel',
    async () => {
      await withFrozenTime(async () => {
        await seedGiftScenario();

        const outcomes = await Promise.allSettled([
          addArtistToArchive(GIFT_RECIPIENT, CARD_ARTIST),
          sendCollectionCardGift({
            senderUserId: GIFT_SENDER_A,
            recipientUserId: GIFT_RECIPIENT,
            artistUserId: CARD_ARTIST,
            idempotencyKey: randomUUID(),
          }),
        ]);

        expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);

        const ownership = await countRecipientOwnership(GIFT_RECIPIENT, CARD_ARTIST);
        expect(ownership.archiveRows + ownership.giftRows).toBe(1);
        expect(ownership.archiveRows).toBeLessThanOrEqual(1);
        expect(ownership.giftRows).toBeLessThanOrEqual(1);
        expect(ownership.archiveRows === 1 && ownership.giftRows === 1).toBe(false);
      }, E2E_TIME_ANCHOR);
    },
    30_000
  );

  dbTest(
    'waits for advisory lock and surfaces lock timeout as COLLECTION_CARD_OPERATION_BUSY',
    async () => {
      await withFrozenTime(async () => {
        await seedGiftScenario();

        const [k1, k2] = recipientArtistCollectionLockKeys(GIFT_RECIPIENT, CARD_ARTIST);
        const holder = connectE2eClient();
        await holder.connect();
        try {
          await holder.query('SELECT pg_advisory_lock($1, $2)', [k1, k2]);

          await expect(
            sendCollectionCardGift({
              senderUserId: GIFT_SENDER_A,
              recipientUserId: GIFT_RECIPIENT,
              artistUserId: CARD_ARTIST,
              idempotencyKey: randomUUID(),
            })
          ).rejects.toMatchObject({
            code: 'COLLECTION_CARD_OPERATION_BUSY',
            statusCode: 503,
          });

          const ownership = await countRecipientOwnership(GIFT_RECIPIENT, CARD_ARTIST);
          expect(ownership.giftRows).toBe(0);
          expect(ownership.archiveRows).toBe(0);
        } finally {
          await holder.query('SELECT pg_advisory_unlock($1, $2)', [k1, k2]);
          await holder.end();
        }
      }, E2E_TIME_ANCHOR);
    },
    20_000
  );

  dbTest(
    'addArtistToArchive propagates lock busy without leaving a partial archive row',
    async () => {
      await withFrozenTime(async () => {
        await seedGiftScenario();

        const [k1, k2] = recipientArtistCollectionLockKeys(GIFT_RECIPIENT, CARD_ARTIST);
        const holder = connectE2eClient();
        await holder.connect();
        try {
          await holder.query('SELECT pg_advisory_lock($1, $2)', [k1, k2]);

          await expect(addArtistToArchive(GIFT_RECIPIENT, CARD_ARTIST)).rejects.toBeInstanceOf(
            RecipientArtistCollectionLockBusyError
          );

          const ownership = await countRecipientOwnership(GIFT_RECIPIENT, CARD_ARTIST);
          expect(ownership.archiveRows).toBe(0);
          expect(ownership.giftRows).toBe(0);
        } finally {
          await holder.query('SELECT pg_advisory_unlock($1, $2)', [k1, k2]);
          await holder.end();
        }
      }, E2E_TIME_ANCHOR);
    },
    20_000
  );
});

afterAll(async () => {
  if (isE2eDatabaseConfigured()) {
    const { closePool } = await import('../../../db');
    await closePool();
  }
});
