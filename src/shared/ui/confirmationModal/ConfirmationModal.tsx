/**
 * Кастомный компонент для подтверждения действий
 * Заменяет системные window.confirm()
 */

import React, { useId } from 'react';
import { TriangleAlert as TriangleAlertIcon } from 'lucide-react';
import { DashboardButton } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { Popup, PopupCloseButton } from '../popup';
import './style.scss';

export interface ConfirmationModalProps {
  isOpen: boolean;
  title?: string;
  message: string;
  /** Подсказка под сообщением; `null` — не показывать блок. */
  irreversibleHint?: string | null;
  confirmText?: string;
  cancelText?: string;
  /** aria-label для кнопки «×» (локализация «Закрыть»). */
  closeLabel?: string;
  /** Асинхронное подтверждение: spinner на confirm, блокировка закрытия диалога. */
  confirmLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: 'danger' | 'warning' | 'info';
}

export function ConfirmationModal({
  isOpen,
  title,
  message,
  irreversibleHint,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  closeLabel = 'Close',
  confirmLoading = false,
  onConfirm,
  onCancel,
  variant = 'info',
}: ConfirmationModalProps) {
  const showIrreversibleHint = irreversibleHint !== null;
  const irreversibleHintText =
    irreversibleHint === undefined ? 'This action cannot be undone.' : irreversibleHint;
  const titleId = useId();
  const messageId = useId();
  const dialogAriaLabelledBy = title ? titleId : messageId;
  const closeBlocked = confirmLoading;
  const confirmVariant = variant === 'danger' ? 'outline' : 'primary';

  return (
    <Popup
      isActive={isOpen}
      onClose={onCancel}
      closeBlocked={closeBlocked}
      bgColor="rgba(var(--deep-black-rgb) / 95%)"
      aria-labelledby={dialogAriaLabelledBy}
    >
      <div className="dashboard-compact-modal confirmation-modal">
        <div className="dashboard-compact-modal__card">
          <header className="dashboard-compact-modal__header">
            <div className="dashboard-compact-modal__title-row">
              {variant === 'danger' && (
                <span className="confirmation-modal__icon" aria-hidden="true">
                  <TriangleAlertIcon
                    {...dashboardActionIconProps({ size: 22, strokeWidth: 1.75 })}
                  />
                </span>
              )}
              {title ? (
                <h2 id={titleId} className="dashboard-compact-modal__title">
                  {title}
                </h2>
              ) : null}
            </div>
            <PopupCloseButton className="dashboard-compact-modal__close" aria-label={closeLabel}>
              <ModalCloseIcon />
            </PopupCloseButton>
          </header>
          <div className="dashboard-compact-modal__body">
            {message ? (
              <p id={title ? undefined : messageId} className="dashboard-compact-modal__message">
                {message}
              </p>
            ) : null}
            {showIrreversibleHint && irreversibleHintText ? (
              <p className="dashboard-compact-modal__hint">{irreversibleHintText}</p>
            ) : null}
          </div>
          <div className="dashboard-compact-modal__divider" aria-hidden="true" />
          <footer className="dashboard-modal-footer dashboard-compact-modal__footer">
            <DashboardButton as={PopupCloseButton} variant="outline">
              {cancelText}
            </DashboardButton>
            <DashboardButton
              type="button"
              variant={confirmVariant}
              destructive={variant === 'danger'}
              loading={confirmLoading}
              disabled={confirmLoading}
              onClick={onConfirm}
            >
              {confirmText}
            </DashboardButton>
          </footer>
        </div>
      </div>
    </Popup>
  );
}
