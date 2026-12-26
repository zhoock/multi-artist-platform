#!/usr/bin/env tsx
/**
 * Sanity check for outbound email links (verification, password reset).
 *
 * Load the same env as a Netlify deploy, then run:
 *   npx tsx scripts/verify-transactional-email-url-config.ts
 *
 * On production / deploy-preview, verification URLs must not use localhost.
 */

import {
  buildEmailVerificationUrl,
  getPublicAppOriginForEmail,
  isLocalPublicSiteOrigin,
  isLocalPublicSiteRuntime,
} from '../netlify/functions/lib/public-app-url';

function maskContext(): string {
  return [
    `CONTEXT=${process.env.CONTEXT ?? '(unset)'}`,
    `NODE_ENV=${process.env.NODE_ENV ?? '(unset)'}`,
    `NETLIFY_DEV=${process.env.NETLIFY_DEV ?? '(unset)'}`,
  ].join(' ');
}

async function main(): Promise<void> {
  console.log(`Runtime: ${maskContext()}`);
  console.log(`LOCAL dev runtime: ${isLocalPublicSiteRuntime()}`);

  let origin: string;
  try {
    origin = getPublicAppOriginForEmail();
  } catch (err) {
    console.error('❌', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  console.log(`Resolved public origin for email: ${origin}`);

  const sampleVerify = buildEmailVerificationUrl('sample-token-for-config-check');
  console.log(`Sample verify-email URL: ${sampleVerify}`);

  let failed = 0;
  if (!sampleVerify.includes('/api/auth/verify-email?token=')) {
    console.error('❌ verify-email path is wrong');
    failed += 1;
  }

  if (isLocalPublicSiteOrigin(origin) && !isLocalPublicSiteRuntime()) {
    console.error('❌ local origin on a deployed runtime — emails will not work for real users');
    failed += 1;
  }

  if (!failed) {
    console.log('✅ transactional email URL configuration looks OK');
  }
  process.exit(failed > 0 ? 1 : 0);
}

void main();
