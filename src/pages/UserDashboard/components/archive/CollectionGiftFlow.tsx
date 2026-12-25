import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  ArrowLeft,
  Gift,
  Info,
  Search as SearchIcon,
  Users as UsersIcon,
  X as XIcon,
} from 'lucide-react';

import type { MyArchiveArtist } from '@shared/api/archive';
import { useAuthSessionUser } from '@shared/lib/hooks/useAuthSessionUser';
import { DashboardButton, DashboardEmptyState, DashboardLoadingState } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import {
  resolveArtistGenreClusterColor,
  universeClusterColorToCss,
} from '@/components/view/universe3dClusterColors';

import { useDashboardHoverTooltip } from '@pages/UserDashboard/lib/useDashboardHoverTooltip';

import {
  COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
  CollectionGiftApiError,
  canSelectCollectionGiftRecipient,
  filterCollectionGiftRecipients,
  formatCollectionGiftNickname,
  searchCollectionGiftRecipients,
  sendCollectionCardGift,
  type CollectionGiftRecipient,
} from './lib/collectionGiftRecipientSearch';

const SEARCH_DEBOUNCE_MS = 200;
const GIFT_EMPTY_ICON_SIZE = 72;

export type CollectionGiftFlowCopy = {
  title: string;
  searchSubtitle: string;
  searchPlaceholder: string;
  searchAria: string;
  searchClearAria?: string;
  searchIdleTitle: string;
  searchIdleDescription: string;
  searchNoResultsTitle: string;
  searchNoResultsDescription: string;
  searchErrorTitle: string;
  searchErrorDescription: string;
  searchLoadMore: string;
  continue: string;
  back: string;
  confirmSubtitle: string;
  recipientLabel: string;
  artistLabel: string;
  confirmNote: string;
  send: string;
  sending: string;
  sendError: string;
  sendErrorRecipientSubscription: string;
  sendErrorArtistOwner: string;
  successTitle: string;
  successBody: string;
  backToCollection: string;
  recipientListAria: string;
  recipientHasCardLabel: string;
  recipientHasCardTooltip: string;
};

type GiftStep = 'search' | 'confirm' | 'success';
type SearchPhase = 'idle' | 'loading' | 'results' | 'empty' | 'error';

type Props = {
  artist: MyArchiveArtist;
  lang: 'ru' | 'en';
  copy: CollectionGiftFlowCopy;
  onExit: () => void;
};

function recipientInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

function GiftRecipientAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const src = avatarUrl?.trim() || null;

  return (
    <span className="collection__gift-avatar" aria-hidden>
      {src ? <img src={src} alt="" /> : <span>{recipientInitial(name)}</span>}
    </span>
  );
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function resolveSendErrorMessage(error: unknown, copy: CollectionGiftFlowCopy): string {
  if (error instanceof CollectionGiftApiError) {
    if (error.code === 'GIFT_RECIPIENT_SUBSCRIPTION_REQUIRED') {
      return copy.sendErrorRecipientSubscription;
    }
    if (error.code === 'GIFT_RECIPIENT_IS_ARTIST') {
      return copy.sendErrorArtistOwner;
    }
    if (
      error.code === 'GIFT_RECIPIENT_ALREADY_HAS_CARD' ||
      error.code === 'GIFT_ALREADY_RECEIVED'
    ) {
      return copy.recipientHasCardTooltip;
    }
  }
  return copy.sendError;
}

function GiftRecipientAlreadyHasCardStatus({ label, tooltip }: { label: string; tooltip: string }) {
  const hint = useDashboardHoverTooltip<HTMLSpanElement>({
    tooltipClassName: 'collection__lock-tooltip collection__lock-tooltip--portal',
  });

  return (
    <span className="collection__gift-result-status">
      <span className="collection__gift-result-status-pill">{label}</span>
      <span
        ref={hint.triggerRef}
        className={clsx(
          'collection__gift-result-status-info',
          hint.tooltipOpen && 'collection__gift-result-status-info--open'
        )}
        onMouseEnter={hint.showTooltip}
        onMouseLeave={hint.scheduleHideTooltip}
      >
        <button
          type="button"
          className="collection__gift-result-status-info-btn"
          aria-label={tooltip}
          aria-describedby={hint.tooltipId}
          onFocus={hint.showTooltip}
          onBlur={hint.scheduleHideTooltip}
          onClick={hint.togglePinnedTooltip}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <Info {...dashboardActionIconProps({ size: 14 })} />
        </button>
        {hint.renderTooltipPortal(<p className="collection__lock-tooltip-primary">{tooltip}</p>)}
      </span>
    </span>
  );
}

