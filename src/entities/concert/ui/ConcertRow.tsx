import { Ticket } from 'lucide-react';

import { useLang } from '@app/providers/lang';
import type { LocaleKey } from '@entities/article/lib/formatDate';
import { DashboardButton } from '@shared/ui/dashboard';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';

import type { Concert } from '../model/types';
import {
  formatConcertShortDate,
  formatConcertTime,
  formatConcertWeekday,
} from '../lib/formatConcertDateTime';
import { normalizeConcertTicketsUrl } from '../lib/normalizeConcertTicketsUrl';

import './concerts.scss';

type ConcertRowProps = {
  concert: Concert;
};

export function ConcertRow({ concert }: ConcertRowProps) {
  const { lang } = useLang();
  const locale = lang as LocaleKey;
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const ticketsLabel = ui?.buttons?.tickets ?? (lang === 'en' ? 'Tickets' : 'Билеты');
  const doorsLabel = ui?.titles?.concertDoors ?? (lang === 'en' ? 'Doors' : 'Двери');
  const startTime = formatConcertTime(concert.startsAt, locale);
  const doorsTime = formatConcertTime(concert.doorsAt, locale);
  const ticketsHref = normalizeConcertTicketsUrl(concert.ticketsUrl);

  if (!ticketsHref) {
    return null;
  }

  return (
    <div className="concert-row">
      <div className="concert-row__date">
        <span className="concert-row__date-primary">
          {formatConcertShortDate(concert.startsAt, locale)}
        </span>
        <span className="concert-row__date-sep" aria-hidden>
          ·
        </span>
        <span className="concert-row__date-weekday">
          {formatConcertWeekday(concert.startsAt, locale)}
        </span>
      </div>
      <div className="concert-row__place">
        <span className="concert-row__city">{concert.city}</span>
        <span className="concert-row__venue">{concert.venue}</span>
      </div>
      <div className="concert-row__schedule">
        <span className="concert-row__start-time">{startTime}</span>
        {doorsTime ? (
          <span className="concert-row__doors">
            {doorsLabel} {doorsTime}
          </span>
        ) : null}
      </div>
      <div className="concert-row__action">
        <DashboardButton
          as="a"
          variant="outline"
          href={ticketsHref}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Ticket size={16} strokeWidth={2} aria-hidden />
          {ticketsLabel}
        </DashboardButton>
      </div>
    </div>
  );
}
