import type { MyArchiveArtist } from '@shared/api/archive';

import { CollectionArtistCard, type CollectionArtistCardProps } from './CollectionArtistCard';

const EXCHANGE_FLOW_MENU_COPY: CollectionArtistCardProps['menuCopy'] = {
  gift: '',
  exchange: '',
  remove: '',
  moreActions: '',
  giftBadge: 'Gift',
  giftBadgeInfoTooltip:
    'A gifted artist does not use a collection slot and does not need to be activated.',
};

export type CollectionExchangeArtistCardProps = {
  artist: MyArchiveArtist;
  lang: 'ru' | 'en';
  exchangeCardPick?: boolean;
  exchangeCardPreview?: boolean;
  exchangeCardPreviewCompact?: boolean;
  exchangeCardPreviewOpenArtistPageInNewTab?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
};

export function CollectionExchangeArtistCard({
  artist,
  lang,
  exchangeCardPick = false,
  exchangeCardPreview = false,
  exchangeCardPreviewCompact = false,
  exchangeCardPreviewOpenArtistPageInNewTab = false,
  isSelected = false,
  onToggleSelect,
}: CollectionExchangeArtistCardProps) {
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
      menuOpen={false}
      onMenuOpenChange={() => undefined}
      exchangeCardPick={exchangeCardPick}
      exchangeCardPreview={exchangeCardPreview}
      exchangeCardPreviewCompact={exchangeCardPreviewCompact}
      exchangeCardPreviewOpenArtistPageInNewTab={exchangeCardPreviewOpenArtistPageInNewTab}
    />
  );
}
