import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  Info,
  Search as SearchIcon,
  UserRound,
  X as XIcon,
} from 'lucide-react';

import type { MyArchiveArtist } from '@shared/api/archive';
import { DashboardButton, DashboardEmptyState, DashboardLoadingState } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import { CollectionArtistCard, type CollectionArtistCardProps } from './CollectionArtistCard';
import { CollectionExchangeThumb } from './CollectionExchangeCard';
import {
  GiftRecipientAlreadyHasCardStatus,
  GiftRecipientAvatar,
} from './CollectionRecipientSearch';
import {
  canSelectCollectionGiftRecipient,
  COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
  filterCollectionGiftRecipients,
  formatCollectionGiftNickname,
} from './lib/collectionGiftRecipientSearch';
import {
  CollectionExchangeApiError,
  createExchangeIdempotencyKey,
  findMatchingPendingOutgoingOffer,
  formatExchangeValidFor,
  listCollectionExchangeRecipientCards,
  listCollectionExchanges,
  searchCollectionExchangeRecipients,
  sendCollectionCardExchange,
  exchangeCardToMyArchiveArtist,
  type CollectionExchangeCard,
  type CollectionExchangeRecipient,
} from './lib/collectionCardExchanges';

const SEARCH_DEBOUNCE_MS = 200;

const EXCHANGE_FLOW_MENU_COPY: CollectionArtistCardProps['menuCopy'] = {
  gift: '',
  exchange: '',
  remove: '',
  moreActions: '',
  giftBadge: 'Gift',
};

type ExchangeFlowArtistCardProps = {
  artist: MyArchiveArtist;
  lang: 'ru' | 'en';
  exchangeCardPick?: boolean;
  exchangeCardPreview?: boolean;
  exchangeCardPreviewCompact?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
};

function ExchangeFlowArtistCard({
  artist,
  lang,
  exchangeCardPick = false,
  exchangeCardPreview = false,
  exchangeCardPreviewCompact = false,
  isSelected = false,
  onToggleSelect,
}: ExchangeFlowArtistCardProps) {
  return (
    <CollectionArtistCard
      artist={artist}
      lang={lang}
      hasPremiumAccess
      autorenewCollectionHold={false}
      removeLabel=""
      removeSubscriptionTooltip=""
      removeLockedPeriodHint=""
      menuCopy={EXCHANGE_FLOW_MENU_COPY}
      actionBusy={false}
      isSelectMode={false}
      isBulkSelectable={false}
      isSelected={isSelected}
      onToggleSelect={onToggleSelect}
      onRemoveRequest={() => undefined}
      activateDisabled
      reactivateLabel=""
      reactivateHint=""
      menuOpen={false}
      onMenuOpenChange={() => undefined}
      exchangeCardPick={exchangeCardPick}
      exchangeCardPreview={exchangeCardPreview}
      exchangeCardPreviewCompact={exchangeCardPreviewCompact}
    />
  );
}

export type CollectionExchangeFlowCopy = {
  title: string;
  back: string;
  next: string;
  send: string;
  sending: string;
  backToCollection: string;
  offeredCaption: string;
  recipientTitle: string;
  recipientSubtitle: string;
  searchPlaceholder: string;
  searchAria: string;
  searchClearAria: string;
  searchNoResultsTitle: string;
  searchNoResultsDescription: string;
  searchErrorTitle: string;
  searchErrorDescription: string;
  searchLoadMore: string;
  recipientListAria: string;
  premium: string;
  alreadyHasCard: string;
  alreadyHasCardTooltip: string;
  pickCardTitle: string;
  pickCardSubtitle: string;
  youGive: string;
  recipientLabel: string;
  cardsEmptyTitle: string;
  cardsEmptyDescription: string;
  cardsErrorTitle: string;
  cardsErrorDescription: string;
  confirmTitle: string;
  confirmSubtitle: string;
  youReceive: string;
  validForDays: string;
  validUntil: string;
  irreversible: string;
  sendError: string;
  sendErrorSubscription: string;
  sendErrorAlreadyOffered: string;
  sendErrorAlreadyHasCard: string;
  sendErrorGift: string;
  sendErrorRequestedCardMissing: string;
  sendErrorOfferedCardMissing: string;
  sendErrorBusy: string;
  sendErrorUnavailable: string;
  successTitle: string;
  successBody: string;
};

