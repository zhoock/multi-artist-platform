/**
 * Schedule intent outbox. Written before QStash publish so a lost DB commit
 * can still recover the accepted message id.
 */

import { isMissingColumnError, isMissingRelationError, query } from './db';
import type { RenewalScheduleIntent } from './subscription-renewal-schedule-coherence';
import { renewalScheduleDueAtMatches } from './subscription-renewal-schedule-due';

export class ScheduleIntentUnavailableError extends Error {
  constructor() {
    super('subscription renewal schedule intent could not be reserved');
    this.name = 'ScheduleIntentUnavailableError';
  }
}

export class ScheduleIntentSchemaError extends Error {
  constructor() {
    super('subscription_renewal_schedule_intents is required; migration 084 is not applied');
    this.name = 'ScheduleIntentSchemaError';
  }
}

export type ScheduleIntentStatus =
  | 'pending_publish'
  | 'published'
  | 'committed'
  | 'superseded'
  | 'publish_unconfirmed';

export type ScheduleIntentRow = {
  subscription_id: string;
  schedule_generation: number;
  due_at: Date;
  intent: RenewalScheduleIntent;
  status: ScheduleIntentStatus;
  message_id: string | null;
  publish_attempted_at: Date | null;
};

type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: ScheduleIntentRow[] }>;
};

function db(client?: Queryable): Queryable {
  return client ?? { query };
}

