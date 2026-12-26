import {
  LOCAL_DEV_FRONTEND_ORIGIN,
  assertTransactionalEmailUrl,
  buildEmailVerificationUrl,
  buildPublicAlbumEmailUrl,
  buildPublicAppPath,
  buildPublicAppRedirectPath,
  getPublicAppOrigin,
  isLocalBackendOrigin,
  normalizeOrigin,
} from '../public-app-url';

describe('public-app-url', () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.PUBLIC_APP_URL;
    delete process.env.NETLIFY_SITE_URL;
    delete process.env.URL;
    delete process.env.DEPLOY_PRIME_URL;
  });

  afterAll(() => {
    process.env = env;
  });

  it('maps local Netlify backend URL to frontend dev origin', () => {
    process.env.NETLIFY_DEV = 'true';
    process.env.URL = 'http://localhost:8888';
    expect(getPublicAppOrigin()).toBe(LOCAL_DEV_FRONTEND_ORIGIN);
  });

  it('prefers PUBLIC_APP_URL over local backend URL in local dev', () => {
    process.env.NETLIFY_DEV = 'true';
    process.env.PUBLIC_APP_URL = 'http://localhost:8080';
    process.env.URL = 'http://localhost:8888';
    expect(getPublicAppOrigin()).toBe('http://localhost:8080');
  });

  it('ignores localhost PUBLIC_APP_URL on production runtime', () => {
    process.env.CONTEXT = 'production';
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_APP_URL = 'http://localhost:8080';
    process.env.URL = 'https://multi-artist-platform.netlify.app';
    expect(getPublicAppOrigin()).toBe('https://multi-artist-platform.netlify.app');
    expect(buildEmailVerificationUrl('abc123')).toBe(
      'https://multi-artist-platform.netlify.app/api/auth/verify-email?token=abc123'
    );
  });

  it('refuses verification links when only localhost origins are configured on deploy', () => {
    process.env.CONTEXT = 'production';
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_APP_URL = 'http://localhost:8080';
    process.env.NETLIFY_SITE_URL = 'http://127.0.0.1:8080';
    expect(() => getPublicAppOrigin()).toThrow(/Cannot resolve public site origin/);
    expect(() => buildEmailVerificationUrl('abc123')).toThrow(/Cannot resolve public site origin/);
  });

  it('assertTransactionalEmailUrl blocks localhost on deployed runtimes', () => {
    process.env.CONTEXT = 'production';
    process.env.NODE_ENV = 'production';
    expect(() =>
      assertTransactionalEmailUrl('http://localhost:8080/api/auth/verify-email?token=x')
    ).toThrow(/Refusing to build transactional email links/);
  });

  it('buildPublicAppRedirectPath matches email origin on production', () => {
    process.env.CONTEXT = 'production';
    process.env.NODE_ENV = 'production';
    process.env.URL = 'https://multi-artist-platform.netlify.app';
    expect(buildPublicAppRedirectPath('/email-verified')).toBe(
      'https://multi-artist-platform.netlify.app/email-verified'
    );
  });

  it('uses NETLIFY_SITE_URL when it is a public production URL', () => {
    process.env.NETLIFY_SITE_URL = 'https://multi-artist-platform.netlify.app';
    process.env.URL = 'http://localhost:8888';
    expect(getPublicAppOrigin()).toBe('https://multi-artist-platform.netlify.app');
  });

  it('builds verify-email links on the public app origin', () => {
    process.env.NETLIFY_DEV = 'true';
    process.env.URL = 'http://localhost:8888';
    expect(buildEmailVerificationUrl('abc123')).toBe(
      'http://localhost:8080/api/auth/verify-email?token=abc123'
    );
  });

  it('builds post-verify redirect paths on the public app origin', () => {
    process.env.NETLIFY_DEV = 'true';
    process.env.URL = 'http://localhost:8888';
    expect(buildPublicAppPath('/email-verified')).toBe('http://localhost:8080/email-verified');
    expect(buildPublicAppPath('email-verification-expired?reason=expired')).toBe(
      'http://localhost:8080/email-verification-expired?reason=expired'
    );
  });

  it('detects local backend origins', () => {
    expect(isLocalBackendOrigin('http://localhost:8888')).toBe(true);
    expect(isLocalBackendOrigin('http://127.0.0.1:8888')).toBe(true);
    expect(isLocalBackendOrigin('http://localhost:8080')).toBe(false);
    expect(isLocalBackendOrigin('https://smolyanoechuchelko.ru')).toBe(false);
  });

  it('normalizes trailing slashes', () => {
    expect(normalizeOrigin('https://example.com/')).toBe('https://example.com');
  });

  it('builds localized public album URLs for purchase emails', () => {
    process.env.URL = 'https://multi-artist-platform.netlify.app';

    expect(
      buildPublicAlbumEmailUrl({
        albumLang: 'ru',
        albumSlug: 'rubber-soul',
        artistPublicSlug: 'the-beatles',
      })
    ).toBe('https://multi-artist-platform.netlify.app/ru/albums/rubber-soul?artist=the-beatles');

    expect(
      buildPublicAlbumEmailUrl({
        albumLang: 'en',
        albumSlug: 'rubber-soul',
        artistPublicSlug: 'the-beatles',
      })
    ).toBe('https://multi-artist-platform.netlify.app/en/albums/rubber-soul?artist=the-beatles');
  });

  it('defaults unknown album lang to ru for email album links', () => {
    process.env.URL = 'https://example.com';
    expect(
      buildPublicAlbumEmailUrl({
        albumLang: 'de',
        albumSlug: 'sample',
      })
    ).toBe('https://example.com/ru/albums/sample');
  });
});
