import { checkYooKassaSecretMatchesRuntime } from '../yookassa-runtime-credentials';

describe('checkYooKassaSecretMatchesRuntime', () => {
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

  it('rejects live keys in local runtime', () => {
    process.env.NETLIFY_DEV = 'true';
    expect(checkYooKassaSecretMatchesRuntime('live_secret').ok).toBe(false);
    expect(checkYooKassaSecretMatchesRuntime('test_secret').ok).toBe(true);
  });

  it('rejects test keys in production runtime', () => {
    process.env.CONTEXT = 'production';
    process.env.NODE_ENV = 'production';
    expect(checkYooKassaSecretMatchesRuntime('test_secret').ok).toBe(false);
    expect(checkYooKassaSecretMatchesRuntime('live_secret').ok).toBe(true);
  });
});
