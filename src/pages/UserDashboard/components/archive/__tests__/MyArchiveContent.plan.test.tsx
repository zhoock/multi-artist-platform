/**
 * UI tests for plan display and contextual plan actions in MyArchiveContent.
 */

import React from 'react';
import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { screen, waitFor, fireEvent, within } from '@testing-library/react';

import { renderWithProviders } from '@shared/lib/test-utils';
import { ToastProvider } from '@shared/lib/toast/ToastProvider';
import { PremiumSubscriptionProvider } from '@features/premiumSubscription';
import { resetToastStoreForTests } from '@shared/lib/toast/toastStore';
import { removeArtistFromArchiveApi, activateArchiveArtistsApi } from '@shared/api/archive';
import { EMPTY_BILLING_SNAPSHOT, type BillingSnapshot } from '@shared/api/billing';
import { PLAN_CATALOG } from '@shared/lib/payment/subscriptionPlans';
import { SUBSCRIPTION_DASHBOARD_PATH } from '@shared/lib/accountType';
import { MyArchiveContent } from '../MyArchiveContent';
import type { SubscriptionCheckoutResult } from '@shared/lib/archiveAccessModal/useSubscriptionCheckout';

const navigateMock = jest.fn();
const getMyArchiveMock = jest.fn<() => Promise<unknown>>();
const removeArtistFromArchiveApiMock = jest.mocked(removeArtistFromArchiveApi);
const activateArchiveArtistsApiMock = jest.mocked(activateArchiveArtistsApi);
const openSupportModalMock = jest.fn();
const startCheckoutMock = jest.fn<(planSlug: string) => Promise<SubscriptionCheckoutResult>>();

jest.mock('@shared/api/archive', () => ({
  getMyArchive: () => getMyArchiveMock(),
  removeArtistFromArchiveApi: jest.fn(),
  activateArchiveArtistsApi: jest.fn(),
  ArchiveApiError: class ArchiveApiError extends Error {},
}));

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

jest.mock('@shared/lib/archiveAccessModal', () => ({
  useArchiveAccessModal: () => ({
    open: openSupportModalMock,
    close: jest.fn(),
    openFromIntentResume: jest.fn(),
    requestAccess: jest.fn(),
    startCheckout: (planSlug: string) => startCheckoutMock(planSlug),
  }),
}));

jest.mock('@shared/lib/subscription/isSubscriptionAutoRenewClientEnabled', () => ({
  isSubscriptionAutoRenewClientEnabled: () => true,
}));

jest.mock('@shared/lib/auth', () => ({
  getToken: () => 'test-token',
  AUTH_SESSION_CHANGED_EVENT: 'auth:session-changed',
}));

function openFirstArtistActionsMenu() {
  fireEvent.click(
    screen.getAllByRole('button', { name: /Artist actions|Действия с карточкой/i })[0]!
  );
}

function artistCardWrap(artistName: string) {
  const wrap = screen.getByText(artistName).closest('.collection__artist-card-wrap');
  if (!wrap) {
    throw new Error(`Artist card not found: ${artistName}`);
  }
  return wrap as HTMLElement;
}

function openArtistActionsMenu(artistName: string) {
  fireEvent.click(
    within(artistCardWrap(artistName)).getByRole('button', {
      name: /Artist actions|Действия с карточкой/i,
    })
  );
}

function inactiveOwnedRemoveButton(artistName: string) {
  return within(artistCardWrap(artistName)).getByRole('button', { name: /^Remove$/i });
}

function clickInactiveOwnedRemove(artistName: string) {
  fireEvent.click(inactiveOwnedRemoveButton(artistName));
}

function reactivateButtonForArtist(artistName: string) {
  const wrap = screen.getByText(artistName).closest('.collection__artist-card-wrap');
  if (!wrap) {
    throw new Error(`Artist card not found: ${artistName}`);
  }
  return within(wrap as HTMLElement).getByRole('button', {
    name: /^Activate$|^Активировать$/i,
  });
}

