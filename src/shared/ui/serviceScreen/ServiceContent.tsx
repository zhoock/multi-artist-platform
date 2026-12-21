import type { ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { noindexRobotsMetaElement } from '@shared/lib/seo/noindexRobotsMeta';
import { DashboardButton } from '@shared/ui/dashboard';
import './ServiceContent.scss';

export type ServiceContentAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
};

export type ServiceContentSecondaryAction = {
  prefix?: string;
  label: string;
  onClick: () => void;
};

export type ServiceContentProps = {
  titleId: string;
  pageTitle: string;
  /** When false, document title is left to a parent Helmet (e.g. artist page SEO). */
  includePageTitle?: boolean;
  /** When false, leaves robots meta to a parent Helmet (public artist surfaces). */
  includeNoindex?: boolean;
  title: ReactNode;
  description: ReactNode;
  action?: ServiceContentAction;
  secondaryAction?: ServiceContentSecondaryAction;
  extraContent?: ReactNode;
};

export function ServiceContent({
  titleId,
  pageTitle,
  includePageTitle = true,
  includeNoindex = true,
  title,
  description,
  action,
  secondaryAction,
  extraContent,
}: ServiceContentProps) {
  const hasHelmetMeta = includePageTitle || includeNoindex;

  return (
    <div className="service-content">
      {hasHelmetMeta ? (
        <Helmet>
          {includePageTitle ? <title>{pageTitle}</title> : null}
          {includeNoindex ? noindexRobotsMetaElement : null}
        </Helmet>
      ) : null}

      <h1 id={titleId} className="service-content__title">
        {title}
      </h1>

      <div className="service-content__description">{description}</div>

      {extraContent ? <div className="service-content__extra">{extraContent}</div> : null}

      {action ? (
        <DashboardButton
          type="button"
          variant="primary"
          className="service-content__button"
          onClick={action.onClick}
          disabled={action.disabled}
          loading={action.loading}
        >
          {action.label}
        </DashboardButton>
      ) : null}

      {secondaryAction ? (
        <p className="service-content__secondary">
          {secondaryAction.prefix}
          <button
            type="button"
            className="service-content__secondary-link"
            onClick={secondaryAction.onClick}
          >
            {secondaryAction.label}
          </button>
        </p>
      ) : null}
    </div>
  );
}
