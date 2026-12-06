/**
 * QStash callback — single-subscription renewal tick (phase 1 shadow by default).
 * POST /api/internal/subscription-renewal-tick
 */

import type { Handler, HandlerEvent } from '@netlify/functions';

import { processSubscriptionRenewalTick } from './lib/subscription-renewal-tick-handler';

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

  const result = await processSubscriptionRenewalTick({
    body,
    headers: normalizeHeaders(event),
  });

  return {
    statusCode: result.statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      success: result.ok,
      outcome: result.outcome,
      mode: result.mode,
      detail: result.detail ?? null,
    }),
  };
};
