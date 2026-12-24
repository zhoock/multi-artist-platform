import { isLocalBillingRuntime, isProductionPaymentRuntime } from '../local-billing-runtime';

describe('local-billing-runtime', () => {
  const envKeys = ['CONTEXT', 'NODE_ENV', 'NETLIFY_DEV'] as const;
  const original: Partial<Record<(typeof envKeys)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of envKeys) {
      original[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });

  it('treats Netlify Dev as local billing runtime', () => {
    process.env.NETLIFY_DEV = 'true';
    process.env.NODE_ENV = 'development';
    expect(isLocalBillingRuntime()).toBe(true);
    expect(isProductionPaymentRuntime()).toBe(false);
  });

  it('treats CONTEXT=production as production payment runtime', () => {
    process.env.CONTEXT = 'production';
    process.env.NETLIFY_DEV = 'true';
    expect(isLocalBillingRuntime()).toBe(false);
    expect(isProductionPaymentRuntime()).toBe(true);
  });
});
