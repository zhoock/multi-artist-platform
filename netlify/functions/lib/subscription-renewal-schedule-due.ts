/**
 * Shared due-at comparison for QStash schedule sync and tick validation.
 */

export const RENEWAL_SCHEDULE_DUE_TOLERANCE_MS = 1000;

function toInstantMs(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** True when two instants are the same schedule slot (within 1s). */
export function renewalScheduleDueAtMatches(
  a: Date | string | null | undefined,
  b: Date | string | null | undefined,
  toleranceMs: number = RENEWAL_SCHEDULE_DUE_TOLERANCE_MS
): boolean {
  const aMs = toInstantMs(a);
  const bMs = toInstantMs(b);
  if (aMs === null && bMs === null) return true;
  if (aMs === null || bMs === null) return false;
  return Math.abs(aMs - bMs) < toleranceMs;
}

export function renewalScheduleDueAtIso(value: Date | string): string {
  const ms = toInstantMs(value);
  if (ms === null) return new Date(0).toISOString();
  return new Date(ms).toISOString();
}
