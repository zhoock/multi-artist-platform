import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { DashboardButton } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { Popup, PopupCloseButton } from '@shared/ui/popup';

import './billingModals.scss';

type BillingModalShellProps = {
  isOpen: boolean;
  titleId: string;
  headerIcon?: LucideIcon;
  title: string;
  closeLabel: string;
  loading?: boolean;
  onClose: () => void;
  children: ReactNode;
  cancelLabel: string;
  confirmLabel?: string;
  onConfirm?: () => void;
};

export function BillingModalShell({
  isOpen,
  titleId,
  headerIcon: HeaderIcon,
  title,
  closeLabel,
  loading = false,
  onClose,
  children,
  cancelLabel,
  confirmLabel,
  onConfirm,
}: BillingModalShellProps) {
  return (
    <Popup
      isActive={isOpen}
      onClose={onClose}
      closeBlocked={loading}
      publicBackdrop
      aria-labelledby={titleId}
    >
      <div className="dashboard-compact-modal billing-modal">
        <div className="dashboard-compact-modal__card">
          <header className="dashboard-compact-modal__header billing-modal__header">
            <div
              className={clsx(
                'dashboard-compact-modal__title-row',
                HeaderIcon && 'billing-modal__header-main'
              )}
            >
              {HeaderIcon ? (
                <span className="billing-modal__header-icon" aria-hidden>
                  <HeaderIcon {...dashboardActionIconProps({ size: 20 })} />
                </span>
              ) : null}
              <h2 id={titleId} className="dashboard-compact-modal__title">
                {title}
              </h2>
            </div>
            <PopupCloseButton
              type="button"
              className="dashboard-compact-modal__close"
              aria-label={closeLabel}
              disabled={loading}
            >
              <ModalCloseIcon />
            </PopupCloseButton>
          </header>

          <div className="dashboard-compact-modal__body billing-modal__body">{children}</div>

          <footer className="dashboard-modal-footer dashboard-compact-modal__footer">
            {onConfirm && confirmLabel ? (
              <>
                <DashboardButton as={PopupCloseButton} variant="outline" disabled={loading}>
                  {cancelLabel}
                </DashboardButton>
                <DashboardButton
                  variant="primary"
                  loading={loading}
                  disabled={loading}
                  onClick={onConfirm}
                >
                  {confirmLabel}
                </DashboardButton>
              </>
            ) : (
              <DashboardButton variant="outline" onClick={onClose} disabled={loading}>
                {cancelLabel}
              </DashboardButton>
            )}
          </footer>
        </div>
      </div>
    </Popup>
  );
}

type BillingModalInfoCardProps = {
  icon: LucideIcon;
  title: string;
  variant?: 'accent' | 'neutral';
  mutedIcon?: boolean;
  children: ReactNode;
};

export function BillingModalInfoCard({
  icon: Icon,
  title,
  variant = 'accent',
  mutedIcon = false,
  children,
}: BillingModalInfoCardProps) {
  return (
    <div className={clsx('billing-modal__info-card', `billing-modal__info-card--${variant}`)}>
      <span
        className={clsx('billing-modal__info-icon', mutedIcon && 'billing-modal__info-icon--muted')}
        aria-hidden
      >
        <Icon {...dashboardActionIconProps({ size: 18 })} />
      </span>
      <div className="billing-modal__info-content">
        <p className="billing-modal__info-title">{title}</p>
        {children}
      </div>
    </div>
  );
}

export function BillingModalIntro({ children }: { children: ReactNode }) {
  return <p className="billing-modal__intro">{children}</p>;
}

export function BillingModalNote({ children }: { children: ReactNode }) {
  return <p className="billing-modal__note">{children}</p>;
}

export function BillingModalInfoText({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <p className="billing-modal__info-text" title={title}>
      {children}
    </p>
  );
}

export function BillingModalLinkButton({
  children,
  disabled,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="billing-modal__link-button"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function BillingModalDateHighlight({
  children,
  title,
}: {
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className="billing-modal__info-highlight" title={title}>
      {children}
    </span>
  );
}
