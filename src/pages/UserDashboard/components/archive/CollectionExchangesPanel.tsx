import { useState } from 'react';
import clsx from 'clsx';
import { ArrowLeft, ArrowLeftRight, Calendar, CheckCircle2 } from 'lucide-react';

import { DashboardButton, DashboardEmptyState, DashboardLoadingState } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import { CollectionExchangeThumb } from './CollectionExchangeCard';
import {
  CollectionExchangeApiError,
  formatExchangeCalendarDate,
  formatExchangeValidFor,
  respondToCollectionExchange,
  type CollectionExchangeOffer,
  type CollectionExchangesList,
} from './lib/collectionCardExchanges';

export type CollectionExchangesPanelCopy = {
  title: string;
  backToCollection: string;
  incoming: string;
  outgoing: string;
  history: string;
  offerTitle: string;
  fromUser: string;
  toUser: string;
  accept: string;
  decline: string;
  view: string;
  completed: string;
  declined: string;
  expired: string;
  pending: string;
  validForDays: string;
  validUntil: string;
  emptyIncomingTitle: string;
  emptyIncomingDescription: string;
  emptyOutgoingTitle: string;
  emptyOutgoingDescription: string;
  emptyHistoryTitle: string;
  emptyHistoryDescription: string;
  loadErrorTitle: string;
  loadErrorDescription: string;
  actionError: string;
  expiredError: string;
};

type Tab = 'incoming' | 'outgoing';

type Props = {
  lang: 'ru' | 'en';
  copy: CollectionExchangesPanelCopy;
  data: CollectionExchangesList | null;
  loading: boolean;
  error: boolean;
  onExit: () => void;
  onChanged: () => void;
};

function statusLabel(offer: CollectionExchangeOffer, copy: CollectionExchangesPanelCopy): string {
  if (offer.status === 'accepted') return copy.completed;
  if (offer.status === 'declined') return copy.declined;
  if (offer.status === 'expired') return copy.expired;
  return copy.pending;
}

function OfferRow({
  offer,
  lang,
  copy,
  showActions,
  onOpen,
  onAccept,
  onDecline,
  busy,
}: {
  offer: CollectionExchangeOffer;
  lang: 'ru' | 'en';
  copy: CollectionExchangesPanelCopy;
  showActions: boolean;
  onOpen: () => void;
  onAccept?: () => void;
  onDecline?: () => void;
  busy: boolean;
}) {
  const validity = formatExchangeValidFor(offer.expiresAt, lang, {
    validForDays: copy.validForDays,
    validUntil: copy.validUntil,
  });
  const fromLabel =
    offer.direction === 'incoming'
      ? copy.fromUser.replace('{name}', offer.counterparty.nickname || offer.counterparty.name)
      : copy.toUser.replace('{name}', offer.counterparty.nickname || offer.counterparty.name);

  return (
    <article className="collection__exchange-offer">
      <button type="button" className="collection__exchange-offer-main" onClick={onOpen}>
        <span className="collection__exchange-offer-dot" aria-hidden />
        <CollectionExchangeThumb card={offer.offeredCard} lang={lang} />
        <ArrowLeftRight {...dashboardActionIconProps({ size: 16 })} />
        <CollectionExchangeThumb card={offer.requestedCard} lang={lang} />
        <span className="collection__exchange-offer-copy">
          <span className="collection__exchange-section-title">{copy.offerTitle}</span>
          <span className="collection__gift-subtitle">{fromLabel}</span>
          <span className="collection__gift-subtitle">
            <Calendar {...dashboardActionIconProps({ size: 14 })} /> {validity}
          </span>
        </span>
      </button>
      {showActions ? (
        <div className="collection__exchange-offer-actions">
          <DashboardButton variant="primary" disabled={busy} onClick={onAccept}>
            {copy.accept}
          </DashboardButton>
          <DashboardButton variant="outline" disabled={busy} onClick={onDecline}>
            {copy.decline}
          </DashboardButton>
        </div>
      ) : (
        <div className="collection__exchange-offer-actions">
          <span className="collection__gift-subtitle">{statusLabel(offer, copy)}</span>
          <DashboardButton variant="outline" onClick={onOpen}>
            {copy.view}
          </DashboardButton>
        </div>
      )}
    </article>
  );
}

