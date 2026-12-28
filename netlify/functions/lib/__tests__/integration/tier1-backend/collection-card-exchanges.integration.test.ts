/**
 * Collection card exchanges — real PostgreSQL sessions (DATABASE_URL_TEST / pr10_e2e).
 */

import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, test } from '@jest/globals';
import type { HandlerEvent } from '@netlify/functions';

import { addArtistToArchive, removeArtistFromArchive } from '../../../archive';
import { sendCollectionCardGift } from '../../../collection-card-gifts';
import {
  listCollectionExchangeRecipientCards,
  respondToCollectionCardExchange,
  sendCollectionCardExchange,
} from '../../../collection-card-exchanges';
import { query } from '../../../db';
import { generateToken } from '../../../jwt';
import { handler as recipientCardsHandler } from '../../../../collection-exchange-recipient-cards';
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

const USER_A = '11111111-aaaa-4bbb-8ccc-000000000001';
const USER_B = '11111111-aaaa-4bbb-8ccc-000000000002';
const USER_C = '11111111-aaaa-4bbb-8ccc-000000000003';
const ARTIST_X = '22222222-aaaa-4bbb-8ccc-000000000001';
const ARTIST_Y = '22222222-aaaa-4bbb-8ccc-000000000002';
const ARTIST_Z = '22222222-aaaa-4bbb-8ccc-000000000003';
const ARTIST_W = '22222222-aaaa-4bbb-8ccc-000000000004';

const EXPIRES = new Date('2027-12-31T00:00:00.000Z');
const LOCK_EXPIRED = new Date('2020-01-01T00:00:00.000Z');

type ArchiveSnapshot = {
  userId: string;
  artistUserId: string;
  isActive: boolean;
};

async function seedExchangeUsers(options?: { slotsA?: number; slotsB?: number }): Promise<void> {
  await seedTestUser(USER_A, 'exchange-a@pr10-e2e.test', { name: 'Exchange A' });
  await seedTestUser(USER_B, 'exchange-b@pr10-e2e.test', { name: 'Exchange B' });
  await seedTestUser(USER_C, 'exchange-c@pr10-e2e.test', { name: 'Exchange C' });
  await seedTestUser(ARTIST_X, 'exchange-artist-x@pr10-e2e.test', { name: 'Artist X' });
  await seedTestUser(ARTIST_Y, 'exchange-artist-y@pr10-e2e.test', { name: 'Artist Y' });
  await seedTestUser(ARTIST_Z, 'exchange-artist-z@pr10-e2e.test', { name: 'Artist Z' });
  await seedTestUser(ARTIST_W, 'exchange-artist-w@pr10-e2e.test', { name: 'Artist W' });

  await seedSubscription({ userId: USER_A, expiresAt: EXPIRES, slotsLimit: options?.slotsA ?? 1 });
  await seedSubscription({ userId: USER_B, expiresAt: EXPIRES, slotsLimit: options?.slotsB ?? 1 });
  await seedSubscription({ userId: USER_C, expiresAt: EXPIRES, slotsLimit: 1 });
}

async function countSlots(userId: string): Promise<number> {
  const r = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM user_archive
     WHERE user_id = $1::uuid AND is_active = true`,
    [userId]
  );
  return Number.parseInt(r.rows[0]?.count ?? '0', 10) || 0;
}

async function archiveOwner(artistUserId: string): Promise<string | null> {
  const r = await query<{ user_id: string }>(
    `SELECT user_id FROM user_archive WHERE artist_user_id = $1::uuid`,
    [artistUserId]
  );
  return r.rows[0]?.user_id ?? null;
}

async function archiveRow(userId: string, artistUserId: string): Promise<ArchiveSnapshot | null> {
  const r = await query<{ user_id: string; artist_user_id: string; is_active: boolean }>(
    `SELECT user_id, artist_user_id, is_active
     FROM user_archive
     WHERE user_id = $1::uuid AND artist_user_id = $2::uuid
     LIMIT 1`,
    [userId, artistUserId]
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    artistUserId: row.artist_user_id,
    isActive: row.is_active === true,
  };
}

async function exchangeStatus(exchangeId: string): Promise<string | null> {
  const r = await query<{ status: string }>(
    `SELECT status FROM collection_card_exchanges WHERE id = $1::uuid`,
    [exchangeId]
  );
  return r.rows[0]?.status ?? null;
}

async function giftCount(recipientUserId: string, artistUserId: string): Promise<number> {
  const r = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM collection_card_gifts
     WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid`,
    [recipientUserId, artistUserId]
  );
  return Number.parseInt(r.rows[0]?.count ?? '0', 10) || 0;
}