export function CollectionGiftFlow({ artist, lang, copy, onExit }: Props) {
  const currentUserId = useAuthSessionUser()?.id ?? null;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchRequestIdRef = useRef(0);
  const [step, setStep] = useState<GiftStep>('search');
  const [query, setQuery] = useState('');
  const [selectedRecipient, setSelectedRecipient] = useState<CollectionGiftRecipient | null>(null);
  const [results, setResults] = useState<CollectionGiftRecipient[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [searchPhase, setSearchPhase] = useState<SearchPhase>('idle');
  const [loadingMore, setLoadingMore] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const genreLabel = artist.genreLabel[lang] || artist.genreLabel.en;
  const genreDotCssColor = useMemo(
    () =>
      universeClusterColorToCss(resolveArtistGenreClusterColor({ genreCode: artist.genreCode })),
    [artist.genreCode]
  );
  const searchSubtitle = copy.searchSubtitle.replace('{artist}', artist.name);
  const searchClearLabel =
    copy.searchClearAria ?? (lang === 'en' ? 'Clear search' : 'Очистить поиск');
  const hasSearchQuery = query.trim().length > 0;
  const selectedNickname = selectedRecipient
    ? formatCollectionGiftNickname(selectedRecipient.nickname)
    : '';
  const successBody = selectedRecipient
    ? copy.successBody
        .replace('{artist}', artist.name)
        .replace('{name}', selectedRecipient.name)
        .replace('{nickname}', selectedNickname)
    : '';

  useEffect(() => {
    if (step !== 'search') return;
    searchInputRef.current?.focus();
  }, [step]);

  useEffect(() => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      searchRequestIdRef.current += 1;
      setResults([]);
      setNextCursor(null);
      setSearchPhase('idle');
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      const requestId = searchRequestIdRef.current + 1;
      searchRequestIdRef.current = requestId;
      setSearchPhase('loading');

      void searchCollectionGiftRecipients({
        query: trimmedQuery,
        artistUserId: artist.artistUserId,
        excludeUserId: currentUserId,
        cursor: null,
        limit: COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
      })
        .then((page) => {
          if (searchRequestIdRef.current !== requestId) return;
          const nextResults = filterCollectionGiftRecipients(page.items, {
            query: trimmedQuery,
            excludeUserId: currentUserId,
          });
          setResults(nextResults);
          setNextCursor(page.nextCursor);
          setSearchPhase(nextResults.length > 0 ? 'results' : 'empty');
        })
        .catch(() => {
          if (searchRequestIdRef.current !== requestId) return;
          setResults([]);
          setNextCursor(null);
          setSearchPhase('error');
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [artist.artistUserId, currentUserId, query]);

  const handleSearchBack = () => {
    onExit();
  };

  const handleClearSearch = () => {
    setQuery('');
    setSelectedRecipient(null);
    searchInputRef.current?.focus();
  };

  const handleConfirmBack = () => {
    setSendError(null);
    setStep('search');
  };

  const handleContinue = () => {
    if (!selectedRecipient || !canSelectCollectionGiftRecipient(selectedRecipient)) return;
    setIdempotencyKey(createIdempotencyKey());
    setSendError(null);
    setStep('confirm');
  };

  const handleLoadMore = () => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery || !nextCursor || loadingMore) return;

    const requestId = searchRequestIdRef.current;
    setLoadingMore(true);
    void searchCollectionGiftRecipients({
      query: trimmedQuery,
      artistUserId: artist.artistUserId,
      excludeUserId: currentUserId,
      cursor: nextCursor,
      limit: COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
    })
      .then((page) => {
        if (searchRequestIdRef.current !== requestId) return;
        const nextResults = filterCollectionGiftRecipients(page.items, {
          query: trimmedQuery,
          excludeUserId: currentUserId,
        });
        setResults((current) => {
          const seen = new Set(current.map((item) => item.userId));
          return [...current, ...nextResults.filter((item) => !seen.has(item.userId))];
        });
        setNextCursor(page.nextCursor);
      })
      .catch(() => {
        if (searchRequestIdRef.current !== requestId) return;
        setSearchPhase('error');
      })
      .finally(() => {
        if (searchRequestIdRef.current !== requestId) return;
        setLoadingMore(false);
      });
  };

  const handleSend = () => {
    if (!selectedRecipient || sending || !canSelectCollectionGiftRecipient(selectedRecipient)) {
      return;
    }
    const key = idempotencyKey ?? createIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(key);

    setSending(true);
    setSendError(null);
    void sendCollectionCardGift({
      recipientUserId: selectedRecipient.userId,
      artistUserId: artist.artistUserId,
      idempotencyKey: key,
    })
      .then(() => {
        setStep('success');
      })
      .catch((error: unknown) => {
        setSendError(resolveSendErrorMessage(error, copy));
      })
      .finally(() => {
        setSending(false);
      });
  };

  if (step === 'success' && selectedRecipient) {
    return (
      <div className="collection__gift">
        <DashboardEmptyState
          variant="tab"
          className="collection__gift-success"
          icon={<Gift {...dashboardActionIconProps({ size: GIFT_EMPTY_ICON_SIZE })} />}
          title={copy.successTitle}
          description={successBody}
          descriptionMultiline
          primaryAction={{
            label: copy.backToCollection,
            onClick: onExit,
            variant: 'primary',
          }}
        />
      </div>
    );
  }

  if (step === 'confirm' && selectedRecipient) {
    return (
      <div className="collection__gift">
        <header className="collection__gift-header">
          <DashboardButton variant="icon" aria-label={copy.back} onClick={handleConfirmBack}>
            <ArrowLeft {...dashboardActionIconProps()} />
          </DashboardButton>
          <div className="collection__gift-heading">
            <h3 className="collection__gift-title">{copy.title}</h3>
            <p className="collection__gift-subtitle">{copy.confirmSubtitle}</p>
          </div>
        </header>

        <div className="collection__gift-summary">
          <div className="collection__gift-summary-card">
            <GiftRecipientAvatar
              name={selectedRecipient.name}
              avatarUrl={selectedRecipient.avatarUrl}
            />
            <div className="collection__gift-summary-copy">
              <p className="collection__gift-summary-kicker">{copy.recipientLabel}</p>
              <p className="collection__gift-summary-name">{selectedRecipient.name}</p>
              {selectedNickname ? (
                <p className="collection__gift-summary-meta">{selectedNickname}</p>
              ) : null}
            </div>
          </div>

          <div className="collection__gift-summary-card">
            <span className="collection__gift-artist-cover" aria-hidden>
              {artist.cover?.trim() ? (
                <img src={artist.cover} alt="" />
              ) : (
                <span>{recipientInitial(artist.name)}</span>
              )}
            </span>
            <div className="collection__gift-summary-copy">
              <p className="collection__gift-summary-kicker">{copy.artistLabel}</p>
              <p className="collection__gift-summary-name">{artist.name}</p>
              {genreLabel ? (
                <p className="collection__gift-summary-meta">
                  <span
                    className="collection__gift-genre-dot"
                    style={{ background: genreDotCssColor }}
                  />
                  {genreLabel}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <p className="collection__gift-note">
          <Info {...dashboardActionIconProps({ size: 16 })} />
          <span>{copy.confirmNote}</span>
        </p>

        {sendError ? <p className="collection__gift-error">{sendError}</p> : null}

        <footer className="collection__gift-footer">
          <DashboardButton variant="outline" onClick={handleConfirmBack} disabled={sending}>
            {copy.back}
          </DashboardButton>
          <DashboardButton variant="primary" onClick={handleSend} disabled={sending}>
            {sending ? copy.sending : copy.send}
          </DashboardButton>
        </footer>
      </div>
    );
  }

  return (
    <div className="collection__gift">
      <header className="collection__gift-header">
        <DashboardButton
          variant="icon"
          aria-label={copy.backToCollection}
          onClick={handleSearchBack}
        >
          <ArrowLeft {...dashboardActionIconProps()} />
        </DashboardButton>
        <div className="collection__gift-heading">
          <h3 className="collection__gift-title">{copy.title}</h3>
          <p className="collection__gift-subtitle">{searchSubtitle}</p>
        </div>
      </header>

      <div className="collection__gift-search" role="search">
        <SearchIcon
          {...dashboardActionIconProps({
            size: 18,
            className: 'collection__gift-search-icon',
          })}
        />
        <input
          ref={searchInputRef}
          className="dashboard-form-input collection__gift-search-input"
          type="search"
          value={query}
          placeholder={copy.searchPlaceholder}
          aria-label={copy.searchAria}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
        />
        {hasSearchQuery ? (
          <button
            type="button"
            className="collection__gift-search-clear"
            aria-label={searchClearLabel}
            onClick={handleClearSearch}
          >
            <XIcon {...dashboardActionIconProps({ size: 14 })} />
          </button>
        ) : null}
      </div>

      <div className="collection__gift-body">
        {searchPhase === 'idle' ? (
          <DashboardEmptyState
            variant="tab"
            className="collection__gift-empty"
            icon={<UsersIcon {...dashboardActionIconProps({ size: GIFT_EMPTY_ICON_SIZE })} />}
            title={copy.searchIdleTitle}
            description={copy.searchIdleDescription}
            descriptionMultiline
          />
        ) : null}

        {searchPhase === 'loading' ? (
          <DashboardLoadingState className="collection__gift-loading" />
        ) : null}

        {searchPhase === 'empty' ? (
          <DashboardEmptyState
            variant="tab"
            className="collection__gift-empty"
            icon={<UsersIcon {...dashboardActionIconProps({ size: GIFT_EMPTY_ICON_SIZE })} />}
            title={copy.searchNoResultsTitle}
            description={copy.searchNoResultsDescription}
            descriptionMultiline
          />
        ) : null}

        {searchPhase === 'error' ? (
          <DashboardEmptyState
            variant="tab"
            className="collection__gift-empty"
            icon={<UsersIcon {...dashboardActionIconProps({ size: GIFT_EMPTY_ICON_SIZE })} />}
            title={copy.searchErrorTitle}
            description={copy.searchErrorDescription}
            descriptionMultiline
          />
        ) : null}

        {searchPhase === 'results' ? (
          <>
            <ul
              className="collection__gift-results"
              role="radiogroup"
              aria-label={copy.recipientListAria}
            >
              {results.map((recipient) => {
                const nickname = formatCollectionGiftNickname(recipient.nickname);
                const selectable = canSelectCollectionGiftRecipient(recipient);
                const selected = selectable && selectedRecipient?.userId === recipient.userId;
                const inputId = `collection-gift-recipient-${recipient.userId}`;

                return (
                  <li key={recipient.userId}>
                    {selectable ? (
                      <label
                        className={clsx(
                          'collection__gift-result',
                          selected && 'collection__gift-result--selected'
                        )}
                        htmlFor={inputId}
                      >
                        <GiftRecipientAvatar
                          name={recipient.name}
                          avatarUrl={recipient.avatarUrl}
                        />
                        <span className="collection__gift-result-copy">
                          <span className="collection__gift-result-name">{recipient.name}</span>
                          {nickname ? (
                            <span className="collection__gift-result-nick">{nickname}</span>
                          ) : null}
                        </span>
                        <input
                          id={inputId}
                          className="collection__gift-result-radio"
                          type="radio"
                          name="collection-gift-recipient"
                          checked={selected}
                          onChange={() => setSelectedRecipient(recipient)}
                        />
                      </label>
                    ) : (
                      <div
                        className="collection__gift-result collection__gift-result--unavailable"
                        aria-disabled="true"
                      >
                        <GiftRecipientAvatar
                          name={recipient.name}
                          avatarUrl={recipient.avatarUrl}
                        />
                        <span className="collection__gift-result-copy">
                          <span className="collection__gift-result-name">{recipient.name}</span>
                          {nickname ? (
                            <span className="collection__gift-result-nick">{nickname}</span>
                          ) : null}
                        </span>
                        <GiftRecipientAlreadyHasCardStatus
                          label={copy.recipientHasCardLabel}
                          tooltip={copy.recipientHasCardTooltip}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {nextCursor ? (
              <div className="collection__gift-load-more">
                <DashboardButton variant="outline" onClick={handleLoadMore} disabled={loadingMore}>
                  {copy.searchLoadMore}
                </DashboardButton>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <footer className="collection__gift-footer">
        <DashboardButton variant="outline" onClick={handleSearchBack}>
          {copy.back}
        </DashboardButton>
        <DashboardButton
          variant="primary"
          disabled={!selectedRecipient || !canSelectCollectionGiftRecipient(selectedRecipient)}
          onClick={handleContinue}
        >
          {copy.continue}
        </DashboardButton>
      </footer>
    </div>
  );
}
