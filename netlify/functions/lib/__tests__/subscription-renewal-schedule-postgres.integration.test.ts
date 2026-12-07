/**
 * Two independent PostgreSQL sessions against a local database.
 * QStash and YooKassa are not contacted.
 */
import { TextDecoder, TextEncoder } from 'util';

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import type { Client } from 'pg';

if (typeof globalThis.TextEncoder === 'undefined') {
  Object.assign(globalThis, { TextEncoder, TextDecoder });
}

type IntentApi = typeof import('../subscription-renewal-schedule-intent');

const DB_NAME = 'renewal_outbox_validate';
const SUBSCRIPTION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DUE = new Date('2026-12-07T08:33:28.347Z');
let ClientCtor: new (config: ReturnType<typeof adminConfig>) => Client;

function adminConfig(database: string) {
  return { host: '127.0.0.1', port: 5432, user: 'zhoock', database };
}

async function connect(database = DB_NAME): Promise<Client> {
  const client = new ClientCtor(adminConfig(database));
  await client.connect();
  return client;
}

async function resetSchema(client: Client): Promise<void> {
  await client.query('DROP SCHEMA IF EXISTS public CASCADE');
  await client.query('CREATE SCHEMA public');
  await client.query(`
    CREATE TABLE subscriptions (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL,
      status TEXT NOT NULL,
      payment_method_id TEXT,
      next_charge_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ,
      renewal_schedule_message_id TEXT,
      renewal_schedule_due_at TIMESTAMPTZ,
      renewal_schedule_intent TEXT,
      renewal_schedule_generation INTEGER NOT NULL DEFAULT 0,
      renewal_schedule_needs_sync BOOLEAN NOT NULL DEFAULT FALSE
    )
  `);
  await client.query(`
    CREATE TABLE subscription_renewal_schedule_intents (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      subscription_id UUID NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
      schedule_generation INTEGER NOT NULL,
      due_at TIMESTAMPTZ NOT NULL,
      intent TEXT NOT NULL,
      status TEXT NOT NULL,
      message_id TEXT,
      publish_attempted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT subscription_renewal_schedule_intents_intent_check
        CHECK (intent IN ('charge', 'period_end')),
      CONSTRAINT subscription_renewal_schedule_intents_status_check
        CHECK (status IN ('pending_publish', 'published', 'committed', 'superseded', 'publish_unconfirmed')),
      CONSTRAINT subscription_renewal_schedule_intents_slot_key
        UNIQUE (subscription_id, schedule_generation, due_at)
    )
  `);
  await client.query(`
    CREATE OR REPLACE FUNCTION subscription_renewal_schedule_intents_forbid_unconfirmed_delete()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
    BEGIN
      IF OLD.status = 'publish_unconfirmed' AND EXISTS (
        SELECT 1 FROM subscriptions WHERE id = OLD.subscription_id
      ) THEN
        RAISE EXCEPTION 'publish_unconfirmed schedule intent cannot be deleted while the subscription exists';
      END IF;
      RETURN OLD;
    END;
    $$
  `);
  await client.query(`
    CREATE TRIGGER subscription_renewal_schedule_intents_forbid_unconfirmed_delete
      BEFORE DELETE ON subscription_renewal_schedule_intents
      FOR EACH ROW
      EXECUTE FUNCTION subscription_renewal_schedule_intents_forbid_unconfirmed_delete()
  `);
  await client.query(`
    CREATE TABLE subscription_payments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      subscription_id UUID,
      user_id UUID NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      dispatch_phase TEXT,
      period_end TIMESTAMPTZ,
      idempotence_key TEXT
    )
  `);
  await client.query(`
    CREATE UNIQUE INDEX idx_subscription_payments_one_open_renewal_per_subscription
      ON subscription_payments (subscription_id)
      WHERE kind = 'renewal'
        AND subscription_id IS NOT NULL
        AND status IN ('pending', 'waiting_for_capture')
  `);
  await client.query(
    `INSERT INTO subscriptions (id, user_id, status, payment_method_id, next_charge_at, expires_at)
     VALUES ($1, $2, 'active', 'pm-1', $3, $3)`,
    [SUBSCRIPTION_ID, USER_ID, DUE]
  );
}

