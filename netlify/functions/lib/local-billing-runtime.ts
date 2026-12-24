/**
 * Local vs production billing runtime.
 * Used for billing_origin isolation and local scheduler behaviour.
 * Does not skip YooKassa — checkout always goes through the payment provider.
 */

export function isLocalBillingRuntime(): boolean {
  if (process.env.CONTEXT === 'production') {
    return false;
  }

  if (process.env.NODE_ENV === 'production' && process.env.NETLIFY_DEV !== 'true') {
    return false;
  }

  if (process.env.NETLIFY_DEV === 'true') {
    return true;
  }

  if (process.env.CONTEXT === 'dev') {
    return true;
  }

  return false;
}

export function isProductionPaymentRuntime(): boolean {
  return (
    !isLocalBillingRuntime() &&
    (process.env.CONTEXT === 'production' ||
      (process.env.NODE_ENV === 'production' && process.env.NETLIFY_DEV !== 'true'))
  );
}