async function createOffer(params: {
  senderUserId: string;
  recipientUserId: string;
  offeredArtistUserId: string;
  requestedArtistUserId: string;
  idempotencyKey?: string;
}) {
  return sendCollectionCardExchange({
    senderUserId: params.senderUserId,
    recipientUserId: params.recipientUserId,
    offeredArtistUserId: params.offeredArtistUserId,
    requestedArtistUserId: params.requestedArtistUserId,
    idempotencyKey: params.idempotencyKey ?? randomUUID(),
  });
}

function assertLocalTestDatabase(): void {
  const url = resolveE2eDatabaseUrl();
  const parsed = new URL(url);
  expect(['localhost', '127.0.0.1']).toContain(parsed.hostname);
  expect(parsed.pathname.replace(/^\//, '')).toBe('pr10_e2e');
  expect(url).not.toContain('supabase.com');
}

describe('Collection card exchanges @tier1', () => {
  dbTest('exchanges two active cards without changing occupied slots', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);

    const slotsA = await countSlots(USER_A);
    const slotsB = await countSlots(USER_B);
    expect(slotsA).toBe(1);
    expect(slotsB).toBe(1);

    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });
    await respondToCollectionCardExchange({
      userId: USER_B,
      exchangeId: offer.id,
      action: 'accept',
    });

    expect(await archiveOwner(ARTIST_X)).toBe(USER_B);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_A);
    expect(await archiveRow(USER_A, ARTIST_X)).toBeNull();
    expect(await archiveRow(USER_B, ARTIST_Y)).toBeNull();
    expect((await archiveRow(USER_B, ARTIST_X))?.isActive).toBe(true);
    expect((await archiveRow(USER_A, ARTIST_Y))?.isActive).toBe(true);
    expect(await countSlots(USER_A)).toBe(slotsA);
    expect(await countSlots(USER_B)).toBe(slotsB);
    expect(await exchangeStatus(offer.id)).toBe('accepted');
  });

  dbTest('rejects an exchange when the requested card is inactive', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers({ slotsA: 1, slotsB: 1 });
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Z, isActive: true, lockedUntil: EXPIRES },
      { artistUserId: ARTIST_Y, isActive: false, lockedUntil: null },
    ]);

    await expect(
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_X,
        requestedArtistUserId: ARTIST_Y,
      })
    ).rejects.toMatchObject({ code: 'EXCHANGE_REQUESTED_CARD_INACTIVE' });

    expect(await archiveOwner(ARTIST_X)).toBe(USER_A);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_B);
  });

  dbTest('rejects an exchange when the offered card is inactive', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers({ slotsA: 1, slotsB: 1 });
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
      { artistUserId: ARTIST_Y, isActive: false, lockedUntil: null },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Z, isActive: true, lockedUntil: EXPIRES },
    ]);

    await expect(
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_Y,
        requestedArtistUserId: ARTIST_Z,
      })
    ).rejects.toMatchObject({ code: 'EXCHANGE_OFFERED_CARD_INACTIVE' });

    expect(await archiveOwner(ARTIST_Y)).toBe(USER_A);
    expect(await archiveOwner(ARTIST_Z)).toBe(USER_B);
  });

  dbTest('keeps occupied slots when participants have different slot limits', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers({ slotsA: 1, slotsB: 3 });
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
      { artistUserId: ARTIST_Z, isActive: true, lockedUntil: EXPIRES },
    ]);

    const slotsA = await countSlots(USER_A);
    const slotsB = await countSlots(USER_B);
    expect(slotsA).toBe(1);
    expect(slotsB).toBe(2);

    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });
    await respondToCollectionCardExchange({
      userId: USER_B,
      exchangeId: offer.id,
      action: 'accept',
    });

    expect(await countSlots(USER_A)).toBe(1);
    expect(await countSlots(USER_B)).toBe(2);
    expect((await archiveRow(USER_B, ARTIST_Z))?.isActive).toBe(true);
    expect(await archiveOwner(ARTIST_X)).toBe(USER_B);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_A);
  });

  dbTest('does not change occupied slots after a completed exchange', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers({ slotsA: 2, slotsB: 2 });
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
      { artistUserId: ARTIST_W, isActive: false, lockedUntil: null },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
      { artistUserId: ARTIST_Z, isActive: true, lockedUntil: EXPIRES },
    ]);

    const before = { a: await countSlots(USER_A), b: await countSlots(USER_B) };
    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });
    await respondToCollectionCardExchange({
      userId: USER_B,
      exchangeId: offer.id,
      action: 'accept',
    });
    expect(await countSlots(USER_A)).toBe(before.a);
    expect(await countSlots(USER_B)).toBe(before.b);
    expect((await archiveRow(USER_A, ARTIST_W))?.isActive).toBe(false);
    expect((await archiveRow(USER_B, ARTIST_Z))?.isActive).toBe(true);
  });

  dbTest('serializes concurrent accepts of the same offer', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });

    const outcomes = await Promise.allSettled([
      respondToCollectionCardExchange({ userId: USER_B, exchangeId: offer.id, action: 'accept' }),
      respondToCollectionCardExchange({ userId: USER_B, exchangeId: offer.id, action: 'accept' }),
    ]);
    expect(outcomes.every((outcome) => outcome.status === 'fulfilled')).toBe(true);
    expect(await archiveOwner(ARTIST_X)).toBe(USER_B);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_A);
    expect(await exchangeStatus(offer.id)).toBe('accepted');
    const archiveCount = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM user_archive WHERE artist_user_id IN ($1::uuid, $2::uuid)`,
      [ARTIST_X, ARTIST_Y]
    );
    expect(Number.parseInt(archiveCount.rows[0]?.count ?? '0', 10)).toBe(2);
  });

  dbTest('accepts only one of two reverse exchange offers', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const offerAB = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });
    await expect(
      createOffer({
        senderUserId: USER_B,
        recipientUserId: USER_A,
        offeredArtistUserId: ARTIST_Y,
        requestedArtistUserId: ARTIST_X,
      })
    ).rejects.toMatchObject({
      code: 'EXCHANGE_CARD_ALREADY_OFFERED',
      statusCode: 409,
    });

    const offerBAId = randomUUID();
    await query(
      `INSERT INTO collection_card_exchanges (
         id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
         status, idempotency_key, expires_at
       ) VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
         'pending', $6::uuid, NOW() + INTERVAL '7 days'
       )`,
      [offerBAId, USER_B, USER_A, ARTIST_Y, ARTIST_X, randomUUID()]
    );

    const outcomes = await Promise.allSettled([
      respondToCollectionCardExchange({ userId: USER_B, exchangeId: offerAB.id, action: 'accept' }),
      respondToCollectionCardExchange({ userId: USER_A, exchangeId: offerBAId, action: 'accept' }),
    ]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    expect(await archiveOwner(ARTIST_X)).not.toBe(await archiveOwner(ARTIST_Y));
    const owners = new Set([await archiveOwner(ARTIST_X), await archiveOwner(ARTIST_Y)]);
    expect(owners.has(USER_A)).toBe(true);
    expect(owners.has(USER_B)).toBe(true);
    const statuses = [await exchangeStatus(offerAB.id), await exchangeStatus(offerBAId)];
    expect(statuses.filter((status) => status === 'accepted')).toHaveLength(1);
  });

  dbTest('does not let remove delete a card while accept is in flight', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: LOCK_EXPIRED },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: LOCK_EXPIRED },
    ]);
    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });

    const outcomes = await Promise.allSettled([
      respondToCollectionCardExchange({ userId: USER_B, exchangeId: offer.id, action: 'accept' }),
      removeArtistFromArchive(USER_B, ARTIST_Y),
    ]);

    expect(outcomes[1]?.status).toBe('rejected');
    expect(outcomes[0]?.status).toBe('fulfilled');
    expect(await archiveOwner(ARTIST_X)).toBe(USER_B);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_A);
    expect(await exchangeStatus(offer.id)).toBe('accepted');
  });

  dbTest('rejects a concurrent gift of a card reserved by a pending exchange', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });

    const outcomes = await Promise.allSettled([
      respondToCollectionCardExchange({ userId: USER_B, exchangeId: offer.id, action: 'accept' }),
      sendCollectionCardGift({
        senderUserId: USER_A,
        recipientUserId: USER_C,
        artistUserId: ARTIST_X,
        idempotencyKey: randomUUID(),
      }),
    ]);

    expect(await giftCount(USER_C, ARTIST_X)).toBe(0);
    expect(outcomes[1]?.status).toBe('rejected');
    expect(await archiveOwner(ARTIST_X)).toBe(USER_B);
    expect(await exchangeStatus(offer.id)).toBe('accepted');
  });

  dbTest('serializes concurrent add and accept for the offered artist', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers({ slotsB: 2 });
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });

    await Promise.allSettled([
      respondToCollectionCardExchange({ userId: USER_B, exchangeId: offer.id, action: 'accept' }),
      addArtistToArchive(USER_B, ARTIST_X),
    ]);

    const ownership = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM user_archive
       WHERE user_id = $1::uuid AND artist_user_id = $2::uuid`,
      [USER_B, ARTIST_X]
    );
    expect(Number.parseInt(ownership.rows[0]?.count ?? '0', 10)).toBeLessThanOrEqual(1);
    expect(await giftCount(USER_B, ARTIST_X)).toBe(0);
  });

  dbTest('replays concurrent sends with the same idempotency key', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const key = randomUUID();
    const outcomes = await Promise.allSettled([
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_X,
        requestedArtistUserId: ARTIST_Y,
        idempotencyKey: key,
      }),
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_X,
        requestedArtistUserId: ARTIST_Y,
        idempotencyKey: key,
      }),
    ]);

    const fulfilled = outcomes.filter(
      (outcome): outcome is PromiseFulfilledResult<Awaited<ReturnType<typeof createOffer>>> =>
        outcome.status === 'fulfilled'
    );
    expect(fulfilled).toHaveLength(2);
    expect(fulfilled[0]?.value.id).toBe(fulfilled[1]?.value.id);
    const rows = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM collection_card_exchanges WHERE sender_user_id = $1::uuid`,
      [USER_A]
    );
    expect(Number.parseInt(rows.rows[0]?.count ?? '0', 10)).toBe(1);
    expect(await archiveOwner(ARTIST_X)).toBe(USER_A);
  });

  dbTest('returns 409 when the same card is offered concurrently in two exchanges', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedTestUser(USER_C, 'exchange-c@pr10-e2e.test');
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_C, [
      { artistUserId: ARTIST_Z, isActive: true, lockedUntil: EXPIRES },
    ]);

    const outcomes = await Promise.allSettled([
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_X,
        requestedArtistUserId: ARTIST_Y,
      }),
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_C,
        offeredArtistUserId: ARTIST_X,
        requestedArtistUserId: ARTIST_Z,
      }),
    ]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: 'EXCHANGE_CARD_ALREADY_OFFERED',
      statusCode: 409,
    });
    const pending = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM collection_card_exchanges
       WHERE sender_user_id = $1::uuid AND offered_artist_user_id = $2::uuid AND status = 'pending'`,
      [USER_A, ARTIST_X]
    );
    expect(Number.parseInt(pending.rows[0]?.count ?? '0', 10)).toBe(1);
  });

  dbTest('rejects exchanging a gifted card', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_C, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    await sendCollectionCardGift({
      senderUserId: USER_C,
      recipientUserId: USER_A,
      artistUserId: ARTIST_X,
      idempotencyKey: randomUUID(),
    });

    await expect(
      createOffer({
        senderUserId: USER_A,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_X,
        requestedArtistUserId: ARTIST_Y,
      })
    ).rejects.toMatchObject({
      code: 'EXCHANGE_CARD_NOT_TRANSFERABLE',
      statusCode: 403,
    });
    expect(await giftCount(USER_A, ARTIST_X)).toBe(1);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_B);
    const offers = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM collection_card_exchanges`
    );
    expect(Number.parseInt(offers.rows[0]?.count ?? '0', 10)).toBe(0);
  });

  dbTest('rejects accept after seven days even if status is still pending', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const exchangeId = randomUUID();
    await query(
      `INSERT INTO collection_card_exchanges (
         id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
         status, idempotency_key, created_at, expires_at
       ) VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
         'pending', $6::uuid, NOW() - INTERVAL '8 days', NOW() - INTERVAL '1 day'
       )`,
      [exchangeId, USER_A, USER_B, ARTIST_X, ARTIST_Y, randomUUID()]
    );

    await expect(
      respondToCollectionCardExchange({ userId: USER_B, exchangeId, action: 'accept' })
    ).rejects.toMatchObject({
      code: 'EXCHANGE_EXPIRED',
      statusCode: 409,
    });
    expect(await archiveOwner(ARTIST_X)).toBe(USER_A);
    expect(await archiveOwner(ARTIST_Y)).toBe(USER_B);
    expect(['pending', 'expired']).toContain(await exchangeStatus(exchangeId));
  });

  dbTest('rolls back the whole accept when the second owner update fails', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);
    const offer = await createOffer({
      senderUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
      requestedArtistUserId: ARTIST_Y,
    });

    await query(`
      CREATE OR REPLACE FUNCTION pr10_fail_exchange_second_update()
      RETURNS trigger AS $$
      BEGIN
        IF NEW.artist_user_id = '${ARTIST_Y}'::uuid AND NEW.user_id = '${USER_A}'::uuid THEN
          RAISE EXCEPTION 'forced second update failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await query(`
      CREATE TRIGGER pr10_fail_exchange_second_update
      BEFORE UPDATE ON user_archive
      FOR EACH ROW
      EXECUTE PROCEDURE pr10_fail_exchange_second_update();
    `);

    try {
      await expect(
        respondToCollectionCardExchange({ userId: USER_B, exchangeId: offer.id, action: 'accept' })
      ).rejects.toBeTruthy();
      expect(await archiveOwner(ARTIST_X)).toBe(USER_A);
      expect(await archiveOwner(ARTIST_Y)).toBe(USER_B);
      expect(await exchangeStatus(offer.id)).toBe('pending');
      expect(await countSlots(USER_A)).toBe(1);
      expect(await countSlots(USER_B)).toBe(1);
    } finally {
      await query('DROP TRIGGER IF EXISTS pr10_fail_exchange_second_update ON user_archive');
      await query('DROP FUNCTION IF EXISTS pr10_fail_exchange_second_update()');
    }
  });

  dbTest('denies listing another user collection outside an exchange context', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers();
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
    ]);

    await expect(
      listCollectionExchangeRecipientCards({
        viewerUserId: USER_C,
        recipientUserId: USER_B,
        offeredArtistUserId: ARTIST_X,
      })
    ).rejects.toMatchObject({
      code: 'EXCHANGE_OFFERED_CARD_MISSING',
      statusCode: 403,
    });

    const token = generateToken(USER_C, 'exchange-c@pr10-e2e.test');
    const event = {
      httpMethod: 'GET',
      path: '/.netlify/functions/collection-exchange-recipient-cards',
      headers: { authorization: `Bearer ${token}` },
      queryStringParameters: { userId: USER_B, artistUserId: ARTIST_X },
      isBase64Encoded: false,
    } as unknown as HandlerEvent;
    const response = await recipientCardsHandler(event, {} as never);
    expect(response.statusCode).toBe(403);
    const body = JSON.parse(response.body) as { cards?: unknown };
    expect(body.cards).toBeUndefined();

    const allowed = await listCollectionExchangeRecipientCards({
      viewerUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
    });
    expect(allowed.map((card) => card.artistUserId)).toContain(ARTIST_Y);
  });

  dbTest('lists only active recipient cards for exchange pick', async () => {
    assertLocalTestDatabase();
    await seedExchangeUsers({ slotsA: 1, slotsB: 2 });
    await seedArchiveArtists(USER_A, [
      { artistUserId: ARTIST_X, isActive: true, lockedUntil: EXPIRES },
    ]);
    await seedArchiveArtists(USER_B, [
      { artistUserId: ARTIST_Y, isActive: true, lockedUntil: EXPIRES },
      { artistUserId: ARTIST_Z, isActive: false, lockedUntil: EXPIRES },
    ]);

    const cards = await listCollectionExchangeRecipientCards({
      viewerUserId: USER_A,
      recipientUserId: USER_B,
      offeredArtistUserId: ARTIST_X,
    });

    expect(cards.map((card) => card.artistUserId)).toEqual([ARTIST_Y]);
    expect(cards.map((card) => card.artistUserId)).not.toContain(ARTIST_Z);
  });
});

afterAll(async () => {
  if (isE2eDatabaseConfigured()) {
    const { closePool } = await import('../../../db');
    await closePool();
  }
});
