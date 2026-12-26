import clsx from 'clsx';
import type { ReactNode } from 'react';

import {
  EmptyState,
  type EmptyStateAction,
  type EmptyStateLayout,
  type EmptyStateTone,
} from '@shared/ui/emptyState';

type DashboardEmptyStateVariant = 'tab' | 'card';

type DashboardEmptyStateProps = {
  variant: DashboardEmptyStateVariant;
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  primaryAction?: EmptyStateAction;
  className?: string;
  descriptionMultiline?: boolean;
  tone?: EmptyStateTone;
};

export function DashboardEmptyState({
  variant,
  icon,
  title,
  description,
  primaryAction,
  className,
  descriptionMultiline = false,
  tone = 'default',
}: DashboardEmptyStateProps) {
  const layout: EmptyStateLayout = variant;

  return (
    <EmptyState
      layout={layout}
      tone={tone}
      icon={icon}
      title={title}
      description={description}
      primaryAction={primaryAction}
      className={clsx(
        className,
        'dashboard-empty-state',
        variant === 'tab' ? 'dashboard-empty-state--tab' : 'dashboard-empty-state--card'
      )}
      descriptionMultiline={descriptionMultiline}
      actionsVariant="dashboard"
    />
  );
}
