import { normalizeConcertTicketsUrl } from '../normalizeConcertTicketsUrl';

describe('normalizeConcertTicketsUrl', () => {
  test('returns null for empty', () => {
    expect(normalizeConcertTicketsUrl('')).toBeNull();
    expect(normalizeConcertTicketsUrl('   ')).toBeNull();
  });

  test('keeps https URL', () => {
    expect(normalizeConcertTicketsUrl('https://tickets.example.com/foo')).toBe(
      'https://tickets.example.com/foo'
    );
  });

  test('adds https to bare host', () => {
    // URL.href canonicalizes host-only input with a trailing slash.
    expect(normalizeConcertTicketsUrl('tickets.example.com')).toBe('https://tickets.example.com/');
  });
});
