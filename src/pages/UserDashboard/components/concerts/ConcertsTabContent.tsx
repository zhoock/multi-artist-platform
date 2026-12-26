import React, { type KeyboardEvent } from 'react';
import clsx from 'clsx';
import {
  CalendarDays as CalendarDaysIcon,
  Pencil as PencilIcon,
  Trash2 as Trash2Icon,
} from 'lucide-react';

import type { Concert } from '@entities/concert';
import {
  formatConcertShortDate,
  formatConcertTime,
  formatConcertWeekday,
  isConcertVisibleOnPublicCatalog,
} from '@entities/concert';
import { StatusBadge } from '@shared/ui/statusBadge';
import type { IInterface } from '@models';
import { EmailVerificationOnboarding } from '@shared/lib/emailVerification';
import type { SupportedLang } from '@shared/model/lang';
import { DashboardButton, DashboardCard, DashboardLoadingState } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import { ConcertsEmptyState } from './ConcertsEmptyState';

type ConcertsTabContentProps = {
  emailVerified: boolean;
  concertsStatus: string;
  concertsError: string | null | undefined;
  concerts: Concert[];
  ui: IInterface | null;
  lang: SupportedLang;
  onCreateConcert: () => void;
  onEditConcert: (concert: Concert) => void;
  onDeleteConcert: (concert: Concert) => void;
};

export function ConcertsTabContent({
  emailVerified,
  concertsStatus,
  concertsError,
  concerts,
  ui,
  lang,
  onCreateConcert,
  onEditConcert,
  onDeleteConcert,
}: ConcertsTabContentProps) {
  const d = ui?.dashboard;
  const locale = lang;

  if (!emailVerified) {
    return <EmailVerificationOnboarding context="concerts" />;
  }

  if (concertsStatus === 'loading' || (concertsStatus === 'idle' && concerts.length === 0)) {
    return (
      <div className="user-dashboard__section">
        <DashboardLoadingState className="user-dashboard__tab-loading" />
      </div>
    );
  }

  if (concertsError) {
    return (
      <div className="user-dashboard__section">
        <div className="user-dashboard__error">
          {d?.errorLoadingConcerts ?? 'Error loading concerts'}: {concertsError}
        </div>
      </div>
    );
  }

  if (concerts.length === 0) {
    return <ConcertsEmptyState ui={ui} onCreateConcert={onCreateConcert} />;
  }

  const editLabel = d?.editConcert ?? 'Edit concert';
  const hiddenFromPublicLabel =
    d?.concertHiddenFromPublicBadge ??
    (lang === 'en' ? 'Not on artist page' : 'Не на странице артиста');

  return (
    <div className="user-dashboard__section">
      <div className="user-dashboard__albums-list">
        {concerts.map((concert) => {
          const rowId = concert.id || concert.concertId;
          const openEditor = () => onEditConcert(concert);

          const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openEditor();
            }
          };

          const scheduleLine = `${formatConcertShortDate(concert.startsAt, locale)} ${formatConcertWeekday(concert.startsAt, locale)} · ${formatConcertTime(concert.startsAt, locale)}`;
          const hiddenFromPublic = !isConcertVisibleOnPublicCatalog(concert.startsAt);

          return (
            <DashboardCard
              key={rowId}
              interactive
              className={clsx('user-dashboard__album-card', 'dashboard-concert-row')}
            >
              <div
                id={`dashboard-concert-row-${rowId}`}
                className={clsx('user-dashboard__album-header', 'user-dashboard__album-item')}
                onClick={openEditor}
                onKeyDown={handleRowKeyDown}
                role="button"
                tabIndex={0}
                aria-label={`${concert.city}, ${concert.venue}`}
              >
                <div
                  className="user-dashboard__album-thumbnail user-dashboard__album-thumbnail--concert"
                  aria-hidden
                >
                  <CalendarDaysIcon {...dashboardActionIconProps({ size: 28 })} />
                </div>

                <div className="user-dashboard__album-info">
                  <div className="user-dashboard__album-title-row">
                    <div className="user-dashboard__album-title">{concert.city}</div>
                    {hiddenFromPublic ? (
                      <StatusBadge variant="draft">{hiddenFromPublicLabel}</StatusBadge>
                    ) : null}
                  </div>
                  <div className="user-dashboard__album-date">{concert.venue}</div>
                  <div className="user-dashboard__album-date">{scheduleLine}</div>
                </div>

                {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stop row open; controls inside are native buttons */}
                <div
                  className="user-dashboard__album-item-actions"
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <div className="user-dashboard__expanded-track-actions">
                    <DashboardButton
                      type="button"
                      variant="icon"
                      aria-label={editLabel}
                      onClick={openEditor}
                    >
                      <PencilIcon {...dashboardActionIconProps()} />
                    </DashboardButton>
                    <DashboardButton
                      type="button"
                      variant="icon"
                      destructive
                      aria-label={d?.deleteConcert ?? 'Delete concert'}
                      onClick={() => onDeleteConcert(concert)}
                    >
                      <Trash2Icon {...dashboardActionIconProps()} />
                    </DashboardButton>
                  </div>
                </div>
              </div>
            </DashboardCard>
          );
        })}
      </div>

      <div className="user-dashboard__albums-upload-divider" aria-hidden />

      <div className="user-dashboard__upload-action">
        <DashboardButton type="button" variant="primary" onClick={onCreateConcert}>
          {d?.createConcert ?? 'Create concert'}
        </DashboardButton>
      </div>
    </div>
  );
}