function clickReactivateArtist(artistName: string) {
  fireEvent.click(reactivateButtonForArtist(artistName));
}

function requestRemoveFromOpenMenu() {
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
}

function confirmRemoveFromCollection() {
  fireEvent.click(screen.getByRole('button', { name: 'Remove from collection' }));
}

function renderMyArchive(ui: React.ReactElement) {
  return renderWithProviders(
    <PremiumSubscriptionProvider>
      <ToastProvider>{ui}</ToastProvider>
    </PremiumSubscriptionProvider>
  );
}

function inactiveArtist(id: string, name: string) {
  return {
    id,
    artistUserId: id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    genreCode: 'rock',
    genreLabel: { en: 'Rock', ru: 'Рок' },
    cover: null,
    addedAt: '2026-01-01',
    isActive: false,
    isLocked: false,
    lockedUntil: null,
  };
}

function activeArtist(
  id: string,
  name: string,
  options: { isLocked?: boolean; lockedUntil?: string | null } = {}
) {
  return {
    ...inactiveArtist(id, name),
    isActive: true,
    isLocked: options.isLocked ?? false,
    lockedUntil: options.lockedUntil ?? null,
  };
}

function billingActive(overrides: Partial<BillingSnapshot> = {}): BillingSnapshot {
  return {
    ...EMPTY_BILLING_SNAPSHOT,
    status: 'active',
    plan: 'explorer',
    slotsLimit: 1,
    expiresAt: '2026-08-03T12:00:00.000Z',
    nextChargeAt: '2026-08-03T12:00:00.000Z',
    autoRenewEnabled: true,
    hasPremiumAccess: true,
    hasSavedPaymentMethod: true,
    paymentMethodTitle: 'Visa •••• 4242',
    ...overrides,
  };
}

function billingNone(): BillingSnapshot {
  return { ...EMPTY_BILLING_SNAPSHOT };
}

function billingExpired(overrides: Partial<BillingSnapshot> = {}): BillingSnapshot {
  return {
    ...EMPTY_BILLING_SNAPSHOT,
    status: 'expired',
    plan: 'explorer',
    slotsLimit: 1,
    expiresAt: '2026-06-01T12:00:00.000Z',
    hasPremiumAccess: false,
    autoRenewEnabled: false,
    ...overrides,
  };
}

function archivePayload(overrides: Record<string, unknown> = {}) {
  return {
    isPremium: true,
    slotsUsed: 1,
    slotsLimit: 1,
    inactiveCount: 0,
    subscriptionExpiresAt: '2026-08-03T12:00:00.000Z',
    billing: billingActive(),
    artists: [],
    ...overrides,
  };
}

