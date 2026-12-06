/**
 * QStash addressed recovery — one payment attempt or one subscription schedule.
 * POST /api/internal/subscription-renewal-recover
 */

import type { Handler, HandlerEvent } from '@netlify/functions';

import { processSubscriptionRenewalRecover } from './lib/subscription-renewal-recover-handler';

function normalizeHeaders(event: HandlerEvent): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(event.headers ?? {})) {
    if (typeof value === 'string') {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value[0];
    }
  }
  return out;
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ success: false, message: 'Method not allowed' }),
    };
  }

  const body = event.isBase64Encoded
    ? Buffer.from(event.body ?? '', 'base64').toString('utf8')
    : (event.body ?? '');

  const result = await processSubscriptionRenewalRecover({
    body,
    headers: normalizeHeaders(event),
  });

  return {
    statusCode: result.statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      success: result.ok,
      outcome: result.outcome,
      detail: result.detail ?? null,
    }),
  };
};