type Step = 'recipient' | 'card' | 'confirm' | 'success';
type SearchPhase = 'idle' | 'loading' | 'results' | 'empty' | 'error';

type Props = {
  artist: MyArchiveArtist;
  lang: 'ru' | 'en';
  copy: CollectionExchangeFlowCopy;
  onExit: () => void;
  onSent: () => void;
};

function recipientInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

function offeredCardFromArtist(artist: MyArchiveArtist): CollectionExchangeCard {
  return {
    artistUserId: artist.artistUserId,
    slug: artist.slug,
    name: artist.name,
    genreCode: artist.genreCode,
    genreLabel: artist.genreLabel,
    cover: artist.cover,
    lockedUntil: artist.lockedUntil,
  };
}

function resolveSendError(error: unknown, copy: CollectionExchangeFlowCopy): string {
  if (error instanceof CollectionExchangeApiError) {
    if (
      error.code === 'EXCHANGE_SUBSCRIPTION_REQUIRED' ||
      error.code === 'EXCHANGE_SENDER_SUBSCRIPTION_REQUIRED'
    ) {
      return copy.sendErrorSubscription;
    }
    if (error.code === 'EXCHANGE_CARD_ALREADY_OFFERED') return copy.sendErrorAlreadyOffered;
    if (
      error.code === 'EXCHANGE_RECIPIENT_ALREADY_HAS_CARD' ||
      error.code === 'EXCHANGE_SENDER_ALREADY_HAS_CARD'
    ) {
      return copy.sendErrorAlreadyHasCard;
    }
    if (error.code === 'EXCHANGE_CARD_NOT_TRANSFERABLE') return copy.sendErrorGift;
    if (error.code === 'EXCHANGE_REQUESTED_CARD_MISSING') return copy.sendErrorRequestedCardMissing;
    if (error.code === 'EXCHANGE_OFFERED_CARD_MISSING') return copy.sendErrorOfferedCardMissing;
    if (error.code === 'COLLECTION_CARD_OPERATION_BUSY') return copy.sendErrorBusy;
    if (error.code === 'EXCHANGE_UNAVAILABLE') return copy.sendErrorUnavailable;
  }
  return copy.sendError;
}

async function tryRecoverExistingOutgoingOffer(params: {
  offeredArtistUserId: string;
  requestedArtistUserId: string;
  recipientUserId: string;
}): Promise<boolean> {
  try {
    const list = await listCollectionExchanges();
    const existing = findMatchingPendingOutgoingOffer(list, params);
    return existing !== null;
  } catch {
    return false;
  }
}