describe('MyArchiveContent collection', () => {
  beforeEach(() => {
    getMyArchiveMock.mockReset();
    removeArtistFromArchiveApiMock.mockReset();
    activateArchiveArtistsApiMock.mockReset();
    openSupportModalMock.mockReset();
    navigateMock.mockReset();
    startCheckoutMock.mockReset();
    startCheckoutMock.mockResolvedValue({ ok: true, redirected: 'payment' });
    resetToastStoreForTests();
  });

  test('shows expired banner with choose plan action and no billing cards', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        isPremium: false,
        slotsUsed: 1,
        slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        billing: billingExpired({
          plan: 'archivist',
          slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
        }),
        artists: [activeArtist('a1', 'Beatles')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText(/Support ended|Поддержка завершена/i)).toBeTruthy();
    });

    expect(
      screen.getByText(
        /Artists will remain in your collection|Артисты останутся в вашей коллекции/i
      )
    ).toBeTruthy();
    expect(document.querySelector('.collection-billing__banner--error')).toBeTruthy();
    expect(document.querySelector('.collection-billing__plan-card')).toBeNull();
    expect(
      screen.getByText(
        new RegExp(
          `1 of ${PLAN_CATALOG.explorer.slotsLimit}|1 из ${PLAN_CATALOG.explorer.slotsLimit}`
        )
      )
    ).toBeTruthy();
    expect(screen.getByText('Beatles')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Choose a plan|Выбрать тариф/i }));
    expect(navigateMock).toHaveBeenCalledWith(SUBSCRIPTION_DASHBOARD_PATH);
    expect(openSupportModalMock).not.toHaveBeenCalled();
  });

  test('hides expired banner on empty collection', async () => {
    getMyArchiveMock.mockResolvedValue({
      isPremium: false,
      slotsUsed: 0,
      slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
      inactiveCount: 0,
      subscriptionExpiresAt: null,
      billing: billingExpired({
        plan: 'archivist',
        slotsLimit: PLAN_CATALOG.explorer.slotsLimit,
      }),
      artists: [],
    });

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText(/Your collection is empty|Ваша коллекция пуста/i)).toBeTruthy();
    });

    expect(screen.queryByText(/Support ended|Поддержка завершена/i)).toBeNull();
    expect(document.querySelector('.collection-billing__plan-card')).toBeNull();
    expect(screen.queryByRole('button', { name: /Change$|Сменить$/ })).toBeNull();
  });

  test('shows inactive recovery count when plan changed and inactive artists remain', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 2,
        artists: [inactiveArtist('a1', 'Artist One'), inactiveArtist('a2', 'Artist Two')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('2 inactive artists')).toBeTruthy();
    });

    expect(
      screen.getByText(
        /After your plan changed, artists were deactivated\. Choose which artists you want to activate again\./i
      )
    ).toBeTruthy();
    expect(document.querySelector('.collection-billing__usage-hint')).toBeTruthy();
  });

  test('shows empty collection without billing plan cards', async () => {
    getMyArchiveMock.mockResolvedValue({
      isPremium: false,
      slotsUsed: 0,
      slotsLimit: 3,
      inactiveCount: 0,
      subscriptionExpiresAt: null,
      billing: billingNone(),
      artists: [],
    });

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText(/Your collection is empty|Ваша коллекция пуста/i)).toBeTruthy();
    });

    expect(screen.queryByText(/0 of 3|0 из 3/)).toBeNull();
    expect(document.querySelector('.collection-billing__plan-card')).toBeNull();
    expect(screen.queryByRole('button', { name: /Change$|Сменить$/ })).toBeNull();
  });

  test('shows remove action in artist card menu for active unlocked artist', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        artists: [activeArtist('a1', 'Active Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Active Artist')).toBeTruthy();
    });

    expect(screen.queryByText('Can be removed')).toBeNull();
    expect(screen.queryByText('You can remove this artist at any time.')).toBeNull();
    expect(screen.queryByText(/In Collection since/i)).toBeNull();
    openFirstArtistActionsMenu();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).not.toBeDisabled();
  });

  test('shows lock tooltip on hover for locked active artist without status badges', async () => {
    const lockedUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        subscriptionExpiresAt: lockedUntil,
        billing: billingActive({ expiresAt: lockedUntil }),
        artists: [
          activeArtist('a1', 'Locked Artist', {
            isLocked: true,
            lockedUntil,
          }),
        ],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Locked Artist')).toBeTruthy();
    });

    expect(screen.queryByText(/Locked until/i)).toBeNull();
    expect(document.querySelector('.universe3d-card__surface-icon-btn')).toBeTruthy();

    const lockIcon = screen.getByLabelText(
      'You can remove this artist from your collection only after the paid subscription period ends.'
    );
    fireEvent.mouseEnter(lockIcon);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toMatch(
      /only after the paid subscription period ends|Can be replaced in/i
    );

    openFirstArtistActionsMenu();
    const removeItem = screen.getByRole('menuitem', { name: 'Remove' });
    expect(removeItem).toBeDisabled();
    expect(removeItem).not.toHaveAttribute('title');
    requestRemoveFromOpenMenu();
    expect(screen.queryByRole('button', { name: 'Remove from collection' })).toBeNull();
  });

  test('after lock expiry without support: remove enabled, gift and exchange disabled', async () => {
    const lockedUntil = new Date(Date.now() - 86_400_000).toISOString();
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        billing: billingExpired(),
        artists: [
          activeArtist('a1', 'Expired Lock Artist', {
            isLocked: false,
            lockedUntil,
          }),
        ],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Expired Lock Artist')).toBeTruthy();
    });

    expect(document.querySelectorAll('.universe3d-card__surface-icon-btn').length).toBe(1);
    openFirstArtistActionsMenu();
    expect(screen.getByRole('menuitem', { name: 'Gift card' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Exchange card' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).not.toBeDisabled();
  });

  test('removable active artist opens confirm modal before removal', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        billing: billingActive(),
        artists: [activeArtist('a1', 'Active Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Active Artist')).toBeTruthy();
    });

    openFirstArtistActionsMenu();
    requestRemoveFromOpenMenu();
    expect(screen.getByRole('button', { name: 'Remove from collection' })).toBeTruthy();
    expect(screen.getByText(/Active Artist/)).toBeTruthy();
  });

  test('shows centered reactivate control for inactive artist after plan change', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [inactiveArtist('a1', 'Inactive Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive Artist')).toBeTruthy();
    });

    expect(reactivateButtonForArtist('Inactive Artist')).not.toBeDisabled();
    expect(document.querySelector('.collection__artist-card-wrap--reactivate')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Artist actions|Действия с карточкой/i })
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear collection' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage collection' })).toBeNull();
    expect(screen.getByText('1 inactive artists')).toBeTruthy();
  });

  test('activates inactive artist without entering select mode', async () => {
    const activatedArchive = archivePayload({
      slotsUsed: 1,
      inactiveCount: 0,
      billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
      slotsLimit: 3,
      artists: [activeArtist('a1', 'Inactive Artist')],
    });

    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [inactiveArtist('a1', 'Inactive Artist')],
      })
    );
    activateArchiveArtistsApiMock.mockResolvedValue({
      archive: activatedArchive,
      activatedCount: 1,
    });

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive Artist')).toBeTruthy();
    });

    clickReactivateArtist('Inactive Artist');

    await waitFor(() => {
      expect(activateArchiveArtistsApiMock).toHaveBeenCalledWith(['a1']);
      expect(screen.getByText(/1 of 3|1 из 3/)).toBeTruthy();
    });

    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  test('hides recovery activate control when no slots remain and shows trash remove on inactive card', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 3,
        inactiveCount: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [
          activeArtist('a1', 'Active One'),
          activeArtist('a2', 'Active Two'),
          activeArtist('a3', 'Active Three'),
          inactiveArtist('a4', 'Inactive Artist'),
        ],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive Artist')).toBeTruthy();
    });

    expect(screen.queryByRole('button', { name: /^Activate$|^Активировать$/i })).toBeNull();
    const inactiveWrap = artistCardWrap('Inactive Artist');
    expect(inactiveWrap.className).toMatch(/collection__artist-card-wrap--inactive-owned/);
    expect(
      within(inactiveWrap).queryByRole('button', {
        name: /Artist actions|Действия с карточкой/i,
      })
    ).toBeNull();
    expect(inactiveOwnedRemoveButton('Inactive Artist')).not.toBeDisabled();
  });

  test('inactive owned card shows trash remove and opens existing confirm dialog', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 1,
        inactiveCount: 1,
        billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
        slotsLimit: 1,
        artists: [activeArtist('a1', 'Active'), inactiveArtist('a2', 'Inactive')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive')).toBeTruthy();
    });

    const inactiveWrap = artistCardWrap('Inactive');
    expect(inactiveWrap.className).toMatch(/collection__artist-card-wrap--inactive-owned/);
    expect(
      within(inactiveWrap).queryByRole('button', {
        name: /Artist actions|Действия с карточкой/i,
      })
    ).toBeNull();

    clickInactiveOwnedRemove('Inactive');
    expect(screen.getByRole('button', { name: 'Remove from collection' })).toBeTruthy();
  });

  test('inactive recovery hides card menus and legacy collection controls', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 1,
        artists: [inactiveArtist('a1', 'Inactive Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive Artist')).toBeTruthy();
    });

    expect(screen.queryByText('Support inactive')).toBeNull();
    expect(screen.queryByText('This artist no longer uses an active slot.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear collection' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage collection' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Artist actions|Действия с карточкой/i })
    ).toBeNull();
    expect(
      within(artistCardWrap('Inactive Artist')).queryByRole('button', { name: /^Remove$/i })
    ).toBeNull();
    expect(reactivateButtonForArtist('Inactive Artist')).toBeTruthy();
  });

  test('shows collection empty state without subscription and no artists', async () => {
    getMyArchiveMock.mockResolvedValue({
      isPremium: false,
      slotsUsed: 0,
      slotsLimit: 3,
      inactiveCount: 0,
      subscriptionExpiresAt: null,
      billing: billingNone(),
      artists: [],
    });

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText(/Your collection is empty|Ваша коллекция пуста/i)).toBeTruthy();
    });

    expect(screen.getByRole('button', { name: /Find artists|Найти артистов/i })).toBeTruthy();
    expect(screen.queryByText(/0 of 3|0 из 3/)).toBeNull();
    expect(document.querySelector('.collection-billing__plan-card')).toBeNull();
    expect(screen.queryByRole('button', { name: /Change$|Сменить$/ })).toBeNull();
  });

  test('hides slots indicator on empty collection even when subscription is active', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Your collection is empty')).toBeTruthy();
    });

    expect(screen.queryByText(/0 of 3|0 из 3/)).toBeNull();
    expect(screen.getByRole('button', { name: /Find artists|Найти артистов/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Change$|Сменить$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Exchanges|Обмены/i })).toBeNull();
    expect(document.querySelector('.collection__list-card')).toBeNull();
  });

  test('inactive recovery shows reactivate only for stale lock inactive card without lock copy', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [
          {
            ...inactiveArtist('a1', 'Inactive Artist'),
            lockedUntil: '2026-07-20T12:00:00.000Z',
            isLocked: true,
          },
        ],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive Artist')).toBeTruthy();
    });

    expect(screen.queryByText(/Locked until/i)).toBeNull();
    expect(reactivateButtonForArtist('Inactive Artist')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Artist actions|Действия с карточкой/i })
    ).toBeNull();
  });

  test('does not show inactive toolbar when all artists are active', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [activeArtist('a1', 'Active Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Active Artist')).toBeTruthy();
    });

    expect(screen.queryByRole('button', { name: 'Manage collection' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear collection' })).toBeNull();
  });

  test('inactive recovery shows actions menu on active cards and reactivate on inactive cards', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 1,
        inactiveCount: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [activeArtist('a1', 'Active Artist'), inactiveArtist('a2', 'Inactive Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('1 inactive artists')).toBeTruthy();
    });

    expect(screen.queryByRole('button', { name: 'Manage collection' })).toBeNull();
    expect(document.querySelectorAll('.collection__artist-card-wrap--selectable').length).toBe(0);
    expect(reactivateButtonForArtist('Inactive Artist')).toBeTruthy();
    openArtistActionsMenu('Active Artist');
    expect(screen.getByRole('menuitem', { name: /^Remove$/i })).toBeTruthy();
    expect(
      within(artistCardWrap('Inactive Artist')).queryByRole('button', {
        name: /Artist actions|Действия с карточкой/i,
      })
    ).toBeNull();
  });

  test('reactivates one inactive artist at a time within remaining slots', async () => {
    const afterActivate = archivePayload({
      slotsUsed: 1,
      inactiveCount: 1,
      billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
      slotsLimit: 1,
      artists: [activeArtist('a1', 'Artist One'), inactiveArtist('a2', 'Artist Two')],
    });

    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 2,
        billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
        slotsLimit: 1,
        artists: [inactiveArtist('a1', 'Artist One'), inactiveArtist('a2', 'Artist Two')],
      })
    );
    activateArchiveArtistsApiMock.mockResolvedValue({
      archive: afterActivate,
      activatedCount: 1,
    });

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Artist One')).toBeTruthy();
    });

    clickReactivateArtist('Artist One');

    await waitFor(() => {
      expect(activateArchiveArtistsApiMock).toHaveBeenCalledWith(['a1']);
      expect(screen.queryByRole('button', { name: /^Activate$|^Активировать$/i })).toBeNull();
    });

    const activeWrap = artistCardWrap('Artist One');
    expect(activeWrap.className).not.toMatch(/collection__artist-card-wrap--inactive-owned/);
    openArtistActionsMenu('Artist One');
    expect(screen.getByRole('menuitem', { name: /^Remove$/i })).toBeTruthy();
    expect(inactiveOwnedRemoveButton('Artist Two')).toBeTruthy();
  });

  test('shows overage hint and select toolbar when active artists exceed plan limit (2 of 1)', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 2,
        inactiveCount: 0,
        billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
        slotsLimit: 1,
        artists: [activeArtist('a1', 'Artist One'), activeArtist('a2', 'Artist Two')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(document.querySelector('.collection-billing__usage-overage')).toBeTruthy();
    });

    expect(
      screen.getByText(
        'Your collection has more artists than your current plan allows. Remove extra artists or choose a plan with more slots'
      )
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage collection' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear collection' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Manage collection' }));

    const selectableRows = document.querySelectorAll('.collection__artist-card-wrap--selectable');
    expect(selectableRows.length).toBe(2);
    fireEvent.click(selectableRows[0]!);

    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activate (0)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove from collection' })).not.toBeDisabled();
  });

  test('exits recovery when slots are full and shows menu on active and trash on inactive cards', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 1,
        inactiveCount: 2,
        billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
        slotsLimit: 1,
        artists: [
          activeArtist('a1', 'Active Artist'),
          inactiveArtist('a2', 'Inactive One'),
          inactiveArtist('a3', 'Inactive Two'),
        ],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive One')).toBeTruthy();
    });

    expect(screen.queryByText('2 inactive artists')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Activate$|^Активировать$/i })).toBeNull();
    expect(document.querySelectorAll('.collection__artist-card-wrap--reactivate').length).toBe(0);

    openArtistActionsMenu('Active Artist');
    expect(screen.getByRole('menuitem', { name: /^Remove$/i })).toBeTruthy();

    expect(
      within(artistCardWrap('Inactive One')).queryByRole('button', {
        name: /Artist actions|Действия с карточкой/i,
      })
    ).toBeNull();
    expect(inactiveOwnedRemoveButton('Inactive One')).not.toBeDisabled();
  });

  test('ends recovery after last slot is filled and restores menus', async () => {
    const afterActivate = archivePayload({
      slotsUsed: 1,
      inactiveCount: 2,
      billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
      slotsLimit: 1,
      artists: [
        activeArtist('a1', 'Beatles'),
        inactiveArtist('a2', 'Kristina'),
        inactiveArtist('a3', 'Yaroslav'),
      ],
    });

    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 3,
        billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
        slotsLimit: 1,
        artists: [
          inactiveArtist('a1', 'Beatles'),
          inactiveArtist('a2', 'Kristina'),
          inactiveArtist('a3', 'Yaroslav'),
        ],
      })
    );
    activateArchiveArtistsApiMock.mockResolvedValue({
      archive: afterActivate,
      activatedCount: 1,
    });

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(reactivateButtonForArtist('Beatles')).toBeTruthy();
    });

    clickReactivateArtist('Beatles');

    await waitFor(() => {
      expect(activateArchiveArtistsApiMock).toHaveBeenCalledWith(['a1']);
      expect(screen.queryByText('2 inactive artists')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Activate$|^Активировать$/i })).toBeNull();
    });

    openArtistActionsMenu('Beatles');
    expect(screen.getByRole('menuitem', { name: /^Remove$/i })).toBeTruthy();

    expect(inactiveOwnedRemoveButton('Kristina')).not.toBeDisabled();
    expect(inactiveOwnedRemoveButton('Yaroslav')).not.toBeDisabled();
  });

  test('inactive recovery has no bulk action bar', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [inactiveArtist('a1', 'Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Artist')).toBeTruthy();
    });

    expect(document.querySelector('.collection__action-bar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage collection' })).toBeNull();
  });

  test('renders a single add-artist slot card when collection has free capacity', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 1,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [activeArtist('a1', 'Active Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Active Artist')).toBeTruthy();
    });

    expect(document.querySelectorAll('.collection__artist-slot').length).toBe(1);
    expect(screen.getByRole('button', { name: /Add artist/i })).toBeTruthy();
  });

  test('hides add-artist slot card when collection is at capacity', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 3,
        billing: billingActive({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [
          activeArtist('a1', 'Artist One'),
          activeArtist('a2', 'Artist Two'),
          activeArtist('a3', 'Artist Three'),
        ],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Artist Three')).toBeTruthy();
    });

    expect(document.querySelector('.collection__artist-slot')).toBeNull();
  });

  test('renders collection artist gallery cards', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        artists: [activeArtist('a1', 'Active Artist')],
      })
    );

    const { container } = renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Active Artist')).toBeTruthy();
    });

    expect(container.querySelector('.user-dashboard__section')).toBeTruthy();
    expect(container.querySelector('.user-dashboard__albums-list')).toBeTruthy();
    expect(container.querySelector('.collection-billing__usage-card')).toBeTruthy();
    expect(container.querySelector('.collection-billing__plan-cards')).toBeNull();
    expect(container.querySelector('.collection__list-card')).toBeTruthy();
    expect(container.querySelector('.collection__list-card.dashboard-card')).toBeNull();
    expect(container.querySelector('.collection__gallery')).toBeTruthy();
    expect(container.querySelector('.universe3d-card')).toBeTruthy();
    expect(container.querySelector('.universe3d-card .status-badge')).toBeNull();
    expect(screen.getByRole('button', { name: 'Artist actions' })).toBeTruthy();
  });

  test('overage select mode shows bottom action bar', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 2,
        inactiveCount: 0,
        billing: billingActive({ plan: 'explorer', slotsLimit: 1 }),
        slotsLimit: 1,
        artists: [activeArtist('a1', 'Artist One'), activeArtist('a2', 'Artist Two')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Manage collection' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Manage collection' }));

    expect(screen.getByText('0 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove from collection' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activate (0)' })).toBeDisabled();
  });

  test('shows subscription tooltip on disabled reactivate when support is inactive', async () => {
    getMyArchiveMock.mockResolvedValue(
      archivePayload({
        slotsUsed: 0,
        inactiveCount: 1,
        billing: billingExpired({ plan: 'archivist', slotsLimit: 3 }),
        slotsLimit: 3,
        artists: [inactiveArtist('a1', 'Inactive Artist')],
      })
    );

    renderMyArchive(<MyArchiveContent active />);

    await waitFor(() => {
      expect(screen.getByText('Inactive Artist')).toBeTruthy();
    });

    const activateButton = reactivateButtonForArtist('Inactive Artist');
    expect(activateButton).toBeDisabled();

    const wrap =
      activateButton.closest('.collection__artist-card-reactivate-tooltip-wrap') ??
      activateButton.parentElement;
    fireEvent.mouseEnter(wrap!);

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'Renew your subscription to activate this artist'
      );
    });
  });
});
