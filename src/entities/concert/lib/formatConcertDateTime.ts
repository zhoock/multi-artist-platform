import type { LocaleKey } from '@entities/article/lib/formatDate';

function localeTag(locale: LocaleKey): string {
  return locale === 'ru' ? 'ru-RU' : 'en-US';
}

export function formatConcertShortDate(iso: string, locale: LocaleKey): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat(localeTag(locale), {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatConcertWeekday(iso: string, locale: LocaleKey): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat(localeTag(locale), {
    weekday: 'short',
  }).format(date);
}

export function formatConcertTime(iso: string, locale: LocaleKey): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat(localeTag(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}
