import clsx from 'clsx';
import type { ComponentPropsWithoutRef, ElementType, ReactNode } from 'react';
import { DashboardSaveSpinner } from '@shared/ui/dashboard-save/DashboardSaveSpinner';

export type DashboardButtonVariant = 'primary' | 'outline' | 'icon';

type DashboardButtonProps<T extends ElementType = 'button'> = {
  as?: T;
  variant: DashboardButtonVariant;
  children: ReactNode;
  className?: string;
  loading?: boolean;
  destructive?: boolean;
  /** Full-width inside narrow cards (pricing tier, role picker); default is content width. */
  fullWidth?: boolean;
} & Omit<
  ComponentPropsWithoutRef<T>,
  'as' | 'children' | 'className' | 'variant' | 'loading' | 'destructive' | 'fullWidth'
>;

export function DashboardButton<T extends ElementType = 'button'>({
  as,
  variant,
  children,
  className,
  loading = false,
  destructive = false,
  fullWidth = false,
  ...rest
}: DashboardButtonProps<T>) {
  const Component = (as ?? 'button') as ElementType;
  const isButton = Component === 'button';
  const buttonProps = isButton
    ? { type: ((rest as { type?: string }).type ?? 'button') as 'button' | 'submit' | 'reset' }
    : {};

  return (
    <Component
      {...rest}
      {...buttonProps}
      aria-busy={loading || undefined}
      className={clsx(
        'dashboard-button',
        `dashboard-button--${variant}`,
        loading && 'dashboard-button--loading',
        destructive && 'dashboard-button--destructive',
        fullWidth && 'dashboard-button--full-width',
        className
      )}
    >
      {loading ? (
        <span className="dashboard-button__spinner" aria-hidden>
          <DashboardSaveSpinner />
        </span>
      ) : null}
      <span
        className={clsx('dashboard-button__label', loading && 'dashboard-button__label--loading')}
      >
        {children}
      </span>
    </Component>
  );
}
