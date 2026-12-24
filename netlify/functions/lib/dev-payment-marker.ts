/**
 * Marker for synthetic payments created only by isolated tests and local scripts.
 * User checkout never writes this marker.
 */

const DEV_PAYMENT_RAW_MARKER = 'devPaymentMode' as const;

export function devPaymentRawMarker(): Record<string, boolean> {
  return { [DEV_PAYMENT_RAW_MARKER]: true };
}

export function isDevMarkedPayment(rawLastEvent: unknown): boolean {
  if (!rawLastEvent || typeof rawLastEvent !== 'object') {
    return false;
  }
  return (rawLastEvent as Record<string, unknown>)[DEV_PAYMENT_RAW_MARKER] === true;
}
