/**
 * /api/concerts-api
 * GET ?artist=<slug> — upcoming concerts (public)
 * GET ?owner=true — owner list (Authorization required)
 * POST / PUT / DELETE — owner CRUD (Authorization, artist account); saves are always public
 */

import { randomUUID } from 'crypto';

import type { Handler, HandlerEvent } from '@netlify/functions';
import { isMissingRelationError, query } from './lib/db';
import {
  createErrorResponse,
  createOptionsResponse,
  createSuccessResponse,
  forbiddenArtistAccountResponse,
  getUserIdFromEvent,
  handleError,
  parseJsonBody,
  requireArtistAccount,
  unauthorizedFromAuthHeader,
} from './lib/api-helpers';
import { PublicArtistResolverError, resolvePublicArtistUserId } from './lib/public-artist-resolver';
import { normalizeConcertTicketsUrl } from '../../src/entities/concert/lib/normalizeConcertTicketsUrl';

const MIGRATION_HINT = 'database/migrations/105_create_concerts.sql';

interface ConcertRow {
  id: string;
  concert_id: string;
  city: string;
  venue: string;
  starts_at: Date;
  doors_at: Date;
  tickets_url: string | null;
}

export interface ConcertDto {
  id: string;
  concertId: string;
  city: string;
  venue: string;
  startsAt: string;
  doorsAt: string;
  ticketsUrl: string;
}

type ConcertWriteBody = {
  city?: string;
  venue?: string;
  startsAt?: string;
  doorsAt?: string;
  ticketsUrl?: string;
};

function mapRow(row: ConcertRow): ConcertDto {
  return {
    id: row.id,
    concertId: row.concert_id,
    city: row.city.trim(),
    venue: row.venue.trim(),
    startsAt: row.starts_at.toISOString(),
    doorsAt: row.doors_at.toISOString(),
    ticketsUrl: row.tickets_url?.trim() ?? '',
  };
}

function concertsMigrationResponse() {
  return createErrorResponse(
    503,
    `Concerts storage is not ready. Apply migration: ${MIGRATION_HINT}`,
    undefined,
    { code: 'MIGRATION_REQUIRED' }
  );
}

async function fetchPublishedConcerts(userId: string): Promise<ConcertDto[]> {
  const result = await query<ConcertRow & { is_published: boolean }>(
    `SELECT id, concert_id, city, venue, starts_at, doors_at, tickets_url
     FROM concerts
     WHERE user_id = $1::uuid
       AND starts_at >= (CURRENT_TIMESTAMP - INTERVAL '12 hours')
       AND NULLIF(BTRIM(tickets_url), '') IS NOT NULL
     ORDER BY starts_at ASC`,
    [userId],
    0
  );

  return result.rows
    .map((row) => mapRow(row))
    .filter((dto) => Boolean(normalizeConcertTicketsUrl(dto.ticketsUrl)));
}

async function fetchOwnerConcerts(userId: string): Promise<ConcertDto[]> {
  const result = await query<ConcertRow>(
    `SELECT id, concert_id, city, venue, starts_at, doors_at, tickets_url
     FROM concerts
     WHERE user_id = $1::uuid
     ORDER BY starts_at ASC`,
    [userId],
    0
  );

  return result.rows.map((row) => mapRow(row));
}

function parseIsoTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function normalizeTicketsUrlField(raw: unknown): string | null {
  const normalized = normalizeConcertTicketsUrl(String(raw ?? '').trim());
  return normalized;
}

function normalizeWriteBody(body: ConcertWriteBody):
  | {
      ok: true;
      city: string;
      venue: string;
      startsAt: string;
      doorsAt: string;
      ticketsUrl: string;
    }
  | { ok: false; message: string } {
  const city = String(body.city ?? '').trim();
  const venue = String(body.venue ?? '').trim();
  const startsAt = parseIsoTimestamp(body.startsAt);
  const doorsAt = parseIsoTimestamp(body.doorsAt ?? body.startsAt);
  const ticketsUrl = normalizeTicketsUrlField(body.ticketsUrl);

  if (!city || !venue) {
    return { ok: false, message: 'city and venue are required' };
  }
  if (!startsAt) {
    return { ok: false, message: 'startsAt must be a valid ISO datetime' };
  }
  if (!doorsAt) {
    return { ok: false, message: 'doorsAt must be a valid ISO datetime' };
  }
  if (!ticketsUrl) {
    return { ok: false, message: 'ticketsUrl is required and must be a valid http(s) URL' };
  }

  return { ok: true, city, venue, startsAt, doorsAt, ticketsUrl };
}

function isOwnerListRequest(event: HandlerEvent): boolean {
  const params = event.queryStringParameters ?? {};
  return params.owner === 'true' || params.includeUnpublished === 'true';
}

async function handleGet(event: HandlerEvent) {
  if (isOwnerListRequest(event)) {
    const userId = getUserIdFromEvent(event);
    if (!userId) {
      return unauthorizedFromAuthHeader(event);
    }
    const concerts = await fetchOwnerConcerts(userId);
    return createSuccessResponse(concerts);
  }

  const artistSlug = event.queryStringParameters?.artist?.trim() ?? '';
  if (!artistSlug) {
    return createSuccessResponse([]);
  }

  const userId = await resolvePublicArtistUserId(artistSlug);
  const concerts = await fetchPublishedConcerts(userId);
  return createSuccessResponse(concerts);
}

