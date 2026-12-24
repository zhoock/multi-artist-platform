/** Matches `fetchPublishedConcerts` in concerts-api (grace after show start). */
export const CONCERT_PUBLIC_GRACE_MS = 12 * 60 * 60 * 1000;

export function isConcertVisibleOnPublicCatalog(
  startsAtIso: string,
  nowMs: number = Date.now()
): boolean {
  const startMs = new Date(startsAtIso).getTime();
  if (Number.isNaN(startMs)) return false;
  return startMs >= nowMs - CONCERT_PUBLIC_GRACE_MS;
}
