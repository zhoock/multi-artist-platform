/**
 * Кастомный компонент для уведомлений
 * Заменяет системные window.alert()
 */

import { useId } from 'react';
import { DashboardButton } from '@shared/ui/dashboard';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { Popup, PopupCloseButton } from '../popup';
import './style.scss';

export interface AlertModalProps {
  isOpen: boolean;
  title?: string;
  message: string;
  buttonText?: string;
  /** aria-label для кнопки «×». */
  closeLabel?: string;
  /** × / Escape — только закрытие. */
  onClose: () => void;
  /** Основная кнопка (OK). Если не задана — вызывается `onClose`. */
  onAction?: () => void;
  /** Дополнительная кнопка (например, «Повторить»). Не закрывает модалку автоматически. */
  secondaryButton?: {
    text: string;
    onClick: () => void;
    disabled?: boolean;
  };
  variant?: 'success' | 'error' | 'warning' | 'info';
}

export function AlertModal({
  isOpen,
  title,
  message,
  buttonText = 'OK',
  closeLabel = 'Close',
  onClose,
  onAction,
  secondaryButton,
  variant = 'info',
}: AlertModalProps) {
  const isDestructive = variant === 'error';
  const titleId = useId();
  const messageId = useId();
  const dialogAriaLabelledBy = title ? titleId : messageId;

  const handleAction = () => {
    if (onAction) {
      onAction();
    }
    onClose();
  };

  return (
    <Popup
      isActive={isOpen}
      onClose={onClose}
      publicBackdrop
      aria-labelledby={dialogAriaLabelledBy}
    >
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- shield only; not a control */}
      <div
        className="dashboard-compact-modal alert-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dashboard-compact-modal__card">
          <header className="dashboard-compact-modal__header">
            {title ? (
              <h2 id={titleId} className="dashboard-compact-modal__title">
                {title}
              </h2>
            ) : null}
            <PopupCloseButton className="dashboard-compact-modal__close" aria-label={closeLabel}>
              <ModalCloseIcon />
            </PopupCloseButton>
          </header>

          <div className="dashboard-compact-modal__body">
            <p id={title ? undefined : messageId} className="dashboard-compact-modal__message">
              {message}
            </p>
          </div>

          <footer className="dashboard-modal-footer dashboard-compact-modal__footer">
            {secondaryButton ? (
              <DashboardButton
                type="button"
                variant="outline"
                disabled={secondaryButton.disabled}
                onClick={secondaryButton.onClick}
              >
                {secondaryButton.text}
              </DashboardButton>
            ) : null}
            <DashboardButton
              type="button"
              variant="primary"
              destructive={isDestructive}
              onClick={handleAction}
            >
              {buttonText}
            </DashboardButton>
          </footer>
        </div>
      </div>
    </Popup>
  );
}