async function handlePost(event: HandlerEvent) {
  const userId = requireArtistAccount(event);
  if (!userId) {
    const authUserId = getUserIdFromEvent(event);
    if (!authUserId) return unauthorizedFromAuthHeader(event);
    return forbiddenArtistAccountResponse(event);
  }

  let body: ConcertWriteBody;
  try {
    body = parseJsonBody<ConcertWriteBody>(event.body, {});
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid JSON body';
    return createErrorResponse(400, message);
  }

  const normalized = normalizeWriteBody(body);
  if (!normalized.ok) {
    return createErrorResponse(400, normalized.message);
  }

  const concertId = randomUUID().replace(/-/g, '').slice(0, 16);

  const inserted = await query<ConcertRow>(
    `INSERT INTO concerts (user_id, concert_id, city, venue, starts_at, doors_at, tickets_url, is_published)
     VALUES ($1::uuid, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, true)
     RETURNING id, concert_id, city, venue, starts_at, doors_at, tickets_url`,
    [
      userId,
      concertId,
      normalized.city,
      normalized.venue,
      normalized.startsAt,
      normalized.doorsAt,
      normalized.ticketsUrl,
    ]
  );

  const row = inserted.rows[0];
  if (!row) {
    return createErrorResponse(500, 'Failed to create concert');
  }

  return createSuccessResponse(mapRow(row));
}

async function handlePut(event: HandlerEvent) {
  const userId = requireArtistAccount(event);
  if (!userId) {
    const authUserId = getUserIdFromEvent(event);
    if (!authUserId) return unauthorizedFromAuthHeader(event);
    return forbiddenArtistAccountResponse(event);
  }

  const id = event.queryStringParameters?.id?.trim() ?? '';
  if (!id) {
    return createErrorResponse(400, 'Missing query parameter: id');
  }

  let body: ConcertWriteBody;
  try {
    body = parseJsonBody<ConcertWriteBody>(event.body, {});
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid JSON body';
    return createErrorResponse(400, message);
  }

  const existing = await query<ConcertRow & { is_published: boolean }>(
    `SELECT id, concert_id, city, venue, starts_at, doors_at, tickets_url, is_published
     FROM concerts
     WHERE user_id = $1::uuid AND (id::text = $2 OR concert_id = $2)
     LIMIT 1`,
    [userId, id]
  );

  const cur = existing.rows[0];
  if (!cur) {
    return createErrorResponse(404, 'Concert not found');
  }

  const patch = {
    city: body.city !== undefined ? String(body.city).trim() : cur.city,
    venue: body.venue !== undefined ? String(body.venue).trim() : cur.venue,
    startsAt:
      body.startsAt !== undefined ? parseIsoTimestamp(body.startsAt) : cur.starts_at.toISOString(),
    doorsAt:
      body.doorsAt !== undefined
        ? parseIsoTimestamp(body.doorsAt)
        : body.startsAt !== undefined
          ? parseIsoTimestamp(body.startsAt)
          : cur.doors_at.toISOString(),
    ticketsUrl:
      body.ticketsUrl !== undefined
        ? String(body.ticketsUrl).trim()
        : (cur.tickets_url?.trim() ?? ''),
  };

  if (!patch.city || !patch.venue) {
    return createErrorResponse(400, 'city and venue cannot be empty');
  }
  if (!patch.startsAt || !patch.doorsAt) {
    return createErrorResponse(400, 'startsAt and doorsAt must be valid ISO datetimes');
  }

  const ticketsUrl = normalizeTicketsUrlField(patch.ticketsUrl);
  if (!ticketsUrl) {
    return createErrorResponse(400, 'ticketsUrl is required and must be a valid http(s) URL');
  }

  const updated = await query<ConcertRow>(
    `UPDATE concerts
     SET city = $1, venue = $2, starts_at = $3::timestamptz, doors_at = $4::timestamptz,
         tickets_url = $5, is_published = true, updated_at = CURRENT_TIMESTAMP
     WHERE user_id = $6::uuid AND id = $7::uuid
     RETURNING id, concert_id, city, venue, starts_at, doors_at, tickets_url`,
    [patch.city, patch.venue, patch.startsAt, patch.doorsAt, ticketsUrl, userId, cur.id]
  );

  const row = updated.rows[0];
  if (!row) {
    return createErrorResponse(500, 'Failed to update concert');
  }

  return createSuccessResponse(mapRow(row));
}

async function handleDelete(event: HandlerEvent) {
  const userId = requireArtistAccount(event);
  if (!userId) {
    const authUserId = getUserIdFromEvent(event);
    if (!authUserId) return unauthorizedFromAuthHeader(event);
    return forbiddenArtistAccountResponse(event);
  }

  const id = event.queryStringParameters?.id?.trim() ?? '';
  if (!id) {
    return createErrorResponse(400, 'Missing query parameter: id');
  }

  const deleted = await query(
    `DELETE FROM concerts
     WHERE user_id = $1::uuid AND (id::text = $2 OR concert_id = $2)`,
    [userId, id]
  );

  if ((deleted.rowCount ?? 0) === 0) {
    return createErrorResponse(404, 'Concert not found');
  }

  return createSuccessResponse({ success: true });
}

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') {
    return createOptionsResponse();
  }

  try {
    switch (event.httpMethod) {
      case 'GET':
        return await handleGet(event);
      case 'POST':
        return await handlePost(event);
      case 'PUT':
        return await handlePut(event);
      case 'DELETE':
        return await handleDelete(event);
      default:
        return createErrorResponse(405, 'Method not allowed');
    }
  } catch (error) {
    if (error instanceof PublicArtistResolverError) {
      return createErrorResponse(error.statusCode, error.message);
    }
    if (isMissingRelationError(error)) {
      console.error('[concerts-api] concerts table missing', error);
      return concertsMigrationResponse();
    }
    return handleError(error, 'concerts-api');
  }
};
