import { normalizeConcertTicketsUrl } from '@entities/concert/lib/normalizeConcertTicketsUrl';

export type ConcertFormField = 'city' | 'venue' | 'startsAt' | 'doorsAt' | 'ticketsUrl';

export type ConcertFormFieldErrors = Partial<Record<ConcertFormField, string>>;

/** Map API / client messages to per-field errors (album modal pattern). */
export function mapConcertErrorToFields(message: string): {
  fieldErrors: ConcertFormFieldErrors;
  formError: string | null;
} {
  const trimmed = message.trim();
  if (!trimmed) {
    return { fieldErrors: {}, formError: null };
  }

  const lower = trimmed.toLowerCase();
  const fieldErrors: ConcertFormFieldErrors = {};

  if (lower.includes('city') && lower.includes('venue')) {
    fieldErrors.city = trimmed;
    fieldErrors.venue = trimmed;
    return { fieldErrors, formError: null };
  }
  if (lower.includes('startsat') || lower.includes('show start') || lower.includes('начало')) {
    fieldErrors.startsAt = trimmed;
    return { fieldErrors, formError: null };
  }
  if (lower.includes('doorsat') || lower.includes('doors') || lower.includes('двер')) {
    fieldErrors.doorsAt = trimmed;
    return { fieldErrors, formError: null };
  }
  if (lower.includes('city') || lower.includes('город')) {
    fieldErrors.city = trimmed;
    return { fieldErrors, formError: null };
  }
  if (lower.includes('venue') || lower.includes('площад')) {
    fieldErrors.venue = trimmed;
    return { fieldErrors, formError: null };
  }
  if (lower.includes('tickets') || lower.includes('url') || lower.includes('билет')) {
    fieldErrors.ticketsUrl = trimmed;
    return { fieldErrors, formError: null };
  }

  return { fieldErrors: {}, formError: trimmed };
}

export function validateConcertFormClient(input: {
  city: string;
  venue: string;
  startsAtIso: string | null;
  doorsAtIso: string | null;
  ticketsUrl: string;
  fieldRequired: string;
  ticketsUrlInvalid: string;
}): ConcertFormFieldErrors {
  const errors: ConcertFormFieldErrors = {};
  if (!input.city.trim()) errors.city = input.fieldRequired;
  if (!input.venue.trim()) errors.venue = input.fieldRequired;
  if (!input.startsAtIso) errors.startsAt = input.fieldRequired;
  if (!input.doorsAtIso) errors.doorsAt = input.fieldRequired;

  const ticketsRaw = input.ticketsUrl.trim();
  if (!ticketsRaw) {
    errors.ticketsUrl = input.fieldRequired;
  } else if (!normalizeConcertTicketsUrl(ticketsRaw)) {
    errors.ticketsUrl = input.ticketsUrlInvalid;
  }

  return errors;
}