export function CollectionExchangeFlow({ artist, lang, copy, onExit, onSent }: Props) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchRequestIdRef = useRef(0);
  const [step, setStep] = useState<Step>('recipient');
  const [query, setQuery] = useState('');
  const [selectedRecipient, setSelectedRecipient] = useState<CollectionExchangeRecipient | null>(
    null
  );
  const [results, setResults] = useState<CollectionExchangeRecipient[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [searchPhase, setSearchPhase] = useState<SearchPhase>('idle');
  const [loadingMore, setLoadingMore] = useState(false);
  const [cards, setCards] = useState<CollectionExchangeCard[]>([]);
  const [cardsPhase, setCardsPhase] = useState<'idle' | 'loading' | 'ready' | 'empty' | 'error'>(
    'idle'
  );
  const [selectedCard, setSelectedCard] = useState<CollectionExchangeCard | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const offered = offeredCardFromArtist(artist);
  const recipientDisplayName = selectedRecipient?.name?.trim()
    ? selectedRecipient.name.trim()
    : selectedRecipient
      ? formatCollectionGiftNickname(selectedRecipient.nickname) || ''
      : '';

  useEffect(() => {
    if (step !== 'recipient') return;
    searchInputRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (step !== 'recipient') return undefined;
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
      void searchCollectionExchangeRecipients({
        query: trimmedQuery,
        artistUserId: artist.artistUserId,
        cursor: null,
        limit: COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
      })
        .then((page) => {
          if (searchRequestIdRef.current !== requestId) return;
          const nextResults = filterCollectionGiftRecipients(page.items, { query: trimmedQuery });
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
  }, [artist.artistUserId, query, step]);

  useEffect(() => {
    if (step !== 'card' || !selectedRecipient) return undefined;
    let cancelled = false;
    setCardsPhase('loading');
    void listCollectionExchangeRecipientCards(selectedRecipient.userId, artist.artistUserId)
      .then((next) => {
        if (cancelled) return;
        setCards(next);
        setCardsPhase(next.length > 0 ? 'ready' : 'empty');
        setSelectedCard((current) =>
          current && next.some((card) => card.artistUserId === current.artistUserId)
            ? current
            : null
        );
      })
      .catch(() => {
        if (cancelled) return;
        setCards([]);
        setCardsPhase('error');
      });
    return () => {
      cancelled = true;
    };
  }, [artist.artistUserId, selectedRecipient, step]);

  const loadMore = () => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery || !nextCursor || loadingMore) return;
    const requestId = searchRequestIdRef.current;
    setLoadingMore(true);
    void searchCollectionExchangeRecipients({
      query: trimmedQuery,
      artistUserId: artist.artistUserId,
      cursor: nextCursor,
      limit: COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
    })
      .then((page) => {
        if (searchRequestIdRef.current !== requestId) return;
        const nextResults = filterCollectionGiftRecipients(page.items, { query: trimmedQuery });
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
        if (searchRequestIdRef.current === requestId) setLoadingMore(false);
      });
  };

  const handleSend = () => {
    if (!selectedRecipient || !selectedCard || sending) return;
    if (!canSelectCollectionGiftRecipient(selectedRecipient)) return;
    const key = idempotencyKey ?? createExchangeIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(key);
    setSending(true);
    setSendError(null);
    void sendCollectionCardExchange({
      recipientUserId: selectedRecipient.userId,
      offeredArtistUserId: artist.artistUserId,
      requestedArtistUserId: selectedCard.artistUserId,
      idempotencyKey: key,
    })
      .then(() => {
        onSent();
        setStep('success');
      })
      .catch((error: unknown) => {
        void (async () => {
          if (selectedRecipient && selectedCard) {
            const recovered = await tryRecoverExistingOutgoingOffer({
              offeredArtistUserId: artist.artistUserId,
              requestedArtistUserId: selectedCard.artistUserId,
              recipientUserId: selectedRecipient.userId,
            });
            if (recovered) {
              onSent();
              setStep('success');
              return;
            }
          }
          setSendError(resolveSendError(error, copy));
        })();
      })
      .finally(() => setSending(false));
  };

  const goBack = () => {
    setSendError(null);
    if (step === 'confirm') setStep('card');
    else if (step === 'card') setStep('recipient');
    else onExit();
  };

  if (step === 'success' && selectedRecipient && selectedCard) {
    return (
      <div className="collection__gift">
        <DashboardEmptyState
          variant="tab"
          className="collection__gift-success"
          icon={<ArrowLeftRight {...dashboardActionIconProps({ size: 72 })} />}
          title={copy.successTitle}
          description={copy.successBody
            .replace('{offered}', artist.name)
            .replace('{requested}', selectedCard.name)
            .replace('{name}', recipientDisplayName)}
          descriptionMultiline
          primaryAction={{ label: copy.backToCollection, onClick: onExit, variant: 'primary' }}
        />
      </div>
    );
  }

  const validity = formatExchangeValidFor(
    new Date(Date.now() + 7 * 86_400_000).toISOString(),
    lang,
    {
      validForDays: copy.validForDays,
      validUntil: copy.validUntil,
    }
  );

  return (
    <div
      className={clsx(
        'collection__gift',
        'collection__exchange',
        step === 'card' && 'collection__exchange--has-pick-footer'
      )}
    >
      <header className="collection__gift-header">
        <DashboardButton variant="icon" aria-label={copy.backToCollection} onClick={goBack}>
          <ArrowLeft {...dashboardActionIconProps()} />
        </DashboardButton>
        <div className="collection__gift-heading">
          <h3 className="collection__gift-title">{copy.title}</h3>
        </div>
      </header>

      {step === 'recipient' ? (
        <>
          <div className="collection__exchange-offer-preview">
            <ExchangeFlowArtistCard artist={artist} lang={lang} exchangeCardPreviewCompact />
            <span>
              <span className="collection__exchange-offer-kicker">{copy.offeredCaption}</span>
              <span className="collection__exchange-offer-name">{artist.name}</span>
            </span>
          </div>
          <div className="collection__exchange-recipient-search">
            <div className="collection__gift-heading">
              <h4 className="collection__exchange-section-title">{copy.recipientTitle}</h4>
            </div>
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
              {query.trim() ? (
                <button
                  type="button"
                  className="collection__gift-search-clear"
                  aria-label={copy.searchClearAria}
                  onClick={() => {
                    setQuery('');
                    setSelectedRecipient(null);
                    searchInputRef.current?.focus();
                  }}
                >
                  <XIcon {...dashboardActionIconProps({ size: 14 })} />
                </button>
              ) : null}
            </div>
          </div>
          <div className="collection__gift-body">
            {searchPhase === 'loading' ? (
              <DashboardLoadingState className="collection__gift-loading" />
            ) : null}
            {searchPhase === 'empty' ? (
              <DashboardEmptyState
                variant="tab"
                className="collection__gift-empty"
                icon={<UserRound {...dashboardActionIconProps({ size: 72 })} />}
                title={copy.searchNoResultsTitle}
                description={copy.searchNoResultsDescription}
                descriptionMultiline
              />
            ) : null}
            {searchPhase === 'error' ? (
              <DashboardEmptyState
                variant="tab"
                className="collection__gift-empty"
                icon={<UserRound {...dashboardActionIconProps({ size: 72 })} />}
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
                    const nicknameLabel = formatCollectionGiftNickname(recipient.nickname);
                    const selectable = canSelectCollectionGiftRecipient(recipient);
                    const selected = selectable && selectedRecipient?.userId === recipient.userId;
                    const inputId = `collection-exchange-recipient-${recipient.userId}`;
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
                              {nicknameLabel ? (
                                <span className="collection__gift-result-nick">
                                  {nicknameLabel}
                                </span>
                              ) : null}
                            </span>
                            <input
                              id={inputId}
                              className="collection__gift-result-radio"
                              type="radio"
                              name="collection-exchange-recipient"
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
                              {nicknameLabel ? (
                                <span className="collection__gift-result-nick">
                                  {nicknameLabel}
                                </span>
                              ) : null}
                            </span>
                            <GiftRecipientAlreadyHasCardStatus
                              label={copy.alreadyHasCard}
                              tooltip={copy.alreadyHasCardTooltip}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {nextCursor ? (
                  <div className="collection__gift-load-more">
                    <DashboardButton variant="outline" onClick={loadMore} disabled={loadingMore}>
                      {copy.searchLoadMore}
                    </DashboardButton>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </>
      ) : null}

      {step === 'card' && selectedRecipient ? (
        <>
          <div className="collection__exchange-summary">
            <div className="collection__exchange-summary-track">
              <div className="collection__exchange-summary-offered">
                <p className="collection__exchange-offer-kicker">{copy.youGive}</p>
                <div className="collection__exchange-summary-card-slot">
                  <div className="collection__gallery">
                    <ExchangeFlowArtistCard artist={artist} lang={lang} exchangeCardPreview />
                  </div>
                </div>
              </div>
              <span className="collection__exchange-summary-arrows" aria-hidden>
                <ArrowLeftRight {...dashboardActionIconProps()} />
              </span>
              <div className="collection__exchange-summary-recipient">
                <span className="collection__exchange-summary-recipient-avatar" aria-hidden>
                  {selectedRecipient.avatarUrl ? (
                    <img src={selectedRecipient.avatarUrl} alt="" />
                  ) : (
                    <span className="collection__exchange-summary-recipient-initial">
                      {recipientInitial(selectedRecipient.name)}
                    </span>
                  )}
                </span>
                <span className="collection__gift-result-name">{recipientDisplayName}</span>
              </div>
            </div>
          </div>
          <div className="collection__gift-heading">
            <h4 className="collection__exchange-section-title">{copy.pickCardTitle}</h4>
            <p className="collection__gift-subtitle">
              {copy.pickCardSubtitle.replace('{name}', recipientDisplayName)}
            </p>
          </div>
          <div className="collection__gift-body">
            {cardsPhase === 'loading' ? (
              <DashboardLoadingState className="collection__gift-loading" />
            ) : null}
            {cardsPhase === 'empty' ? (
              <DashboardEmptyState
                variant="tab"
                className="collection__gift-empty"
                title={copy.cardsEmptyTitle}
                description={copy.cardsEmptyDescription}
                descriptionMultiline
              />
            ) : null}
            {cardsPhase === 'error' ? (
              <DashboardEmptyState
                variant="tab"
                className="collection__gift-empty"
                title={copy.cardsErrorTitle}
                description={copy.cardsErrorDescription}
                descriptionMultiline
              />
            ) : null}
            {cardsPhase === 'ready' ? (
              <div
                className="collection__exchange-card-grid collection__exchange-card-grid--pick"
                role="listbox"
                aria-label={copy.pickCardTitle}
              >
                {cards.map((card) => {
                  const cardArtist = exchangeCardToMyArchiveArtist(card);
                  const selected = selectedCard?.artistUserId === card.artistUserId;
                  return (
                    <ExchangeFlowArtistCard
                      key={card.artistUserId}
                      artist={cardArtist}
                      lang={lang}
                      exchangeCardPick
                      isSelected={selected}
                      onToggleSelect={() => setSelectedCard(card)}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {step === 'confirm' && selectedRecipient && selectedCard ? (
        <>
          <div className="collection__gift-heading">
            <h4 className="collection__exchange-section-title">{copy.confirmTitle}</h4>
            <p className="collection__gift-subtitle">
              {copy.confirmSubtitle.replace('{name}', recipientDisplayName)}
            </p>
          </div>
          <div className="collection__exchange-confirm-cards">
            <CollectionExchangeThumb card={offered} lang={lang} caption={copy.youGive} />
            <span className="collection__exchange-confirm-arrows" aria-hidden>
              <ArrowLeftRight {...dashboardActionIconProps()} />
            </span>
            <CollectionExchangeThumb card={selectedCard} lang={lang} caption={copy.youReceive} />
          </div>
          <div className="collection__exchange-confirm-notes">
            <p>
              <Calendar {...dashboardActionIconProps({ size: 16 })} />
              <span>{validity}</span>
            </p>
            <p>
              <UserRound {...dashboardActionIconProps({ size: 16 })} />
              <span>
                {copy.recipientLabel} {recipientDisplayName}
              </span>
            </p>
            <p>
              <Info {...dashboardActionIconProps({ size: 16 })} />
              <span>{copy.irreversible}</span>
            </p>
          </div>
          {sendError ? <p className="collection__gift-error">{sendError}</p> : null}
        </>
      ) : null}

      <footer className="collection__gift-footer dashboard-modal-footer">
        <DashboardButton variant="outline" onClick={goBack} disabled={sending}>
          {copy.back}
        </DashboardButton>
        {step === 'recipient' ? (
          <DashboardButton
            variant="primary"
            disabled={!selectedRecipient || !canSelectCollectionGiftRecipient(selectedRecipient)}
            onClick={() => setStep('card')}
          >
            {copy.next}
          </DashboardButton>
        ) : null}
        {step === 'card' ? (
          <DashboardButton
            variant="primary"
            disabled={!selectedCard || cardsPhase !== 'ready'}
            onClick={() => setStep('confirm')}
          >
            {copy.next}
          </DashboardButton>
        ) : null}
        {step === 'confirm' ? (
          <DashboardButton
            variant="primary"
            loading={sending}
            disabled={sending}
            onClick={handleSend}
          >
            {sending ? copy.sending : copy.send}
          </DashboardButton>
        ) : null}
      </footer>
    </div>
  );
}
