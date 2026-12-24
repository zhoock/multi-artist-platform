/** Public ticket link: accept bare domains and add https:// when missing. */
export function normalizeConcertTicketsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidates = /^https?:\/\//i.test(trimmed)
    ? [trimmed]
    : [trimmed, `https://${trimmed.replace(/^\/+/, '')}`];

  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        return url.href;
      }
    } catch {
      // try next candidate
    }
  }

  return null;
}