export function CollectionExchangesPanel({
  lang,
  copy,
  data,
  loading,
  error,
  onExit,
  onChanged,
}: Props) {
  const [tab, setTab] = useState<Tab>('incoming');
  const [openOffer, setOpenOffer] = useState<CollectionExchangeOffer | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const respond = (offer: CollectionExchangeOffer, action: 'accept' | 'decline') => {
    if (busyId) return;
    setBusyId(offer.id);
    setActionError(null);
    void respondToCollectionExchange({ exchangeId: offer.id, action })
      .then(() => {
        setOpenOffer(null);
        onChanged();
      })
      .catch((err: unknown) => {
        if (err instanceof CollectionExchangeApiError && err.code === 'EXCHANGE_EXPIRED') {
          setActionError(copy.expiredError);
          onChanged();
          return;
        }
        setActionError(copy.actionError);
      })
      .finally(() => setBusyId(null));
  };

  if (openOffer) {
    const incomingPending = openOffer.direction === 'incoming' && openOffer.status === 'pending';
    return (
      <div className="collection__gift collection__exchange">
        <header className="collection__gift-header">
          <DashboardButton
            variant="icon"
            aria-label={copy.backToCollection}
            onClick={() => {
              setActionError(null);
              setOpenOffer(null);
            }}
          >
            <ArrowLeft {...dashboardActionIconProps()} />
          </DashboardButton>
          <div className="collection__gift-heading">
            <h3 className="collection__gift-title">{copy.offerTitle}</h3>
            <p className="collection__gift-subtitle">
              {openOffer.direction === 'incoming'
                ? copy.fromUser.replace(
                    '{name}',
                    openOffer.counterparty.nickname || openOffer.counterparty.name
                  )
                : copy.toUser.replace(
                    '{name}',
                    openOffer.counterparty.nickname || openOffer.counterparty.name
                  )}
            </p>
          </div>
        </header>
        <div className="collection__exchange-confirm-cards">
          <CollectionExchangeThumb card={openOffer.offeredCard} lang={lang} caption={undefined} />
          <span className="collection__exchange-confirm-arrows" aria-hidden>
            <ArrowLeftRight {...dashboardActionIconProps()} />
          </span>
          <CollectionExchangeThumb card={openOffer.requestedCard} lang={lang} />
        </div>
        <p className="collection__gift-subtitle">
          {openOffer.status === 'pending'
            ? formatExchangeValidFor(openOffer.expiresAt, lang, {
                validForDays: copy.validForDays,
                validUntil: copy.validUntil,
              })
            : `${statusLabel(openOffer, copy)}${
                openOffer.respondedAt
                  ? ` ${formatExchangeCalendarDate(openOffer.respondedAt, lang)}`
                  : ''
              }`}
        </p>
        {actionError ? <p className="collection__gift-error">{actionError}</p> : null}
        {incomingPending ? (
          <footer className="collection__gift-footer dashboard-modal-footer">
            <DashboardButton
              variant="outline"
              disabled={Boolean(busyId)}
              onClick={() => respond(openOffer, 'decline')}
            >
              {copy.decline}
            </DashboardButton>
            <DashboardButton
              variant="primary"
              loading={busyId === openOffer.id}
              disabled={Boolean(busyId)}
              onClick={() => respond(openOffer, 'accept')}
            >
              {copy.accept}
            </DashboardButton>
          </footer>
        ) : null}
      </div>
    );
  }

  const list = tab === 'incoming' ? (data?.incoming ?? []) : (data?.outgoing ?? []);
  const emptyTitle = tab === 'incoming' ? copy.emptyIncomingTitle : copy.emptyOutgoingTitle;
  const emptyDescription =
    tab === 'incoming' ? copy.emptyIncomingDescription : copy.emptyOutgoingDescription;

  return (
    <div className="collection__gift collection__exchange">
      <header className="collection__gift-header">
        <DashboardButton variant="icon" aria-label={copy.backToCollection} onClick={onExit}>
          <ArrowLeft {...dashboardActionIconProps()} />
        </DashboardButton>
        <div className="collection__gift-heading">
          <h3 className="collection__gift-title">{copy.title}</h3>
        </div>
      </header>

      <div className="collection__exchange-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'incoming'}
          className={clsx('collection__exchange-tab', tab === 'incoming' && 'is-active')}
          onClick={() => setTab('incoming')}
        >
          {copy.incoming}
          {data && data.incomingCount > 0 ? (
            <span className="collection__exchanges-entry-count">{data.incomingCount}</span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'outgoing'}
          className={clsx('collection__exchange-tab', tab === 'outgoing' && 'is-active')}
          onClick={() => setTab('outgoing')}
        >
          {copy.outgoing}
          {data && data.outgoing.length > 0 ? (
            <span className="collection__exchange-tab-count">{data.outgoing.length}</span>
          ) : null}
        </button>
      </div>

      {loading ? <DashboardLoadingState className="collection__gift-loading" /> : null}
      {error ? (
        <DashboardEmptyState
          variant="tab"
          className="collection__gift-empty"
          title={copy.loadErrorTitle}
          description={copy.loadErrorDescription}
          descriptionMultiline
        />
      ) : null}

      {!loading && !error ? (
        <>
          {list.length === 0 ? (
            <DashboardEmptyState
              variant="tab"
              className="collection__gift-empty"
              icon={<ArrowLeftRight {...dashboardActionIconProps({ size: 72 })} />}
              title={emptyTitle}
              description={emptyDescription}
              descriptionMultiline
            />
          ) : (
            <div className="collection__exchange-offer-list">
              {list.map((offer) => (
                <OfferRow
                  key={offer.id}
                  offer={offer}
                  lang={lang}
                  copy={copy}
                  showActions={tab === 'incoming'}
                  busy={Boolean(busyId)}
                  onOpen={() => setOpenOffer(offer)}
                  onAccept={() => respond(offer, 'accept')}
                  onDecline={() => respond(offer, 'decline')}
                />
              ))}
            </div>
          )}

          <h4 className="collection__exchange-section-title">{copy.history}</h4>
          {(data?.history.length ?? 0) === 0 ? (
            <DashboardEmptyState
              variant="card"
              className="collection__gift-empty"
              title={copy.emptyHistoryTitle}
              description={copy.emptyHistoryDescription}
              descriptionMultiline
            />
          ) : (
            <div className="collection__exchange-offer-list">
              {data?.history.map((offer) => (
                <article key={offer.id} className="collection__exchange-offer">
                  <button
                    type="button"
                    className="collection__exchange-offer-main"
                    onClick={() => setOpenOffer(offer)}
                  >
                    <CollectionExchangeThumb card={offer.offeredCard} lang={lang} />
                    <ArrowLeftRight {...dashboardActionIconProps({ size: 16 })} />
                    <CollectionExchangeThumb card={offer.requestedCard} lang={lang} />
                    <span className="collection__exchange-offer-copy">
                      <span className="collection__exchange-section-title">
                        {offer.status === 'accepted' ? (
                          <>
                            <CheckCircle2 {...dashboardActionIconProps({ size: 16 })} />{' '}
                            {copy.completed}
                          </>
                        ) : (
                          statusLabel(offer, copy)
                        )}
                      </span>
                      <span className="collection__gift-subtitle">
                        {formatExchangeCalendarDate(offer.respondedAt || offer.expiresAt, lang)}
                      </span>
                    </span>
                  </button>
                  <DashboardButton variant="outline" onClick={() => setOpenOffer(offer)}>
                    {copy.view}
                  </DashboardButton>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {actionError ? <p className="collection__gift-error">{actionError}</p> : null}
    </div>
  );
}
