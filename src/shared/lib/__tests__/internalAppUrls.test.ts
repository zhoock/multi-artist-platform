jest.mock('../publicSiteOrigin', () => ({
  buildPublicSiteUrl: (path: string) =>
    `https://example.com${path.startsWith('/') ? path : `/${path}`}`,
}));

import {
  buildAlbumPaymentStatusReturnUrl,
  buildAuthPath,
  buildInternalAppSiteUrl,
  buildPaymentReturnSiteUrl,
  buildSubscriptionPaymentStatusReturnUrl,
  buildSubscriptionPaymentStatusUrl,
} from '../internalAppUrls';

describe('internalAppUrls', () => {
  test('buildInternalAppSiteUrl uses public site origin', () => {
    expect(buildInternalAppSiteUrl('/pay/status')).toBe('https://example.com/pay/status');
  });

  test('payment return URLs stay on the current browser origin', () => {
    const origin = window.location.origin;
    expect(buildAlbumPaymentStatusReturnUrl('/ru/albums/demo?artist=band')).toBe(
      `${origin}/pay/status?returnTo=%2Fru%2Falbums%2Fdemo%3Fartist%3Dband`
    );
    expect(buildSubscriptionPaymentStatusReturnUrl('/ru/articles/post?artist=band')).toBe(
      `${origin}/pay/subscription-success?returnTo=%2Fru%2Farticles%2Fpost%3Fartist%3Dband`
    );
    expect(
      buildSubscriptionPaymentStatusUrl({
        subscriptionPaymentId: 'sub-1',
        returnTo: '/dashboard',
      })
    ).toBe(`${origin}/pay/subscription-success?subscriptionPaymentId=sub-1&returnTo=%2Fdashboard`);
    expect(buildPaymentReturnSiteUrl('/pay/status')).toBe(`${origin}/pay/status`);
  });

  test('buildAuthPath never adds locale prefix', () => {
    const params = new URLSearchParams({ mode: 'login', returnTo: '/ru/albums/x?artist=y' });
    expect(buildAuthPath(params)).toBe('/auth?mode=login&returnTo=%2Fru%2Falbums%2Fx%3Fartist%3Dy');
  });
});
