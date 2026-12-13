import { useState, FormEvent } from 'react';
import { Mail as MailIcon } from 'lucide-react';
import { Popup } from '@shared/ui/popup';
import { changeVerificationEmail, refreshAuthSession } from '@shared/lib/auth';
import { useAuthSessionUser } from '@shared/lib/hooks/useAuthSessionUser';
import { useFocusOnOpen } from '@shared/lib/hooks/useFocusOnOpen';
import {
  useEmailVerificationCopy,
  useResendCooldown,
  resolveVerificationEmailSend,
} from '@shared/lib/emailVerification';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { ModalCloseButton } from '@shared/ui/modal';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { DashboardButton } from '@shared/ui/dashboard';
import './ChangeEmailModal.style.scss';

interface ChangeEmailModalProps {
  isOpen: boolean;
  onBack: () => void;
  onClose: () => void;
}

export function ChangeEmailModal({ isOpen, onBack, onClose }: ChangeEmailModalProps) {
  const user = useAuthSessionUser();
  const copy = useEmailVerificationCopy();
  const { remaining, isCoolingDown, startCooldown } = useResendCooldown();
  const [email, setEmail] = useState(user?.email ?? '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const emailInputRef = useFocusOnOpen<HTMLInputElement>(isOpen);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isCoolingDown || loading) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError(copy.emailRequired);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(copy.emailInvalid);
      return;
    }
    setLoading(true);
    const result = await changeVerificationEmail(trimmed);
    setLoading(false);
    const resolution = resolveVerificationEmailSend(result, copy, startCooldown);
    if (resolution.kind === 'success') {
      onBack();
      return;
    }
    if (resolution.kind === 'already-verified') {
      void refreshAuthSession();
      onBack();
      return;
    }
    setError(resolution.message);
  };

  const submitLabel = isCoolingDown
    ? `${copy.sendVerificationEmail} (${remaining}s)`
    : copy.sendVerificationEmail;

  return (
    <Popup isActive={isOpen} onClose={onClose} closeBlocked={loading}>
      <div className="dashboard-compact-modal change-email-modal">
        <form className="dashboard-compact-modal__card" onSubmit={handleSubmit} noValidate>
          <header className="dashboard-compact-modal__header">
            <div className="dashboard-compact-modal__title-row">
              <span className="change-email-modal__icon" aria-hidden="true">
                <MailIcon {...dashboardActionIconProps({ size: 22, strokeWidth: 1.75 })} />
              </span>
              <h2 className="dashboard-compact-modal__title">{copy.changeEmailTitle}</h2>
            </div>
            <ModalCloseButton
              className="dashboard-compact-modal__close"
              onClick={onClose}
              disabled={loading}
              aria-label={copy.close}
            >
              <ModalCloseIcon />
            </ModalCloseButton>
          </header>

          <div className="dashboard-compact-modal__body">
            <p className="dashboard-compact-modal__message--secondary">{copy.changeEmailBody}</p>

            {error ? (
              <div className="change-email-modal__error-message" role="alert">
                {error}
              </div>
            ) : null}

            <div className="change-email-modal__field">
              <label htmlFor="change-verification-email" className="change-email-modal__label">
                {copy.newEmailLabel}
              </label>
              <input
                ref={emailInputRef}
                id="change-verification-email"
                type="email"
                className="change-email-modal__input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={copy.newEmailPlaceholder}
                autoComplete="email"
                disabled={loading}
              />
            </div>
          </div>

          <footer className="dashboard-modal-footer dashboard-compact-modal__footer">
            <DashboardButton type="button" variant="outline" onClick={onBack} disabled={loading}>
              {copy.back}
            </DashboardButton>
            <DashboardButton
              type="submit"
              variant="primary"
              disabled={loading || isCoolingDown}
              loading={loading}
            >
              {loading ? copy.submitting : submitLabel}
            </DashboardButton>
          </footer>
        </form>
      </div>
    </Popup>
  );
}
