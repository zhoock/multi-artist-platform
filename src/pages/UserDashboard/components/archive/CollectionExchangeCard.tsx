import clsx from 'clsx';
import { Check } from 'lucide-react';

import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import type { CollectionExchangeCard } from './lib/collectionCardExchanges';

type ThumbProps = {
  card: CollectionExchangeCard;
  lang: 'ru' | 'en';
  caption?: string;
  selected?: boolean;
  onSelect?: () => void;
};

export function CollectionExchangeThumb({
  card,
  lang,
  caption,
  selected = false,
  onSelect,
}: ThumbProps) {
  const genre = card.genreLabel[lang] || card.genreLabel.en;
  const content = (
    <>
      <span className="collection__exchange-thumb-media">
        {card.cover ? <img src={card.cover} alt="" /> : <span aria-hidden />}
        {selected ? (
          <span className="collection__exchange-thumb-check" aria-hidden>
            <Check {...dashboardActionIconProps({ size: 14 })} />
          </span>
        ) : null}
      </span>
      <span className="collection__exchange-thumb-name">{card.name}</span>
      {caption ? <span className="collection__exchange-thumb-caption">{caption}</span> : null}
      <span className="visually-hidden">{genre}</span>
    </>
  );

  if (!onSelect) {
    return <div className="collection__exchange-thumb">{content}</div>;
  }

  return (
    <button
      type="button"
      className={clsx(
        'collection__exchange-thumb',
        'collection__exchange-thumb--selectable',
        selected && 'collection__exchange-thumb--selected'
      )}
      aria-pressed={selected}
      onClick={onSelect}
    >
      {content}
    </button>
  );
}