describe('renewal outbox on two PostgreSQL sessions', () => {
  let ready = true;
  let reserveScheduleIntent: IntentApi['reserveScheduleIntent'];
  let recordScheduleIntentMessage: IntentApi['recordScheduleIntentMessage'];
  let markScheduleIntentCommitted: IntentApi['markScheduleIntentCommitted'];
  let claimFirstPublishAttempt: IntentApi['claimFirstPublishAttempt'];
  let markPublishUnconfirmed: IntentApi['markPublishUnconfirmed'];
  let attachUnconfirmedScheduleMessage: IntentApi['attachUnconfirmedScheduleMessage'];

  beforeAll(async () => {
    ({ Client: ClientCtor } = require('pg') as { Client: typeof ClientCtor });
    ({
      reserveScheduleIntent,
      recordScheduleIntentMessage,
      markScheduleIntentCommitted,
      claimFirstPublishAttempt,
      markPublishUnconfirmed,
      attachUnconfirmedScheduleMessage,
    } = await import('../subscription-renewal-schedule-intent'));
    const admin = await connect('postgres');
    try {
      const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
      if (existing.rowCount === 0) {
        await admin.query(`CREATE DATABASE ${DB_NAME}`);
      }
    } finally {
      await admin.end();
    }
    const client = await connect();
    try {
      await resetSchema(client);
    } finally {
      await client.end();
    }
  });

  afterAll(async () => {
    if (!ready) return;
    const client = await connect();
    try {
      await client.query('DROP SCHEMA IF EXISTS public CASCADE');
      await client.query('CREATE SCHEMA public');
    } finally {
      await client.end();
    }
  });

  beforeEach(async () => {
    const client = await connect();
    try {
      await resetSchema(client);
    } finally {
      await client.end();
    }
  });

  test('two sessions reserve one slot', async () => {
    const a = await connect();
    const b = await connect();
    try {
      await Promise.all([
        reserveScheduleIntent(
          { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
          a
        ),
        reserveScheduleIntent(
          { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
          b
        ),
      ]);
      const rows = await a.query(
        'SELECT status, message_id FROM subscription_renewal_schedule_intents'
      );
      expect(rows.rowCount).toBe(1);
      expect(rows.rows[0].status).toBe('pending_publish');
      expect(rows.rows[0].message_id).toBeNull();
    } finally {
      await a.end();
      await b.end();
    }
  });

  test('two sessions cannot store two message ids for one pending intent', async () => {
    const setup = await connect();
    await reserveScheduleIntent(
      { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
      setup
    );
    await setup.end();

    const a = await connect();
    const b = await connect();
    try {
      const [first, second] = await Promise.all([
        recordScheduleIntentMessage(
          {
            subscriptionId: SUBSCRIPTION_ID,
            scheduleGeneration: 1,
            dueAt: DUE,
            messageId: 'msg-a',
          },
          a
        ),
        recordScheduleIntentMessage(
          {
            subscriptionId: SUBSCRIPTION_ID,
            scheduleGeneration: 1,
            dueAt: DUE,
            messageId: 'msg-b',
          },
          b
        ),
      ]);
      const stored = new Set([first.messageId, second.messageId]);
      expect(stored.size).toBe(1);
      const rows = await a.query(
        'SELECT message_id, status FROM subscription_renewal_schedule_intents'
      );
      expect(rows.rowCount).toBe(1);
      expect(stored.has(rows.rows[0].message_id)).toBe(true);
    } finally {
      await a.end();
      await b.end();
    }
  });

  test('a second session keeps the message id the first session wrote', async () => {
    const setup = await connect();
    await reserveScheduleIntent(
      { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
      setup
    );
    await recordScheduleIntentMessage(
      {
        subscriptionId: SUBSCRIPTION_ID,
        scheduleGeneration: 1,
        dueAt: DUE,
        messageId: 'msg-first',
      },
      setup
    );
    await setup.end();

    const other = await connect();
    try {
      const result = await recordScheduleIntentMessage(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          messageId: 'msg-second',
        },
        other
      );
      expect(result).toEqual({ outcome: 'kept_existing', messageId: 'msg-first' });
    } finally {
      await other.end();
    }
  });

  test('an older CAS loses after a newer generation is committed', async () => {
    const winner = await connect();
    const loser = await connect();
    try {
      let winnerHoldsLock!: () => void;
      const locked = new Promise<void>((resolve) => {
        winnerHoldsLock = resolve;
      });
      const winnerDone = (async () => {
        await winner.query('BEGIN');
        await winner.query(
          `UPDATE subscriptions
           SET renewal_schedule_message_id = 'msg-new',
               renewal_schedule_due_at = $2,
               renewal_schedule_intent = 'charge',
               renewal_schedule_generation = 1
           WHERE id = $1 AND renewal_schedule_generation = 0`,
          [SUBSCRIPTION_ID, DUE]
        );
        winnerHoldsLock();
        await new Promise((resolve) => setTimeout(resolve, 150));
        await winner.query('COMMIT');
      })();
      const stale = await (async () => {
        await locked;
        return loser.query(
          `UPDATE subscriptions
           SET renewal_schedule_message_id = 'msg-old',
               renewal_schedule_generation = 1
           WHERE id = $1 AND renewal_schedule_generation = 0`,
          [SUBSCRIPTION_ID]
        );
      })();
      await winnerDone;
      expect(stale.rowCount).toBe(0);
      const row = await winner.query(
        'SELECT renewal_schedule_generation, renewal_schedule_message_id FROM subscriptions'
      );
      expect(row.rows[0]).toEqual({
        renewal_schedule_generation: 1,
        renewal_schedule_message_id: 'msg-new',
      });
    } finally {
      await winner.end();
      await loser.end();
    }
  });

  test('two sessions commit the same intent once', async () => {
    const setup = await connect();
    await reserveScheduleIntent(
      { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
      setup
    );
    await recordScheduleIntentMessage(
      { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, messageId: 'msg-1' },
      setup
    );
    await setup.end();

    const a = await connect();
    const b = await connect();
    try {
      await Promise.all([
        markScheduleIntentCommitted(
          { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE },
          a
        ),
        markScheduleIntentCommitted(
          { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE },
          b
        ),
      ]);
      const rows = await a.query('SELECT status FROM subscription_renewal_schedule_intents');
      expect(rows.rowCount).toBe(1);
      expect(rows.rows[0].status).toBe('committed');
    } finally {
      await a.end();
      await b.end();
    }
  });

  test('schedule sync and recovery share one slot when they reserve together', async () => {
    const sync = await connect();
    const recovery = await connect();
    try {
      await Promise.all([
        reserveScheduleIntent(
          { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 2, dueAt: DUE, intent: 'charge' },
          sync
        ),
        reserveScheduleIntent(
          { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 2, dueAt: DUE, intent: 'charge' },
          recovery
        ),
      ]);
      await Promise.all([
        recordScheduleIntentMessage(
          {
            subscriptionId: SUBSCRIPTION_ID,
            scheduleGeneration: 2,
            dueAt: DUE,
            messageId: 'msg-sync',
          },
          sync
        ),
        recordScheduleIntentMessage(
          {
            subscriptionId: SUBSCRIPTION_ID,
            scheduleGeneration: 2,
            dueAt: DUE,
            messageId: 'msg-recovery',
          },
          recovery
        ),
      ]);
      const rows = await sync.query(
        'SELECT message_id FROM subscription_renewal_schedule_intents WHERE schedule_generation = 2'
      );
      expect(rows.rowCount).toBe(1);
      expect(['msg-sync', 'msg-recovery']).toContain(rows.rows[0].message_id);
    } finally {
      await sync.end();
      await recovery.end();
    }
  });

  test('two open renewal payments for one subscription cannot both commit', async () => {
    const webhook = await connect();
    const tick = await connect();
    try {
      const results = await Promise.allSettled([
        webhook.query(
          `INSERT INTO subscription_payments (subscription_id, user_id, kind, status, period_end)
           VALUES ($1, $2, 'renewal', 'pending', $3)`,
          [SUBSCRIPTION_ID, USER_ID, DUE]
        ),
        tick.query(
          `INSERT INTO subscription_payments (subscription_id, user_id, kind, status, period_end)
           VALUES ($1, $2, 'renewal', 'waiting_for_capture', $3)`,
          [SUBSCRIPTION_ID, USER_ID, DUE]
        ),
      ]);
      const rejected = results.filter((item) => item.status === 'rejected');
      expect(rejected).toHaveLength(1);
      const rows = await webhook.query(
        `SELECT status FROM subscription_payments WHERE subscription_id = $1 AND kind = 'renewal'`,
        [SUBSCRIPTION_ID]
      );
      expect(rows.rowCount).toBe(1);
    } finally {
      await webhook.end();
      await tick.end();
    }
  });

  test('two sessions replace one terminal message id with a single stored id', async () => {
    const setup = await connect();
    await reserveScheduleIntent(
      { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 4, dueAt: DUE, intent: 'charge' },
      setup
    );
    await recordScheduleIntentMessage(
      { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 4, dueAt: DUE, messageId: 'msg-dead' },
      setup
    );
    await setup.end();

    const a = await connect();
    const b = await connect();
    try {
      const [first, second] = await Promise.all([
        recordScheduleIntentMessage(
          {
            subscriptionId: SUBSCRIPTION_ID,
            scheduleGeneration: 4,
            dueAt: DUE,
            messageId: 'msg-replacement-a',
            replaceOfMessageId: 'msg-dead',
          },
          a
        ),
        recordScheduleIntentMessage(
          {
            subscriptionId: SUBSCRIPTION_ID,
            scheduleGeneration: 4,
            dueAt: DUE,
            messageId: 'msg-replacement-b',
            replaceOfMessageId: 'msg-dead',
          },
          b
        ),
      ]);
      const rows = await a.query(
        'SELECT message_id, status FROM subscription_renewal_schedule_intents WHERE schedule_generation = 4'
      );
      expect(rows.rowCount).toBe(1);
      expect(['msg-replacement-a', 'msg-replacement-b']).toContain(rows.rows[0].message_id);
      expect(rows.rows[0].message_id).not.toBe('msg-dead');
      expect(new Set([first.messageId, second.messageId, rows.rows[0].message_id]).size).toBe(1);
    } finally {
      await a.end();
      await b.end();
    }
  });

  test('the first publish attempt time is written once and the unconfirmed mark does not move', async () => {
    const firstAttempt = new Date('2026-12-07T08:00:00.000Z');
    const later = new Date('2026-12-07T08:11:00.000Z');
    const client = await connect();
    const other = await connect();
    try {
      await reserveScheduleIntent(
        { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
        client
      );
      const claimed = await claimFirstPublishAttempt(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          attemptedAt: firstAttempt,
        },
        client
      );
      const again = await claimFirstPublishAttempt(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          attemptedAt: later,
        },
        other
      );
      expect(claimed?.toISOString()).toBe(firstAttempt.toISOString());
      expect(again?.toISOString()).toBe(firstAttempt.toISOString());

      const marked = await markPublishUnconfirmed(
        { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, at: later },
        client
      );
      const repeat = await markPublishUnconfirmed(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          at: new Date('2026-12-07T09:00:00.000Z'),
        },
        other
      );
      expect(marked).toBe('marked');
      expect(repeat).toBe('already');

      await reserveScheduleIntent(
        { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 1, dueAt: DUE, intent: 'charge' },
        other
      );
      const row = await client.query(
        `SELECT status, message_id, publish_attempted_at, updated_at
         FROM subscription_renewal_schedule_intents`
      );
      expect(row.rowCount).toBe(1);
      expect(row.rows[0].status).toBe('publish_unconfirmed');
      expect(row.rows[0].message_id).toBeNull();
      expect(new Date(row.rows[0].publish_attempted_at).toISOString()).toBe(
        firstAttempt.toISOString()
      );
      expect(new Date(row.rows[0].updated_at).toISOString()).toBe(later.toISOString());
    } finally {
      await client.end();
      await other.end();
    }
  });

  test('a direct delete of publish_unconfirmed is rejected and subscription delete still cascades', async () => {
    const client = await connect();
    try {
      await client.query(
        `INSERT INTO subscription_renewal_schedule_intents (
           subscription_id, schedule_generation, due_at, intent, status, publish_attempted_at
         ) VALUES ($1, 1, $2, 'charge', 'publish_unconfirmed', $3)`,
        [SUBSCRIPTION_ID, DUE, new Date('2026-12-07T08:00:00.000Z')]
      );
      await expect(
        client.query(
          'DELETE FROM subscription_renewal_schedule_intents WHERE subscription_id = $1',
          [SUBSCRIPTION_ID]
        )
      ).rejects.toThrow(/cannot be deleted while the subscription exists/);

      const kept = await client.query(
        'SELECT status FROM subscription_renewal_schedule_intents WHERE subscription_id = $1',
        [SUBSCRIPTION_ID]
      );
      expect(kept.rowCount).toBe(1);

      await client.query('DELETE FROM subscriptions WHERE id = $1', [SUBSCRIPTION_ID]);
      const after = await client.query(
        'SELECT 1 FROM subscription_renewal_schedule_intents WHERE subscription_id = $1',
        [SUBSCRIPTION_ID]
      );
      expect(after.rowCount).toBe(0);
    } finally {
      await client.end();
    }
  });

  test('manual attach is idempotent and a later commit does not erase the uncertain row', async () => {
    const destination = 'https://example.test/api/internal/subscription-renewal-tick';
    const attemptedAt = new Date('2026-12-07T08:00:00.000Z');
    const client = await connect();
    try {
      await client.query(
        `INSERT INTO subscription_renewal_schedule_intents (
           subscription_id, schedule_generation, due_at, intent, status, publish_attempted_at
         ) VALUES ($1, 1, $2, 'charge', 'publish_unconfirmed', $3)`,
        [SUBSCRIPTION_ID, DUE, attemptedAt]
      );
      const evidence = {
        messageId: 'msg-original',
        subscriptionId: SUBSCRIPTION_ID,
        scheduleGeneration: 1,
        dueAt: DUE.toISOString(),
        destination,
      };
      const attached = await attachUnconfirmedScheduleMessage(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          destination,
          candidates: [evidence],
        },
        client
      );
      const again = await attachUnconfirmedScheduleMessage(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          destination,
          candidates: [evidence],
        },
        client
      );
      const conflict = await attachUnconfirmedScheduleMessage(
        {
          subscriptionId: SUBSCRIPTION_ID,
          scheduleGeneration: 1,
          dueAt: DUE,
          destination,
          candidates: [{ ...evidence, messageId: 'msg-other' }],
        },
        client
      );
      expect(attached).toEqual({ outcome: 'attached', messageId: 'msg-original' });
      expect(again).toEqual({ outcome: 'already_attached', messageId: 'msg-original' });
      expect(conflict).toEqual({ outcome: 'rejected', reason: 'message_id_conflict' });

      await client.query(
        `INSERT INTO subscription_renewal_schedule_intents (
           subscription_id, schedule_generation, due_at, intent, status, publish_attempted_at
         ) VALUES ($1, 0, $2, 'charge', 'publish_unconfirmed', $3)`,
        [SUBSCRIPTION_ID, DUE, attemptedAt]
      );
      await client.query(
        `INSERT INTO subscription_renewal_schedule_intents (
           subscription_id, schedule_generation, due_at, intent, status, message_id, publish_attempted_at
         ) VALUES ($1, 2, $2, 'charge', 'published', 'msg-later', $3)`,
        [SUBSCRIPTION_ID, DUE, attemptedAt]
      );
      await markScheduleIntentCommitted(
        { subscriptionId: SUBSCRIPTION_ID, scheduleGeneration: 2, dueAt: DUE },
        client
      );
      const rows = await client.query(
        `SELECT schedule_generation, status, message_id, publish_attempted_at
         FROM subscription_renewal_schedule_intents
         ORDER BY schedule_generation`
      );
      expect(rows.rows.map((row) => [row.schedule_generation, row.status, row.message_id])).toEqual(
        [
          [0, 'publish_unconfirmed', null],
          [1, 'superseded', 'msg-original'],
          [2, 'committed', 'msg-later'],
        ]
      );
      expect(new Date(rows.rows[0].publish_attempted_at).toISOString()).toBe(
        attemptedAt.toISOString()
      );
      expect(new Date(rows.rows[1].publish_attempted_at).toISOString()).toBe(
        attemptedAt.toISOString()
      );
    } finally {
      await client.end();
    }
  });
});
