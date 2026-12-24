/**
 * Fail closed when YooKassa key type does not match the runtime.
 * Production must not charge with test_ keys; local/dev must not charge with live_ keys.
 */

import { isProductionPaymentRuntime } from './local-billing-runtime';

export type YooKassaRuntimeCredentialCheck =
  | { ok: true }
  | { ok: false; code: 'YOOKASSA_KEY_RUNTIME_MISMATCH'; message: string };

export function checkYooKassaSecretMatchesRuntime(
  secretKey: string
): YooKassaRuntimeCredentialCheck {
  const key = secretKey.trim();
  const isTestKey = key.startsWith('test_');
  const isLiveKey = key.startsWith('live_');

  if (isProductionPaymentRuntime()) {
    if (isTestKey || !isLiveKey) {
      return {
        ok: false,
        code: 'YOOKASSA_KEY_RUNTIME_MISMATCH',
        message: 'Production payments require a live YooKassa secret key.',
      };
    }
    return { ok: true };
  }

  if (isLiveKey) {
    return {
      ok: false,
      code: 'YOOKASSA_KEY_RUNTIME_MISMATCH',
      message: 'Local payments require a test YooKassa secret key.',
    };
  }

  return { ok: true };
}