export async function reserveScheduleIntent(
  params: {
    subscriptionId: string;
    scheduleGeneration: number;
    dueAt: Date;
    intent: RenewalScheduleIntent;
  },
  client?: Queryable
): Promise<ScheduleIntentRow> {
  try {
    const inserted = await db(client).query(
      `INSERT INTO subscription_renewal_schedule_intents (
         subscription_id, schedule_generation, due_at, intent, status
       )
       VALUES ($1::uuid, $2, $3, $4, 'pending_publish')
       ON CONFLICT (subscription_id, schedule_generation, due_at)
       DO UPDATE SET updated_at = CURRENT_TIMESTAMP
       WHERE subscription_renewal_schedule_intents.status IN ('pending_publish', 'published')
       RETURNING subscription_id, schedule_generation, due_at, intent, status, message_id,
         publish_attempted_at`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt, params.intent]
    );
    if (inserted.rows[0]) return inserted.rows[0];
    const existing = await db(client).query(
      `SELECT subscription_id, schedule_generation, due_at, intent, status, message_id,
              publish_attempted_at
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
       LIMIT 1`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt]
    );
    if (!existing.rows[0]) {
      throw new ScheduleIntentUnavailableError();
    }
    return existing.rows[0];
  } catch (error) {
    if (
      error instanceof ScheduleIntentSchemaError ||
      error instanceof ScheduleIntentUnavailableError
    ) {
      throw error;
    }
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

export type ScheduleIntentMessageWrite = {
  outcome: 'recorded' | 'kept_existing' | 'unconfirmed';
  messageId: string;
};

/** Records the first QStash call time. A later call returns the original timestamp. */
export async function claimFirstPublishAttempt(
  params: {
    subscriptionId: string;
    scheduleGeneration: number;
    dueAt: Date;
    attemptedAt: Date;
  },
  client?: Queryable
): Promise<Date | null> {
  try {
    const claimed = await db(client).query(
      `UPDATE subscription_renewal_schedule_intents
       SET publish_attempted_at = $4
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
         AND status = 'pending_publish'
         AND (message_id IS NULL OR btrim(message_id) = '')
         AND publish_attempted_at IS NULL
       RETURNING publish_attempted_at`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt, params.attemptedAt]
    );
    const claimedAt = claimed.rows[0]?.publish_attempted_at;
    if (claimedAt) return new Date(claimedAt);
    const current = await db(client).query(
      `SELECT publish_attempted_at
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
       LIMIT 1`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt]
    );
    const stored = current.rows[0]?.publish_attempted_at;
    return stored ? new Date(stored) : null;
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

/** One-way transition. A second call does not rewrite the row. */
export async function markPublishUnconfirmed(
  params: { subscriptionId: string; scheduleGeneration: number; dueAt: Date; at: Date },
  client?: Queryable
): Promise<'marked' | 'already'> {
  try {
    const updated = await db(client).query(
      `UPDATE subscription_renewal_schedule_intents
       SET status = 'publish_unconfirmed', updated_at = $4
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
         AND status = 'pending_publish'
         AND (message_id IS NULL OR btrim(message_id) = '')
       RETURNING status`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt, params.at]
    );
    return updated.rows[0] ? 'marked' : 'already';
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

export async function recordScheduleIntentMessage(
  params: {
    subscriptionId: string;
    scheduleGeneration: number;
    dueAt: Date;
    messageId: string;
    /** Dead message id this write is allowed to replace exactly once. */
    replaceOfMessageId?: string | null;
  },
  client?: Queryable
): Promise<ScheduleIntentMessageWrite> {
  try {
    const written = await db(client).query(
      `UPDATE subscription_renewal_schedule_intents
       SET message_id = $4,
           status = 'published',
           updated_at = CURRENT_TIMESTAMP
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
         AND status IN ('pending_publish', 'published')
         AND (
           message_id IS NULL
           OR btrim(message_id) = ''
           OR message_id = $4
           OR ($5::text IS NOT NULL AND message_id = $5)
         )
       RETURNING message_id`,
      [
        params.subscriptionId,
        params.scheduleGeneration,
        params.dueAt,
        params.messageId,
        params.replaceOfMessageId ?? null,
      ]
    );
    if (written.rows[0]?.message_id) {
      return { outcome: 'recorded', messageId: written.rows[0].message_id };
    }
    const current = await db(client).query(
      `SELECT message_id
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
       LIMIT 1`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt]
    );
    const stored = current.rows[0]?.message_id?.trim() || '';
    if (!stored) return { outcome: 'unconfirmed', messageId: params.messageId };
    return {
      outcome: stored === params.messageId ? 'recorded' : 'kept_existing',
      messageId: stored,
    };
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

export async function markScheduleIntentCommitted(
  params: { subscriptionId: string; scheduleGeneration: number; dueAt: Date },
  client?: Queryable
): Promise<void> {
  try {
    await db(client).query(
      `UPDATE subscription_renewal_schedule_intents
       SET status = 'committed', updated_at = CURRENT_TIMESTAMP
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
         AND status IN ('pending_publish', 'published')`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt]
    );
    await db(client).query(
      `UPDATE subscription_renewal_schedule_intents
       SET status = 'superseded', updated_at = CURRENT_TIMESTAMP
       WHERE subscription_id = $1::uuid
         AND schedule_generation < $2
         AND status <> 'superseded'
         AND status <> 'publish_unconfirmed'`,
      [params.subscriptionId, params.scheduleGeneration]
    );
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

export async function findOpenScheduleIntent(
  subscriptionId: string,
  client?: Queryable
): Promise<ScheduleIntentRow | null> {
  try {
    const result = await db(client).query(
      `SELECT subscription_id, schedule_generation, due_at, intent, status, message_id,
              publish_attempted_at
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND status IN ('pending_publish', 'published')
       ORDER BY schedule_generation DESC
       LIMIT 1`,
      [subscriptionId]
    );
    return result.rows[0] ?? null;
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

/** The uncertain publish for this subscription, if one is still unresolved. */
export async function findPublishUnconfirmedIntent(
  subscriptionId: string,
  client?: Queryable
): Promise<ScheduleIntentRow | null> {
  try {
    const result = await db(client).query(
      `SELECT subscription_id, schedule_generation, due_at, intent, status, message_id,
              publish_attempted_at
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND status = 'publish_unconfirmed'
       ORDER BY publish_attempted_at ASC NULLS LAST, schedule_generation ASC
       LIMIT 1`,
      [subscriptionId]
    );
    return result.rows[0] ?? null;
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}

export type UnconfirmedLogCandidate = {
  messageId: string;
  subscriptionId: string;
  scheduleGeneration: number;
  dueAt: string;
  destination: string;
};

export type AttachUnconfirmedReason =
  | 'not_unconfirmed'
  | 'multiple_matches'
  | 'no_match'
  | 'subscription_mismatch'
  | 'generation_mismatch'
  | 'due_mismatch'
  | 'destination_mismatch'
  | 'message_id_conflict'
  | 'empty_message_id';

export type AttachUnconfirmedResult =
  | { outcome: 'attached'; messageId: string }
  | { outcome: 'already_attached'; messageId: string }
  | { outcome: 'rejected'; reason: AttachUnconfirmedReason };

function normalizeDestination(value: string): string {
  return value.trim().replace(/\/$/, '');
}

/**
 * Picks the single log row that is the original tick. Absence of rows is not
 * proof the publish never happened. Several full matches are not attached.
 */
export function classifyUnconfirmedCandidates(params: {
  subscriptionId: string;
  scheduleGeneration: number;
  dueAt: Date;
  destination: string;
  candidates: UnconfirmedLogCandidate[];
}): { ok: true; messageId: string } | { ok: false; reason: AttachUnconfirmedReason } {
  const destination = normalizeDestination(params.destination);
  if (!destination) return { ok: false, reason: 'destination_mismatch' };

  const usable = params.candidates.filter((candidate) => candidate.messageId?.trim());
  if (usable.length === 0) return { ok: false, reason: 'no_match' };

  const matches = usable.filter(
    (candidate) =>
      candidate.subscriptionId === params.subscriptionId &&
      candidate.scheduleGeneration === params.scheduleGeneration &&
      renewalScheduleDueAtMatches(params.dueAt, candidate.dueAt) &&
      normalizeDestination(candidate.destination) === destination
  );
  const ids = [...new Set(matches.map((candidate) => candidate.messageId.trim()))];
  if (ids.length > 1) return { ok: false, reason: 'multiple_matches' };
  if (ids.length === 1) return { ok: true, messageId: ids[0]! };

  if (usable.length === 1) {
    const candidate = usable[0]!;
    if (candidate.subscriptionId !== params.subscriptionId) {
      return { ok: false, reason: 'subscription_mismatch' };
    }
    if (candidate.scheduleGeneration !== params.scheduleGeneration) {
      return { ok: false, reason: 'generation_mismatch' };
    }
    if (!renewalScheduleDueAtMatches(params.dueAt, candidate.dueAt)) {
      return { ok: false, reason: 'due_mismatch' };
    }
    return { ok: false, reason: 'destination_mismatch' };
  }
  return { ok: false, reason: 'no_match' };
}

/**
 * Binds one already-accepted QStash message id onto publish_unconfirmed.
 * Does not publish, cancel, delete, or change generation, due, or the first attempt time.
 * A second call with the same id does not write again. A different id is rejected.
 */
export async function attachUnconfirmedScheduleMessage(
  params: {
    subscriptionId: string;
    scheduleGeneration: number;
    dueAt: Date;
    destination: string;
    candidates: UnconfirmedLogCandidate[];
  },
  client?: Queryable
): Promise<AttachUnconfirmedResult> {
  const classified = classifyUnconfirmedCandidates(params);
  let current: ScheduleIntentRow | undefined;
  try {
    const loaded = await db(client).query(
      `SELECT subscription_id, schedule_generation, due_at, intent, status, message_id,
              publish_attempted_at
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
       LIMIT 1`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt]
    );
    current = loaded.rows[0];
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
  if (!current) return { outcome: 'rejected', reason: 'not_unconfirmed' };

  const storedId = current.message_id?.trim() || '';
  if (!classified.ok) return { outcome: 'rejected', reason: classified.reason };
  if (!classified.messageId) return { outcome: 'rejected', reason: 'empty_message_id' };
  if (storedId && storedId !== classified.messageId) {
    return { outcome: 'rejected', reason: 'message_id_conflict' };
  }
  if (storedId === classified.messageId && current.status !== 'publish_unconfirmed') {
    return { outcome: 'already_attached', messageId: storedId };
  }
  if (current.status !== 'publish_unconfirmed') {
    return { outcome: 'rejected', reason: 'not_unconfirmed' };
  }

  try {
    const written = await db(client).query(
      `UPDATE subscription_renewal_schedule_intents
       SET message_id = $4,
           status = 'published',
           updated_at = CURRENT_TIMESTAMP
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
         AND status = 'publish_unconfirmed'
         AND publish_attempted_at IS NOT NULL
         AND (message_id IS NULL OR btrim(message_id) = '' OR message_id = $4)
       RETURNING message_id`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt, classified.messageId]
    );
    const writtenId = written.rows[0]?.message_id?.trim() || '';
    if (writtenId) return { outcome: 'attached', messageId: writtenId };

    const again = await db(client).query(
      `SELECT message_id, status
       FROM subscription_renewal_schedule_intents
       WHERE subscription_id = $1::uuid
         AND schedule_generation = $2
         AND due_at = $3
       LIMIT 1`,
      [params.subscriptionId, params.scheduleGeneration, params.dueAt]
    );
    const kept = again.rows[0]?.message_id?.trim() || '';
    if (kept && kept === classified.messageId) {
      return { outcome: 'already_attached', messageId: kept };
    }
    if (kept && kept !== classified.messageId) {
      return { outcome: 'rejected', reason: 'message_id_conflict' };
    }
    return { outcome: 'rejected', reason: 'not_unconfirmed' };
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) {
      throw new ScheduleIntentSchemaError();
    }
    throw error;
  }
}
